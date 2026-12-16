// Exercise the real admin route and Postgres, using disposable tenant fixtures.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

process.env.DATABASE_URL ??= 'postgres://postgres@127.0.0.1:5432/reservo_test';
process.env.INLINE_WORKER = 'false';
process.env.LOG_LEVEL = 'error';
const founderEmail = randomUUID() + '@example.test';
process.env.FOUNDER_EMAILS = founderEmail;
const { sql, closeDb } = await import('../src/db.ts');
const { migrate } = await import('../scripts/migrate.ts');
const { DEMO_FILE, seedDemoBookings } = await import('../scripts/seed-demo.ts');
const { applyClient, parseClientSpec } = await import('../src/domain/provision.ts');
const { sha256 } = await import('../src/lib/crypto.ts');
const { createAppServer } = await import('../src/server.ts');

test('salon records external documents independently of bookings and platform billing', async t => {
  const tenantIds: string[] = [];
  const server = createAppServer();
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    try {
      for (const id of tenantIds) await sql`delete from tenants where id=${id}`;
      await sql`delete from founders where email=${founderEmail}`;
    } finally { await closeDb(); }
  });
  await migrate();
  const [{ id: founder }] = await sql`insert into founders(email) values (${founderEmail}) returning id`;
  await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve));
  const port = (server.address() as AddressInfo).port;
  const base = 'http://127.0.0.1:' + port;
  async function setup(local: boolean) {
    const slug = 'iv-' + randomUUID().slice(0,8);
    const raw = JSON.parse(await readFile(DEMO_FILE,'utf8'));
    const spec = parseClientSpec({...raw,slug});
    const {tenantId} = await applyClient(spec, { extraDomains:local ? ['127.0.0.1'] : [], baseDir:dirname(DEMO_FILE) });
    tenantIds.push(tenantId);
    await seedDemoBookings(tenantId);
    const [booking] = await sql`select id,ref from bookings where tenant_id=${tenantId} order by starts_at limit 1`;
    const [payment] = await sql`insert into payments (tenant_id,booking_id,provider,method,order_id,amount_cents,status,paid_at)
      values (${tenantId},${booking.id},'mock','card',${slug},2500,'paid',now()) returning id`;
    await sql`update bookings set paid_cents=2500 where id=${booking.id}`;
    return { tenantId, booking, payment };
  }
  const {tenantId, booking, payment} = await setup(true);
  const foreign = await setup(false);
  const [owner] = await sql`select id from users where tenant_id=${tenantId} and role='owner'`;
  const [staff] = await sql`insert into users(tenant_id,email,name,password_hash,role)
    values (${tenantId},'staff@example.test','QA','unused','staff') returning id`;
  async function session(user:string, asFounder=false) {
    const token = randomUUID(), csrf = randomUUID();
    await sql`insert into sessions(id_hash,user_id,tenant_id,csrf_token,expires_at,impersonated_by)
      values(${sha256(token)},${user},${tenantId},${csrf},now()+interval '1 hour',${asFounder?founder:null})`;
    return {cookie:'rsid='+token,csrf};
  }
  const own = await session(owner.id);
  function call(path:string, user=own, form?:Record<string,string>) {
    return fetch(base+path,{method:form?'POST':'GET',headers:{cookie:user.cookie,origin:base},
      body:form?new URLSearchParams({_csrf:user.csrf,...form}):undefined,redirect:'manual'});
  }
  const detail = '/admin/bookings/'+booking.id;
  assert.equal((await call(detail)).status,200);
  const queue = '/admin/faturacao';
  const [refund] = await sql`insert into refunds(tenant_id,payment_id,amount_cents,status,reason)
    values (${tenantId},${payment.id},1000,'succeeded','owner') returning id`;
  await sql`update payments set refunded_cents=1000 where id=${payment.id}`;
  await sql`update bookings set paid_cents=1500,status='cancelled' where id=${booking.id}`;
  const [failed] = await sql`insert into refunds(tenant_id,payment_id,amount_cents,status,reason)
    values (${tenantId},${payment.id},100,'failed','owner') returning id`;
  const [pending] = await sql`insert into payments (tenant_id,booking_id,provider,method,order_id,amount_cents,status)
    values (${tenantId},${booking.id},'mock','card',${randomUUID().slice(0,12)},1500,'pending') returning id`;
  const denied = [await session(staff.id),await session(owner.id,true)];
  for (const user of denied) {
    assert.equal((await call(queue,user)).status,403);
    for(const url of [detail,'/admin/bookings']) assert.ok(!(await (await call(url,user)).text()).includes(queue));
  }
  const res = await call(queue);
  assert.equal(res.status,200);
  const html = await res.text();
  assert.ok(html.includes(booking.ref));
  assert.ok(!html.includes(foreign.booking.ref));
  assert.ok(!html.includes(foreign.payment.id));
  assert.ok(!html.includes(failed.id));
  assert.ok(!html.includes(pending.id));
  // Even a direct write using another business's payment fails at the composite FK.
  await assert.rejects(sql`insert into salon_invoice_events
    (tenant_id,payment_id,revision,action,document_ref,actor_id,actor_name)
    values(${tenantId},${foreign.payment.id},1,'recorded','FT TESTE/1',${owner.id},'QA')`, {code:'23503'});
  const events = () => sql`select action,document_ref,revision,actor_id from salon_invoice_events
    where tenant_id=${tenantId} and payment_id=${payment.id} order by revision`;
  const { saveReference, invoiceCounts, invoiceItems, unpaidBookings, parseReference } = await import('../src/domain/salon-invoicing.ts');
  assert.deepEqual(await invoiceCounts(tenantId),{pending:2,recorded:0,unpaid:0});
  assert.deepEqual((await invoiceItems(tenantId,'pending',1)).rows.map(x=>x.amount_cents).sort(),[1000,2500]);
  for (const ref of ['','----','9'.repeat(9),'NC TO/5','FT <script>1','A'.repeat(60)+'1']) {
    assert.ok('error' in parseReference('payment',ref));
  }
  assert.deepEqual(parseReference('payment',' FR  2026/91 '),{value:'FR 2026/91'});
  const write = (reference:string|null, revision:number, id=payment.id) =>
    saveReference(tenantId,{kind:'payment',id},{reference,revision},{id:owner.id,name:'Owner'});
  assert.equal(await write('FT 1',0,foreign.payment.id),'not_found');
  assert.equal(await write('FT 1',0,pending.id),'ineligible');
  const results = await Promise.all(['FT A/20','FT A/21'].map(ref=>write(ref,0)));
  assert.deepEqual([...results].sort(),['saved','stale']);
  const [first] = await events();
  assert.equal(first.actor_id,owner.id);
  assert.equal(await write(first.document_ref,0),'unchanged');
  assert.equal(await write('FR A/66',1),'saved');
  assert.equal(await write(null,1),'stale');
  assert.equal(await write(null,2),'saved');
  assert.deepEqual((await events()).map(e=>e.action),['recorded','corrected','reopened']);
  await assert.rejects(sql`update salon_invoice_events set actor_name='Other' where tenant_id=${tenantId}`,/append-only/);
  await assert.rejects(sql`delete from salon_invoice_events where tenant_id=${tenantId}`,/append-only/);
  assert.deepEqual(await invoiceCounts(tenantId),{pending:2,recorded:0,unpaid:0});
  await sql`update bookings set status='completed' where id=${booking.id}`;
  const unpaid = await unpaidBookings(tenantId,1);
  assert.equal(unpaid.rows.length,1);
  assert.equal(unpaid.rows[0].refunded_cents,1000);
  assert.equal(unpaid.rows[0].received_cents,2500);
  assert.equal(unpaid.rows[0].unpaid_cents,unpaid.rows[0].price_cents - 2500);
  // A partial refund must not itself become a receivable on a fully paid booking.
  await sql`update bookings set price_cents=2500 where id=${booking.id}`;
  assert.equal((await unpaidBookings(tenantId,1)).rows.length,0);
  assert.equal((await invoiceCounts(tenantId)).unpaid,0);
  const pay = queue+'/payment/'+payment.id;
  const credit = queue+'/refund/'+refund.id;
  const save = {action:'save',revision:'3',reference:'FR 2026/42'};
  for (const user of denied) assert.equal((await call(pay,user,save)).status,403);
  assert.equal((await call(pay,own,{...save,_csrf:'bad'})).status,403);
  assert.equal((await call(pay,own,{...save,revision:'bad'})).status,400);
  assert.equal((await call(pay,own,{...save,reference:'<script>1'})).status,422);
  assert.equal((await call(queue+'/payment/'+foreign.payment.id,own,save)).status,404);
  assert.equal((await call(queue+'?booking='+foreign.booking.id)).status,404);
  assert.equal((await call(queue+'/refund/'+failed.id,own,{...save,revision:'0'})).headers.get('location')?.includes('ok=ineligible'),true);
  assert.equal((await events()).length,3);
  assert.equal((await call(pay+'?booking='+foreign.booking.id,own,save)).status,404);
  assert.equal((await call(credit+'?booking='+foreign.booking.id,own,{...save,revision:'0'})).status,404);
  assert.equal((await call(pay+'?booking='+booking.id,own,save)).status,303);
  assert.equal((await call(pay,own,save)).headers.get('location')?.includes('ok=unchanged'),true);
  assert.equal((await call(credit,own,{...save,revision:'0',reference:'NC 2026/15'})).status,303);
  const recorded = await (await call(queue+'?v=recorded')).text();
  assert.ok(recorded.includes('FR 2026/42') && recorded.includes('NC 2026/15'));
  assert.equal((await events()).length,4);
  const [after] = await sql`select status,amount_cents,refunded_cents from payments where id=${payment.id}`;
  assert.deepEqual({...after},{status:'paid',amount_cents:2500,refunded_cents:1000});
  assert.equal((await sql`select paid_cents from bookings where id=${booking.id}`)[0].paid_cents,1500);
  assert.equal((await sql`select status from refunds where id=${refund.id}`)[0].status,'succeeded');
  await sql`update refunds set status='failed' where id=${refund.id}`;
  assert.equal((await invoiceItems(tenantId,'recorded',1)).rows.find(i=>i.kind==='refund')?.eligible,false);
  assert.equal((await call(credit,own,{action:'reopen',revision:'1'})).status,303);
  assert.equal((await invoiceCounts(tenantId)).pending,0);
});
