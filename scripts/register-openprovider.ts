// One synthetic .com order per local sandbox operator. No production or payment endpoints.
import { mkdir, readFile, open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isMain } from '../src/lib/main.ts';
import { inspectDomains } from '../src/domain/openprovider.ts';
import { sandboxLogin } from './check-openprovider.ts';

const base = 'https://api.sandbox.openprovider.nl/v1/';
const handlePattern = /^[A-Za-z0-9-]{3,48}$/;
type RecordData = { id?: number; domain?: {name?:string;extension?:string}; owner_handle?:string;
  status?:string; autorenew?:string; is_deleted?:boolean; is_premium?:boolean };
class Failure extends Error {}

// Exclusive create before each outbound write. A timeout or crash never authorizes
// another POST. Incomplete files and missing replies require manual reconciliation.
async function claim(path:string, value:string) {
  const file = await open(path,'wx',0o600).catch(err=>{
    if (err.code==='EEXIST') return null;
    throw err;
  });
  if (!file) return false;
  try { await file.writeFile(value); await file.sync(); }
  finally { await file.close(); }
  return true;
}

export async function rehearse(token:string, dir:string, send=fetch) {
  if (!token || /\s/.test(token)) throw new Failure('invalid-token');
  const request = async <T>(path:string, body?:object):Promise<T> => {
    const res = await send(base+path,{
      method:body?'POST':'GET', redirect:'error', signal:AbortSignal.timeout(15000),
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:body ? JSON.stringify(body) : undefined,
    });
    if(!res.ok) throw new Failure('http-'+res.status);
    const payload=await res.json();
    if(payload?.code!==0 || payload.data==null)
      throw new Failure(Number.isSafeInteger(payload?.code)?'provider-'+payload.code:'bad-response');
    return payload.data;
  };
  const errorCode=(err:unknown)=>err instanceof Failure ? err.message : 'unconfirmed';
  await mkdir(dir,{recursive:true,mode:0o700});
  const labelFile=join(dir,'name');
  await claim(labelFile,'marcame-qa-'+randomUUID().replaceAll('-',''));
  const name=await readFile(labelFile,'utf8');
  if(!/^marcame-qa-[a-f0-9]{32}$/.test(name)) throw new Failure('incomplete-local-order');
  const domain=name+'.com';
  const fields=async(extension:string,customer:boolean)=>{
    const query=new URLSearchParams({'domain.name':name,'domain.extension':extension});
    if(!customer) query.set('operation','create');
    const data=await request<{name:string;required:boolean}[]>('domains/additional-data'+(customer?'/customers':'')+'?'+query);
    if(!Array.isArray(data) || data.some(f=>!f || typeof f.name!=='string' || typeof f.required!=='boolean' || !/^[a-zA-Z0-9_.-]{1,80}$/.test(f.name)))
      throw new Failure('unknown-fields');
    return data.filter(f=>f.required).map(f=>f.name);
  };
  const requirements=async(extension:string)=>{
    try { return {holder:await fields(extension,true),registration:await fields(extension,false)}; }
    catch(err){ return {error:errorCode(err)}; }
  };
  const pt=await requirements('pt');
  const report={domain,pt};
  const handleFile=join(dir,'holder');
  const readHolder=async()=>{
    const handle=await readFile(handleFile,'utf8');
    if(!handlePattern.test(handle)) throw new Failure('invalid-holder');
    return handle;
  };
  const reconcile=async(handle:string,expectedId?:number)=>{
    const list=await request<{results:RecordData[];total:number}>('domains?full_name='+domain);
    if(list.total!==1 || list.results?.length!==1) return 'unresolved';
    const id=list.results[0].id;
    if(!id || !Number.isSafeInteger(id) || id<1 || (expectedId!==undefined && id!==expectedId)) return 'review';
    const record=await request<RecordData>('domains/'+id);
    if(record.id!==id || record.domain?.name!==name || record.domain.extension!=='com' ||
       record.owner_handle!==handle || record.is_deleted!==false || record.is_premium!==false ||
       record.autorenew!=='off') return 'review';
    return record.status==='ACT' ? 'active' : record.status==='REQ' ? 'pending' : 'review';
  };
  const submit=join(dir,'submitted');
  const receiptFile=join(dir,'receipt-id');
  let stage='resume';
  try {
    const prior=await readFile(submit,'utf8').catch(err=>{
      if(err.code==='ENOENT') return null;
      throw err;
    });
    if(prior!==null){
      if(prior!==domain) return {...report,status:'review'};
      const savedId=await readFile(receiptFile,'utf8').catch(err=>{
        if(err.code==='ENOENT') return null;
        throw err;
      });
      if(savedId!==null && !/^[1-9][0-9]*$/.test(savedId)) return {...report,status:'review'};
      return {...report,status:await reconcile(await readHolder(),savedId===null ? undefined : Number(savedId)),replay:true};
    }
    const com=await requirements('com');
    if(!com.holder || !com.registration || com.holder.length || com.registration.length)
      return {...report,com,status:'requirements-review'};
    const quote=async()=>{
      const rows=await inspectDomains(name,token,send);
      const row=rows.find(r=>r.domain===domain);
      if(row?.status!=='sandbox-free' || !row.registration || !row.renewal ||
        !('amount' in row.registration) || !('amount' in row.renewal) ||
        row.registration.currency!=='EUR' || row.renewal.currency!=='EUR') return null;
      return [row.registration.amount,row.renewal.amount].join('/');
    };
    stage='initial-price';
    const initial=await quote();
    if(!initial) return {...report,status:'quote-review'};
    stage='contact';
    if(await claim(join(dir,'contact-requested'),domain)){
      const contact=await request<{handle:string}>('customers',{
        name:{first_name:'Demo',last_name:'Studio',initials:'D'},
        address:{street:'Example Street',number:'1',city:'London',country:'GB',zipcode:'SW1A 1AA'},
        phone:{country_code:'+44',area_code:'20',subscriber_number:'79460000'},
        email:name+'@example.com',
      });
      if(typeof contact.handle!=='string' || !handlePattern.test(contact.handle)) throw new Failure('invalid-holder');
      if(!await claim(handleFile,contact.handle)) throw new Failure('holder-conflict');
    }
    const handle=await readHolder();
    stage='price-recheck';
    if(await quote()!==initial) return {...report,status:'quote-changed'};
    if(!await claim(submit,domain)) return {...report,status:'already-submitted'};
    stage='registration';
    const receipt=await request<{id:number}>('domains',{
      domain:{name,extension:'com'},period:1,unit:'y',autorenew:'off',ns_group:'dns-openprovider',
      owner_handle:handle,admin_handle:handle,tech_handle:handle,billing_handle:handle,
      accept_eap_fee:0,accept_premium_fee:0,
    });
    if(!Number.isSafeInteger(receipt.id) || receipt.id<1) return {...report,status:'unresolved'};
    if(!await claim(receiptFile,String(receipt.id))) throw new Failure('receipt-conflict');
    stage='confirmation';
    return {...report,status:await reconcile(handle,receipt.id)};
  } catch(err) { return {...report,status:'review',stage,reason:errorCode(err)}; }
}

if(isMain(import.meta.url)){
  try {
    if(process.stdin.isTTY || process.argv.length!==2) throw new Failure('use-launcher');
    process.stdin.setEncoding('utf8');
    let input='';
    for await(const part of process.stdin) input+=part;
    const token=await sandboxLogin(input);
    input='';
    const result=await rehearse(token,join(homedir(),'.marcame','openprovider-sandbox'));
    console.log(JSON.stringify(result));
    if(result.status!=='active') process.exitCode=2;
  } catch(err) {
    console.error(err instanceof Failure ? err.message : 'Check sandbox login, connection and local rehearsal state.');
    process.exitCode=1;
  }
}
