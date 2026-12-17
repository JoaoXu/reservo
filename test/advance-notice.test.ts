import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

process.env.DATABASE_URL ??= 'postgres://postgres@127.0.0.1:5432/reservo_test';
const { config } = await import('../src/config.ts');
const { sql, closeDb } = await import('../src/db.ts');
const { migrate } = await import('../scripts/migrate.ts');
const { jobTermsNotices, noticeScope, noticeReviewRows, noticeReport, dashboardNotice, noticeDate, proposalBase } = await import('../src/domain/terms-notice.ts');

test('advance terms notices are gated, deduplicated and scoped to the current owner', async t => {
  t.after(closeDb);
  assert.ok(!config.isProd && ['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname));
  await migrate();
  const ids:string[] = [];
  const original = globalThis.fetch;
  const messages:string[]=[];
  let status=201;
  let missing=false;
  let recipient='wrong@example.invalid';
  globalThis.fetch=async (url,init)=>{
    if (String(url).includes('/statistics/events?')) return Response.json({events:[{
      event:'delivered',messageId:'fixture',date:new Date().toISOString(),email:recipient,
    }]});
    messages.push(JSON.parse(String(init?.body)).textContent);
    return Response.json(missing ? {} : {messageId:'fixture'},{status});
  };
  async function business(locale:string,status:string) {
    const id=randomUUID();
    ids.push(id);
    await sql`insert into tenants(id,name,slug,terms_version,status,email_verified_at)
      values (${id},'Salon',${'qa-'+id},${proposalBase},${status},now())`;
    const [u]=await sql`insert into users(tenant_id,email,name,password_hash,locale) values
      (${id},'owner@example.invalid','Owner','disabled',${locale}) returning id`;
    return {id,userId:u.id};
  }
  try {
    assert.equal((await noticeReport()).filter(t=>t.eligible).length,0,'requires disposable test database');
    Object.assign(config,{noticeDate:'2099-02-31',contactEmail:'help@example.invalid',noticeDispatch:false});
    Object.assign(config.notify,{emailProvider:'brevo',brevoApiKey:'fixture'});
    assert.equal(noticeDate(),null);
    const legacy=await business('pt','trial');
    const review=async ()=>(await noticeReport()).find(r=>r.id===legacy.id)!;
    await sql`update tenants set email_verified_at=null,terms_version='termos-rascunho-2026-11' where id=${legacy.id}`;
    assert.equal((await review()).internalTest,false);
    const snapshot=(await noticeReviewRows()).find(r=>r.id===legacy.id)!.snapshot;
    assert.ok(snapshot);
    await sql`insert into audit_log(tenant_id,action,details)
      values (${legacy.id},'ops.terms_test_20261217',${sql.json({snapshot})})`;
    assert.equal((await review()).internalTest,true);
    assert.equal((await review()).eligible,false);
    assert.equal((await review()).posted,false);
    await sql`update users set email='new@example.invalid' where id=${legacy.userId}`;
    assert.equal((await review()).internalTest,false);
    await sql`update users set email='owner@example.invalid' where id=${legacy.userId}`;
    await sql`update tenants set terms_version=${proposalBase} where id=${legacy.id}`;
    assert.equal((await review()).internalTest,false);
    assert.equal((await review()).eligible,true);
    await sql`update tenants set terms_version='termos-rascunho-2026-11' where id=${legacy.id}`;
    await sql`insert into audit_log(tenant_id,action,details)
      values (${legacy.id},'ops.terms_test_20261217','{}')`;
    assert.equal((await review()).internalTest,false,'newer review revokes the decision');
    const pt=await business('pt','active');
    await business('pt','demo');
    await business('pt','suspended');
    const date='2099-05-01';
    Object.assign(config,{noticeDate:date});
    assert.equal(await jobTermsNotices(),0);
    assert.equal(await dashboardNotice(pt.id,pt.userId),undefined);
    Object.assign(config,{noticeDispatch:true});
    const owner=(await noticeReviewRows()).find(t=>t.id===pt.id)!;
    const batch=[noticeScope(owner,date)];
    assert.equal(await jobTermsNotices(undefined,[]),0,'delivery checks only');
    assert.equal(await jobTermsNotices(undefined,[noticeScope(owner,'2099-06-01')]),0);
    await sql`update users set email='replacement@example.invalid' where id=${pt.userId}`;
    assert.equal(await jobTermsNotices(undefined,batch),0,'owner changed after review');
    await sql`update users set email=${owner.email} where id=${pt.userId}`;
    assert.equal(await dashboardNotice(pt.id,pt.userId),undefined);
    await Promise.all([jobTermsNotices(undefined,batch),jobTermsNotices(undefined,batch)]);
    assert.equal(messages.length,1);
    assert.match(messages[0],/cancelar sem custos/);
    assert.match(messages[0],/termos\/proposta-2026-12-17/);
    assert.equal(await dashboardNotice(pt.id,pt.userId),date);
    await sql`update notifications set created_at=now()-interval '10 minutes' where tenant_id=${pt.id}`;
    await jobTermsNotices();
    assert.equal((await noticeReport()).find(r=>r.id===pt.id)?.mail,'accepted','another recipient cannot satisfy delivery');
    recipient='owner@example.invalid';
    await sql`update audit_log set created_at=now()-interval '7 hours' where action='terms.checked' and tenant_id=${pt.id}`;
    await jobTermsNotices();
    assert.equal((await noticeReport()).find(r=>r.id===pt.id)?.mail,'delivered');
    const en=await business('en','trial');
    await sql`update tenants set email_verified_at=null where id=${en.id}`;
    assert.equal(await dashboardNotice(pt.id,en.userId),undefined);
    assert.equal(await jobTermsNotices(undefined,batch),0,'new signups are out of scope');
    assert.equal(await dashboardNotice(en.id,en.userId),undefined);
    status=429;
    assert.equal(await jobTermsNotices(),0);
    assert.match(messages[1],/cancel at no cost/);
    assert.doesNotMatch(messages[1],/Salon/);
    assert.equal(await dashboardNotice(en.id,en.userId),date);
    await jobTermsNotices();
    assert.equal(messages.length,2);
    await sql`update notifications set created_at=now()-interval '2 hours' where tenant_id=${en.id}`;
    status=503;
    await jobTermsNotices();
    await sql`update notifications set created_at=now()-interval '2 hours' where tenant_id=${en.id}`;
    await jobTermsNotices();
    assert.equal(messages.length,3,'no replay after an ambiguous response');
    const attempt=(await noticeReport()).find(r=>r.id===en.id)?.retry;
    assert.ok(attempt);
    status=201;
    const retry={attempt,founder:'qa@example.invalid'};
    assert.equal(await jobTermsNotices(retry),1);
    assert.equal(await jobTermsNotices(retry),0);
    assert.equal(messages.length,4);
    assert.equal((await noticeReport()).find(r=>r.id===en.id)?.retry,null);
    await sql`update notifications set created_at=now()-interval '8 days' where tenant_id=${en.id} and status='accepted'`;
    const unresolved=(await noticeReport()).find(r=>r.id===en.id)?.retry;
    assert.ok(unresolved);
    missing=true;
    assert.equal(await jobTermsNotices({...retry,attempt:unresolved}),0);
    assert.equal((await noticeReport()).find(r=>r.id===en.id)?.mail,'unconfirmed');
    await jobTermsNotices();
    assert.equal(messages.length,5,'malformed provider receipt is not replayed');
    await sql`update users set email='new@example.invalid' where id=${pt.userId}`;
    assert.equal(await dashboardNotice(pt.id,pt.userId),undefined);
    assert.equal((await noticeReport()).find(r=>r.id===pt.id)?.posted,false);
    Object.assign(config,{noticeDate:'2099-06-01'});
    assert.equal(await jobTermsNotices(),0,'a changed date cannot start another mailing');
    Object.assign(config,{noticeDate:new Date(Date.now()+29*86400000).toISOString().slice(0,10)});
    assert.equal(await jobTermsNotices(),0);
    assert.equal(messages.length,5);
    assert.equal((await sql`select terms_version from tenants where id=${pt.id}`)[0].terms_version,proposalBase);

    // Repeat with the approved shape of the one-off pilot and mock provider only.
    await sql`delete from tenants where id in ${sql(ids)}`;
    const { termsBatch }=await import('../scripts/terms-batch.ts');
    Object.assign(config,{noticeDate:date,noticeDispatch:false});
    missing=false;
    messages.length=0;
    const first=await business('pt','trial');
    for(let i=0;i<4;i++){
      const other=await business('en','trial');
      await sql`update tenants set email_verified_at=null where id=${other.id}`;
      await sql`update users set email='second@example.invalid' where id=${other.userId}`;
    }
    const {digest}=await termsBatch(['preview']);
    assert.ok(digest);
    await assert.rejects(termsBatch(['pilot',digest]));
    Object.assign(config,{noticeDispatch:true});
    await assert.rejects(termsBatch(['pilot']));
    await assert.rejects(termsBatch(['pilot','stale']));
    await assert.rejects(termsBatch(['remaining',digest]));
    assert.equal(messages.length,0);
    assert.deepEqual(await termsBatch(['pilot',digest]),{accepted:1});
    await assert.rejects(termsBatch(['remaining',digest]),/delivery outstanding/);
    await sql`update notifications set created_at=now()-interval '10 minutes' where tenant_id=${first.id}`;
    Object.assign(config,{noticeDispatch:false});
    await jobTermsNotices(undefined,[]);
    assert.equal(messages.length,1);
    assert.equal((await termsBatch(['preview'])).ready,true);
    Object.assign(config,{noticeDispatch:true});
    assert.deepEqual(await termsBatch(['remaining',digest]),{accepted:4});
    assert.deepEqual(await termsBatch(['remaining',digest]),{accepted:0});
    assert.equal(messages.length,5);
    await business('pt','trial');
    await assert.rejects(termsBatch(['remaining',digest]),/Audience changed/);
  } finally {
    globalThis.fetch=original;
    if (ids.length) await sql`delete from tenants where id in ${sql(ids)}`;
  }
});
