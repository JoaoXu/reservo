// Sets up a business from a client file (clients/<slug>.json): the tenant,
// its site, services, team, working hours and owner login. Idempotent:
// applying the same file twice changes nothing, so it doubles as "update".
//
// Services and staff are matched by name (name_pt / name). Ones missing from
// the file are deactivated, never deleted: past bookings still point at them.
// Payment keys are secrets and never live in the file; they are entered in
// the dashboard.
import { TRIAL_DAYS } from './plans.ts';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { sql, type Tx } from '../db.ts';
import { sniffImage } from '../lib/images.ts';
import { addMedia, contentFileName } from './media.ts';
import { config } from '../config.ts';
import { hashPassword, randomToken } from '../lib/crypto.ts';
import { BUSINESS_TYPES, invalidateTenantCache, type BusinessType, type SiteConfig, type TenantContent, type TenantTheme } from './tenants.ts';
import { checkSite, draftVersion, normalizeSite, publishFields, publishedVersion, sameFields, type SiteFields } from './sites.ts';
import { mapSectionPhotos, sectionPhotos } from './sections.ts';
import { FAMILY_INFO, familyDesignOf, familyTheme } from './families.ts';
import { DIRECTIONS, DIRECTION_INFO, FONT_PAIRS, LEGACY_FONT, LEGACY_THEME, PALETTES, contrastProblems, directionOf, fontPairFor, type Direction } from './design.ts';

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
type Weekday = (typeof WEEKDAYS)[number];

export interface ServiceSpec {
  category: string; category_en: string;
  name_pt: string; name_en: string;
  description_pt: string; description_en: string;
  duration_min: number; buffer_min: number; price_cents: number;
}

export interface StaffSpec {
  name: string;
  title_pt: string; title_en: string; bio_pt: string; bio_en: string;
  /** Image path, relative to the client file. */
  photo: string | null;
  /** name_pt of each service this person does. */
  services: string[];
  /** weekday (0 = Sunday) -> shifts in minutes after midnight */
  hours: [number, number, number][];
}

export interface ClientSpec {
  slug: string;
  name: string;
  business_type: BusinessType;
  status: 'demo' | 'trial' | 'active' | null;
  default_locale: 'pt' | 'en';
  timezone: string;
  /** password: demo businesses only, so their login can be published. */
  owner: { email: string; name: string; password: string | null };
  notify_owner_email: string;
  booking: { slot_interval_min: number; min_lead_min: number; max_advance_days: number; cancel_window_hours: number };
  payments: {
    payment_mode: 'none' | 'deposit' | 'full'; deposit_percent: number; pay_at_studio_allowed: boolean;
    payment_provider: 'none' | 'mock' | 'stripe';
  };
  site: {
    content: TenantContent; theme: TenantTheme;
    /** Pages and sections; photo fields hold image paths until applied. */
    layout: SiteConfig;
    /** Image paths relative to the client file, uploaded on apply. */
    images: { logo: string | null; paths: string[]; /** Framing per image path: the point (percent) that stays in view when a photo is cropped. */ focal: Record<string, [number, number]> };
  };
  services: ServiceSpec[];
  staff: StaffSpec[];
}

export class SpecError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid client file:\n  ${problems.join('\n  ')}`);
    this.problems = problems;
  }
}

// --- Parsing ------------------------------------------------------------------
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

class Reader {
  readonly problems: string[] = [];

  obj(o: Obj, key: string, path: string, required = true): Obj {
    const v = o[key];
    if (v === undefined && !required) return {};
    if (!isObj(v)) { this.problems.push(`${path}${key}: must be an object`); return {}; }
    return v;
  }
  arr(o: Obj, key: string, path: string): unknown[] {
    const v = o[key];
    if (!Array.isArray(v)) { this.problems.push(`${path}${key}: must be a list`); return []; }
    return v;
  }
  str(o: Obj, key: string, path: string, opts: { max?: number; required?: boolean; pattern?: RegExp; hint?: string } = {}): string {
    const { max = 500, required = false, pattern, hint } = opts;
    const v = o[key];
    if (v === undefined || v === null || v === '') {
      if (required) this.problems.push(`${path}${key}: required`);
      return '';
    }
    if (typeof v !== 'string') { this.problems.push(`${path}${key}: must be text`); return ''; }
    const s = v.trim();
    if (s.length > max) this.problems.push(`${path}${key}: longer than ${max} characters`);
    if (pattern && s && !pattern.test(s)) this.problems.push(`${path}${key}: ${hint ?? 'invalid format'}`);
    return s;
  }
  int(o: Obj, key: string, path: string, min: number, max: number, fallback?: number): number {
    const v = o[key];
    if (v === undefined && fallback !== undefined) return fallback;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
      this.problems.push(`${path}${key}: must be a whole number from ${min} to ${max}`);
      return fallback ?? min;
    }
    return v;
  }
  oneOf<T extends string>(o: Obj, key: string, path: string, allowed: readonly T[], fallback?: T): T {
    const v = o[key];
    if (v === undefined && fallback !== undefined) return fallback;
    if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
      this.problems.push(`${path}${key}: must be one of ${allowed.join(', ')}`);
      return fallback ?? allowed[0];
    }
    return v as T;
  }
  bool(o: Obj, key: string, path: string, fallback: boolean): boolean {
    const v = o[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'boolean') { this.problems.push(`${path}${key}: must be true or false`); return fallback; }
    return v;
  }
}

const HTTPS = /^https:\/\/[^\s]+$/i;
// A path next to the client file, e.g. "mare/sala.jpg". No absolute paths or "..".
const IMAGE_PATH = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[\w./-]+\.(jpe?g|png|webp)$/i;
const IMAGE_HINT = 'must be an image path next to the client file, e.g. "mare/room.jpg" (.jpg, .png or .webp)';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEX = /^#[0-9a-f]{6}$/i;
const SHIFT = /^([01]\d|2[0-4]):([0-5]\d)-([01]\d|2[0-4]):([0-5]\d)$/;

// Business details. Texts shown on the site (headline, about...) live in the pages' sections.
const CONTENT_FIELDS: [Exclude<keyof TenantContent, 'mobile' | 'address_private'>, number, RegExp?, string?][] = [
  ['policy_pt', 2000], ['policy_en', 2000], ['address', 120], ['postal_code', 12], ['city', 60],
  ['map_url', 500, HTTPS, 'must be an https link'], ['phone', 30], ['whatsapp', 30, /^\+\d{8,15}$/, 'must be +<country code><number>, digits only'],
  ['email', 120, EMAIL, 'must be an email address'], ['instagram', 40],
  ['legal_name', 120], ['nif', 12, /^\d{9}$/, 'must be 9 digits'],
];

/** Validates a parsed client file. Throws SpecError listing every problem. */
export function parseClientSpec(raw: unknown): ClientSpec {
  if (!isObj(raw)) throw new SpecError(['the file must contain a JSON object']);
  const r = new Reader();

  const slug = r.str(raw, 'slug', '', { required: true, max: 41, pattern: /^[a-z0-9][a-z0-9-]{1,40}$/, hint: 'lowercase letters, digits and dashes' });
  const name = r.str(raw, 'name', '', { required: true, max: 80 });
  const business_type = r.oneOf(raw, 'business_type', '', BUSINESS_TYPES);
  const status = raw.status === undefined ? null : r.oneOf(raw, 'status', '', ['demo', 'trial', 'active'] as const);
  const default_locale = r.oneOf(raw, 'default_locale', '', ['pt', 'en'] as const, 'pt');
  const timezone = r.str(raw, 'timezone', '', { max: 60 }) || 'Europe/Lisbon';
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { r.problems.push(`timezone: unknown time zone ${timezone}`); }

  const o = r.obj(raw, 'owner', '');
  const owner = {
    email: r.str(o, 'email', 'owner.', { required: true, max: 120, pattern: EMAIL, hint: 'must be an email address' }).toLowerCase(),
    name: r.str(o, 'name', 'owner.', { required: true, max: 80 }),
    password: r.str(o, 'password', 'owner.', { max: 100 }) || null,
  };
  if (owner.password && status !== 'demo') r.problems.push('owner.password: only allowed with "status": "demo" (real owners get a one-time password)');
  if (owner.password && owner.password.length < 10) r.problems.push('owner.password: at least 10 characters');
  const notify_owner_email = r.str(raw, 'notify_owner_email', '', { max: 120, pattern: EMAIL, hint: 'must be an email address' }) || owner.email;

  const b = r.obj(raw, 'booking', '', false);
  const interval = b.slot_interval_min ?? 15;
  if (![10, 15, 20, 30, 60].includes(interval as number)) r.problems.push('booking.slot_interval_min: must be 10, 15, 20, 30 or 60');
  const booking = {
    slot_interval_min: interval as number,
    min_lead_min: r.int(b, 'min_lead_hours', 'booking.', 0, 72, 2) * 60,
    max_advance_days: r.int(b, 'max_advance_days', 'booking.', 1, 365, 60),
    cancel_window_hours: r.int(b, 'cancel_window_hours', 'booking.', 0, 168, 24),
  };

  const p = r.obj(raw, 'payments', '', false);
  const payments = {
    payment_mode: r.oneOf(p, 'mode', 'payments.', ['none', 'deposit', 'full'] as const, 'deposit'),
    deposit_percent: r.int(p, 'deposit_percent', 'payments.', 1, 100, 30),
    pay_at_studio_allowed: r.bool(p, 'pay_at_studio_allowed', 'payments.', false),
    // 'stripe' only takes effect once the owner has connected their Stripe account in the dashboard.
    payment_provider: r.oneOf(p, 'provider', 'payments.', ['none', 'mock', 'stripe'] as const, 'none'),
  };
  if (payments.payment_provider === 'mock' && status !== 'demo') r.problems.push('payments.provider: "mock" is only allowed with "status": "demo"');

  const s = r.obj(raw, 'site', '');
  const c = r.obj(s, 'content', 'site.');
  const content: TenantContent = {};
  for (const [key, max, pattern, hint] of CONTENT_FIELDS) {
    const v = r.str(c, key, 'site.content.', { max, pattern, hint });
    if (v) content[key] = v;
  }
  for (const flag of ['mobile', 'address_private'] as const) {
    if (c[flag] === true) content[flag] = true;
    else if (c[flag] !== undefined && c[flag] !== false) r.problems.push(`site.content.${flag}: must be true or false`);
  }
  for (const k of Object.keys(c)) if (k !== 'mobile' && k !== 'address_private' && !CONTENT_FIELDS.some(([f]) => f === k)) r.problems.push(`site.content.${k}: unknown field`);
  // "direction" (or, in older files, "theme" with its old names).
  const rawDirection = s.direction !== undefined ? s.direction : s.theme;
  const known = (DIRECTIONS as readonly string[]).includes(rawDirection as string) || (typeof rawDirection === 'string' && rawDirection in LEGACY_THEME);
  if (rawDirection !== undefined && !known) r.problems.push(`site.direction: must be one of ${DIRECTIONS.join(', ')}`);
  const direction: Direction = rawDirection === undefined || !known
    ? (business_type === 'barber' ? 'dark' : business_type === 'massage' ? 'organic' : 'soft')
    : directionOf(rawDirection);
  const t = r.obj(s, 'look', 'site.', false);
  // A preset palette (the theme's first by default), optionally with colours overridden; custom colours must stay readable.
  const palette = r.oneOf(t, 'palette', 'site.look.', [...Object.keys(PALETTES), 'custom'], DIRECTION_INFO[direction].palettes[0]);
  const base = PALETTES[palette] ?? PALETTES[DIRECTION_INFO[direction].palettes[0]];
  const colours = { ink: base.ink, paper: base.paper, accent: base.accent, soft: base.soft };
  let customised = false;
  for (const k of ['ink', 'paper', 'accent', 'soft'] as const) {
    const v = r.str(t, k, 'site.look.', { pattern: HEX, hint: 'must be a colour like #1d3a35' });
    if (v && HEX.test(v) && v.toLowerCase() !== colours[k]) { colours[k] = v.toLowerCase(); customised = true; }
  }
  for (const { rule, ratio } of contrastProblems(colours)) {
    r.problems.push(`site.look: ${rule.en} has contrast ${ratio.toFixed(1)}:1, needs at least 4.5:1 (${rule.a} ${colours[rule.a]} vs ${rule.b} ${colours[rule.b]})`);
  }
  const fontIn = t.font === undefined ? undefined : r.oneOf(t, 'font', 'site.look.', [...FONT_PAIRS, ...Object.keys(LEGACY_FONT)]);
  const font = fontPairFor(direction, fontIn);
  if (fontIn !== undefined && font !== (LEGACY_FONT[fontIn] ?? fontIn)) r.problems.push(`site.look.font: the ${direction} direction uses ${DIRECTION_INFO[direction].fonts.join(' or ')}`);
  // "family" puts the site on a design family (schema 3): its palette ("scheme"), font pair, density and optional brand colour.
  const famProblems: string[] = [];
  const fam = s.family === undefined ? null
    : familyDesignOf({ family: s.family, scheme: t.scheme, fontPair: t.fontPair, density: t.density, accent: t.accent }, famProblems);
  for (const fp of famProblems) r.problems.push(`site.${fp.replace(/^design\.family/, 'family').replace(/^design\./, 'look.')}`);
  const theme: TenantTheme = fam ? { ...familyTheme(fam), font: fontPairFor(FAMILY_INFO[fam.family].legacy, undefined) } : { ...colours, palette: customised ? 'custom' : palette, font };
  const logo = r.str(t, 'logo', 'site.look.', { pattern: IMAGE_PATH, hint: IMAGE_HINT }) || null;

  // Pages and sections, checked by the same rules as the dashboard; photo fields are image paths here.
  if (!Array.isArray(s.pages)) r.problems.push('site.pages: must be a list of pages, the home page first');
  // Sections without an id get one from their page, type and position, so
  // applying the same file again finds the same site (and publishes nothing).
  const pagesIn = (Array.isArray(s.pages) ? s.pages : []).map((p, i) => {
    if (!isObj(p) || !Array.isArray(p.sections)) return p;
    const n = new Map<string, number>();
    return { id: i ? `p${i}` : 'home', ...p, sections: p.sections.map((x) => {
      if (!isObj(x) || typeof x.id === 'string' || typeof x.type !== 'string') return x;
      const base = `${i ? `p${i}-` : ''}${x.type.replace(/_/g, '-')}`.slice(0, 20);
      n.set(base, (n.get(base) ?? 0) + 1);
      return { ...x, id: n.get(base)! > 1 ? `${base}-${n.get(base)}` : base };
    }) };
  });
  const checked = checkSite({ design: fam ? { ...fam } : { direction, palette: theme.palette, font }, pages: pagesIn }, { isPhoto: (v) => IMAGE_PATH.test(v), strict: true });
  for (const p of checked.problems) r.problems.push(`site.${p}${/not a photo/.test(p) ? ` (${IMAGE_HINT})` : ''}`);
  const layout = checked.site;
  for (const [i, page] of layout.pages.entries()) {
    for (const [j, sec] of page.sections.entries()) {
      if (sec.type === 'team' && (sec.data.staff as string[] | undefined)?.length) r.problems.push(`site.pages[${i}].sections[${j}].data.staff: not supported in client files (the section shows the whole team)`);
    }
  }
  const paths = [...new Set(layout.pages.flatMap((p) => p.sections.flatMap(sectionPhotos)))];
  // "focal": { "<image path>": [x, y] }, the point of each photo that stays in view when it is cropped.
  const focal: Record<string, [number, number]> = {};
  for (const [path, at] of Object.entries(r.obj(s, 'focal', 'site.', false))) {
    const ok = Array.isArray(at) && at.length === 2 && at.every((n) => Number.isInteger(n) && n >= 0 && n <= 100);
    if (!ok) r.problems.push(`site.focal.${path}: must be [x, y], each from 0 to 100`);
    else if (!paths.includes(path)) r.problems.push(`site.focal.${path}: not a photo used on the site`);
    else focal[path] = at as [number, number];
  }

  const services: ServiceSpec[] = r.arr(raw, 'services', '').map((x, i) => {
    const at = `services[${i}].`;
    const v = isObj(x) ? x : (r.problems.push(`services[${i}]: must be an object`), {} as Obj);
    const price = v.price_eur;
    if (typeof price !== 'number' || !(price >= 0) || price > 10000 || Math.abs(price * 100 - Math.round(price * 100)) > 1e-6) {
      r.problems.push(`${at}price_eur: must be a number of euros, e.g. 55 or 55.5`);
    }
    return {
      category: r.str(v, 'category', at, { max: 60 }),
      category_en: r.str(v, 'category_en', at, { max: 60 }),
      name_pt: r.str(v, 'name_pt', at, { required: true, max: 80 }),
      name_en: r.str(v, 'name_en', at, { max: 80 }),
      description_pt: r.str(v, 'description_pt', at, { max: 400 }),
      description_en: r.str(v, 'description_en', at, { max: 400 }),
      duration_min: r.int(v, 'duration_min', at, 5, 600),
      buffer_min: r.int(v, 'buffer_min', at, 0, 120, 0),
      price_cents: typeof price === 'number' ? Math.round(price * 100) : 0,
    };
  });
  const serviceNames = new Set<string>();
  for (const [i, sv] of services.entries()) {
    if (serviceNames.has(sv.name_pt)) r.problems.push(`services[${i}].name_pt: "${sv.name_pt}" appears twice`);
    serviceNames.add(sv.name_pt);
  }

  const staffNames = new Set<string>();
  const staff: StaffSpec[] = r.arr(raw, 'staff', '').map((x, i) => {
    const at = `staff[${i}].`;
    const v = isObj(x) ? x : (r.problems.push(`staff[${i}]: must be an object`), {} as Obj);
    const nm = r.str(v, 'name', at, { required: true, max: 80 });
    if (staffNames.has(nm)) r.problems.push(`${at}name: "${nm}" appears twice`);
    staffNames.add(nm);
    let does: string[] = [];
    if (v.services === 'all') does = [...serviceNames];
    else if (Array.isArray(v.services)) {
      for (const sn of v.services) {
        if (typeof sn !== 'string' || !serviceNames.has(sn)) r.problems.push(`${at}services: "${String(sn)}" is not a service name_pt in this file`);
        else does.push(sn);
      }
    } else r.problems.push(`${at}services: must be "all" or a list of service names (name_pt)`);
    const hours: [number, number, number][] = [];
    const h = r.obj(v, 'hours', at);
    for (const [day, shifts] of Object.entries(h)) {
      const wd = WEEKDAYS.indexOf(day as Weekday);
      if (wd < 0) { r.problems.push(`${at}hours.${day}: use ${WEEKDAYS.join(', ')}`); continue; }
      if (!Array.isArray(shifts)) { r.problems.push(`${at}hours.${day}: must be a list like ["10:00-13:00", "14:00-19:00"]`); continue; }
      for (const sh of shifts) {
        const m = typeof sh === 'string' ? SHIFT.exec(sh) : null;
        const start = m ? Number(m[1]) * 60 + Number(m[2]) : 0, end = m ? Number(m[3]) * 60 + Number(m[4]) : 0;
        if (!m || end <= start || end > 1440) { r.problems.push(`${at}hours.${day}: "${String(sh)}" must look like "10:00-13:00"`); continue; }
        hours.push([wd, start, end]);
      }
    }
    return {
      name: nm,
      title_pt: r.str(v, 'title_pt', at, { max: 120 }), title_en: r.str(v, 'title_en', at, { max: 120 }),
      bio_pt: r.str(v, 'bio_pt', at, { max: 600 }), bio_en: r.str(v, 'bio_en', at, { max: 600 }),
      photo: r.str(v, 'photo', at, { pattern: IMAGE_PATH, hint: IMAGE_HINT }) || null,
      services: does,
      hours,
    };
  });

  if (r.problems.length) throw new SpecError(r.problems);
  return { slug, name, business_type, status, default_locale, timezone, owner, notify_owner_email, booking, payments, site: { content, theme, layout, images: { logo, paths, focal } }, services, staff };
}

// --- Applying -------------------------------------------------------------------
export interface ApplyOptions {
  /** Extra hostnames for this business (e.g. the load balancer's, for testing). */
  extraDomains?: string[];
  /** Password for a newly created owner; random (and reported) if omitted. */
  ownerPassword?: string;
  /** Replace the site even if the owner has published their own edits since. */
  overwriteSite?: boolean;
  dryRun?: boolean;
  /** Directory image paths are relative to (the client file's). */
  baseDir?: string;
  /**
   * The sign-up wizard: the business gets the id reserved by its draft, the
   * draft's photos (already in the library under that id) become its own, and
   * photo fields hold library file names instead of paths.
   */
  signup?: {
    tenantId: string; draftId: string; via: 'self' | 'assisted'; terms: { terms: string; dpa: string };
    /** The draft's answers the spec was made from: refused if they have changed since. */
    data: unknown;
  };
}

/** Why a sign-up draft can't become a business; nothing was created. */
export class DraftClaimError extends Error {
  readonly code: 'gone' | 'unverified' | 'changed' | 'slug';
  constructor(code: DraftClaimError['code']) { super(code); this.code = code; }
}

export interface ApplyResult {
  tenantId: string;
  created: boolean;
  changes: string[];
  warnings: string[];
  /** Set only when a new owner login was created with a random password. */
  ownerPassword?: string;
}

class DryRun extends Error {
  readonly result: ApplyResult;
  constructor(result: ApplyResult) { super('dry run'); this.result = result; }
}

// Versions made by setup tooling, as opposed to an owner editing in the dashboard.
const TOOLING = new Set(['tenant:apply', 'tenant:create', 'migration']);

export async function applyClient(spec: ClientSpec, opts: ApplyOptions = {}): Promise<ApplyResult> {
  try {
    const result = await sql.begin(async (tx) => {
      const res: ApplyResult = { tenantId: '', created: false, changes: [], warnings: [] };
      if (opts.signup) await claimDraft(tx, spec, opts.signup);
      res.tenantId = await upsertTenant(tx, spec, res, opts.signup);
      await ensureDomains(tx, spec, res, opts.extraDomains ?? []);
      if (opts.signup) await tx`update media set tenant_id = ${res.tenantId}, draft_id = null where draft_id = ${opts.signup.draftId}`;
      const files = opts.signup ? new Map<string, string>() : await uploadImages(tx, spec, res, opts.baseDir ?? '.', !!opts.dryRun);
      await applySite(tx, spec, res, !!opts.overwriteSite, files);
      const serviceIds = await applyServices(tx, spec, res);
      await applyStaff(tx, spec, res, serviceIds, files, !!opts.signup);
      await ensureOwner(tx, spec, res, opts.ownerPassword, !!opts.signup);
      if (opts.signup) {
        // A proposal still being written for this draft has nowhere to go: end it (its cost stays counted).
        await tx`update ai_jobs set status = 'cancelled', finished_at = now(), lease_until = null where draft_id = ${opts.signup.draftId} and status in ('queued', 'running')`;
        // Gone with the same commit, so a draft is published once.
        await tx`delete from signup_drafts where id = ${opts.signup.draftId}`;
      }
      if (opts.dryRun) throw new DryRun(res);
      return res;
    });
    invalidateTenantCache();
    return result;
  } catch (err) {
    if (err instanceof DryRun) return err.result;
    throw err;
  }
}

/**
 * Locks the draft and checks, on the row itself, that it may become this
 * business: still there, its email confirmed (or started by a founder in
 * /ops), that email the owner's, and the same answers the spec was made from.
 */
async function claimDraft(tx: Tx, spec: ClientSpec, signup: NonNullable<ApplyOptions['signup']>): Promise<void> {
  const [d] = await tx<{ tenant_id: string; email: string | null; email_verified_at: Date | null; assisted_by: string | null; same: boolean }[]>`
    select tenant_id, email, email_verified_at, assisted_by, data = ${tx.json(signup.data as never)}::jsonb as same
    from signup_drafts where id = ${signup.draftId} and expires_at > now() for update`;
  if (!d || d.tenant_id !== signup.tenantId) throw new DraftClaimError('gone');
  if (signup.via !== (d.assisted_by ? 'assisted' : 'self') || (!d.assisted_by && !d.email_verified_at)) throw new DraftClaimError('unverified');
  if (!d.same || !d.email || spec.owner.email !== d.email || spec.notify_owner_email !== d.email) throw new DraftClaimError('changed');
}

async function upsertTenant(tx: Tx, spec: ClientSpec, res: ApplyResult, signup?: ApplyOptions['signup']): Promise<string> {
  const fields = {
    business_type: spec.business_type,
    default_locale: spec.default_locale,
    timezone: spec.timezone,
    notify_owner_email: spec.notify_owner_email,
    ...spec.booking,
    ...spec.payments,
    ...(spec.status ? { status: spec.status } : {}),
  };
  const [existing] = await tx<Record<string, unknown>[]>`select * from tenants where slug = ${spec.slug}`;
  // A sign-up only ever creates: an address taken in the meantime is never someone else's business to update.
  if (existing && signup) throw new DraftClaimError('slug');
  if (!existing) {
    // A self-serve owner confirmed their email during the sign-up (claimDraft checked it). An assisted one
    // still has to, before their site is indexed.
    const origin = signup
      ? { id: signup.tenantId, created_via: signup.via, ...(signup.via === 'self' ? {
          email_verified_at: new Date(), terms_version: signup.terms.terms, dpa_version: signup.terms.dpa,
          terms_accepted_at: new Date(), dpa_accepted_at: new Date(),
        } : {}) }
      : { email_verified_at: new Date() };
    const [t] = await tx<{ id: string }[]>`
      insert into tenants ${tx({ slug: spec.slug, name: spec.name, status: spec.status ?? 'trial', ...fields, trial_ends_at: (spec.status ?? 'trial') === 'trial' ? new Date(Date.now() + TRIAL_DAYS * 86400_000) : null, ...origin })}
      returning id`;
    res.created = true;
    res.changes.push(`create business ${spec.slug} (${spec.business_type})`);
    return t.id;
  }
  const changed = Object.entries(fields).filter(([k, v]) => existing[k] !== v);
  if (changed.length) {
    await tx`update tenants set ${tx(Object.fromEntries(changed))}, updated_at = now() where id = ${existing.id as string}`;
    res.changes.push(`update settings: ${changed.map(([k]) => k).join(', ')}`);
  }
  return existing.id as string;
}

async function ensureDomains(tx: Tx, spec: ClientSpec, res: ApplyResult, extra: string[]): Promise<void> {
  const wanted = [`${spec.slug}.${config.platformDomain}`, ...extra.map((d) => d.toLowerCase().replace(/\.$/, ''))];
  const [{ has_primary }] = await tx<{ has_primary: boolean }[]>`select exists (select 1 from tenant_domains where tenant_id = ${res.tenantId} and is_primary) as has_primary`;
  for (const [i, domain] of wanted.entries()) {
    const [row] = await tx<{ tenant_id: string }[]>`select tenant_id from tenant_domains where domain = ${domain}`;
    if (row && row.tenant_id !== res.tenantId) throw new Error(`Domain ${domain} already belongs to another business`);
    if (row) continue;
    await tx`insert into tenant_domains (domain, tenant_id, is_primary) values (${domain}, ${res.tenantId}, ${i === 0 && !has_primary})`;
    res.changes.push(`add domain ${domain}`);
  }
}

/**
 * Uploads every image the file mentions into the business's library, named by
 * content hash so re-applying never duplicates. Returns path -> file name.
 */
async function uploadImages(tx: Tx, spec: ClientSpec, res: ApplyResult, baseDir: string, dryRun: boolean): Promise<Map<string, string>> {
  const { logo, paths: sitePaths } = spec.site.images;
  const paths = [...new Set([logo, ...sitePaths, ...spec.staff.map((s) => s.photo)].filter((p): p is string => !!p))];
  const files = new Map<string, string>();
  for (const path of paths) {
    let data: Buffer;
    try {
      data = await readFile(join(baseDir, path));
    } catch {
      throw new Error(`Image not found: ${path} (relative to ${baseDir})`);
    }
    if (!sniffImage(data)) throw new Error(`Not a JPEG, PNG or WebP image: ${path}`);
    const file = contentFileName(data);
    const [have] = await tx`select 1 from media where tenant_id = ${res.tenantId} and file = ${file}`;
    if (!have) {
      res.changes.push(`upload image ${path}`);
      if (!dryRun) await addMedia(res.tenantId, data, { name: basename(path), by: 'tenant:apply', contentHash: true, tx });
    }
    const at = spec.site.images.focal[path];
    if (at && !dryRun) {
      const moved = await tx`update media set focal_x = ${at[0]}, focal_y = ${at[1]} where tenant_id = ${res.tenantId} and file = ${file} and (focal_x, focal_y) is distinct from (${at[0]}, ${at[1]}) returning id`;
      if (moved.length) res.changes.push(`frame image ${path}`);
    }
    files.set(path, file);
  }
  return files;
}

async function applySite(tx: Tx, spec: ClientSpec, res: ApplyResult, overwrite: boolean, files: Map<string, string>): Promise<void> {
  const { logo } = spec.site.images;
  const theme: TenantTheme = { ...spec.site.theme, ...(logo ? { logo_file: files.get(logo) } : {}) };
  const layout: SiteConfig = {
    ...spec.site.layout,
    pages: spec.site.layout.pages.map((p) => ({ ...p, sections: p.sections.map((sec) => mapSectionPhotos(sec, (path) => files.get(path) ?? path)) })),
  };
  const fields: SiteFields = { name: spec.name, content: spec.site.content, theme, site: layout };
  const current = await publishedVersion(res.tenantId, tx);
  if (current && !TOOLING.has(current.created_by) && !overwrite
    && !sameFields({ name: current.name, content: current.content, theme: current.theme, site: normalizeSite(current.site, current) }, fields)) {
    res.warnings.push(`site not changed: ${current.created_by} published version ${current.number} from the dashboard. Use --overwrite-site to replace it.`);
    return;
  }
  const v = await publishFields(tx, res.tenantId, fields, 'tenant:apply', `clients/${spec.slug}.json`);
  if (v) res.changes.push(`publish site version ${v.number}`);
  if (await draftVersion(res.tenantId, tx)) res.warnings.push('the owner has an unpublished draft in the dashboard; it was left as is');
}

async function applyServices(tx: Tx, spec: ClientSpec, res: ApplyResult): Promise<Map<string, string>> {
  const rows = await tx<({ id: string; active: boolean; sort: number } & ServiceSpec)[]>`
    select id, category, category_en, name_pt, name_en, description_pt, description_en, duration_min, buffer_min, price_cents, active, sort
    from services where tenant_id = ${res.tenantId}`;
  const byName = new Map(rows.map((s) => [s.name_pt, s]));
  const ids = new Map<string, string>();
  for (const [sort, s] of spec.services.entries()) {
    const want = { ...s, active: true, sort };
    const cur = byName.get(s.name_pt);
    if (!cur) {
      const [row] = await tx<{ id: string }[]>`insert into services ${tx({ tenant_id: res.tenantId, ...want })} returning id`;
      ids.set(s.name_pt, row.id);
      res.changes.push(`add service "${s.name_pt}"`);
      continue;
    }
    ids.set(s.name_pt, cur.id);
    const diff = Object.entries(want).filter(([k, v]) => (cur as unknown as Record<string, unknown>)[k] !== v);
    if (diff.length) {
      await tx`update services set ${tx(Object.fromEntries(diff))} where id = ${cur.id}`;
      res.changes.push(`update service "${s.name_pt}": ${diff.map(([k]) => k).join(', ')}`);
    }
  }
  for (const s of rows) {
    if (s.active && !ids.has(s.name_pt)) {
      await tx`update services set active = false where id = ${s.id}`;
      res.changes.push(`deactivate service "${s.name_pt}" (not in the file)`);
    }
  }
  return ids;
}

async function applyStaff(tx: Tx, spec: ClientSpec, res: ApplyResult, serviceIds: Map<string, string>, files: Map<string, string>, libraryNames = false): Promise<void> {
  const rows = await tx<{ id: string; name: string; title_pt: string; title_en: string; bio_pt: string; bio_en: string; photo_file: string | null; active: boolean; sort: number }[]>`
    select id, name, title_pt, title_en, bio_pt, bio_en, photo_file, active, sort from staff where tenant_id = ${res.tenantId}`;
  const byName = new Map(rows.map((s) => [s.name, s]));
  const seen = new Set<string>();
  for (const [sort, s] of spec.staff.entries()) {
    seen.add(s.name);
    // In a dry run a new photo isn't uploaded, so it can't be linked yet (foreign key).
    const photo = s.photo ? files.get(s.photo) ?? (libraryNames ? s.photo : null) : null;
    const photoReady = !photo || (await tx`select 1 from media where tenant_id = ${res.tenantId} and file = ${photo}`).length > 0;
    const want = { name: s.name, title_pt: s.title_pt, title_en: s.title_en, bio_pt: s.bio_pt, bio_en: s.bio_en, photo_file: photoReady ? photo : null, active: true, sort };
    let cur = byName.get(s.name);
    if (!cur) {
      [cur] = await tx<typeof rows>`insert into staff ${tx({ tenant_id: res.tenantId, ...want })} returning *`;
      res.changes.push(`add team member "${s.name}"`);
    } else {
      const diff = Object.entries(want).filter(([k, v]) => (cur as Record<string, unknown>)[k] !== v);
      if (diff.length) {
        await tx`update staff set ${tx(Object.fromEntries(diff))} where id = ${cur.id}`;
        res.changes.push(`update team member "${s.name}": ${diff.map(([k]) => k).join(', ')}`);
      }
    }
    const id = cur.id;

    const wantServices = [...new Set(s.services)].map((n) => {
      const sid = serviceIds.get(n);
      if (!sid) throw new Error(`${s.name} does service "${n}", which isn't in the file`);
      return sid;
    }).sort();
    const haveServices = (await tx<{ service_id: string }[]>`select service_id from staff_services where staff_id = ${id}`).map((r) => r.service_id).sort();
    if (wantServices.join() !== haveServices.join()) {
      await tx`delete from staff_services where staff_id = ${id}`;
      for (const sid of wantServices) await tx`insert into staff_services (tenant_id, staff_id, service_id) values (${res.tenantId}, ${id}, ${sid})`;
      res.changes.push(`set services for "${s.name}" (${wantServices.length})`);
    }

    const key = (h: [number, number, number][]) => h.map((x) => x.join(':')).sort().join();
    const have = (await tx<{ weekday: number; start_min: number; end_min: number }[]>`select weekday, start_min, end_min from working_hours where staff_id = ${id}`)
      .map((r) => [r.weekday, r.start_min, r.end_min] as [number, number, number]);
    if (key(have) !== key(s.hours)) {
      await tx`delete from working_hours where staff_id = ${id}`;
      for (const [weekday, start_min, end_min] of s.hours) {
        await tx`insert into working_hours (tenant_id, staff_id, weekday, start_min, end_min) values (${res.tenantId}, ${id}, ${weekday}, ${start_min}, ${end_min})`;
      }
      res.changes.push(`set working hours for "${s.name}"`);
    }
  }
  for (const s of rows) {
    if (s.active && !seen.has(s.name)) {
      await tx`update staff set active = false where id = ${s.id}`;
      res.changes.push(`deactivate team member "${s.name}" (not in the file)`);
    }
  }
}

/** Signed-up owners get no password: they choose one from a link (password_set = false). */
async function ensureOwner(tx: Tx, spec: ClientSpec, res: ApplyResult, password?: string, noPassword = false): Promise<void> {
  const [u] = await tx`select 1 from users where tenant_id = ${res.tenantId} and lower(email) = ${spec.owner.email}`;
  if (u) return;
  password ??= spec.owner.password ?? undefined;
  const pw = password ?? randomToken(24);
  await tx`insert into users (tenant_id, email, name, password_hash, role, password_set)
           values (${res.tenantId}, ${spec.owner.email}, ${spec.owner.name}, ${await hashPassword(pw)}, 'owner', ${!noPassword})`;
  res.changes.push(`create owner login ${spec.owner.email}`);
  if (!password && !noPassword) res.ownerPassword = pw;
}
