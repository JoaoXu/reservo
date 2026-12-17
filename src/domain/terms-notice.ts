import { config } from '../config.ts';
import { sql } from '../db.ts';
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
  return t.owners === 1 && !!t.email && t.verified && t.status !== 'suspended' && !!t.terms_version && t.terms_version <= proposalBase;
}
const recipients = () => sql`select t.id,t.name,t.status,t.terms_version,t.email_verified_at is not null as verified,
    u.id as user_id,u.email,u.locale,u.owners
  from tenants t left join lateral (select id,email,locale,count(*) over()::int as owners from users
    where tenant_id=t.id and role='owner' order by id limit 1) u on true
  where t.status<>'demo'`;

// Earliest possible Lisbon midnight, including summer time. Leave a safety margin for dispatch.
function enoughTime(date: string) {
  return Date.parse(date) - Date.now() >= (30*24 + 2)*3600000;
}

export async function noticeReport() {
  const date = noticeDate();
  const businesses = await sql<Recipient[]>`${recipients()} order by t.name`;
  const events = date ? await sql`select tenant_id,template,channel,status,created_at from notifications
    where template like ${'terms_notice:20261217:'+date+':%'} order by created_at desc` : [];
  return businesses.map(t => {
    const history = date ? events.filter(e => e.tenant_id===t.id && e.template===key(t,date)) : [];
    const mail = history.find(e => e.channel==='email');
    return { id:t.id, name:t.name, eligible:eligible(t), posted:history.some(e=>e.channel==='dashboard'),
      mail:mail?.status as string|undefined, late:!!date && !enoughTime(date) && mail?.status!=='accepted' };
  });
}

export async function dashboardNotice(id: string, userId: string) {
  const date = noticeDate();
  if (!date) return;
  const [t] = await sql<Recipient[]>`${recipients()} and t.id=${id}`;
  if (!t || !eligible(t) || t.user_id!==userId) return;
  const [posted] = await sql`select 1 from notifications where tenant_id=${id} and template=${key(t,date)} and channel='dashboard'`;
  return posted ? date : undefined;
}

export async function jobTermsNotices() {
  const date = noticeDate();
  if (!date || !config.noticeDispatch || !enoughTime(date) || config.notify.emailProvider!=='brevo') return 0;
  let sent = 0;
  const { deliverTermsNotice } = await import('./notify.ts');
  for (const {id} of await sql`select id from tenants where status in ('trial','active') order by created_at`) {
    if (!enoughTime(date)) break;
    const claim = await sql.begin(async tx => {
      const [t] = await tx<Recipient[]>`${recipients()} and t.id=${id} for update of t skip locked`;
      if (!t || !eligible(t)) return;
      const template = key(t,date);
      const past = await tx`select status,error,created_at<now()-interval '1 hour' as cooled from notifications
        where tenant_id=${id} and template=${template} and channel='email' order by created_at desc limit 3`;
      if (past.length>=3 || past.some(r=>r.status!=='failed'||r.error!=='HTTP 429'||!r.cooled)) return;
      if (!past.length) await tx`insert into notifications(tenant_id,template,channel,recipient,status)
        values (${id},${template},'dashboard','owner','posted')`;
      const [row] = await tx`insert into notifications(tenant_id,template,channel,recipient,status)
        values (${id},${template},'email','owner','unconfirmed') returning id`;
      return { t, template, attempt:row.id };
    });
    if (!claim) continue;
    const {t,template,attempt} = claim;
    const en = t.locale==='en';
    const c = noticeCopy(date,en);
    const text = [t.name,c.summary,(en?'Current terms':'Termos em vigor')+' — '+c.current,
      (en?'Proposed terms':'Proposta')+' — '+c.proposed,c.cancel+' '+c.contact+'.'].join('\n\n');
    if (await deliverTermsNotice(id,attempt,template,t.email!,c.subject,text)==='accepted') sent++;
  }
  return sent;
}
