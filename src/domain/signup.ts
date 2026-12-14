// Self-serve sign-up: a wizard draft kept on the server, then one transaction
// that creates the business through the same code as client files
// (applyClient). Also the single-use links that come with it (sign in right
// after publishing, confirm the email, choose a password, sign in by email)
// and the housekeeping for abandoned drafts and unconfirmed businesses.
import { randomUUID } from 'node:crypto';
import { sql, type Tx } from '../db.ts';
import { config } from '../config.ts';
import { log } from '../lib/log.ts';
import { randomToken, sha256 } from '../lib/crypto.ts';
import { applyClient, type ClientSpec } from './provision.ts';
import { DIRECTION_INFO, PALETTES, directionOf, type Direction } from './design.ts';
import { PRESETS, STARTER, fill, uniqueNames, type Trade } from './presets.ts';
import { checkSite, slugProblem } from './sites.ts';
import { checkSection, type Section } from './sections.ts';
import { deleteDraftMedia } from './media.ts';
import { invalidateTenantCache, tenantBaseUrl, type SiteConfig } from './tenants.ts';

import { DPA_VERSION, TERMS_VERSION, platformBaseUrl } from './legal.ts';
export { DPA_DATE, DPA_VERSION, TERMS_VERSION, platformBaseUrl } from './legal.ts';
/** Businesses one email address can create per day. */
const PER_EMAIL_PER_DAY = 3;
/** Subdomains that are never a business. */
const RESERVED = new Set(['www', 'app', 'admin', 'api', 'mail', 'ops', 'static', 'media', 'help', 'suporte', 'criar', 'entrar', 'demo', 'status']);

/** Where the work happens: a space of their own, their home (address kept off the site), or customers' homes. */
export const PLACES = ['studio', 'home', 'mobile'] as const;
export type Place = (typeof PLACES)[number];

export interface DraftBusiness {
  name: string; trade: Trade; address: string; postal_code: string; city: string;
  phone: string; whatsapp: string; instagram: string; owner_name: string; owner_email: string;
  /** Older drafts asked for a separate mobile number; the business phone is the contact now. */
  owner_phone?: string;
  /** Missing on older drafts, which always had an address: read as 'studio'. */
  place?: Place;
}
export interface DraftService { name_pt: string; name_en: string; category: string; category_en: string; duration_min: number; price_eur: number; buffer_min: number }
export interface DraftPerson { name: string; photo: string; services: 'all' | string[] }
export interface DraftTeam { people: DraftPerson[]; hours: Record<string, [number, number] | null>; lunch: boolean }
/** `theme` holds the direction (older drafts hold an old theme name; read it with directionOf). */
export interface DraftLook { theme: Direction; palette: string; logo: string; cover: string; photos: string[] }
/** The sign-up checklist's pages; `checked` lists the ones the person has saved. */
export const CHECKLIST = ['servicos', 'equipa', 'fotos', 'local'] as const;
export type ChecklistItem = (typeof CHECKLIST)[number];
export interface DraftData { business?: DraftBusiness; services?: DraftService[]; team?: DraftTeam; look?: DraftLook; slug?: string; checked?: ChecklistItem[] }

export interface Draft {
  id: string;
  tenant_id: string;
  step: number;
  data: DraftData;
  email: string | null;
  assisted_by: string | null;
  created_at: Date;
  expires_at: Date;
}

// --- Drafts ------------------------------------------------------------------------
/** The draft for a sign-up cookie, if it exists and hasn't expired. */
export async function findDraft(token: string | undefined): Promise<Draft | null> {
  if (!token || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [d] = await sql<Draft[]>`select * from signup_drafts where id = ${sha256(token)} and expires_at > now()`;
  return d ?? null;
}

export async function createDraft(ip: string, assistedBy: string | null = null, email: string | null = null): Promise<{ token: string; draft: Draft }> {
  const token = randomToken(32);
  const [draft] = await sql<Draft[]>`
    insert into signup_drafts (id, tenant_id, ip, assisted_by, email) values (${sha256(token)}, ${randomUUID()}, ${ip.slice(0, 60)}, ${assistedBy}, ${email})
    returning *`;
  return { token, draft };
}

/** Changes the email a draft belongs to (the first step, done again). */
export async function setDraftEmail(d: Draft, email: string): Promise<void> {
  const data = d.data.business ? { ...d.data, business: { ...d.data.business, owner_email: email } } : d.data;
  await sql`update signup_drafts set email = ${email}, data = ${sql.json(data as never)}, updated_at = now() where id = ${d.id}`;
  d.email = email;
  d.data = data;
}

/**
 * Emails the link that brings this draft back on any device or browser: the
 * draft's own token, the same secret as the cookie. Someone who started inside
 * Instagram's or Facebook's in-app browser carries on in Safari or Chrome.
 */
export async function emailResumeLink(email: string, token: string): Promise<boolean> {
  const { emailPlatform } = await import('./notify.ts');
  const link = `${platformBaseUrl()}/criar/continuar/${token}`;
  return emailPlatform(email, 'signup_resume', `Continue a criar o seu site (${config.platformName})`, [
    'Olá,', '', 'Para continuar a criar o seu site onde parou, neste ou noutro telemóvel ou computador, use este link (válido 7 dias):', link,
    '', 'Se não foi você, ignore este email: nada é publicado sem a sua confirmação.', '', config.platformName,
  ].join('\n'));
}

/** Saves one step's answers; the furthest step reached is remembered. */
export async function saveDraftStep(d: Draft, patch: DraftData, reached: number): Promise<void> {
  const data = { ...d.data, ...patch };
  await sql`update signup_drafts set data = ${sql.json(data as never)}, step = greatest(step, ${reached}),
              email = ${data.business?.owner_email ?? d.email}, updated_at = now(), expires_at = now() + interval '7 days'
            where id = ${d.id}`;
  d.data = data;
  d.step = Math.max(d.step, reached);
}

/** Starting values for a trade's services and hours (used when the trade is chosen or changed). */
export function presetServices(trade: Trade): DraftService[] {
  // Two presets can share a name (a 60 and a 90 minute massage): each service needs its own.
  return uniqueNames(PRESETS[trade].services).map((s) => ({ ...s }));
}
export function presetTeam(trade: Trade, ownerName: string): DraftTeam {
  const hours: DraftTeam['hours'] = {};
  for (let wd = 0; wd < 7; wd++) hours[wd] = PRESETS[trade].hours[wd] ?? null;
  return { people: [{ name: ownerName, photo: '', services: 'all' }], hours, lunch: false };
}
export function presetLook(trade: Trade): DraftLook {
  const theme = PRESETS[trade].direction;
  return { theme, palette: DIRECTION_INFO[theme].palettes[0], logo: '', cover: '', photos: [] };
}

// --- Addresses -----------------------------------------------------------------------
export type SlugCheck = 'ok' | 'invalid' | 'reserved' | 'taken';

/** Whether <slug>.<platform domain> can be this business's address. */
export async function checkSlug(slug: string): Promise<SlugCheck> {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/.test(slug) || slug.includes('--')) return 'invalid';
  if (RESERVED.has(slug) || slugProblem(slug) === 'this address is used by the site itself') return 'reserved';
  const [t] = await sql`select 1 from tenants where slug = ${slug}
    union all select 1 from tenant_domains where domain = ${`${slug}.${config.platformDomain}`} limit 1`;
  return t ? 'taken' : 'ok';
}

/** An address suggestion from the business name ("Casa Lótus" -> "casa-lotus"). */
export function suggestSlug(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
}

// --- Publishing ----------------------------------------------------------------------
export class SignupError extends Error {
  readonly code: 'incomplete' | 'slug' | 'limit';
  constructor(code: SignupError['code'], message = code) {
    super(message);
    this.code = code;
  }
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** The home page every signed-up business starts with, filled with its own details. */
export function starterSite(d: Required<Pick<DraftData, 'business' | 'look'>> & DraftData): SiteConfig {
  const b = d.business, look = d.look;
  const preset = PRESETS[b.trade];
  const vars = { name: b.name, town: b.city };
  const photos = look.photos.filter(Boolean);
  const people = d.team?.people ?? [];
  const theme = directionOf(look.theme);
  const section = (raw: Omit<Section, 'id' | 'visible'>): Section => checkSection({ ...raw, id: raw.type.replace(/_/g, '-'), visible: true }).section!;
  const sections: Section[] = [
    section({ type: 'hero', variant: look.cover ? (theme === 'soft' ? 'split' : 'photo') : 'text', data: {
      headline_pt: fill(preset.headline.pt, vars), headline_en: fill(preset.headline.en, vars),
      intro_pt: fill(preset.intro.pt, vars), intro_en: fill(preset.intro.en, vars), photo: look.cover || undefined, openings: true,
    } }),
    section({ type: 'services', variant: theme === 'dark' ? 'board' : theme === 'soft' ? 'cards' : 'list', data: {} }),
    section({ type: 'team', variant: people.some((p) => p.photo) ? 'grid' : 'list', data: {} }),
    section({ type: 'about', variant: photos.length >= 1 ? 'photo_right' : 'text', data: {
      body_pt: fill(STARTER.about.pt, vars), body_en: fill(STARTER.about.en, vars), photo: photos[0] || undefined,
    } }),
    ...(photos.length ? [section({ type: 'gallery', variant: theme === 'soft' ? 'masonry' : 'grid', data: { photos: photos.map((file) => ({ file })) } })] : []),
    section({ type: 'hours_location', variant: 'columns', data: {} }),
    section({ type: 'cta', variant: 'centred', data: { title_pt: STARTER.cta.title.pt, title_en: STARTER.cta.title.en, text_pt: STARTER.cta.text.pt, text_en: STARTER.cta.text.en } }),
  ];
  return checkSite({ design: { direction: theme, palette: look.palette, font: DIRECTION_INFO[theme].fonts[0] }, pages: [{ id: 'home', slug: '', title_pt: 'Início', title_en: 'Home', sections }] }).site;
}

/** The business described the same way as a client file, so applyClient can create it. */
export function draftSpec(d: Draft): ClientSpec {
  const { business: b, services, team, look, slug } = d.data;
  if (!b || !services?.length || !team?.people.length || !look || !slug) throw new SignupError('incomplete');
  const palette = PALETTES[look.palette] ?? PALETTES[DIRECTION_INFO[directionOf(look.theme)].palettes[0]];
  const lunch = team.lunch ? [13 * 60, 14 * 60] as const : null;
  const shifts = (wd: number): [number, number, number][] => {
    const h = team.hours[wd];
    if (!h) return [];
    if (lunch && h[0] < lunch[0] && h[1] > lunch[1]) return [[wd, h[0], lunch[0]], [wd, lunch[1], h[1]]];
    return [[wd, h[0], h[1]]];
  };
  const names = services.map((s) => s.name_pt);
  return {
    slug, name: b.name, business_type: PRESETS[b.trade].business_type, status: 'trial', default_locale: 'pt', timezone: 'Europe/Lisbon',
    owner: { email: b.owner_email, name: b.owner_name, password: null },
    notify_owner_email: b.owner_email,
    booking: { slot_interval_min: 15, min_lead_min: 120, max_advance_days: 60, cancel_window_hours: 24 },
    payments: { payment_mode: 'none', deposit_percent: 30, pay_at_studio_allowed: true, payment_provider: 'none' },
    site: {
      // At home the address is given only to customers who book; at customers' homes there is none, and the site says so.
      content: {
        ...(b.place !== 'mobile' ? { address: b.address, postal_code: b.postal_code } : {}),
        ...(b.place === 'home' ? { address_private: true } : {}),
        ...(b.place === 'mobile' ? { mobile: true } : {}),
        city: b.city, phone: b.phone, whatsapp: b.whatsapp, email: b.owner_email,
        instagram: b.instagram, legal_name: b.name,
      },
      theme: { ink: palette.ink, paper: palette.paper, accent: palette.accent, soft: palette.soft, palette: look.palette, font: DIRECTION_INFO[directionOf(look.theme)].fonts[0], ...(look.logo ? { logo_file: look.logo } : {}) },
      layout: starterSite({ ...d.data, business: b, look }),
      images: { logo: null, paths: [] },
    },
    services: services.map((s) => ({
      category: s.category, category_en: s.category_en, name_pt: s.name_pt, name_en: s.name_en, description_pt: '', description_en: '',
      duration_min: s.duration_min, buffer_min: s.buffer_min, price_cents: Math.round(s.price_eur * 100),
    })),
    staff: team.people.map((p) => ({
      name: p.name, title_pt: '', title_en: '', bio_pt: '', bio_en: '', photo: p.photo || null,
      services: p.services === 'all' ? names : p.services.filter((n) => names.includes(n)),
      hours: WEEKDAYS.flatMap((_, wd) => shifts(wd)),
    })),
  };
}

export interface Published { tenantId: string; slug: string; loginUrl: string | null }

/**
 * Creates the business from a finished draft, in one transaction: tenant,
 * owner (no password yet), team, hours, services, theme, starter home page,
 * the draft's photos. Self-serve owners get a sign-in link valid 5 minutes;
 * assisted sign-ups email the owner a link to choose their password instead.
 * Either way the owner is asked to confirm their email.
 */
export async function publishDraft(d: Draft): Promise<Published> {
  const spec = draftSpec(d);
  if ((await checkSlug(spec.slug)) !== 'ok') throw new SignupError('slug');
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from tenants t join users u on u.tenant_id = t.id and u.role = 'owner'
    where lower(u.email) = ${spec.owner.email} and t.created_via <> 'file' and t.created_at > now() - interval '1 day'`;
  if (n >= PER_EMAIL_PER_DAY && !d.assisted_by) throw new SignupError('limit');

  const via = d.assisted_by ? 'assisted' : 'self';
  await applyClient(spec, { signup: { tenantId: d.tenant_id, draftId: d.id, via, terms: { terms: TERMS_VERSION, dpa: DPA_VERSION } } });
  const [owner] = await sql<{ id: string }[]>`select id from users where tenant_id = ${d.tenant_id} and role = 'owner' limit 1`;
  const base = tenantBaseUrl({ slug: spec.slug, primary_domain: null });
  const verify = await createToken(d.tenant_id, owner.id, 'verify', 30 * 86400);
  let loginUrl: string | null = null;
  let emailLogin: string | null = null;
  if (via === 'self') {
    loginUrl = `${base}/admin/entrar/${await createToken(d.tenant_id, owner.id, 'login', 5 * 60)}`;
    // The welcome email signs in too (once, within 7 days), from whichever browser opens it.
    emailLogin = `${base}/admin/entrar/${await createToken(d.tenant_id, owner.id, 'magic', 7 * 86400)}`;
  }
  const setPassword = via === 'assisted' ? await createToken(d.tenant_id, owner.id, 'set_password', 7 * 86400) : null;
  if (d.assisted_by) await sql`insert into audit_log (tenant_id, action, details) values (${d.tenant_id}, 'signup.assisted', ${sql.json({ founder: d.assisted_by })})`;
  await sql`delete from signup_drafts where id = ${d.id}`;
  invalidateTenantCache();

  const { emailAccount } = await import('./notify.ts');
  const tenant = { id: d.tenant_id };
  const lines = [
    `Olá ${spec.owner.name},`, '',
    `O site de ${spec.name} já está online: ${base}`,
    ...(setPassword ? ['', 'Para entrar no painel, escolha a sua palavra-passe (link válido 7 dias):', `${base}/admin/palavra-passe/${setPassword}`] : []),
    ...(emailLogin ? ['', 'Para entrar no painel (link válido 7 dias, uma vez):', emailLogin] : []),
    '', 'Confirme o seu email para o site aparecer no Google:', `${platformBaseUrl()}/verificar/${verify}`,
    '', `Pode entrar no painel em ${base}/admin, ou pedir um link em ${platformBaseUrl()}/entrar.`, '', config.platformName,
  ];
  await emailAccount(tenant, spec.owner.email, 'welcome', `${spec.name}: o seu site está online`, lines.join('\n'));
  log.info('business signed up', { tenant: spec.slug, via });
  return { tenantId: d.tenant_id, slug: spec.slug, loginUrl };
}

// --- Single-use links ------------------------------------------------------------------
export type TokenPurpose = 'login' | 'verify' | 'set_password' | 'magic' | 'impersonate';

export async function createToken(tenantId: string, userId: string, purpose: TokenPurpose, ttlSec: number, tx: Tx = sql): Promise<string> {
  const token = randomToken(32);
  await tx`insert into login_tokens (token_hash, tenant_id, user_id, purpose, expires_at)
           values (${sha256(token)}, ${tenantId}, ${userId}, ${purpose}, now() + make_interval(secs => ${ttlSec}))`;
  return token;
}

/** Uses a link once. Returns who it was for, or null if it's unknown, used, expired or meant for something else. */
export async function useToken(token: string, purposes: TokenPurpose[], tenantId?: string): Promise<{ tenant_id: string; user_id: string; purpose: TokenPurpose; founder_id: string | null } | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [row] = await sql<{ tenant_id: string; user_id: string; purpose: TokenPurpose; founder_id: string | null }[]>`
    update login_tokens set used_at = now()
    where token_hash = ${sha256(token)} and used_at is null and expires_at > now() and purpose in ${sql(purposes)}
      ${tenantId ? sql`and tenant_id = ${tenantId}` : sql``}
    returning tenant_id, user_id, purpose, founder_id`;
  return row ?? null;
}

/** Looks a link up without using it (to show a page before the person confirms). */
export async function peekToken(token: string, purposes: TokenPurpose[], tenantId: string): Promise<TokenPurpose | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [row] = await sql<{ purpose: TokenPurpose }[]>`
    select purpose from login_tokens where token_hash = ${sha256(token)} and used_at is null and expires_at > now()
      and purpose in ${sql(purposes)} and tenant_id = ${tenantId}`;
  return row?.purpose ?? null;
}

/** Where the platform's own pages live (sign-up, sign-in by email, email confirmation). */

/** /entrar: emails a sign-in link for every business this address owns. Says nothing about whether it does. */
export async function emailSignInLinks(email: string): Promise<number> {
  const owners = await sql<{ user_id: string; tenant_id: string; slug: string; name: string; primary_domain: string | null }[]>`
    select u.id as user_id, t.id as tenant_id, t.slug, t.name,
      (select domain from tenant_domains p where p.tenant_id = t.id and p.is_primary and p.status = 'active') as primary_domain
    from users u join tenants t on t.id = u.tenant_id
    where lower(u.email) = ${email.toLowerCase()} and t.status <> 'suspended' order by t.name limit 10`;
  if (!owners.length) return 0;
  const { emailAccount } = await import('./notify.ts');
  const links: string[] = [];
  for (const o of owners) links.push(`${o.name}: ${tenantBaseUrl(o)}/admin/entrar/${await createToken(o.tenant_id, o.user_id, 'magic', 30 * 60)}`);
  await emailAccount({ id: owners[0].tenant_id }, email, 'magic_link', `Entrar no painel (${config.platformName})`,
    ['Para entrar no painel, use o link do seu negócio (válido 30 minutos, só uma vez):', '', ...links, '', 'Se não pediu este email, pode ignorá-lo.'].join('\n'));
  return owners.length;
}

// --- Housekeeping ----------------------------------------------------------------------
/**
 * Abandoned drafts go after 7 days, photos included. Signed-up businesses
 * whose owner never confirmed their email get a reminder on day 10 and are
 * suspended on day 14 (or when the grace a founder gave on reactivating ends).
 */
export async function jobSignupHousekeeping(): Promise<{ drafts: number; warned: number; suspended: number }> {
  const drafts = await sql<{ id: string; tenant_id: string }[]>`select id, tenant_id from signup_drafts where expires_at < now() limit 100`;
  for (const d of drafts) {
    await deleteDraftMedia(d.id, d.tenant_id);
    await sql`delete from signup_drafts where id = ${d.id}`;
  }
  const { emailAccount } = await import('./notify.ts');
  const warn = await sql<{ id: string; name: string; slug: string; email: string; user_id: string }[]>`
    update tenants t set verify_warned_at = now()
    from users u where u.tenant_id = t.id and u.role = 'owner'
      and t.created_via <> 'file' and t.email_verified_at is null and t.verify_warned_at is null and t.status <> 'suspended'
      and t.created_at < now() - interval '10 days'
    returning t.id, t.name, t.slug, u.email, u.id as user_id`;
  for (const t of warn) {
    const link = `${platformBaseUrl()}/verificar/${await createToken(t.id, t.user_id, 'verify', 30 * 86400)}`;
    await emailAccount(t, t.email, 'verify_reminder', `${t.name}: confirme o seu email`,
      [`O site de ${t.name} fica suspenso dentro de 4 dias se o email não for confirmado.`, '', 'Confirme aqui:', link, '', config.platformName].join('\n'));
  }
  const suspended = await sql`
    update tenants set status = 'suspended', suspended_reason = 'unverified', suspended_from = status, updated_at = now()
    where created_via <> 'file' and email_verified_at is null and status <> 'suspended' and created_at < now() - interval '14 days'
      and (verify_grace_until is null or verify_grace_until < now())`;
  if (suspended.count) invalidateTenantCache();
  return { drafts: drafts.length, warned: warn.length, suspended: suspended.count };
}
