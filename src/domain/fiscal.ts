// Article 53 domestic subscriptions only. No Connect charges, raw Stripe event
// payloads, recipient details or provider errors belong in the work queue.
import { emailFounders } from './notify.ts';
import { config } from '../config.ts';
import { sql, type Tx } from '../db.ts';
import { stripeApi, type StripeEvent } from './payments/stripe.ts';
import { EXEMPT_NOTICE } from './plans.ts';
import { log } from '../lib/log.ts';
import { localDateStr } from '../lib/time.ts';
import { isUuid } from '../lib/validate.ts';

export function validNif(nif: string) {
  if (!/^[1-9]\d{8}$/.test(nif)) return false;
  const sum = [...nif.slice(0,8)].reduce((s,c,i) => s + Number(c) * (9-i),0);
  const digit = 11 - sum % 11;
  return (digit >= 10 ? 0 : digit) === Number(nif[8]);
}

// The real MARCAME series: receipts, credit notes and its /sequences ID. Even a
// draft there is out of bounds outside production, whatever the Stripe key.
const PRODUCTION_SEQUENCES = [6693998,6694003,6693996];

function configured() {
  const f = config.fiscal;
  return !!f.apiKey && [f.sequence,f.creditSequence,f.zeroTax].every(n => Number.isSafeInteger(n) && n > 0) &&
    f.sequence !== f.creditSequence &&
    (config.isProd || ![f.sequence,f.creditSequence].some(n => PRODUCTION_SEQUENCES.includes(n))) &&
    validNif(config.legal.nif) && !!config.legal.name.trim() && !!config.legal.address.trim() &&
    !!f.webhookSecret && f.webhookSecret !== config.stripe.webhookSecret;
}

export function fiscalReady() {
  return configured() && ['review','issue'].includes(config.fiscal.mode) && config.billingVatMode === 'pt_article_53'
    && /^(sk|rk)_live_/.test(config.stripe.secretKey);
}

// A paid invoice always leaves a row. Without a billing identity it goes to
// review (shown in /ops). Replaying the event once the identity exists queues
// it. Any other existing row is left alone.
export async function queueReceipt(id: string, attempt: string, tx: Tx = sql) {
  if (!/^in_[a-zA-Z0-9_]+$/.test(id)) throw Error('Invalid invoice reference');
  await tx`insert into fiscal_documents as d (source_id,kind,attempt,state,issue)
    select ${id},'invoice_receipt',p.attempt,
      case when p.attempt is null then 'review' else 'waiting' end,
      case when p.attempt is null then 'missing_profile' end
    from (select 1) one left join billing_profiles p on p.attempt=${isUuid(attempt) ? attempt : null}
    on conflict (source_id) do update set attempt=excluded.attempt,state='waiting',issue=null,next_run=now()
      where d.state='review' and d.issue='missing_profile' and excluded.attempt is not null`;
}

export async function fiscalEvent(event: StripeEvent & {livemode?: boolean}) {
  if (event.account || event.livemode !== config.isProd) return;
  const obj = event.data.object;
  if (event.type === 'invoice.paid' && Number(obj.amount_paid) > 0) {
    const parent = obj.parent as Invoice['parent'];
    const meta = parent?.subscription_details?.metadata ?? (obj.subscription_details as Details | undefined)?.metadata;
    if (meta?.vat_mode === 'pt_article_53') await queueReceipt(obj.id,meta.attempt);
  }
  if (['refund.created','refund.updated'].includes(event.type) && obj.status === 'succeeded' &&
      /^re_[a-zA-Z0-9_]+$/.test(obj.id) && typeof obj.payment_intent === 'string') {
    await sql`insert into fiscal_documents (source_id,kind,payment_intent)
      values (${obj.id},'credit_note',${obj.payment_intent}) on conflict (source_id) do nothing`;
  }
}

interface Details { subscription: string; metadata: {attempt:string;tenant_id:string;vat_mode:string} }
interface Invoice {
  id:string; customer:string; status:string; amount_paid:number; total:number; currency:string;
  parent?: {subscription_details?:Details}; subscription_details?:Details; subscription?:string;
  customer_address?: {country:string;line1:string;line2?:string;postal_code:string;city:string};
  customer_email:string; status_transitions:{paid_at:number;finalized_at:number};
  payments?:{has_more:boolean;data:{status:string;payment:{payment_intent?:string}}[]};
  payment_intent?:string; total_taxes?:{amount:number}[]; tax?:number;
}
interface Work {
  source_id:string; kind:'invoice_receipt'|'credit_note'; attempt:string|null;
  document_id:string|null; state:string; issue:string|null; payment_intent:string|null; attempts:number;
}
interface FiscalAddress {
  detail?:string; postal_code?:string; city?:string; country?:string; address_country?:string;
}
interface Document {
  id:number; status:string; reference:string; date?:string; sequence_id:number;
  // account is the seller. V3 receipts carry the buyer's NIF in client only.
  account:{fiscal_id:string; organization_name?:string; address?:FiscalAddress};
  client?:{fiscal_id?:string|null; name?:string; address?:FiscalAddress; country?:string}|null;
  fiscal_id?:string|null; sequence_number?:string;
  items?:({tax?:{id?:number}|null}|null)[]|null; summary?:{total?:number|string|null;taxes?:number|string|null;currency?:{code?:string}|null};
  tax_exemption:string; atcud?:string; owner_invoice_id?:number;
}
class Review extends Error {}
// Refused credentials or account access: no document is at fault.
class AccessRefused extends Error {}
function requireMatch(ok:unknown, issue:string): asserts ok {
  if (!ok) throw new Review(issue);
}

// Number(null) and Number('') are 0, which would pass for "no tax".
const amount = (v:unknown) => typeof v==='number' || (typeof v==='string' && v.trim()) ? Number(v) : NaN;

const present = (v:unknown): v is string => typeof v==='string' && v.trim().length>0;
const canonical = (v:string) => v.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('pt-PT');
const same = (v:unknown, expected:string) => present(v) && canonical(v)===canonical(expected);
const domestic = (v:unknown) => same(v,'Portugal') || same(v,'PT');

// The seller's configured postal address is one line, in street, postcode,
// locality order. Ignore separator commas but never missing address fields.
function sellerAddressMatches(a?:FiscalAddress) {
  if (!a || !present(a.detail) || !present(a.postal_code) || !present(a.city) || !domestic(a.country)) return false;
  const line = (s:string) => canonical(s.replaceAll(',', ' '));
  return line([a.detail,a.postal_code,a.city].join(' '))===line(config.legal.address);
}

// V3 uses a query-string credential. Never propagate the URL or provider body.
async function ix<T=Document>(method:string, path:string, data?:unknown):Promise<Record<string,T>> {
  const url = new URL('https://api-v3.app.invoicexpress.com/api/v3/' + path);
  url.searchParams.set('api_key',config.fiscal.apiKey);
  const res = await fetch(url,{method,headers:{'content-type':'application/json',accept:'application/json'},
    body:data ? JSON.stringify(data) : undefined,redirect:'error',signal:AbortSignal.timeout(12000)});
  if (!res.ok) {
    if (res.status >= 500 || res.status === 429) throw Error('Temporary provider error');
    if (res.status === 401 || res.status === 403) throw new AccessRefused('HTTP ' + res.status);
    throw new Review('provider_' + res.status);
  }
  return res.status === 204 ? {} : await res.json() as Record<string,T>;
}

// The founder may not be signed into /ops. No buyer data or access links in mail.
async function alertFounder(source:string, draft:boolean) {
  const subject = draft ? 'Reveja o rascunho no InvoiceXpress' : 'Verifique a faturação da subscrição';
  const action = draft ? 'Confirme os dados e a data. Emita e envie o documento no InvoiceXpress e verifique a comunicação à AT.'
    : 'Compare o pagamento na Stripe com o InvoiceXpress antes de emitir ou reenviar qualquer documento.';
  if (!await emailFounders('fiscal_review',config.platformName+' · '+subject,action+'\nReferência: marcame-'+source))
    log.error('Founder fiscal alert failed');
}

async function processDocument(w:Work) {
  const credit = w.kind === 'credit_note';
  // check_delivery means the receipt is final and only its email is in doubt,
  // so it can still be credited. Other reviews may not have a final receipt.
  const [original] = credit ? await sql`select * from fiscal_documents
    where kind='invoice_receipt' and payment_intent=${w.payment_intent}
      and (state in ('issued','sending','sent') or (state='review' and issue='check_delivery'))` : [];
  if (credit && !original) {
    // A refund can arrive while a person is checking the original receipt.
    const [pending] = await sql`select 1 from fiscal_documents where kind='invoice_receipt'
      and payment_intent=${w.payment_intent} and state='review' and issue in ('manual_issue','manual_access')`;
    if (!pending) throw Error('Awaiting receipt');
    await sql`update fiscal_documents set next_run=now()+interval '15 minutes', issue='awaiting_receipt'
      where source_id=${w.source_id}`;
    return;
  }
  const attempt = credit ? original.attempt : w.attempt;
  const [profile] = await sql`select * from billing_profiles where attempt=${attempt}`;
  if (!profile?.subscription_id) throw Error('Awaiting subscription sync');
  const source = credit ? original.source_id : w.source_id;
  const inv = await stripeApi<Invoice>('GET','/v1/invoices/'+encodeURIComponent(source),{expand:['payments']});
  const details = inv.parent?.subscription_details ?? inv.subscription_details;
  requireMatch(inv.id === source && inv.customer === profile.customer_id &&
    (details?.subscription ?? inv.subscription) === profile.subscription_id &&
    details && details.metadata?.attempt === attempt && details.metadata.tenant_id === profile.tenant_id &&
    details.metadata.vat_mode === 'pt_article_53','wrong_subscription');
  requireMatch(inv.status === 'paid' && inv.amount_paid === profile.price_cents && inv.total === inv.amount_paid &&
    inv.currency === 'eur' && !inv.tax && !inv.total_taxes?.some(t => t.amount !== 0),'invoice_total');
  const payments = inv.payments?.data.filter(p => p.status==='paid');
  const intent = payments?.[0]?.payment.payment_intent ?? inv.payment_intent;
  requireMatch(!inv.payments?.has_more && (!payments || payments.length===1) && intent && /^pi_\w+$/.test(intent),'payment_match');
  const address = inv.customer_address;
  requireMatch(address?.country==='PT' && address.line1 && address.postal_code && address.city &&
    /^[^\s,;@]+@[^\s,;@]+$/.test(inv.customer_email),'billing_details');
  const day = (seconds:number) => localDateStr(new Date(seconds*1000),'Europe/Lisbon');
  let date = day(inv.status_transitions.paid_at);
  let cents = inv.amount_paid;
  if (credit) {
    const refund = await stripeApi<{id:string;status:string;payment_intent:string;amount:number;currency:string;created:number}>(
      'GET','/v1/refunds/'+encodeURIComponent(w.source_id));
    requireMatch(refund.id===w.source_id && refund.status==='succeeded' && refund.payment_intent===intent &&
      intent===w.payment_intent && refund.currency==='eur' && refund.amount>0 && refund.amount<=cents,'refund_match');
    cents = refund.amount;
    date = day(refund.created);
  } else {
    // A late settlement can require a separate invoice and receipt.
    requireMatch(date === day(inv.status_transitions.finalized_at),'delayed_payment');
  }
  const f = config.fiscal;
  const sequence = credit ? f.creditSequence : f.sequence;
  const collection = w.kind+'s';
  const uid = 'marcame-'+w.source_id;
  const draft = {date, due_date:date, reference:uid, sequence_id:sequence, tax_exemption:'M10',
    observations:EXEMPT_NOTICE, prices_include_tax:false,
    ...(credit ? {owner_invoice_id:Number(original.document_id)} : {}),
    client:{name:profile.fiscal_name,fiscal_id:profile.nif,email:inv.customer_email,
      country:'Portugal',address:[address.line1,address.line2].filter(Boolean).join(', '),
      postal_code:address.postal_code,city:address.city},
    items:[{name:'Marca-me',description:credit?'Reembolso de subscrição':'Subscrição mensal',
      quantity:'1',unit_price:cents/100,tax:{id:f.zeroTax}}]};
  const read = async (id:number) => (await ix('GET',collection+'/'+id))[w.kind];
  const validate = (doc:Document,id?:number) => {
    // The buyer's NIF may be at the root, in client or in both: at least one
    // must be there, and each one present must match.
    const buyer = [doc?.fiscal_id,doc?.client?.fiscal_id].filter(v => v !== undefined && v !== null);
    const client = doc?.client;
    requireMatch(doc && Number.isSafeInteger(doc.id) && doc.id>0 && (!id || id===doc.id) && doc.reference===uid &&
      Number(doc.sequence_id)===sequence && doc.account?.fiscal_id===config.legal.nif &&
      same(doc.account.organization_name,config.legal.name) && sellerAddressMatches(doc.account.address) &&
      same(client?.name,profile.fiscal_name) && domestic(client?.country) &&
      same(client?.address?.detail,draft.client.address) && same(client?.address?.city,address.city) &&
      same(client?.address?.postal_code,address.postal_code) && domestic(client?.address?.address_country) &&
      buyer.length>0 && buyer.every(v => v===profile.nif) &&
      (!credit || Number(doc.owner_invoice_id)===Number(original.document_id)),'document_identity');
    requireMatch(doc.date===date,'document_date');
    requireMatch(Array.isArray(doc.items) && doc.items.length===1 &&
      Number(doc.items[0]?.tax?.id)===f.zeroTax,'document_tax');
    requireMatch(doc.tax_exemption==='M10' && amount(doc.summary?.taxes)===0 &&
      Math.round(amount(doc.summary?.total)*100)===cents &&
      doc.summary?.currency?.code==='EUR','document_total');
  };
  // Check the account before disclosing the buyer's details. The account
  // endpoint uses flat fields, unlike the snapshot on a document.
  if (!w.document_id) {
    const {account} = await ix<{fiscal_id:string;organization_name:string;address:string;
      postal_code:string;city:string;address_country:string}>('GET','accounts');
    requireMatch(account?.fiscal_id===config.legal.nif && same(account.organization_name,config.legal.name) &&
      sellerAddressMatches({detail:account.address,postal_code:account.postal_code,
        city:account.city,country:account.address_country}), 'seller_account');
  }
  let doc = w.document_id ? await read(Number(w.document_id)) :
    (await ix('POST',collection,{proprietary_uid:uid,[w.kind]:draft}))[w.kind];
  validate(doc,Number(w.document_id));
  if (!w.document_id) {
    requireMatch(doc.status==='draft','unexpected_state');
    await sql`update fiscal_documents set document_id=${doc.id},attempt=${attempt},amount_cents=${cents},
      payment_intent=${intent},state=${f.mode==='review'?'review':'draft'},issue=${f.mode==='review'?'manual_issue':null} where source_id=${w.source_id}`;
  }
  // Only a human in InvoiceXpress issues and sends documents in review mode.
  // Read back the original so a later refund can reference it without a second send.
  if (f.mode==='review') {
    if (doc.status==='draft') {
      await sql`update fiscal_documents set issue='manual_issue',attempts=0,next_run=now()+interval '30 minutes'
        where source_id=${w.source_id} and state='review'`;
      if (!w.document_id) await alertFounder(w.source_id,true);
      return;
    }
    requireMatch(present(doc.atcud) && present(doc.sequence_number) &&
      (credit ? ['final','settled'].includes(doc.status) : doc.status==='settled'),'finalization');
    await sql`update fiscal_documents set state='review',issue='check_delivery' where source_id=${w.source_id}`;
    return;
  }
  if (f.mode!=='issue') return;
  const documentId = doc.id;
  if (doc.status==='draft') {
    requireMatch(w.state!=='issued','unexpected_state');
    // Never override a sequencing or date warning, even on a resumed draft.
    const check = await ix<unknown>('GET','invoices/'+documentId+'/check_finalize');
    requireMatch(check?.has_earlier_draft===false && check?.document_future_date===false,
      check?.has_earlier_draft===true ? 'earlier_draft' :
      check?.document_future_date===true ? 'future_date' : 'unknown_preflight');
    await sql`update fiscal_documents set state='issuing' where source_id=${w.source_id}`;
    await ix('PUT',collection+'/'+doc.id+'/change-state.json',{[w.kind]:{state:'finalized'}});
    doc = await read(doc.id);
    validate(doc,documentId);
  }
  requireMatch(present(doc.atcud) && present(doc.sequence_number) &&
    (credit ? ['final','settled'].includes(doc.status) : doc.status==='settled'),'finalization');
  await sql`update fiscal_documents set state='issued',issue=null where source_id=${w.source_id}`;
  // Delivery has no replay guarantee. An ambiguous timeout needs a human check.
  await sql`update fiscal_documents set state='sending',issue='check_delivery' where source_id=${w.source_id}`;
  await ix('POST',collection+'/'+doc.id+'/send',{send:{to:inv.customer_email}});
  await sql`update fiscal_documents set state='sent',issue=null where source_id=${w.source_id}`;
}

// Serialized by the worker's PostgreSQL advisory lock. Never let a provider
// outage prevent the booking jobs running on the same worker.
export async function jobFiscal() {
  if (!configured() || !['draft','review','issue'].includes(config.fiscal.mode)) return;
  if (config.isProd ? !fiscalReady() : !/^(sk|rk)_test_/.test(config.stripe.secretKey)) return;
  const rows = await sql<Work[]>`select * from fiscal_documents where next_run<=now()
    and (state='waiting' or
      (${config.fiscal.mode==='review'} and state='review' and issue in ('manual_issue','manual_access')) or
      (${config.fiscal.mode==='issue'} and state in ('draft','issuing','issued')))
    order by next_run,created_at limit 5`;
  for (const w of rows) {
    try { await processDocument(w); }
    catch (err) {
      if (err instanceof AccessRefused) {
        // Hold the whole queue without using up attempts. A refused send was
        // definitely not delivered, so it can safely be retried.
        await sql`update fiscal_documents set
          state=case when state='sending' then 'issued' else state end,
          issue=case when issue in ('manual_issue','manual_access') and source_id=${w.source_id} then 'manual_access' when source_id=${w.source_id} then 'provider_access' else issue end,
          next_run=now()+interval '15 minutes'
          where source_id=${w.source_id} or ((state in ('waiting','issuing','issued','draft') or issue in ('manual_issue','manual_access'))
            and next_run<now()+interval '15 minutes')`;
        if (config.fiscal.mode==='review' && !['manual_access','provider_access'].includes(w.issue??''))
          await alertFounder(w.source_id,false);
        // The message is only ever "HTTP 401" or "HTTP 403": no URL, key or body.
        log.error('InvoiceXpress refused access: fiscal queue held for 15 minutes', { status: err.message });
        return;
      }
      const review = err instanceof Review || (w.state!=='review' && w.attempts>=7);
      const issue = err instanceof Review ? err.message : 'check_provider';
      const finalIssue = issue === 'finalization' ? 'number_or_status' : issue;
      await sql`update fiscal_documents set attempts=attempts+1,
        state=case when state='sending' or ${review} then 'review' else state end,
        issue=case when issue in ('manual_issue','manual_access') and not ${review} then 'manual_issue' when state='sending' then 'check_delivery'
          when state in ('issuing','issued') and ${review} then ${'check_final_' + finalIssue}
          else ${issue} end,
        next_run=now()+make_interval(mins=>least(60,1<<least(attempts,6))) where source_id=${w.source_id}`;
      if (review && config.fiscal.mode==='review') await alertFounder(w.source_id,false);
    }
  }
}
