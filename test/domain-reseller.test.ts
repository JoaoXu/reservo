import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectDomains, sandboxLogin} from '../scripts/check-openprovider.ts';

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
  for(const name of ['bad.pt','-label','xn--abc','a/b','a'.repeat(64)]){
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
  assert.equal(result[0].reason,'check-premium-unconfirmed');
  assert.equal(result[1].reason,'price-unconfirmed');
  assert.deepEqual(result[0].registration,{amount:10,currency:'EUR',issue:'premium-unconfirmed'});
  assert.deepEqual(result[0].renewal,{issue:'http-429'});
  assert.deepEqual(result[1].renewal,{issue:'provider-123'});
  assert.ok(result.every(row=>row.status==='review'));
  assert.doesNotMatch(JSON.stringify(result),/private|fixture/);
});
