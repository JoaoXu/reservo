// Exercise the fiscal worker with a local test DB. No HTTP request leaves the process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

process.env.DATABASE_URL ??= 'postgres://postgres@127.0.0.1:5432/reservo_test';
const { config } = await import('../src/config.ts');
const { sql, closeDb } = await import('../src/db.ts');
const { migrate } = await import('../scripts/migrate.ts');
const { fiscalEvent, jobFiscal } = await import('../src/domain/fiscal.ts');

test('€29 receipt, partial and full credits, replay and provider identity drift', async t => {
  t.after(closeDb);
  assert.ok(!config.isProd && ['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname));
  await migrate();
  assert.equal((await sql`select 1 from fiscal_documents where state in ('waiting','draft','issuing','issued') limit 1`).length,0);
  const tenant = randomUUID(), attempt = randomUUID(), suffix = attempt.replaceAll('-','');
  const customer = 'cus_'+suffix, subscription = 'sub_'+suffix;
  const buyer = { name:'QA Salon', fiscal_id:'501964843', country:'Portugal',
    address:{detail:'Rua Um, Loja 2',postal_code:'1000-001',city:'Lisboa',address_country:'PT'} };
  const seller = { organization_name:'QA Seller', fiscal_id:'123456789',
    address:{detail:'Rua Dois',postal_code:'4000-001',city:'Porto',country:'Portugal'} };
  Object.assign(config.legal,{name:seller.organization_name,nif:seller.fiscal_id,address:'Rua Dois, 4000-001 Porto'});
  Object.assign(config.stripe,{apiBase:'https://stripe.invalid',secretKey:'sk_test_fake'});
  Object.assign(config.fiscal,{apiKey:'fixture',webhookSecret:'whsec_fiscal_fixture',sequence:10,creditSequence:11,zeroTax:12,mode:'issue'});
  try {
    await sql`insert into tenants (id,name,slug) values (${tenant},'QA Salon',${'fiscal-'+suffix})`;
    await sql`insert into billing_profiles (tenant_id,attempt,nif,fiscal_name,price_cents,customer_id,subscription_id)
      values (${tenant},${attempt},${buyer.fiscal_id},${buyer.name},2900,${customer},${subscription})`;
    const now = 1797340000;
    const invoice = (id:string) => ({
      id,customer,status:'paid',amount_paid:2900,total:2900,currency:'eur',customer_email:'studio@example.invalid',
      parent:{subscription_details:{subscription,metadata:{tenant_id:tenant,attempt,vat_mode:'pt_article_53'}}},
      customer_address:{country:'PT',line1:'Rua Um',line2:'Loja 2',city:'Lisboa',postal_code:'1000-001'},
      status_transitions:{finalized_at:now,paid_at:now},payment_intent:'pi_'+id,
    });
    const first='in_first_'+suffix, second='in_second_'+suffix;
    const refund = (label:string, id:string, amount:number) => ({
      id:'re_'+label+'_'+suffix,payment_intent:'pi_'+id,status:'succeeded',amount,currency:'eur',created:now,
    });
    const refunds = [refund('a',first,1000),refund('b',first,1900),refund('all',second,2900)];
    const emit = (type:string,object:{id:string}) => fiscalEvent({id:'evt_'+object.id,type,livemode:false,data:{object}});
    const docs = new Map<number,{reference:string;owner_invoice_id?:number;status:string;atcud?:string;sequence_number?:string}>();
    const sent:number[] = [], finalized:number[] = [];
    let accountOverride:Record<string,unknown> = {};
    let createAttempts=0, readError=0;
    let alteration:Record<string,unknown> = {};
    const clear = {has_earlier_draft:false,document_future_date:false};
    let preflight:Record<string,unknown> = clear;
    let finalAlteration:Record<string,unknown> = {};
    t.mock.method(globalThis,'fetch',async (input:string, init:RequestInit) => {
      const url = new URL(input);
      if (url.hostname==='stripe.invalid') {
        const id=url.pathname.split('/').pop()!;
        return Response.json(id.startsWith('in_') ? invoice(id) : refunds.find(r=>r.id===id));
      }
      assert.equal(url.hostname,'api-v3.app.invoicexpress.com');
      const [,,,collection,id,action]=url.pathname.split('/');
      if (collection==='invoices' && action==='check_finalize') {
        assert.equal(init.method,'GET');
        assert.equal(docs.get(Number(id))?.status,'draft');
        return Response.json(preflight);
      }
      if (collection==='accounts') {
        assert.equal(init.method,'GET');
        return Response.json({account:{fiscal_id:seller.fiscal_id,organization_name:seller.organization_name,
          address:seller.address.detail,postal_code:seller.address.postal_code,city:seller.address.city,
          address_country:'PT',...accountOverride}});
      }
      const kind=collection==='invoice_receipts'?'invoice_receipt':'credit_note';
      const body=JSON.parse(String(init.body || '{}'));
      if (!id) {
        createAttempts++;
        const draft=body[kind];
        assert.equal(draft.tax_exemption,'M10');
        assert.equal(draft.client.address,buyer.address.detail);
        assert.equal(draft.sequence_id,kind==='invoice_receipt'?10:11);
        const doc={...draft,id:docs.size+1,status:'draft',account:seller,client:buyer,
          summary:{total:draft.items[0].unit_price,taxes:0,currency:{code:'EUR'}},...alteration};
        docs.set(doc.id,doc);
        return Response.json({[kind]:doc});
      }
      if (readError) return new Response('fixture',{status:readError});
      const doc=docs.get(Number(id))!;
      if (action==='change-state.json') {
        finalized.push(Number(id));
        Object.assign(doc,{status:kind==='invoice_receipt'?'settled':'final',atcud:'QA-'+id,sequence_number:'QA/'+id},finalAlteration);
      }
      if (action==='send') {
        assert.equal(body.send.to,'studio@example.invalid');
        sent.push(Number(id));
      }
      return Response.json({[kind]:doc});
    });
    const row=async (id:string) => (await sql`select * from fiscal_documents where source_id=${id}`)[0];
    for (const [field,value] of Object.entries({fiscal_id:'',organization_name:'Other',address:'Elsewhere',postal_code:'',city:'',address_country:'ES'})) {
      accountOverride={[field]:value};
      const id='in_blocked_'+field+'_'+suffix;
      await emit('invoice.paid',invoice(id));
      await jobFiscal();
      assert.equal((await row(id)).issue,'seller_account');
      assert.equal(createAttempts,0,'no buyer data may leave for an unmatched account');
    }
    accountOverride={};
    for (let replay=0; replay<2; replay++) {
      for (const id of [first,second]) await emit('invoice.paid',invoice(id));
      await jobFiscal();
      for (const r of refunds) {
        await emit('refund.created',r);
        await emit('refund.updated',r);
      }
      await jobFiscal();
    }
    assert.equal(docs.size,5);
    assert.deepEqual(sent,[1,2,3,4,5]);
    assert.deepEqual(finalized,sent);
    for (const r of refunds) {
      const credit=await row(r.id);
      const original=await row(r.payment_intent.slice(3));
      assert.equal(original.amount_cents,2900);
      assert.deepEqual([credit.amount_cents,credit.state],[r.amount,'sent']);
      assert.equal(docs.get(Number(credit.document_id))?.owner_invoice_id,Number(original.document_id));
    }
    for (const [label,change] of Object.entries({
      seller:{account:{...seller,organization_name:'Other'}},
      sellerAddress:{account:{...seller,address:{...seller.address,city:'Lisboa'}}},
      buyer:{client:{...buyer,name:'Other'}},
      buyerAddress:{client:{...buyer,address:{...buyer.address,detail:'Rua Um'}}},
      buyerCountry:{client:{...buyer,address:{...buyer.address,address_country:'ES'}}},
    })) {
      alteration=change;
      const id='in_'+label+'_'+suffix;
      await emit('invoice.paid',invoice(id));
      await jobFiscal();
      assert.equal((await row(id)).issue,'document_identity',label);
    }
    assert.equal(finalized.length,5);
    alteration={};
    for (const [issue,flags] of Object.entries({
      earlier_draft:{...clear,has_earlier_draft:true},
      future_date:{...clear,document_future_date:true},
      unknown_preflight:{has_earlier_draft:false}
    })) {
      preflight=flags;
      const id='in_preflight_'+issue+'_'+suffix;
      await emit('invoice.paid',invoice(id));
      await jobFiscal();
      const held=await row(id);
      assert.equal(held.issue,issue);
      assert.equal(held.state,'review');
      assert.equal(docs.get(Number(held.document_id))?.status,'draft');
      assert.equal(finalized.length,5);
    }
    preflight=clear;
    for (const [label,change] of Object.entries({number:{sequence_number:'  '},atcud:{atcud:null},seller:{account:{...seller,organization_name:'Other'}}})) {
      finalAlteration=change;
      const id='in_final_'+label+'_'+suffix;
      await emit('invoice.paid',invoice(id));
      await jobFiscal();
      const held = await row(id);
      assert.equal(held.issue,label==='seller'?'check_final_document_identity':'check_final_number_or_status',label);
      assert.equal(held.state,'review');
      assert.ok(held.document_id);
      await emit('invoice.paid',invoice(id));
      await jobFiscal();
      assert.equal((await row(id)).state,'review');
    }
    assert.equal(sent.length,5);

    // Genuine payments prepare drafts. Only the operator can issue and send.
    finalAlteration={};
    const manual='in_manual_'+suffix, reversal=refund('manual',manual,2900);
    refunds.push(reversal);
    Object.assign(config.fiscal,{mode:'review'});
    const due=async () => sql`update fiscal_documents set next_run=now() where source_id in (${manual},${reversal.id})`;
    await emit('invoice.paid',invoice(manual));
    await jobFiscal();
    const held=await row(manual);
    assert.equal(held.issue,'manual_issue');
    assert.equal(held.state,'review');
    const before=finalized.length;
    const created=createAttempts;
    Object.assign(config.fiscal,{mode:'issue'});
    await due(); await jobFiscal();
    assert.equal(finalized.length,before,'switching modes must never finalize a review draft');
    Object.assign(config.fiscal,{mode:'review'});
    await emit('invoice.paid',invoice(manual));
    for (const code of [403,500,500,500,500,500,500,500,500]) {
      readError=code;
      await due(); await jobFiscal();
      assert.equal((await row(manual)).issue,code===403?'manual_access':'manual_issue');
    }
    readError=0;
    await due(); await jobFiscal();
    assert.equal((await row(manual)).attempts,0);
    await emit('refund.created',reversal);
    await due(); await jobFiscal();
    assert.equal(createAttempts,created);
    assert.equal((await row(reversal.id)).issue,'awaiting_receipt');
    assert.equal((await row(reversal.id)).attempts,0);
    Object.assign(docs.get(Number(held.document_id))!,{status:'settled',sequence_number:'QA/10',atcud:'QA-10'});
    await due(); await jobFiscal(); await due(); await jobFiscal();
    assert.equal((await row(manual)).issue,'check_delivery');
    const credit=await row(reversal.id);
    assert.equal(credit.issue,'manual_issue');
    assert.equal(docs.get(Number(credit.document_id))?.owner_invoice_id,Number(held.document_id));
    Object.assign(docs.get(Number(credit.document_id))!,{status:'final',atcud:'QA-11',sequence_number:'QA/11'});
    await due(); await jobFiscal();
    assert.equal((await row(reversal.id)).issue,'check_delivery');
    assert.equal(createAttempts,created+1);
    const removed='in_removed_'+suffix;
    await emit('invoice.paid',invoice(removed));
    await jobFiscal();
    readError=404;
    await sql`update fiscal_documents set next_run=now() where source_id=${removed}`;
    await jobFiscal();
    assert.equal((await row(removed)).issue,'provider_404');
    assert.equal(createAttempts,created+2);
    assert.equal(finalized.length,before);
    assert.equal(sent.length,5);
  } finally {
    await sql`delete from fiscal_documents where right(source_id,32)=${suffix}`;
    await sql`delete from billing_profiles where attempt=${attempt}`;
    await sql`delete from tenants where id=${tenant}`;
  }
});
