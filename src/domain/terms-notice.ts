import { config } from '../config.ts';
import { sql, type Tx } from '../db.ts';
import { sha256 } from '../lib/crypto.ts';
import { TERMS_VERSION, platformBaseUrl } from './legal.ts';

export const proposalPath = '/termos/proposta-2026-12-17';
export const proposalBase = 'termos-2026-12-13';

// Neither switch accepts terms or schedules a version change. Keep published
// notices available for review if dispatch is paused or the deadline passes.
export function noticeDate(): string | null {
  const d = config.noticeDate;
  if (TERMS_VERSION !== proposalBase || !config.contactEmail || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const parsed = new Date(d);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10) === d && d > '2026-12-17' ? d : null;
}

export function noticeCopy(date: string, en: boolean) {
  const when = new Intl.DateTimeFormat(en ? 'en-GB' : 'pt-PT', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date));
  const base = platformBaseUrl();
  return {
    subject: en ? `Proposed change to the terms on ${when}` : `Alteração prevista aos termos em ${when}`,
    summary: en
      ? 'Section 2.2 explains how to verify your email by code, Google or a welcome link for assisted setup. We allow at least 96 hours after a reminder before suspension. Your price stays the same. Already verified? No action is needed.'
      : 'A secção 2.2 explica como confirmar o email por código, pela Google ou pela ligação de boas-vindas no registo assistido. Após o aviso, tem pelo menos 96 horas antes de uma eventual suspensão. O preço mantém-se. Se já confirmou o email, não precisa de fazer nada.',
    cancel: en ? `If you disagree, you can cancel at no cost before ${when} by emailing` : `Se não concordar, pode cancelar sem custos antes de ${when} por email para`,
    current: base + '/termos' + (en ? '?lang=en' : ''),
    proposed: base + proposalPath + (en ? '?lang=en' : ''),
    contact: config.contactEmail,
  };
}

type Recipient = { id:string; name:string; status:string; user_id:string|null; email:string|null; locale:string|null; verified:boolean; owners:number; terms_version:string|null };
function key(t: Recipient, date: string) {
  // A change of owner or address invalidates earlier coverage. Keep the raw address out of the ledger.
  return 'terms_notice:20261217:' + date + ':' + sha256(t.user_id + ':' + t.email?.toLowerCase());
}
function eligible(t: Recipient) {
  return t.owners === 1 && !!t.email && t.status !== 'suspended' && !!t.terms_version && /^termos-\d{4}-\d{2}-\d{2}$/.test(t.terms_version) && t.terms_version <= proposalBase;
}
const recipients = () => sql`select t.id,t.name,t.status,t.terms_version,t.email_verified_at is not null as verified,
    u.id as user_id,u.email,u.locale,u.owners
  from tenants t left join lateral (select id,email,locale,count(*) over()::int as owners from users
    where tenant_id=t.id and role='owner' order by id limit 1) u on true
  where t.status<>'demo'`;

// Earliest possible Lisbon midnight, including summer time. Leave a safety margin for dispatch.
export function upcoming(date:string) {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Lisbon'}).format(new Date()) < date;
}

function enoughTime(date: string) {
  return Date.parse(date) - Date.now() >= (30*24 + 2)*3600000;
}

function canRetry(attempt: {status:string; created_at:Date}) {
  const age = Date.now()-attempt.created_at.getTime();
  if (attempt.status==='accepted') return age>7*86400000;
  return ['unconfirmed','skipped','failed'].includes(attempt.status) && age>3600000;
}

// Internal test reviews belong only to this proposal's founder report.
// Never use them for eligibility, delivery, acceptance or tenant access.
type Review = { snapshot: string | null; decision: string | null };
export function noticeReviewRows(db: Tx = sql) {
  return db<(Recipient & Review)[]>`
    select r.*, a.details->>'snapshot' as decision,
      case when r.terms_version='termos-rascunho-2026-11' and not r.verified
        and r.status in ('trial','suspended') and r.owners=1 and r.email is not null
        and t.stripe_account_id is null
        and not exists(select 1 from platform_subscriptions where tenant_id=r.id)
        and not exists(select 1 from payments where tenant_id=r.id)
        and not exists(select 1 from bookings where tenant_id=r.id and starts_at>now())
      then encode(sha256(convert_to(jsonb_build_array(r.id,r.user_id,lower(r.email),r.status,
        r.terms_version,t.updated_at at time zone 'UTC',
        (select count(*) from bookings where tenant_id=r.id))::text,'UTF8')),'hex') end as snapshot
    from (${recipients()}) r join tenants t on t.id=r.id
    left join lateral (select details from audit_log where tenant_id=r.id
      and action='ops.terms_test_20261217' order by id desc limit 1) a on true
    order by r.name`;
}

export async function noticeReport() {
  const date = noticeDate();
  const businesses = await noticeReviewRows();
  const events = date ? await sql<{id:string;tenant_id:string;template:string;channel:string;status:string;created_at:Date}[]>`select id,tenant_id,template,channel,status,created_at from notifications
    where template like ${'terms_notice:20261217:'+date+':%'} order by created_at desc` : [];
  return businesses.map(t => {
    const history = date ? events.filter(e => e.tenant_id===t.id && e.template===key(t,date)) : [];
    const mail = history.find(e => e.channel==='email');
    const internalTest = !eligible(t) && !!t.snapshot && t.snapshot===t.decision && !history.length;
    return { id:t.id, name:t.name, internalTest, eligible:eligible(t), posted:history.some(e=>e.channel==='dashboard'),
      retry:date && config.noticeDispatch && eligible(t) && enoughTime(date) && mail &&
        canRetry(mail) ? String(mail.id) : null,
      mail:mail?.status as string|undefined, late:!!date && !enoughTime(date) && mail?.status!=='delivered' };
  });
}

export async function dashboardNotice(id: string, userId: string) {
  const date = noticeDate();
  if (!date || !upcoming(date)) return;
  const [t] = await sql<Recipient[]>`${recipients()} and t.id=${id}`;
  if (!t || !eligible(t) || t.user_id!==userId) return;
  const [posted] = await sql`select 1 from notifications where tenant_id=${id} and template=${key(t,date)} and channel='dashboard'`;
  return posted ? date : undefined;
}

// A one-off pilot must never expand to a new business or a changed recipient.
// Bind the reviewed batch to the actual notice and recheck under the tenant lock.
export function noticeScope(t: Recipient, date: string) {
  return sha256(JSON.stringify([t.id,key(t,date),t.terms_version,t.verified,
    t.verified ? t.name : config.platformName,noticeCopy(date,t.locale==='en')]));
}

type Retry = {attempt:string;founder:string};
export async function jobTermsNotices(retry?:Retry, scope?:readonly string[]) {
  const date = noticeDate();
  if (!date || config.notify.emailProvider!=='brevo' || !config.notify.brevoApiKey) return 0;
  // Do not announce a different deadline to the same audience implicitly.
  const [other] = await sql`select 1 from notifications where template like 'terms_notice:20261217:%'
    and template not like ${'terms_notice:20261217:'+date+':%'} limit 1`;
  if (other) return 0;
  if (!retry) await reconcileDelivery(date);
  if (!config.noticeDispatch || !enoughTime(date)) return 0;
  let sent = 0;
  const { deliverTermsNotice } = await import('./notify.ts');
  const targets = retry
    ? await sql`select tenant_id as id from notifications where id::text=${retry.attempt} and channel='email'`
    : (await noticeReport()).filter(t=>t.eligible && (!t.mail || t.mail==='failed'));
  let attempts = 0;
  for (const {id} of targets) {
    if (attempts>=5 || !enoughTime(date)) break;
    const claim = await sql.begin(async tx => {
      const [t] = await tx<Recipient[]>`${recipients()} and t.id=${id} for update of t skip locked`;
      if (!t || !eligible(t)) return;
      if (scope && !scope.includes(noticeScope(t,date))) return;
      const template = key(t,date);
      const past = await tx<{id:string;status:string;error:string|null;created_at:Date;cooled:boolean}[]>`select id,status,error,created_at,created_at<now()-interval '1 hour' as cooled from notifications
        where tenant_id=${id} and template=${template} and channel='email' order by created_at desc limit 3`;
      if (retry) {
        if (past[0]?.id!==retry.attempt || !canRetry(past[0])) return;
        await tx`insert into audit_log(tenant_id,action,details) values
          (${id},'ops.retry_terms',${tx.json(retry)})`;
      } else if (past.length>=3 || past.some(r=>r.status!=='failed'||r.error!=='HTTP 429'||!r.cooled)) return;
      if (!past.length) await tx`insert into notifications(tenant_id,template,channel,recipient,status)
        values (${id},${template},'dashboard','owner','posted')`;
      const [row] = await tx`insert into notifications(tenant_id,template,channel,recipient,status)
        values (${id},${template},'email','owner','unconfirmed') returning id`;
      return { t, template, attempt:row.id };
    });
    if (!claim) continue;
    attempts++;
    const {t,template,attempt} = claim;
    const en = t.locale==='en';
    const c = noticeCopy(date,en);
    const text = [t.verified ? t.name : config.platformName,c.summary,(en?'Current terms':'Termos em vigor')+' — '+c.current,
      (en?'Proposed terms':'Proposta')+' — '+c.proposed,c.cancel+' '+c.contact+'.'].join('\n\n');
    if (await deliverTermsNotice(id,attempt,template,t.email!,c.subject,text)==='accepted') sent++;
  }
  return sent;
}

// A successful send is only an acknowledgement. Verify the provider reference,
// actual recipient and delivery event before counting the email as delivered.
async function reconcileDelivery(date:string) {
  const due = await sql`select n.id,n.tenant_id,n.template,n.created_at,a.details->>'messageId' as ref
    from notifications n join audit_log a on n.tenant_id=a.tenant_id and a.action='terms.submitted'
      and a.details->>'attempt'=n.id::text
    where n.template like ${'terms_notice:20261217:'+date+':%'} and n.status='accepted'
      and n.created_at between now()-interval '7 days' and now()-interval '5 minutes'
      and not exists(select 1 from audit_log l where l.tenant_id=n.tenant_id and l.action='terms.checked'
        and l.details->>'attempt'=n.id::text and l.created_at>now()-interval '6 hours')
    order by n.created_at limit 5`;
  for (const n of due) {
    const [t] = await sql<Recipient[]>`${recipients()} and t.id=${n.tenant_id}`;
    await sql`insert into audit_log(tenant_id,action,details) values
      (${n.tenant_id},'terms.checked',${sql.json({attempt:n.id})})`;
    if (!t || !eligible(t) || key(t,date)!==n.template) continue;
    try {
      const query = new URLSearchParams({messageId:n.ref,event:'delivered',days:'8'});
      const res = await fetch('https://api.brevo.com/v3/smtp/statistics/events?'+query,
        {headers:{'api-key':config.notify.brevoApiKey},signal:AbortSignal.timeout(5000),redirect:'error'});
      if (!res.ok) { await res.body?.cancel(); continue; }
      const data = await res.json() as {events?: {messageId:string;email:string;event:string;date:string}[]};
      const event = data.events?.find(e=>e.messageId===n.ref && e.event==='delivered' && e.email.toLowerCase()===t.email!.toLowerCase());
      if (!event || !Number.isFinite(Date.parse(event.date)) || Date.parse(event.date)>Date.now() || Date.parse(event.date)<n.created_at.getTime()-60000) continue;
      const timely = Date.parse(date)-Date.parse(event.date) >= (30*24+1)*3600000;
      await sql.begin(async tx=>{
        const changed = await tx`update notifications set status=${timely?'delivered':'late'}
          where id=${n.id} and status='accepted' returning id`;
        if (changed.length) await tx`insert into audit_log(tenant_id,action,details) values
          (${t.id},'terms.delivered',${sql.json({attempt:n.id,at:event.date,timely})})`;
      });
    } catch { /* Missing evidence leaves the notice outstanding. */ }
  }
}
