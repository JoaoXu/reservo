// Stripe and InvoiceXpress stay offline. Verify the current plan through the
// fiscal queue, including both orderings of webhook delivery and polling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

process.env.DATABASE_URL ??= 'postgres://postgres@127.0.0.1:5432/reservo_test';
process.env.MEDIA_DIR = await mkdtemp(join(tmpdir(), 'mm-billing-'));
process.env.LOG_LEVEL = 'error';
const { sql, closeDb } = await import('../src/db.ts');
const { config } = await import('../src/config.ts');
const { migrate } = await import('../scripts/migrate.ts');
const { DEMO_FILE } = await import('../scripts/seed-demo.ts');
const { applyClient, parseClientSpec } = await import('../src/domain/provision.ts');
const { startCheckout, refreshBilling, jobBilling } = await import('../src/domain/billing.ts');
const { extendTrial, subscriptionReviews } = await import('../src/domain/ops.ts');
const { fiscalEvent } = await import('../src/domain/fiscal.ts');

test('€29 subscription: stale trial, checkout retry, first payment and renewal replay', async t => {
  const suffix = randomUUID().replaceAll('-', '');
  const customer = 'cus_' + suffix, sub = 'sub_' + suffix;
  const first = 'in_first_' + suffix, renewal = 'in_renewal_' + suffix;
  let id = '';
  t.after(async () => {
    try {
      if (id) {
        await sql`delete from fiscal_documents where source_id in (${first},${renewal}) or attempt in
          (select attempt from billing_profiles where tenant_id=${id})`;
        await sql`delete from billing_profiles where tenant_id=${id}`;
        await sql`delete from tenants where id=${id}`;
      }
    } finally {
      await closeDb();
      await rm(process.env.MEDIA_DIR!, {recursive:true, force:true});
    }
  });
  await migrate();
  const raw = JSON.parse(await readFile(DEMO_FILE,'utf8'));
  delete raw.owner.password;
  delete raw.payments;
  const spec = parseClientSpec({...raw, slug:'bill-'+suffix.slice(0,8), status:'trial'});
  const before = Date.now();
  id = (await applyClient(spec, {baseDir:dirname(DEMO_FILE)})).tenantId;
  const [{trial_ends_at:end}] = await sql`update tenants set email_verified_at=now() where id=${id} returning trial_ends_at`;
  const day = 86400_000;
  assert.ok(+end >= before + 30*day && +end <= Date.now() + 30*day);
  const [owner] = await sql`select id,email from users where tenant_id=${id} and role='owner'`;
  const ops = {id:randomUUID(),email:'founder@example.test',csrf:''};
  const extended = await extendTrial(ops,id,2);
  assert.equal(extended?.getTime(), +end+2*day);

  Object.assign(config,{billingEnabled:true,checkoutPaused:false,billingVatMode:'pt_article_53',billingPortalConfig:'bpc_test'});
  Object.assign(config.stripe,{secretKey:'sk_test_fake',apiBase:'https://stripe.invalid'});
  // The owner can decide from the reminder alone. Concurrent workers must
  // not produce two copies. A later extension gets a new notice date.
  const messages:string[] = [];
  const originalFetch = globalThis.fetch, savedMail = {...config.notify};
  try {
    Object.assign(config.notify,{emailProvider:'brevo',brevoApiKey:'fixture'});
    globalThis.fetch = async (_,init) => {
      messages.push(JSON.parse(String(init?.body)).textContent);
      return new Response(null,{status:201});
    };
    for (const [locale,days] of [['pt',1],['en',2],['pt',-0.1]] as const) {
      await sql`update tenants set trial_ends_at=${new Date(Date.now()+days*day)} where id=${id}`;
      await sql`update users set locale=${locale} where id=${owner.id}`;
      Object.assign(config,{checkoutPaused:days<0});
      await Promise.all([jobBilling(),jobBilling()]);
      await jobBilling();
    }
    assert.equal(messages.length,3);
    assert.equal((await subscriptionReviews(id))[0]?.reason,'expired');
    assert.match(messages[0],/pode ser suspensa/);
    assert.match(messages[1],/may be suspended/);
    const [pt,en,paused]=messages;
    assert.match(pt,/Marca-me custa 29\s*€ por mês/);
    assert.match(pt,/forma de pagamento na Stripe/);
    assert.match(en,/Marca-me costs €29 per month/);
    assert.match(en,/payment method on Stripe/);
    assert.match(paused,/subscrições estão em pausa/);
    assert.doesNotMatch(paused,/Para subscrever/);
    for(const text of messages) assert.match(text,/\/admin\/billing$/);
  } finally {
    globalThis.fetch=originalFetch;
    Object.assign(config.notify,savedMail);
    Object.assign(config,{checkoutPaused:false});
    await sql`update tenants set trial_ends_at=${extended} where id=${id}`;
  }
  const attempts:string[] = [];
  let attempt = '', invoiceId = first, paid = false;
  t.mock.method(globalThis,'fetch',async (input:string, init:RequestInit) => {
    const url = new URL(input);
    assert.equal(url.host,'stripe.invalid');
    if(url.pathname==='/v1/checkout/sessions') {
      const body = new URLSearchParams(String(init.body));
      attempt = body.get('metadata[attempt]')!;
      assert.equal(new Headers(init.headers).get('idempotency-key'),'platform-'+attempt);
      assert.equal(body.get('line_items[0][price_data][unit_amount]'),'2900');
      assert.equal(Number(body.get('subscription_data[trial_end]')),Math.ceil(+extended!/1000));
      attempts.push(String(init.body));
      if(attempts.length===1) throw Error('lost response');
      return Response.json({id:'cs_test',status:'open',url:'https://stripe.invalid/pay'});
    }
    if(url.pathname==='/v1/checkout/sessions/cs_test') return Response.json({
      id:'cs_test',status:'complete',client_reference_id:id,metadata:{attempt},customer,subscription:sub,
    });
    assert.equal(url.pathname,'/v1/subscriptions/'+sub);
    return Response.json({
      id:sub,customer,status:'active',metadata:{tenant_id:id,attempt},
      latest_invoice:{id:invoiceId,status:paid?'paid':'draft',amount_paid:paid?2900:0,customer,currency:'eur'},
      items:{data:[{quantity:1,price:{currency:'eur',unit_amount:2900,recurring:{interval:'month',interval_count:1}}}]},
    });
  });
  const checkout = (date:Date) => startCheckout(id,owner.id,owner.email,{
    accept:'yes',domestic:'yes',offer:'trial',plan:'marcame',price:'2900',vatMode:'pt_article_53',
    nif:'123456789',fiscalName:'QA Studio',trialEnd:date.toISOString(),
  });
  await assert.rejects(checkout(end),/Refresh offer/);
  assert.equal(attempts.length,0);
  await assert.rejects(checkout(extended!));
  assert.equal(await extendTrial(ops,id,3),null);
  assert.equal(await checkout(extended!), 'https://stripe.invalid/pay');
  assert.equal(attempts.length,2);
  assert.equal(attempts[0],attempts[1]);
  assert.equal((await sql`select * from billing_profiles where tenant_id=${id} and price_cents=2900`).length,1);
  const event = () => fiscalEvent({id:'evt_'+invoiceId,type:'invoice.paid',livemode:false,data:{object:{
    id:invoiceId,amount_paid:2900,parent:{subscription_details:{subscription:sub,metadata:{attempt,tenant_id:id,vat_mode:'pt_article_53'}}},
  }}});
  const docs = () => sql`select source_id,state from fiscal_documents where attempt=${attempt} order by source_id`;
  const state = async () => (await sql`select status from tenants where id=${id}`)[0].status;
  await refreshBilling(id);
  assert.equal(await state(),'trial');
  assert.equal((await docs()).length,0);
  paid=true;
  await refreshBilling(id);
  assert.equal(await state(),'active');
  assert.equal((await subscriptionReviews(id)).length,0);
  await event();
  invoiceId=renewal;
  await event();
  await Promise.all([event(),refreshBilling(id)]);
  await sql`update platform_subscriptions set state='past_due',overdue_since=now() where tenant_id=${id}`;
  assert.equal((await subscriptionReviews(id))[0]?.reason,'past_due');
  assert.equal((await subscriptionReviews(id))[0]?.sent_at,null);
  await sql`update platform_subscriptions set state='canceled' where tenant_id=${id}`;
  assert.equal((await subscriptionReviews(id))[0]?.reason,'past_due');
  await sql`update platform_subscriptions set overdue_since=null where tenant_id=${id}`;
  assert.equal((await subscriptionReviews(id))[0]?.reason,'canceled');
  await sql`update tenants set status='suspended' where id=${id}`;
  assert.equal((await subscriptionReviews(id)).length,0);
  assert.deepEqual((await docs()).map(r=>[r.source_id,r.state]),[[first,'waiting'],[renewal,'waiting']]);
});
