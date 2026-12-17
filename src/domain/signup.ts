// Self-serve sign-up: a wizard draft kept on the server, then one transaction
// that creates the business through the same code as client files
// (applyClient). Also the single-use links that come with it (sign in right
// after publishing, confirm the email, choose a password, sign in by email)
// and the housekeeping for abandoned drafts and unconfirmed businesses.
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { isUniqueViolation, sql, type Tx } from '../db.ts';
import { config } from '../config.ts';
import { rateLimit } from '../http/guards.ts';
import { log } from '../lib/log.ts';
import { hmacSha256Hex, randomToken, safeEqual, sha256 } from '../lib/crypto.ts';
import { DraftClaimError, applyClient, type ClientSpec } from './provision.ts';
import { DIRECTION_INFO, PALETTES, directionOf, type Direction } from './design.ts';
import { DENSITIES, PAIRS, SCHEMES, familyTheme, isFamily, recommendFamilies, starterScheme, type Density, type Family, type FamilyDesign } from './families.ts';
import { siteVariants, switchFamily } from './site-edit.ts';
import { textProblem } from '../ai/validate.ts';
import { PRESETS, STARTER, fill, uniqueNames, type Trade } from './presets.ts';
import { checkSite, slugProblem, type SiteFields } from './sites.ts';
import { checkSection, type Section } from './sections.ts';
import { deleteDraftMedia } from './media.ts';
import { invalidateTenantCache, tenantBaseUrl, type SiteConfig, type TenantTheme } from './tenants.ts';

import { DPA_VERSION, TERMS_VERSION, platformBaseUrl } from './legal.ts';
export { DPA_DATE, DPA_VERSION, TERMS_VERSION, platformBaseUrl } from './legal.ts';
/** The cookie that holds the wizard's draft token. */
export const SIGNUP_COOKIE = 'signup';
/** Businesses one email address can create per day. */
const PER_EMAIL_PER_DAY = 3;
/** Subdomains that are never a business. */
const RESERVED = new Set(['www', 'app', 'admin', 'api', 'mail', 'ops', 'static', 'media', 'help', 'suporte', 'criar', 'entrar', 'demo', 'status']);

/** Where the work happens: a space of their own, their home (address kept off the site), or customers' homes. */
export const PLACES = ['studio', 'home', 'mobile'] as const;
export type Place = (typeof PLACES)[number];

export interface DraftBusiness {
  name: string; trade: Trade; address: string; postal_code: string; city: string;
  /** `owner_email` signs in and gets the bookings. It is private: never put it on the site. */
  phone: string; whatsapp: string; instagram: string; owner_name: string; owner_email: string;
  /** The email customers see, only if the owner typed one for that. Missing or empty: the site shows none. */
  public_email?: string;
  /** Older drafts asked for a separate mobile number; the business phone is the contact now. */
  owner_phone?: string;
  /** Missing on older drafts, which always had an address: read as 'studio'. */
  place?: Place;
}
export interface DraftService { name_pt: string; name_en: string; category: string; category_en: string; duration_min: number; price_eur: number; buffer_min: number }
export interface DraftPerson { name: string; photo: string; services: 'all' | string[] }
export interface DraftTeam { people: DraftPerson[]; hours: Record<string, [number, number] | null>; lunch: boolean }
/** `theme` holds the direction (older drafts hold an old theme name; read it with directionOf). */
export interface DraftLook { family?: Family; scheme?: string; theme: Direction; palette: string; logo: string; cover: string; photos: string[] }
/** The sign-up checklist's pages; `checked` lists the ones the person has saved. */
export const CHECKLIST = ['servicos', 'equipa', 'fotos', 'local'] as const;
export type ChecklistItem = (typeof CHECKLIST)[number];
/**
 * The design and words of an AI proposal the person chose during sign-up.
 * Kept small and checked again when applied (applyPick), so provisioning
 * builds the business from the draft's own current photos and details, the
 * same way the preview does.
 */
export interface AiPick {
  family: Family; scheme: string; fontPair: string; density: Density;
  hero: 'photo' | 'type'; heroPhoto?: string;
  texts: Partial<Record<'headline_pt' | 'headline_en' | 'intro_pt' | 'intro_en' | 'about_pt' | 'about_en' | 'cta_pt' | 'cta_en', string>>;
}
export interface DraftData { brief?: string; briefLocale?: 'pt' | 'en'; business?: DraftBusiness; services?: DraftService[]; servicesRev?: number; team?: DraftTeam; look?: DraftLook; ai?: AiPick; slug?: string; checked?: ChecklistItem[] }

export interface Draft {
  id: string;
  tenant_id: string;
  step: number;
  data: DraftData;
  /** The email the draft belongs to. Only confirming a code, Google or a founder's assisted sign-up sets it. */
  email: string | null;
  email_verified_at: Date | null;
  assisted_by: string | null;
  /** The code being waited for: the address it went to, its keyed hash and when it was sent. */
  code_email: string | null;
  code_hash: string | null;
  code_sent_at: Date | null;
  created_at: Date;
  expires_at: Date;
}

// --- Drafts ------------------------------------------------------------------------
/** Whether the draft may go past the first step: its email is confirmed, or a founder started it with the owner. */
export const isProved = (d: Pick<Draft, 'email_verified_at' | 'assisted_by'>): boolean => !!d.email_verified_at || !!d.assisted_by;

// A login request must never rotate a working draft cookie or invalidate an
// earlier email. Issue a scoped alias for verified self-serve drafts only.
// Reconfirming an address replaces the underlying hash and revokes all aliases.
type ResumeProof = Pick<Draft, 'tenant_id' | 'email' | 'email_verified_at'> & { current_hash: string };
type GrantKind = 'd' | 'b'; // emailed draft link or redeemed browser cookie
const GRANT = /^([db])_([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})_(\d{13})_[\w-]{43}$/;
function resumeGrant(d: ResumeProof, expiry: number, kind: GrantKind): string {
  const signature = hmacSha256Hex(config.dataKey, JSON.stringify([
    'draft-resume-v1', kind, d.tenant_id, d.current_hash, d.email, d.email_verified_at, expiry,
  ]));
  return `${kind}_${d.tenant_id}_${expiry}_${Buffer.from(signature,'hex').toString('base64url')}`;
}

async function verifyGrant(token: string, match: RegExpExecArray, tx: Tx): Promise<ResumeProof | null> {
  const expiry = Number(match[3]);
  if (expiry <= Date.now()) return null;
  const [d] = await tx<ResumeProof[]>`
    select tenant_id, email, email_verified_at, coalesce(token_hash,id) as current_hash
    from signup_drafts where tenant_id = ${match[2]} and email_verified_at is not null
      and assisted_by is null and expires_at > now()`;
  return d && safeEqual(resumeGrant(d, expiry, match[1] as GrantKind), token) ? d : null;
}

async function draftHash(token: string, tx: Tx = sql): Promise<string | null> {
  const match = GRANT.exec(token);
  if (!match) return sha256(token);
  if (match[1] !== 'b') return null;
  return (await verifyGrant(token, match, tx))?.current_hash ?? null;
}

// A fresh browser gets its own seven-day credential. Saving extends the row
// without extending the emailed link. Redemption alone never extends the row.
export async function redeemDraftLink(token: string): Promise<string | null> {
  const match = GRANT.exec(token);
  if (!match) return token; // Original opaque signup links are still supported.
  if (match[1] !== 'd') return null;
  const proof = await verifyGrant(token, match, sql);
  return proof ? resumeGrant(proof, Date.now() + 7 * 86400_000, 'b') : null;
}

// Only deliver these through the mailbox or immediately after Google verification.
export async function resumeChoices(email: string, locale: 'pt' | 'en') {
  const drafts = await sql<(ResumeProof & { name: string | null; expires_at: Date })[]>`
    select tenant_id, email, email_verified_at, coalesce(token_hash,id) as current_hash,
      data->'business'->>'name' as name, expires_at
    from signup_drafts where lower(email) = ${email.toLowerCase()} and email_verified_at is not null
      and assisted_by is null and expires_at > now()
      and (data ? 'business' or length(trim(data->>'brief')) > 0)
    order by updated_at desc limit 10`;
  return drafts.map((d,i) => ({
    name: d.name || (locale === 'en' ? 'Draft ' : 'Rascunho ') + (i + 1),
    url: `${platformBaseUrl()}/criar/continuar/${resumeGrant(d, d.expires_at.getTime(), 'd')}?lang=${locale}`,
  }));
}

/**
 * The draft for a sign-up cookie, if it exists and hasn't expired. Until its
 * email is confirmed a draft is on the first step, whatever it already holds
 * (drafts from before codes existed may hold everything).
 */
export async function findDraft(token: string | undefined): Promise<Draft | null> {
  if (!token || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [d] = await sql<Draft[]>`select * from signup_drafts where coalesce(token_hash, id) = ${await draftHash(token)} and expires_at > now()`;
  if (!d) return null;
  if (!isProved(d)) d.step = 1;
  return d;
}

export async function createDraft(ip: string, assistedBy: string | null = null, email: string | null = null): Promise<{ token: string; draft: Draft }> {
  const token = randomToken(32);
  const [draft] = await sql<Draft[]>`
    insert into signup_drafts (id, tenant_id, ip, assisted_by, email) values (${sha256(token)}, ${randomUUID()}, ${ip.slice(0, 60)}, ${assistedBy}, ${email})
    returning *`;
  return { token, draft };
}

/** The owner's email in an assisted sign-up, typed with the founder there. Any other draft's email is confirmed with a code. */
export async function setDraftEmail(d: Draft, email: string): Promise<void> {
  const [row] = await sql<{ email: string; data: DraftData }[]>`
    update signup_drafts set email = ${email}, updated_at = now(),
      data = case when data ? 'business' then jsonb_set(data, '{business,owner_email}', to_jsonb(${email}::text)) else data end
    where id = ${d.id} and assisted_by is not null returning email, data`;
  if (!row) return;
  d.email = row.email;
  d.data = row.data;
}

// --- Confirming the email ------------------------------------------------------------
/** How long a code works, how many tries it has, and how soon another can be sent to the same address. */
export const CODE_MINUTES = 10;
const CODE_ATTEMPTS = 5, CODE_COOLDOWN_SEC = 60;

/** A code was sent and is still being waited for (it may have expired: the page offers another). */
export const codePending = (d: Draft | null): d is Draft => !!d?.code_email && !!d.code_hash;

/** Keyed with the cookie's token, which the server doesn't store: six digits can't be guessed from the database alone. */
const codeHash = (token: string, draftId: string, email: string, code: string) => hmacSha256Hex(token, `signup-code:${draftId}:${email}:${code}`);

/**
 * Sends a code to an address. The draft's confirmed email, if it has one,
 * stays until the new code is used. The code goes only in the email's body:
 * subjects are logged.
 */
export async function sendEmailCode(token: string, email: string, locale: 'pt' | 'en'): Promise<'sent' | 'cooldown' | 'failed' | 'gone'> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const started = await sql.begin(async (tx): Promise<{ id: string; hash: string } | 'cooldown' | 'gone'> => {
    const [d] = await tx<(Draft & { recent: boolean | null })[]>`
      select *, code_sent_at > now() - make_interval(secs => ${CODE_COOLDOWN_SEC}) as recent
      from signup_drafts where coalesce(token_hash, id) = ${await draftHash(token, tx)} and expires_at > now() for update`;
    if (!d || d.assisted_by) return 'gone';
    if (d.recent && d.code_email === email && d.code_hash) return 'cooldown';
    const hash = codeHash(token, d.id, email, code);
    await tx`update signup_drafts set code_email = ${email}, code_hash = ${hash}, code_attempts = 0, code_sent_at = now(),
      code_expires_at = now() + make_interval(mins => ${CODE_MINUTES}), updated_at = now() where id = ${d.id}`;
    return { id: d.id, hash };
  });
  if (typeof started === 'string') return started;
  const { emailPlatform } = await import('./notify.ts');
  const en = locale === 'en';
  const sent = await emailPlatform(email, 'signup_code', en ? `Confirm your email (${config.platformName})` : `Confirme o seu email (${config.platformName})`, (en
    ? ['Your code to continue creating your site:', '', code, '', `It works for ${CODE_MINUTES} minutes, only on the page where you asked for it. Don’t share it with anyone.`, '', 'If this wasn’t you, ignore this email.', '', config.platformName]
    : ['O seu código para continuar a criar o site:', '', code, '', `Funciona durante ${CODE_MINUTES} minutos, só na página onde o pediu. Não o partilhe com ninguém.`, '', 'Se não foi você, ignore este email.', '', config.platformName]
  ).join('\n'));
  if (sent) return 'sent';
  // Nothing arrived: that code is dropped, and trying again doesn't have to wait.
  await sql`update signup_drafts set code_hash = null, code_sent_at = null where id = ${started.id} and code_hash = ${started.hash}`;
  return 'failed';
}

export type CodeResult = { ok: true; token: string; draft: Draft } | { ok: false; reason: 'wrong' | 'locked' | 'expired' | 'gone'; left: number };

/**
 * Checks a code, one try at a time under a lock on the draft. The right one
 * makes its address the draft's email and replaces the draft's token: cookies
 * and links from before (an earlier address, another browser) stop working.
 */
export async function confirmEmailCode(token: string, code: string): Promise<CodeResult> {
  return sql.begin(async (tx): Promise<CodeResult> => {
    const [d] = await tx<(Draft & { code_attempts: number; live: boolean })[]>`
      select *, code_expires_at > clock_timestamp() as live
      from signup_drafts where coalesce(token_hash, id) = ${await draftHash(token, tx)} and expires_at > now() for update`;
    if (!d || d.assisted_by || !codePending(d)) return { ok: false, reason: 'gone', left: 0 };
    if (!d.live) return { ok: false, reason: 'expired', left: 0 };
    if (d.code_attempts >= CODE_ATTEMPTS) return { ok: false, reason: 'locked', left: 0 };
    const email = d.code_email!;
    if (!safeEqual(codeHash(token, d.id, email, code), d.code_hash!)) {
      await tx`update signup_drafts set code_attempts = code_attempts + 1 where id = ${d.id}`;
      const left = CODE_ATTEMPTS - d.code_attempts - 1;
      return { ok: false, reason: left ? 'wrong' : 'locked', left };
    }
    const fresh = randomToken(32);
    const [draft] = await tx<Draft[]>`
      update signup_drafts set token_hash = ${sha256(fresh)}, email = ${email}, email_verified_at = now(), step = greatest(step, 2),
        data = case when data ? 'business' then jsonb_set(data, '{business,owner_email}', to_jsonb(${email}::text)) else data end,
        code_email = null, code_hash = null, code_expires_at = null, code_sent_at = null, code_attempts = 0,
        updated_at = now(), expires_at = now() + interval '7 days'
      where id = ${d.id} returning *`;
    return { ok: true, token: fresh, draft };
  });
}

/** Gives up a change of email that was never confirmed. */
export async function cancelEmailCode(d: Draft): Promise<void> {
  await sql`update signup_drafts set code_email = null, code_hash = null, code_expires_at = null, code_sent_at = null, code_attempts = 0 where id = ${d.id}`;
}

/**
 * A draft for an address Google has just confirmed, already on the second
 * step. Returns the cookie's token. Always a new draft: the caller must not
 * call this over one that is already in the browser.
 */
export async function googleDraft(ip: string, email: string, brief: string, locale: 'pt' | 'en', sendResume = true): Promise<string> {
  const { token, draft } = await createDraft(ip);
  const address = email.trim().toLowerCase(), text = brief.trim().slice(0, 300);
  await sql`update signup_drafts set email = ${address}, email_verified_at = now(), step = 2,
    data = ${sql.json(text ? { brief: text, briefLocale: locale } : {} as never)} where id = ${draft.id}`;
  if (sendResume) await emailResumeLink(address, token, locale);
  return token;
}

/** Email a time-limited alias, never the browser cookie. Reconfirming an
 * address revokes all previously issued links, even after subsequent saves. */
export async function emailResumeLink(email: string, token: string, locale: 'pt' | 'en'): Promise<boolean> {
  if (GRANT.test(token)) return false;
  const [proof] = await sql<(ResumeProof & { expires_at: Date })[]>`
    select tenant_id, email, email_verified_at, coalesce(token_hash,id) as current_hash, expires_at
    from signup_drafts where coalesce(token_hash,id) = ${sha256(token)}
      and email = ${email} and email_verified_at is not null and assisted_by is null and expires_at > now()`;
  if (!proof || !(await rateLimit(`resume:${email}`, 3, 86400))) return false;
  const { emailPlatform } = await import('./notify.ts');
  const expiry = Math.min(proof.expires_at.getTime(), Date.now() + 7 * 86400_000);
  const link = `${platformBaseUrl()}/criar/continuar/${resumeGrant(proof, expiry, 'd')}?lang=${locale}`;
  return locale === 'en'
    ? emailPlatform(email, 'signup_resume', `Continue creating your site (${config.platformName})`, [
      'Hello,', '', 'To pick up where you left off, on this or another phone or computer, use this link (valid for up to 7 days):', link,
      '', 'Don’t share it: anyone with the link can continue creating your site.', '', config.platformName,
    ].join('\n'))
    : emailPlatform(email, 'signup_resume', `Continue a criar o seu site (${config.platformName})`, [
      'Olá,', '', 'Para continuar a criar o seu site onde parou, neste ou noutro telemóvel ou computador, use este link (válido até 7 dias):', link,
      '', 'Não o partilhe: quem tiver o link pode continuar a criar o seu site.', '', config.platformName,
    ].join('\n'));
}

/** Saves one step's answers; the furthest step reached is remembered. */
/**
 * Saves part of the draft. The change is merged into the row as it is now (top-level keys; a key set to
 * undefined is removed), not written over it from the copy this request read: two saves arriving together
 * (a business detail, a photo, a chosen AI proposal) can't undo each other.
 * The owner's email always comes from the draft's own, never from the answers: a page
 * opened before the email changed can't bring the old one back.
 */
export async function saveDraftStep(d: Draft, patch: DraftData, reached: number): Promise<void> {
  const set: Record<string, unknown> = {}, unset: string[] = [];
  for (const [k, v] of Object.entries(patch)) { if (v === undefined) unset.push(k); else set[k] = v; }
  const merged = sql`((data || ${sql.json(set as never)}) - ${sql.array(unset)}::text[])`;
  const [row] = await sql<{ data: DraftData; step: number; email: string | null }[]>`
    update signup_drafts set step = greatest(step, ${reached}), updated_at = now(), expires_at = now() + interval '7 days',
      data = case when email is not null and ${merged} ? 'business' then jsonb_set(${merged}, '{business,owner_email}', to_jsonb(email)) else ${merged} end
    where id = ${d.id} returning data, step, email`;
  if (!row) return;
  d.data = row.data;
  d.step = isProved(d) ? row.step : 1;
  d.email = row.email;
}

/**
 * Makes an AI proposal the draft's design and words. The check that the
 * result was made from the draft's current details and the change itself
 * happen under one lock on the draft's row, so a business or photo save can't
 * land between them: it is either seen by the check (the result is stale) or
 * merges after this and leaves the choice in place.
 */
export async function chooseAiPick(draftId: string, baseHash: string, pick: AiPick): Promise<'ok' | 'stale' | 'gone'> {
  return sql.begin(async (tx) => {
    const [row] = await tx<Draft[]>`select * from signup_drafts where id = ${draftId} and expires_at > now() for update`;
    if (!row?.data.business) return 'gone';
    if (draftInputsHash(row) !== baseHash) return 'stale';
    const before = row.data.look ?? presetLook(row.data.business.trade);
    const patch = { look: { ...before, family: pick.family, scheme: pick.scheme }, ai: pick };
    await tx`update signup_drafts set data = data || ${tx.json(patch as never)}, step = greatest(step, 4), updated_at = now(), expires_at = now() + interval '7 days' where id = ${draftId}`;
    return 'ok';
  });
}

/**
 * A person's restricted list after the services changed. `identity` says what
 * each earlier service is called now; a service that is not in it is gone, even
 * when a different service now carries its old name. «All» stays «all».
 */
export function reconcileTeam(team: DraftTeam, names: string[], identity: Map<string, string>): DraftTeam {
  return { ...team, people: team.people.map((p) => {
    if (p.services === 'all') return p;
    const now = new Set(p.services.map((n) => identity.get(n)).filter((n) => n !== undefined));
    return { ...p, services: names.filter((n) => now.has(n)) };
  }) };
}

export interface TeamGaps { unassigned: string[]; idle: string[] }
/** What can't be booked as the draft stands: services nobody does, and people left with no service at all. */
export function teamGaps(data: DraftData): TeamGaps {
  const names = (data.services ?? []).map((s) => s.name_pt);
  const people = data.team?.people ?? [];
  if (!people.length) return { unassigned: [], idle: [] };
  const done = new Set<string>(), idle: string[] = [];
  let everything = false;
  for (const p of people) {
    if (p.services === 'all') { everything = true; continue; }
    const known = p.services.filter((n) => names.includes(n));
    if (!known.length) idle.push(p.name);
    for (const n of known) done.add(n);
  }
  return { unassigned: everything ? [] : names.filter((n) => !done.has(n)), idle };
}
export const hasGaps = (g: TeamGaps) => g.unassigned.length > 0 || g.idle.length > 0;

/** Which of the trade's suggested details the person has not saved themselves yet. */
export function unreviewed(data: DraftData): { services: boolean; hours: boolean } {
  const checked = data.checked ?? [];
  return { services: !checked.includes('servicos'), hours: !checked.includes('equipa') };
}
/**
 * Stands for the services, prices, durations and hours as they are now. Confirming
 * them on the publish page sends this back, so a confirmation only counts for what was shown.
 */
export function reviewKey(data: DraftData): string {
  const services = (data.services ?? []).map((s) => [s.name_pt, s.name_en, s.duration_min, s.price_eur]);
  const hours = WEEKDAYS.map((_, wd) => (data.team ? openShifts(data.team, wd) : []));
  return createHash('sha256').update(JSON.stringify([services, hours])).digest('hex').slice(0, 32);
}

/** When a weekday is open, in minutes after midnight: one stretch, two around lunch, none when closed. */
export function openShifts(team: DraftTeam, wd: number): [number, number][] {
  const h = team.hours[wd];
  if (!h) return [];
  const lunch = [13 * 60, 14 * 60];
  return team.lunch && h[0] < lunch[0] && h[1] > lunch[1] ? [[h[0], lunch[0]], [lunch[1], h[1]]] : [[h[0], h[1]]];
}

/**
 * Saves the services and, in the same locked step, carries each person's
 * restricted list over. `origins[i]` is the saved service that row i is ('' for
 * a new row): a row that changed name is a rename, a saved service no row
 * claims was removed, and a new row is nobody's yet, whatever it is called.
 * Each saved service can be claimed once; the row that kept the name wins.
 * A new service is not given to people who do only some services; the gaps
 * this leaves are returned and block publishing.
 *
 * `rev` is the services generation the form was made from. When the services
 * changed since, the origins describe a list that no longer exists: nothing is
 * saved and 'stale' is returned.
 */
export async function saveDraftServices(d: Draft, services: DraftService[], origins: string[], rev: number): Promise<TeamGaps | 'stale'> {
  return sql.begin(async (tx) => {
    const [row] = await tx<Draft[]>`select * from signup_drafts where id = ${d.id} for update`;
    if (!row) return 'stale';
    if ((row.data.servicesRev ?? 0) !== rev) { d.data = row.data; return 'stale'; }
    const current = new Set((row.data.services ?? []).map((s) => s.name_pt));
    const identity = new Map<string, string>();
    services.forEach((s, i) => { if (origins[i] === s.name_pt && current.has(s.name_pt)) identity.set(s.name_pt, s.name_pt); });
    services.forEach((s, i) => { const was = origins[i] ?? ''; if (was && current.has(was) && !identity.has(was)) identity.set(was, s.name_pt); });
    const patch: DraftData = { services, servicesRev: rev + 1 };
    if (row.data.team) patch.team = reconcileTeam(row.data.team, services.map((s) => s.name_pt), identity);
    const gaps = teamGaps({ ...row.data, ...patch });
    const checked = new Set<ChecklistItem>([...(row.data.checked ?? []), 'servicos']);
    if (hasGaps(gaps)) checked.delete('equipa');
    patch.checked = [...checked];
    const [saved] = await tx<{ data: DraftData; step: number }[]>`update signup_drafts set data = data || ${tx.json(patch as never)}, step = greatest(step, 4), updated_at = now(), expires_at = now() + interval '7 days' where id = ${d.id} returning data, step`;
    d.data = saved.data; d.step = saved.step;
    return gaps;
  });
}

/**
 * Saves the team if the services are still the ones its form listed (`rev`).
 * Ticks are names, and a name can mean another service after a rename, so a
 * team form made from an earlier list is refused rather than read against the new one.
 */
export async function saveDraftTeam(d: Draft, team: DraftTeam, rev: number): Promise<'ok' | 'stale'> {
  return sql.begin(async (tx) => {
    const [row] = await tx<Draft[]>`select * from signup_drafts where id = ${d.id} for update`;
    if (!row) return 'stale';
    const names = new Set((row.data.services ?? []).map((s) => s.name_pt));
    const unknown = team.people.some((p) => p.services !== 'all' && p.services.some((n) => !names.has(n)));
    if ((row.data.servicesRev ?? 0) !== rev || unknown || hasGaps(teamGaps({ ...row.data, team }))) { d.data = row.data; return 'stale'; }
    const patch: DraftData = { team, checked: [...new Set<ChecklistItem>([...(row.data.checked ?? []), 'equipa'])] };
    const [saved] = await tx<{ data: DraftData; step: number }[]>`update signup_drafts set data = data || ${tx.json(patch as never)}, step = greatest(step, 4), updated_at = now(), expires_at = now() + interval '7 days' where id = ${d.id} returning data, step`;
    d.data = saved.data; d.step = saved.step;
    return 'ok';
  });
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
  const look = { theme, palette: DIRECTION_INFO[theme].palettes[0], logo: '', cover: '', photos: [] };
  if (!config.siteFamiliesEnabled) return look;
  const [pick] = recommendFamilies({ type: PRESETS[trade].business_type, services: PRESETS[trade].services.length, staff: 1, photos: 0 });
  return { ...look, family: pick.family, scheme: starterScheme(pick.family, PRESETS[trade].business_type) };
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
  readonly code: 'incomplete' | 'slug' | 'limit' | 'providers' | 'review' | 'gone' | 'unverified' | 'changed';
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
  // The trade and location describe the business. Keep the name as its identity.
  const branded = config.siteFamiliesEnabled && isFamily(look.family) && !d.ai;
  const sections: Section[] = [
    section({ type: 'hero', variant: look.cover ? (theme === 'soft' ? 'split' : 'photo') : 'text', data: {
      ...(branded ? {
        kicker_pt: `${preset.pt} · ${b.city}`, kicker_en: `${preset.en} · ${b.city}`,
        headline_pt: b.name, headline_en: b.name,
      } : { headline_pt: fill(preset.headline.pt, vars), headline_en: fill(preset.headline.en, vars) }),
      intro_pt: d.brief && d.briefLocale !== 'en' ? d.brief : fill(preset.intro.pt, vars),
      intro_en: d.brief && d.briefLocale === 'en' ? d.brief : fill(preset.intro.en, vars), photo: look.cover || undefined, openings: true,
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
  if (branded) {
    // Keep an editable About section without publishing a duplicate booking invitation.
    const about = sections.find(s => s.type === 'about')!;
    about.visible = false;
  }
  const site = checkSite({ design: { direction: theme, palette: look.palette, font: DIRECTION_INFO[theme].fonts[0] }, pages: [{ id: 'home', slug: '', title_pt: 'Início', title_en: 'Home', sections }] }).site;
  if (!(config.siteFamiliesEnabled && isFamily(look.family))) return site;
  const themed = switchFamily(site, look.family, { scheme: look.scheme });
  // The chosen AI proposal, if it is still the chosen theme: its design and words on top of the starter.
  return d.ai && d.ai.family === look.family ? applyPick(themed, d.ai, [look.cover, ...photos].filter(Boolean)) : themed;
}

// --- AI proposals during sign-up ----------------------------------------------------------------
/** The starter site as the person has it now, the way an AI request sees it (no earlier AI pick). */
export function draftFields(d: Draft): SiteFields {
  const spec = draftSpec({ ...d, data: { ...d.data, ai: undefined, slug: d.data.slug || 'previa' } });
  return { name: spec.name, content: spec.site.content, theme: spec.site.theme as TenantTheme, site: spec.site.layout };
}

/**
 * What an AI result depends on: the business details, services, team, photos
 * and the introduction the person wrote. Picking a manual theme or a
 * different AI proposal does not change it; editing any of these does, and
 * then a result made before is stale and is not used.
 */
export function draftInputsHash(d: Draft): string {
  const look = d.data.look;
  const inputs = { b: d.data.business, s: d.data.services, t: d.data.team, p: [look?.cover ?? '', ...(look?.photos ?? [])], brief: d.data.brief ?? '', bl: d.data.briefLocale ?? '' };
  return createHash('sha256').update(JSON.stringify(inputs)).digest('hex').slice(0, 32);
}

export async function draftById(id: string): Promise<Draft | null> {
  const [d] = await sql<Draft[]>`select * from signup_drafts where id = ${id} and expires_at > now()`;
  return d ?? null;
}

/** The pick a proposal's site stands for. */
export function pickOf(site: SiteConfig): AiPick | null {
  const d = site.design as Partial<FamilyDesign>;
  if (!isFamily(d.family) || !d.scheme || !d.fontPair || !d.density) return null;
  const sections = site.pages[0]?.sections ?? [];
  const hero = sections.find((s) => s.type === 'hero'), about = sections.find((s) => s.type === 'about'), cta = sections.find((s) => s.type === 'cta');
  const texts: AiPick['texts'] = {};
  const take = (s: Section | undefined, pairs: [keyof AiPick['texts'], string][]) => {
    for (const [to, from] of pairs) { const v = s?.data[from]; if (typeof v === 'string' && v.trim()) texts[to] = v; }
  };
  take(hero, [['headline_pt', 'headline_pt'], ['headline_en', 'headline_en'], ['intro_pt', 'intro_pt'], ['intro_en', 'intro_en']]);
  take(about, [['about_pt', 'body_pt'], ['about_en', 'body_en']]);
  take(cta, [['cta_pt', 'title_pt'], ['cta_en', 'title_en']]);
  const photo = hero?.data.photo;
  return { family: d.family, scheme: d.scheme, fontPair: d.fontPair, density: d.density, hero: hero?.variant === 'photo' ? 'photo' : 'type', ...(typeof photo === 'string' ? { heroPhoto: photo } : {}), texts };
}

/**
 * Puts a pick on a starter site. Everything is checked again here: the theme,
 * palette, letters and spacing must belong together, every text must pass the
 * same rules as when the proposal was made, and a photo must be one of the
 * draft's own. Anything that does not is left as the starter has it.
 */
export function applyPick(site: SiteConfig, pick: AiPick, photos: string[]): SiteConfig {
  if (!isFamily(pick.family)) return site;
  let out = switchFamily(site, pick.family, {
    scheme: SCHEMES.includes(pick.scheme) ? pick.scheme : undefined,
    fontPair: PAIRS.includes(pick.fontPair) ? pick.fontPair : undefined,
    density: (DENSITIES as readonly string[]).includes(pick.density) ? pick.density : undefined,
  });
  const t = pick.texts ?? {};
  const use = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && !textProblem(v);
  const keep = new Set(photos);
  let heroDone = false, aboutDone = false, ctaDone = false;
  out = { ...out, pages: out.pages.map((p, i) => i ? p : ({ ...p, sections: p.sections.map((s): Section => {
    const data = { ...s.data };
    const set = (k: string, v: unknown) => { if (use(v)) data[k] = v.trim(); };
    if (s.type === 'hero' && !heroDone) {
      heroDone = true;
      set('headline_pt', t.headline_pt); set('headline_en', t.headline_en); set('intro_pt', t.intro_pt); set('intro_en', t.intro_en);
      if (typeof pick.heroPhoto === 'string' && keep.has(pick.heroPhoto)) data.photo = pick.heroPhoto;
      const want = pick.hero === 'photo' && data.photo ? 'photo' : 'type';
      return { ...s, data, variant: siteVariants(out, 'hero').includes(want) ? want : s.variant };
    }
    if (s.type === 'about' && !aboutDone) { aboutDone = true; set('body_pt', t.about_pt); set('body_en', t.about_en); return { ...s, data }; }
    if (s.type === 'cta' && !ctaDone) { ctaDone = true; set('title_pt', t.cta_pt); set('title_en', t.cta_en); return { ...s, data }; }
    return s;
  }) })) };
  const checked = checkSite(out);
  return checked.problems.length ? site : checked.site;
}

/** The business described the same way as a client file, so applyClient can create it. */
export function draftSpec(d: Draft): ClientSpec {
  const { business: b, services, team, look, slug } = d.data;
  if (!b || !services?.length || !team?.people.length || !look || !slug) throw new SignupError('incomplete');
  const palette = PALETTES[look.palette] ?? PALETTES[DIRECTION_INFO[directionOf(look.theme)].palettes[0]];
  const layout = starterSite({ ...d.data, business: b, look });
  const colours = layout.design.family ? familyTheme(layout.design as FamilyDesign) : { ink: palette.ink, paper: palette.paper, accent: palette.accent, soft: palette.soft, palette: look.palette };
  const shifts = (wd: number) => openShifts(team, wd).map(([from, to]): [number, number, number] => [wd, from, to]);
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
        city: b.city, phone: b.phone, whatsapp: b.whatsapp, email: b.public_email ?? '',
        instagram: b.instagram, legal_name: b.name,
      },
      theme: { ...colours, font: layout.design.font, ...(look.logo ? { logo_file: look.logo } : {}) },
      layout,
      images: { logo: null, paths: [], focal: {} },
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
 * assisted sign-ups email the owner a link to choose their password instead,
 * and another to confirm their email. Self-serve owners confirmed theirs
 * during the sign-up: the transaction checks that on the draft's row.
 *
 * Suggested services or hours the person never saved are not published on their
 * behalf: `reviewed` must then be the reviewKey of what they confirmed.
 */
export async function publishDraft(d: Draft, reviewed = ''): Promise<Published> {
  const spec = draftSpec(d);
  // A service nobody does could never be booked, and a person with no service has an empty diary.
  if (hasGaps(teamGaps(d.data))) throw new SignupError('providers');
  const pending = unreviewed(d.data);
  if ((pending.services || pending.hours) && reviewed !== reviewKey(d.data)) throw new SignupError('review');
  if ((await checkSlug(spec.slug)) !== 'ok') throw new SignupError('slug');
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from tenants t join users u on u.tenant_id = t.id and u.role = 'owner'
    where lower(u.email) = ${spec.owner.email} and t.created_via <> 'file' and t.created_at > now() - interval '1 day'`;
  if (n >= PER_EMAIL_PER_DAY && !d.assisted_by) throw new SignupError('limit');

  const via = d.assisted_by ? 'assisted' : 'self';
  try {
    await applyClient(spec, { signup: { tenantId: d.tenant_id, draftId: d.id, via, terms: { terms: TERMS_VERSION, dpa: DPA_VERSION }, data: d.data } });
  } catch (err) {
    if (err instanceof DraftClaimError) throw new SignupError(err.code);
    // Two sign-ups asked for the same address at the same moment: the other one got it.
    if (isUniqueViolation(err) && ['tenants', 'tenant_domains'].includes((err as { table_name?: string }).table_name ?? '')) throw new SignupError('slug');
    throw err;
  }
  const [owner] = await sql<{ id: string }[]>`select id from users where tenant_id = ${d.tenant_id} and role = 'owner' limit 1`;
  const base = tenantBaseUrl({ slug: spec.slug, primary_domain: null });
  const verify = via === 'assisted' ? await createToken(d.tenant_id, owner.id, 'verify', 30 * 86400) : null;
  let loginUrl: string | null = null;
  let emailLogin: string | null = null;
  if (via === 'self') {
    loginUrl = `${base}/admin/entrar/${await createToken(d.tenant_id, owner.id, 'login', 5 * 60)}`;
    // The welcome email signs in too (once, within 7 days), from whichever browser opens it.
    emailLogin = `${base}/admin/entrar/${await createToken(d.tenant_id, owner.id, 'magic', 7 * 86400)}`;
  }
  const setPassword = via === 'assisted' ? await createToken(d.tenant_id, owner.id, 'set_password', 7 * 86400) : null;
  if (d.assisted_by) await sql`insert into audit_log (tenant_id, action, details) values (${d.tenant_id}, 'signup.assisted', ${sql.json({ founder: d.assisted_by })})`;
  invalidateTenantCache();

  const { emailAccount } = await import('./notify.ts');
  const tenant = { id: d.tenant_id };
  const lines = [
    `Olá ${spec.owner.name},`, '',
    setPassword ? `O site de ${spec.name} está pronto. Entre no painel e aceite os termos de serviço e o acordo de tratamento de dados para ativar o site e as marcações.`
      : `O site de ${spec.name} já está online: ${base}`,
    ...(setPassword ? ['', 'Para entrar no painel, escolha a sua palavra-passe (link válido 7 dias):', `${base}/admin/palavra-passe/${setPassword}`] : []),
    ...(emailLogin ? ['', 'Para entrar no painel (link válido 7 dias, uma vez):', emailLogin] : []),
    ...(verify ? ['', 'Confirme o seu email para o site aparecer no Google:', `${platformBaseUrl()}/verificar/${verify}`] : []),
    '', `Pode entrar no painel em ${base}/admin, ou pedir um link em ${platformBaseUrl()}/entrar.`, '', config.platformName,
  ];
  await emailAccount(tenant, spec.owner.email, 'welcome', setPassword ? `${spec.name}: ative o seu site` : `${spec.name}: o seu site está online`, lines.join('\n'));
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
export async function emailSignInLinks(email: string, locale: 'pt' | 'en'): Promise<number> {
  const owners = await sql<{ user_id: string; tenant_id: string; slug: string; name: string }[]>`
    select u.id as user_id, t.id as tenant_id, t.slug, t.name
    from users u join tenants t on t.id = u.tenant_id
    where lower(u.email) = ${email.toLowerCase()} and t.status <> 'suspended' order by t.name limit 50`;
  const drafts = await resumeChoices(email, locale);
  if (!owners.length && !drafts.length) return 0;
  const { emailAccount, emailPlatform } = await import('./notify.ts');
  const en = locale === 'en';
  const lines: string[] = [];
  if (owners.length) {
    lines.push(en ? 'Open your dashboard. Each link works once and expires in 30 minutes.' : 'Entre no painel. Cada link é válido durante 30 minutos e só pode ser usado uma vez.', '');
    for (const o of owners) {
      const base = tenantBaseUrl({slug:o.slug, primary_domain:null});
      lines.push(`${o.name}: ${base}/admin/entrar/${await createToken(o.tenant_id, o.user_id, 'magic', 30 * 60)}?lang=${locale}`);
    }
  }
  if (drafts.length) {
    lines.push('', en ? 'Continue your website before your draft expires. Keep these links private.' : 'Continue a criar o site antes de o rascunho expirar. Não partilhe estes links.', '');
    for (const d of drafts) lines.push(`${d.name}: ${d.url}`);
  }
  const subject = en ? `Sign in to ${config.platformName}` : `Entrar na ${config.platformName}`;
  const text = [...lines, '', en ? 'If you didn’t request this email, you can ignore it.' : 'Se não pediu este email, pode ignorá-lo.'].join('\n');
  if (owners.length) await emailAccount({id:owners[0].tenant_id}, email, 'magic_link', subject, text);
  else await emailPlatform(email, 'signup_resume', subject, text);
  return owners.length + drafts.length;
}

// --- Housekeeping ----------------------------------------------------------------------
/**
 * Abandoned drafts go after 7 days, photos included. Signed-up businesses
 * whose owner never confirmed their email get a reminder on day 10 and are
 * never suspended before day 14, four days after provider acceptance or any later grace deadline.
 */
export async function jobSignupHousekeeping(): Promise<{ drafts: number; warned: number; suspended: number }> {
  const drafts = await sql<{ id: string; tenant_id: string }[]>`select id, tenant_id from signup_drafts where expires_at < now() limit 100`;
  for (const d of drafts) {
    await deleteDraftMedia(d.id, d.tenant_id);
    await sql`delete from signup_drafts where id = ${d.id}`;
  }
  const candidates = await sql<{id:string}[]>`select id from tenants
    where created_via<>'file' and status<>'suspended' and email_verified_at is null
      and verify_warned_at is null and created_at<now()-interval '10 days'`;
  let warned=0;
  for (const {id} of candidates) {
    try {
      if (await sendVerificationWarning(id) === 'accepted') warned++;
    } catch {
      log.warn('Verification warning interrupted', { tenant: id });
    }
  }
  const suspended = await sql`
    update tenants set status = 'suspended', suspended_reason = 'unverified', suspended_from = status, updated_at = now()
    where created_via <> 'file' and email_verified_at is null and status <> 'suspended' and created_at < now() - interval '14 days'
      and verify_warned_at is not null and verify_warned_at < now() - interval '96 hours'
      and (verify_grace_until is null or verify_grace_until < now())
      and (select n.status from notifications n where n.tenant_id=tenants.id
        and n.template='verify_reminder' order by n.created_at desc limit 1)='accepted'`;
  if (suspended.count) invalidateTenantCache();
  return { drafts: drafts.length, warned, suspended: suspended.count };
}

export async function sendVerificationWarning(id: string, retry?: { attempt: string; founder: string }) {
  const { verificationReminder } = await import('./notify.ts');
  return verificationReminder(id, async (t, tx) =>{
    const link = `${platformBaseUrl()}/verificar/${await createToken(id,t.user_id,'verify',30*86400, tx)}`;
    const en=t.locale==='en';
    const deadline=new Intl.DateTimeFormat(en?'en-GB':'pt-PT',{
      timeZone:'Europe/Lisbon',dateStyle:'long',timeStyle:'short',
    }).format(t.deadline);
    const notice=en
      ? `Confirm your email to keep your website online. Without confirmation, it may be suspended from ${deadline} (Lisbon time).`
      : `Confirme o seu email para manter o site online. Sem confirmação, o site pode ser suspenso a partir de ${deadline} (hora de Lisboa).`;
    return {subject:t.name+(en?': confirm your email':': confirme o seu email'),
      text:[notice,'',en?'Confirm here:':'Confirme aqui:',link,'',config.platformName].join('\n')};
  }, retry);
}
