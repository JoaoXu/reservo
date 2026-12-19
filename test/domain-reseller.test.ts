import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rehearse } from '../scripts/register-openprovider.ts';
import type { TestContext } from 'node:test';

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectDomains} from '../src/domain/openprovider.ts';
import {sandboxLogin} from '../scripts/check-openprovider.ts';

test('sandbox lookup pairs exact domains and separate reseller prices without exposing provider data',async()=>{
  const seen:string[]=[];
  const data=(value:object)=>Response.json({code:0,data:value});
  const result=await inspectDomains(' Estudio ','fixture',async(url,init)=>{
    const u=new URL(String(url));
    assert.equal(u.origin,'https://api.sandbox.openprovider.nl');
    assert.equal(init?.redirect,'error');
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer fixture');
    seen.push(u.pathname);
    if(u.pathname.endsWith('/check')){
      assert.equal(init?.method,'POST');
      assert.deepEqual(JSON.parse(String(init.body)).domains,[{name:'estudio',extension:'pt'},{name:'estudio',extension:'com'}]);
      return data({results:[{domain:'estudio.com',status:'active',whois:'private'},{domain:'estudio.pt',is_premium:false,status:'free'}]});
    }
    assert.equal(init?.method,'GET');
    assert.equal(u.searchParams.get('domain.extension'),'pt');
    return data({is_premium:false,price:{reseller:{currency:'EUR',price:u.searchParams.get('operation')==='create'?10:15}}});
  });
  assert.deepEqual(seen,['/v1/domains/check','/v1/domains/prices','/v1/domains/prices']);
  assert.deepEqual(result,[{domain:'estudio.pt',status:'sandbox-free',registration:{amount:10,currency:'EUR'},renewal:{amount:15,currency:'EUR'}},{domain:'estudio.com',status:'taken'}]);
});

test('missing, duplicate, reserved, premium and failed lookups never imply availability',async()=>{
  const free={domain:'estudio.pt',status:'free',is_premium:false};
  for(const rows of [[],[free,free],[{...free,status:'pending'}],[{...free,is_premium:true}],[{...free,claim_key:'reserved'}],[free]]){
    const results=await inspectDomains('estudio','fixture',async url=>String(url).endsWith('check')
      ? Response.json({code:0,data:{results:rows}}):new Response(null,{status:429}));
    assert.ok(results.every(x=>['unknown','review'].includes(x.status)));
  }
  await assert.rejects(inspectDomains('estudio','fixture',async()=>Response.json({code:1,data:{results:[free]}})));
  for(const name of ['bad.pt','Kelvin','-label','xn--abc','a/b','a'.repeat(64)]){
    await assert.rejects(inspectDomains(name,'fixture',async()=>{throw Error('network called')}),/Invalid label/);
  }
});

test('sandbox login keeps credentials in the JSON body and preserves password characters', async()=>{
  const input = 'test@example.invalid\n $&+é \\ \n';
  const token = await sandboxLogin(input, async(url,init)=>{
    assert.equal(url,'https://api.sandbox.openprovider.nl/v1/auth/login');
    assert.equal(init?.method,'POST');
    assert.equal(init?.redirect,'error');
    assert.ok(init?.signal);
    assert.deepEqual(JSON.parse(String(init.body)),{username:'test@example.invalid',password:' $&+é \\ '});
    return Response.json({code:0,data:{token:'fixture'}});
  });
  assert.equal(token,'fixture');
});

test('bad input, denied login and malformed replies cannot pass or leak diagnostics',async()=>{
  for(const input of ['','test\n\n','test\npass\nextra\n']){
    await assert.rejects(sandboxLogin(input,async()=>assert.fail()),/Invalid input/);
  }
  for(const response of [
    new Response('private',{status:403}), new Response('private'),
    Response.json({code:1,data:{token:'private'}}), Response.json({code:0,data:{token:'bad token'}}),
    Response.json({code:0,data:{}})
  ]) await assert.rejects(sandboxLogin('test\npass\n',async()=>response),{message:'Sandbox login failed'});
});

test('review reports only safe per-operation evidence and sends period only for create',async()=>{
  const seen:string[]=[];
  const data=(value:object)=>Response.json({code:0,data:value});
  const result=await inspectDomains('estudio','fixture',async url=>{
    const u=new URL(String(url));
    if(u.pathname.endsWith('/check')) return data({results:[
      {domain:'estudio.pt',status:'free'},
      {domain:'estudio.com',status:'free',is_premium:false},
    ]});
    seen.push(u.search);
    if(u.searchParams.get('operation')==='create') return data({price:{reseller:{price:10,currency:'EUR'}}});
    if(u.searchParams.get('domain.extension')==='pt') return new Response('private',{status:429});
    return Response.json({code:123,desc:'private'});
  });
  assert.equal(seen.length,4);
  for(const query of seen) assert.match(query,/operation=(create&period=1|renew)$/);
  assert.equal(result[0].reason,'price-unconfirmed');
  assert.equal(result[1].reason,'price-unconfirmed');
  assert.deepEqual(result[0].registration,{amount:10,currency:'EUR',issue:'premium-unconfirmed'});
  assert.deepEqual(result[0].renewal,{issue:'http-429'});
  assert.deepEqual(result[1].renewal,{issue:'provider-123'});
  assert.ok(result.every(row=>row.status==='review'));
  assert.doesNotMatch(JSON.stringify(result),/private|fixture/);
});

test('sandbox replay requires both standard prices when the check uses zero or omits the flag',async()=>{
  for(const flag of [{is_premium:0},{}]){
    const results=await inspectDomains('estudio','fixture',async url=>{
      const u=new URL(String(url));
      if(u.pathname.endsWith('/check')) return Response.json({code:0,data:{results:
        ['pt','com'].map(ext=>({domain:'estudio.'+ext,status:'free',...flag}))}});
      const rates=u.searchParams.get('domain.extension')==='pt' ? [11.98,40.98] : [11.56,16.39];
      const price=rates[u.searchParams.get('operation')==='create'?0:1];
      return Response.json({code:0,data:{is_premium:false,price:{reseller:{price,currency:'EUR'}}}});
    });
    const eur=(amount:number)=>({amount,currency:'EUR'});
    assert.deepEqual(results,[
      {domain:'estudio.pt',status:'sandbox-free',registration:eur(11.98),renewal:eur(40.98)},
      {domain:'estudio.com',status:'sandbox-free',registration:eur(11.56),renewal:eur(16.39)},
    ]);
  }
});

test('premium or contradictory evidence never clears an ordinary sandbox lookup',async()=>{
  for(const check of [{is_premium:1},{is_premium:'0'},{is_premium:null},{is_premium:false,premium:{price:{renew:90}}}]){
    let calls=0;
    const [result]=await inspectDomains('estudio','fixture',async()=>{
      calls++;
      return Response.json({code:0,data:{results:[{domain:'estudio.pt',status:'free',...check}]}});
    });
    assert.equal(result.status,'review');
    assert.equal(calls,1);
  }
  for(const override of [{is_premium:true},{is_premium:undefined},{is_premium:0},{price:{reseller:{price:10,currency:'USD'}}}]){
    const [result]=await inspectDomains('estudio','fixture',async url=>{
      const u=new URL(String(url));
      if(u.pathname.endsWith('/check')) return Response.json({code:0,data:{results:[{domain:'estudio.pt',status:'free'}]}});
      return Response.json({code:0,data:{is_premium:false,price:{reseller:{price:10,currency:'EUR'}},
        ...(u.searchParams.get('operation')==='renew'?override:{})}});
    });
    assert.equal(result.status,'review');
  }
});

async function simulator(t:TestContext) {
  const dir=await mkdtemp(join(tmpdir(),'marcame-domain-'));
  t.after(()=>rm(dir,{recursive:true}));
  const state={contacts:0,orders:0,checks:0,priceChange:false,timeout:false,contactTimeout:false,
    requireField:false,listed:true,receipt:42,holder:'EX123456-GB',status:'ACT',renew:'off',premium:false};
  const calls:{url:URL;body:Record<string,unknown>;init:RequestInit}[]=[];
  let name='';
  const send:typeof fetch=async (url,init={})=>{
    const u=new URL(String(url));
    const body=JSON.parse(String(init.body??'{}'));
    calls.push({url:u,body,init});
    const ok=(data:unknown)=>Response.json({code:0,data});
    switch(u.pathname) {
      case '/v1/domains/additional-data/customers':
        return ok(u.searchParams.get('domain.extension')==='pt'||state.requireField ? [{name:'tax_id',required:true}]:[]);
      case '/v1/domains/additional-data': return ok([]);
      case '/v1/domains/check':
        name=body.domains[0].name;
        state.checks++;
        return ok({results:[{domain:name+'.com',status:'free',is_premium:false}]});
      case '/v1/domains/prices':
        return ok({is_premium:false,price:{reseller:{currency:'EUR',price:state.priceChange && state.checks>1?14:12}}});
      case '/v1/customers':
        state.contacts++;
        if(state.contactTimeout) throw Error('private');
        return ok({handle:'EX123456-GB'});
      case '/v1/domains':
        if(init.method==='POST'){
          state.orders++;
          if(state.timeout) throw Error('private');
          return ok({id:state.receipt,status:'ACT',auth_code:'private'});
        }
        return ok(state.listed ? {total:1,results:[{id:42}]}:{total:0,results:[]});
      case '/v1/domains/42':
        return ok({id:42,domain:{name,extension:'com'},owner_handle:state.holder,status:state.status,
          is_deleted:false,is_premium:state.premium,autorenew:state.renew,auth_code:'private'});
      default: throw Error('Unexpected request');
    }
  };
  return {state,dir,calls,run:()=>rehearse('secret-fixture',dir,send)};
}

test('sandbox order verifies the actual record, resumes pending orders and never persists credentials',async t=>{
  const {state,dir,calls,run}=await simulator(t);
  state.status='REQ';
  const first=await run();
  assert.equal(first.status,'pending');
  assert.deepEqual(first.pt,{holder:['tax_id'],registration:[]});
  state.status='ACT';
  assert.equal((await run()).status,'active');
  assert.equal(state.orders,1);
  assert.equal(state.contacts,1);
  for(const {url,init} of calls){
    assert.equal(url.origin,'https://api.sandbox.openprovider.nl');
    assert.equal(init.redirect,'error');
    assert.ok(init.signal);
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer secret-fixture');
  }
  const order=calls.find(c=>c.url.pathname==='/v1/domains' && c.init.method==='POST')!.body;
  assert.equal(order.autorenew,'off');
  assert.equal(order.accept_premium_fee,0);
  assert.equal(order.accept_eap_fee,0);
  assert.deepEqual(order.domain,{name:first.domain.split('.')[0],extension:'com'});
  for(const file of await readdir(dir)) assert.doesNotMatch(await readFile(join(dir,file),'utf8'),/private|secret-fixture|@/);
});

test('missing replies never authorize a second sandbox write',async t=>{
  const {state,run}=await simulator(t);
  state.timeout=true;
  const result=await run();
  assert.equal(result.status,'review');
  assert.doesNotMatch(JSON.stringify(result),/private/);
  state.listed=false;
  assert.equal((await run()).status,'unresolved');
  state.listed=true;
  assert.equal((await run()).status,'active');
  assert.equal(state.orders,1);
  const other=await simulator(t);
  other.state.contactTimeout=true;
  await other.run();await other.run();
  assert.equal(other.state.contacts,1);
  assert.equal(other.state.orders,0);
});

test('parallel sandbox submissions, changed costs and unhandled requirements fail safely',async t=>{
  const {state,run}=await simulator(t);
  await Promise.allSettled(Array.from({length:6},run));
  assert.equal((await run()).status,'active');
  assert.equal(state.contacts,1);
  assert.equal(state.orders,1);
  const changed=await simulator(t);
  changed.state.priceChange=true;
  assert.equal((await changed.run()).status,'quote-changed');
  assert.equal(changed.state.orders,0);
  const blocked=await simulator(t);
  blocked.state.requireField=true;
  assert.equal((await blocked.run()).status,'requirements-review');
  assert.equal(blocked.state.contacts,0);
});

test('sandbox success cannot override mismatched identity, premium, renewal or unexpected status',async t=>{
  for(const mismatch of [{receipt:43},{holder:'OTHER'},{premium:true},{renew:'on'},{status:'DEL'}]){
    const {state,run}=await simulator(t);
    Object.assign(state,mismatch);
    assert.equal((await run()).status,'review');
    assert.equal((await run()).status,'review');
    assert.equal(state.orders,1);
  }
});
