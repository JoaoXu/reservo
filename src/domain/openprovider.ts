// Read-only Openprovider sandbox. Never use these results for orders.
const base = 'https://api.sandbox.openprovider.nl/v1/domains/';
class SandboxFailure extends Error {}
const extensions = ['pt','com'] as const;
type Price = { price?: { reseller?: { price?: number; currency?: string } }; is_premium?: boolean };
type Result = { is_premium?: boolean | 0 | 1; premium?: {price?: Record<string,number>}; domain?: string; status?: string; claim_key?: string };

export function domainLabel(input:string) {
  if (/[^a-zA-Z0-9-]/.test(input.trim())) throw Error('Invalid label');
  const name = input.trim().toLowerCase();
  // Deliberately limited to ordinary ASCII labels for this feasibility check.
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name) || name.startsWith('xn--')) throw Error('Invalid label');
  return name;
}

export async function inspectDomains(input: string, token: string, send = fetch) {
  const name=domainLabel(input);
  if (!token || /\s/.test(token)) throw Error('Missing or invalid sandbox token');
  async function request<T>(path:string, body?:object):Promise<T> {
    const response = await send(base+path,{
      method:body?'POST':'GET', redirect:'error', signal:AbortSignal.timeout(8000),
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:body ? JSON.stringify(body) : undefined,
    });
    if(!response.ok) throw new SandboxFailure('http-'+response.status);
    const payload = await response.json() as {code:number;data:T};
    if(payload.code!==0 || !payload.data) throw new SandboxFailure(Number.isSafeInteger(payload.code) ? 'provider-'+payload.code : 'invalid-response');
    return payload.data;
  }
  const {results}=await request<{results:Result[]}>('check',{
    domains:extensions.map(extension=>({name,extension})),with_price:true,
  });
  return Promise.all(extensions.map(async extension=>{
    const domain=name+'.'+extension;
    const matches=results.filter(item=>item.domain===domain);
    const item=matches[0];
    if(matches.length!==1) return {domain,status:'unknown'};
    if(item.status==='active') return {domain,status:'taken'};
    if(item.status!=='free') return {domain,status:'unknown'};
    if(item.claim_key) return {domain,status:'review',reason:'claim-required'};
    // The check guide uses 0/1, the REST schema uses booleans. Price calls must
    // independently and explicitly confirm standard rates for both operations.
    if(item.is_premium===true || item.is_premium===1) return {domain,status:'review',reason:'premium'};
    if(item.is_premium!==undefined && item.is_premium!==false && item.is_premium!==0)
      return {domain,status:'review',reason:'invalid-premium-flag'};
    if(item.premium!=null){
      const amounts=item.premium.price;
      if(!amounts || typeof amounts!=='object' || Array.isArray(amounts) ||
        Object.values(amounts).some(amount=>amount!==0)) return {domain,status:'review',reason:'premium-details'};
    }
    const price=async(operation:'create'|'renew')=>{
      const query=new URLSearchParams({'domain.name':name,'domain.extension':extension,operation});
      if(operation==='create') query.set('period','1');
      try {
        const data=await request<Price>('prices?'+query);
        if(data.is_premium===true) return {issue:'premium'};
        const value=data.price?.reseller;
        if(!value || typeof value.currency!=='string' || !/^[A-Z]{3}$/.test(value.currency) ||
          typeof value.price!=='number' || !Number.isFinite(value.price) || value.price<=0) return {issue:'invalid-reseller-price'};
        const cost={amount:value.price,currency:value.currency};
        return data.is_premium===false ? cost : {...cost,issue:'premium-unconfirmed'};
      } catch(error) {
        return {issue:error instanceof SandboxFailure ? error.message : 'request-failed'};
      }
    };
    const [registration,renewal]=await Promise.all([price('create'),price('renew')]);
    const reason='issue' in registration || 'issue' in renewal ? 'price-unconfirmed'
      : registration.currency!==renewal.currency ? 'currency-mismatch' : null;
    if(reason) return {domain,status:'review',reason,registration,renewal};
    return {domain,status:'sandbox-free',registration,renewal};
  }));
}
