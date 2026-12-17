// The founder admin (/ops): founder accounts (password + TOTP, set up from a
// single-use link), their sessions, and what they can do to any business:
// list, suspend, reactivate, extend the trial, sign in as the owner. Every
// action is written to audit_log with the founder's email.
import { sql } from '../db.ts';
import { config } from '../config.ts';
import { burnPasswordCheck, decryptJson, encryptJson, hashPassword, randomToken, sha256, verifyPassword } from '../lib/crypto.ts';
import { newTotpSecret, verifyTotp } from '../lib/totp.ts';
import { cookie, isSecureRequest, type Ctx } from '../http/core.ts';
import { invalidateTenantCache, tenantBaseUrl, type Tenant } from './tenants.ts';

export interface Founder { id: string; email: string; csrf: string }

const SESSION_HOURS = 12;
const SETUP_HOURS = 1;
/** How long "log in as owner" lasts, and how long its link is valid. */
export const IMPERSONATE_MIN = 60;
const IMPERSONATE_LINK_SEC = 120;
/** Time an unconfirmed business gets after a founder reactivates it. */
const VERIFY_GRACE_DAYS = 14;

export function isFounderEmail(email: string): boolean {
  return config.founderEmails.includes(email.trim().toLowerCase());
}

// --- Accounts ----------------------------------------------------------------------
/**
 * Creates the founder, or resets their password and two-factor key, and
 * returns a setup link token valid one hour. Signs them out everywhere.
 * Only for addresses in FOUNDER_EMAILS.
 */
export async function startFounderSetup(email: string): Promise<string> {
  const e = email.trim().toLowerCase();
  if (!isFounderEmail(e)) throw new Error(`${e} is not in FOUNDER_EMAILS`);
  const token = randomToken(32);
  const secret = encryptJson(newTotpSecret());
  const fields = sql`password_hash = null, totp_secret = ${secret}, totp_last_step = 0,
    setup_token_hash = ${sha256(token)}, setup_expires_at = now() + make_interval(hours => ${SETUP_HOURS})`;
  const [f] = await sql<{ id: string }[]>`update founders set ${fields} where lower(email) = ${e} returning id`;
  if (f) await sql`delete from founder_sessions where founder_id = ${f.id}`;
  else await sql`insert into founders (email, totp_secret, setup_token_hash, setup_expires_at)
                 values (${e}, ${secret}, ${sha256(token)}, now() + make_interval(hours => ${SETUP_HOURS}))`;
  return token;
}

/** The founder a setup link is for, with the two-factor key to show them. */
export async function setupFor(token: string): Promise<{ id: string; email: string; secret: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [f] = await sql<{ id: string; email: string; totp_secret: Buffer }[]>`
    select id, email, totp_secret from founders where setup_token_hash = ${sha256(token)} and setup_expires_at > now()`;
  if (!f || !isFounderEmail(f.email)) return null;
  return { id: f.id, email: f.email, secret: decryptJson<string>(f.totp_secret)! };
}

/** Finishes the setup: the code proves the authenticator app has the key. */
export async function completeSetup(token: string, password: string, code: string): Promise<'ok' | 'expired' | 'code'> {
  const f = await setupFor(token);
  if (!f) return 'expired';
  const step = verifyTotp(f.secret, code, 0);
  if (step === null) return 'code';
  const done = await sql`update founders set password_hash = ${await hashPassword(password)}, totp_last_step = ${step},
      setup_token_hash = null, setup_expires_at = null
    where id = ${f.id} and setup_token_hash = ${sha256(token)}`;
  return done.count ? 'ok' : 'expired';
}

/**
 * Email, password and a current code, all three or nothing. Unknown emails
 * cost the same time as known ones; a code works once.
 */
export async function founderLogin(email: string, password: string, code: string): Promise<string | null> {
  const e = email.trim().toLowerCase();
  const [f] = isFounderEmail(e)
    ? await sql<{ id: string; password_hash: string | null; totp_secret: Buffer; totp_last_step: string }[]>`
        select id, password_hash, totp_secret, totp_last_step from founders where lower(email) = ${e} and setup_token_hash is null`
    : [];
  if (!f?.password_hash) { await burnPasswordCheck(password); return null; }
  if (!(await verifyPassword(password, f.password_hash))) return null;
  const step = verifyTotp(decryptJson<string>(f.totp_secret)!, code, Number(f.totp_last_step));
  if (step === null) return null;
  // Conditional on the stored step, so two requests can't both use one code.
  const ok = await sql`update founders set totp_last_step = ${step}, last_login_at = now() where id = ${f.id} and totp_last_step < ${step}`;
  return ok.count ? f.id : null;
}

// --- Sessions ------------------------------------------------------------------------
export function founderCookieName(ctx: Ctx): string {
  return isSecureRequest(ctx.req) ? '__Host-ops' : 'ops';
}

export async function createFounderSession(ctx: Ctx, founderId: string): Promise<string> {
  const token = randomToken(32);
  await sql`insert into founder_sessions (id_hash, founder_id, csrf_token, expires_at)
            values (${sha256(token)}, ${founderId}, ${randomToken(24)}, now() + make_interval(hours => ${SESSION_HOURS}))`;
  return cookie(founderCookieName(ctx), token, { maxAge: SESSION_HOURS * 3600, secure: isSecureRequest(ctx.req), sameSite: 'Strict' });
}

export async function loadFounder(ctx: Ctx): Promise<Founder | null> {
  const token = ctx.cookies[founderCookieName(ctx)];
  if (!token) return null;
  const [r] = await sql<{ id: string; email: string; csrf_token: string }[]>`
    select f.id, f.email, s.csrf_token from founder_sessions s join founders f on f.id = s.founder_id
    where s.id_hash = ${sha256(token)} and s.expires_at > now()`;
  return r && isFounderEmail(r.email) ? { id: r.id, email: r.email, csrf: r.csrf_token } : null;
}

export async function destroyFounderSession(ctx: Ctx): Promise<string> {
  const token = ctx.cookies[founderCookieName(ctx)];
  if (token) await sql`delete from founder_sessions where id_hash = ${sha256(token)}`;
  return cookie(founderCookieName(ctx), '', { maxAge: 0, secure: isSecureRequest(ctx.req), sameSite: 'Strict' });
}

// --- Businesses ----------------------------------------------------------------------
export interface BusinessRow {
  id: string; slug: string; name: string; business_type: string; status: Tenant['status']; theme: string | null;
  trial_ends_at: Date | null; email_verified_at: Date | null; created_via: 'file' | 'self' | 'assisted'; created_at: Date;
  suspended_reason: 'unverified' | 'ops' | null; primary_domain: string | null; owner_email: string | null; bookings_30d: number;
}

/** Every business, newest first, optionally filtered by name, address or owner email. */
export async function listBusinesses(q = '', status = ''): Promise<BusinessRow[]> {
  const needle = q.trim().toLowerCase().slice(0, 100);
  return sql<BusinessRow[]>`
    select t.id, t.slug, t.name, t.business_type, t.status, coalesce(t.site->'design'->>'direction', t.site->>'theme') as theme, t.trial_ends_at, t.email_verified_at,
      t.created_via, t.created_at, t.suspended_reason,
      (select domain from tenant_domains p where p.tenant_id = t.id and p.is_primary and p.status = 'active') as primary_domain,
      (select email from users u where u.tenant_id = t.id and u.role = 'owner' order by u.created_at limit 1) as owner_email,
      (select count(*)::int from bookings b where b.tenant_id = t.id and b.created_at > now() - interval '30 days'
         and b.status in ('confirmed', 'completed', 'no_show')) as bookings_30d
    from tenants t
    where (${needle} = '' or position(${needle} in lower(t.name)) > 0 or position(${needle} in t.slug) > 0
           or exists (select 1 from users u where u.tenant_id = t.id and position(${needle} in lower(u.email)) > 0))
      and (${status} = '' or t.status = ${status})
    order by t.created_at desc limit 300`;
}

export interface BusinessDetail extends BusinessRow {
  suspended_from: string | null; verify_grace_until: Date | null; terms_version: string | null; terms_accepted_at: Date | null; dpa_version: string | null; dpa_accepted_at: Date | null;
  stripe_charges_enabled: boolean; owner_name: string | null; owner_last_login: Date | null; phone: string | null; city: string | null;
  services: number; staff: number; photos: number; upcoming: number;
}

export async function businessDetail(id: string): Promise<BusinessDetail | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [b] = await sql<BusinessDetail[]>`
    select t.id, t.slug, t.name, t.business_type, t.status, coalesce(t.site->'design'->>'direction', t.site->>'theme') as theme, t.trial_ends_at, t.email_verified_at,
      t.created_via, t.created_at, t.suspended_reason, t.suspended_from, t.verify_grace_until, t.terms_version, t.terms_accepted_at, t.dpa_version, t.dpa_accepted_at,
      t.stripe_charges_enabled,
      (select domain from tenant_domains p where p.tenant_id = t.id and p.is_primary and p.status = 'active') as primary_domain,
      o.email as owner_email, o.name as owner_name, o.last_login_at as owner_last_login,
      t.content->>'phone' as phone, t.content->>'city' as city,
      (select count(*)::int from bookings b where b.tenant_id = t.id and b.created_at > now() - interval '30 days'
         and b.status in ('confirmed', 'completed', 'no_show')) as bookings_30d,
      (select count(*)::int from bookings b where b.tenant_id = t.id and b.starts_at > now() and b.status = 'confirmed') as upcoming,
      (select count(*)::int from services s where s.tenant_id = t.id and s.active) as services,
      (select count(*)::int from staff s where s.tenant_id = t.id and s.active) as staff,
      (select count(*)::int from media m where m.tenant_id = t.id) as photos
    from tenants t
    left join lateral (select email, name, last_login_at from users u where u.tenant_id = t.id and u.role = 'owner' order by u.created_at limit 1) o on true
    where t.id = ${id}`;
  return b ?? null;
}

export interface AuditRow { action: string; details: Record<string, unknown>; created_at: Date }

/** What founders (and assisted sign-ups) did to a business, newest first. */
export async function opsHistory(tenantId: string): Promise<AuditRow[]> {
  return sql<AuditRow[]>`select action, details, created_at from audit_log
    where tenant_id = ${tenantId} and (action like 'ops.%' or action = 'signup.assisted') order by created_at desc limit 30`;
}

async function audit(f: Founder, tenantId: string, action: string, details: Record<string, unknown> = {}): Promise<void> {
  await sql`insert into audit_log (tenant_id, action, details) values (${tenantId}, ${action}, ${sql.json({ founder: f.email, ...details } as never)})`;
}

/** Takes the site and dashboard offline. Confirming the email doesn't undo it. */
export async function suspendBusiness(f: Founder, id: string): Promise<boolean> {
  const r = await sql`update tenants set status = 'suspended', suspended_reason = 'ops',
      suspended_from = case when status = 'suspended' then suspended_from else status end, updated_at = now()
    where id = ${id} and (status <> 'suspended' or suspended_reason is distinct from 'ops')`;
  if (!r.count) return false;
  invalidateTenantCache();
  await audit(f, id, 'ops.suspend');
  return true;
}

/**
 * Back to what it was before. A business still waiting for its owner to
 * confirm their email gets two more weeks before the daily job suspends it.
 */
export async function reactivateBusiness(f: Founder, id: string): Promise<boolean> {
  const r = await sql`update tenants set
      status = coalesce(suspended_from, case when trial_ends_at > now() then 'trial' else 'active' end),
      suspended_reason = null, suspended_from = null,
      verify_grace_until = case when email_verified_at is null and created_via <> 'file' then now() + make_interval(days => ${VERIFY_GRACE_DAYS}) else verify_grace_until end,
      updated_at = now()
    where id = ${id} and status = 'suspended'`;
  if (!r.count) return false;
  invalidateTenantCache();
  await audit(f, id, 'ops.reactivate');
  return true;
}

/** Adds days to the trial, counted from today if it has already ended. */
export async function extendTrial(f: Founder, id: string, days: number): Promise<Date | null> {
  // Checkout fixes the first charge date. Serialize against acceptance so a
  // local extension cannot promise a later date than the hosted subscription.
  const [r] = await sql.begin(async tx => {
    await tx`select id from tenants where id=${id} for update`;
    return tx<{ trial_ends_at: Date }[]>`
      update tenants set trial_ends_at = greatest(coalesce(trial_ends_at, now()), now()) + make_interval(days => ${days}), updated_at = now()
      where id = ${id} and (status = 'trial' or (status = 'suspended' and suspended_from = 'trial'))
        and not exists (select 1 from platform_subscriptions where tenant_id=${id} and state <> 'canceled')
      returning trial_ends_at`;
  });
  if (!r) return null;
  invalidateTenantCache();
  await audit(f, id, 'ops.extend_trial', { days, until: r.trial_ends_at.toISOString() });
  return r.trial_ends_at;
}

/**
 * A link that signs the founder into the business's dashboard as its owner,
 * valid two minutes; the session lasts an hour. The sign-in itself writes
 * the audit entry (domain/ops.ts is the only place these links are made).
 */
export async function impersonationUrl(f: Founder, id: string): Promise<string | null> {
  const [t] = await sql<{ slug: string; owner: string | null; primary_domain: string | null }[]>`
    select t.slug, (select u.id from users u where u.tenant_id = t.id and u.role = 'owner' order by u.created_at limit 1) as owner,
      (select domain from tenant_domains p where p.tenant_id = t.id and p.is_primary and p.status = 'active') as primary_domain
    from tenants t where t.id = ${id} and t.status <> 'suspended'`;
  if (!t?.owner) return null;
  const token = randomToken(32);
  await sql`insert into login_tokens (token_hash, tenant_id, user_id, purpose, founder_id, expires_at)
            values (${sha256(token)}, ${id}, ${t.owner}, 'impersonate', ${f.id}, now() + make_interval(secs => ${IMPERSONATE_LINK_SEC}))`;
  return `${tenantBaseUrl(t)}/admin/entrar/${token}`;
}

/** The founder behind a "log in as owner" link, if they may still sign in. */
export async function founderEmailById(id: string): Promise<string | null> {
  const [f] = await sql<{ email: string }[]>`select email from founders where id = ${id}`;
  return f && isFounderEmail(f.email) ? f.email : null;
}

// --- Contact requests (home page form) ---------------------------------------------------
export interface ContactRequest { id: string; name: string; business: string; contact: string; message: string; locale: string; created_at: Date; handled_at: Date | null; handled_by: string | null }

export async function contactRequests(): Promise<ContactRequest[]> {
  return sql<ContactRequest[]>`select id, name, business, contact, message, locale, created_at, handled_at, handled_by from contact_requests
    order by handled_at is not null, created_at desc limit 200`;
}

export async function markContactHandled(f: Founder, id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  await sql`update contact_requests set handled_at = now(), handled_by = ${f.email} where id = ${id} and handled_at is null`;
}

/** Record the founder's delivery check. Never trigger a provider call here. */
export async function confirmFiscalDelivery(f: Founder, source: string, document: string): Promise<boolean> {
  return sql.begin(async tx => {
    const [row] = await tx`update fiscal_documents d set state='sent',issue=null
      from billing_profiles p where d.attempt=p.attempt and d.source_id=${source}
        and d.document_id::text=${document} and d.state='review' and d.issue='check_delivery'
      returning p.tenant_id`;
    if (!row) return false;
    await tx`insert into audit_log (tenant_id,action,details)
      values (${row.tenant_id},'ops.confirm_fiscal_delivery',${tx.json({founder:f.email,source,document})})`;
    return true;
  });
}

// Access is a separate decision. A provider acknowledgement does not prove
// delivery, and the Stripe snapshot can lag a recovery or a new checkout.
export async function subscriptionReviews(id?: string) {
  return sql<{id:string;name:string;reason:'expired'|'past_due'|'canceled';sent_at:Date|null}[]>`
    select t.id,t.name,case when b.state='canceled' and b.overdue_since is not null then 'past_due'
      else coalesce(b.state,'expired') end as reason,n.sent_at
    from tenants t left join platform_subscriptions b on b.tenant_id=t.id
    left join billing_notices n on n.tenant_id=t.id and n.kind='billing_due'
      and n.event_at=date_trunc('milliseconds',b.overdue_since)
    where t.status in ('trial','active') and (${id??null}::uuid is null or t.id=${id??null}::uuid)
      and (b.state='past_due' or (b.state='canceled' and
        (b.overdue_since is not null or t.status='active' or t.trial_ends_at is null or t.trial_ends_at<=now()))
        or (b.tenant_id is null and t.status='trial' and t.trial_ends_at<=now()))
    order by b.overdue_since nulls last,t.trial_ends_at,t.name`;
}
