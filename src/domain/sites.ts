// The public site's content and layout, versioned: owners edit a draft,
// preview it, publish it, and can roll back to any earlier version.
// Publishing copies the version into tenants.name/content/theme/site, so
// everything that reads the tenant (site, messages, footer) sees the
// published version without knowing about versions.
//
// A site is a theme and a list of pages, each a list of sections (see
// domain/sections.ts). Sites stored in the older shape (one page with a fixed
// set of sections, texts in `content`) are converted when read, so nothing
// needs rewriting at deploy time; the next save stores the new shape.
import { sql, type Tx } from '../db.ts';
import { log } from '../lib/log.ts';
import { invalidateTenantCache, type Page, type SiteConfig, type SiteDesign, type Tenant, type TenantContent, type TenantTheme } from './tenants.ts';
import { DIRECTIONS, DIRECTION_INFO, LEGACY_THEME, PALETTES, directionOf, fontPairFor, type Direction } from './design.ts';
import { SECTION_ID_RE, checkSection, newSectionId, type Obj, type Section, type SectionType } from './sections.ts';
import { FAMILY_INFO, familyDesignOf, familyVariants } from './families.ts';

export interface SiteVersion {
  id: string;
  tenant_id: string;
  number: number;
  status: 'draft' | 'published' | 'archived';
  name: string;
  content: TenantContent;
  theme: TenantTheme;
  site: Record<string, unknown>;
  note: string;
  created_by: string;
  created_at: Date;
  published_at: Date | null;
  /** Drafts: saved changes so far, and when the first one was made. */
  changes: number;
  started_at: Date | null;
  /** Drafts: the revision (draft_revisions.seq) the draft shows now. Moves back and forth with undo and redo. */
  head: number;
  /** Drafts: how many times the draft was written (saves, undos, redos). Only goes up: the token an edit presents. */
  rev: number;
}

/** What a version holds. */
export interface SiteFields {
  name: string;
  content: TenantContent;
  theme: TenantTheme;
  site: SiteConfig;
}

export const MAX_PAGES = 10;
export const MAX_SECTIONS = 30;
/** Paths the app itself uses; a page can't take them. */
export const RESERVED_SLUGS = new Set([
  'marcar', 'reserva', 'admin', 'api', 'static', 'media', 'pay', 'hooks', 'privacidade', 'cancelamentos', 'criar', 'ops', 'healthz', 'readyz',
  'internal', 'entrar', 'verificar', 'favicon.ico', 'robots.txt', 'sitemap.xml',
]);
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/;

export function slugProblem(slug: string): string | null {
  if (!SLUG_RE.test(slug)) return 'use 2 to 40 lowercase letters, digits and hyphens';
  if (RESERVED_SLUGS.has(slug)) return 'this address is used by the site itself';
  return null;
}

export class SiteError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid site:\n  ${problems.join('\n  ')}`);
    this.problems = problems;
  }
}

const str = (o: Obj, k: string, max: number): string => (typeof o[k] === 'string' ? (o[k] as string).trim().replace(/\u0000/g, '').slice(0, max) : '');
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object') : []);

/**
 * The site's design from what is stored: `design` (schema 2), or an older
 * document's `theme` plus the palette and font kept in the tenant's theme.
 * Unknown values fall back to the direction's defaults; `problems` (when
 * given) lists what a save must refuse.
 */
export function designOf(o: Obj, legacy: TenantTheme = {}, problems?: string[]): SiteDesign {
  const d = (o.design && typeof o.design === 'object' ? o.design : {}) as Obj;
  const rawDirection = d.direction ?? o.theme;
  if (problems && rawDirection !== undefined && !(DIRECTIONS as readonly string[]).includes(rawDirection as string) && !((rawDirection as string) in LEGACY_THEME)) {
    problems.push(`design.direction: must be one of ${DIRECTIONS.join(', ')}`);
  }
  const direction: Direction = directionOf(rawDirection);
  const pal = d.palette ?? legacy.palette;
  const palette = typeof pal === 'string' && (pal === 'custom' || pal in PALETTES) ? pal : DIRECTION_INFO[direction].palettes[0];
  return { direction, palette, font: fontPairFor(direction, d.font ?? legacy.font) };
}

function section(type: SectionType, id: string, variant: string, visible: boolean, data: Obj): Section {
  return checkSection({ id, type, variant, visible, data }).section!;
}

/** The home page every new site starts with. */
export function defaultSite(direction: Direction = 'organic'): SiteConfig {
  return convertOldSite({ template: direction === 'dark' ? 'studio' : 'classic' }, {}, {}, direction);
}

// The older shape: { template, sections: [{ type, enabled }], gallery, testimonials, faq }.
const OLD_TYPES = ['hero', 'services', 'about', 'team', 'gallery', 'testimonials', 'faq', 'visit'] as const;

function convertOldSite(raw: Obj, content: TenantContent, theme: TenantTheme, forceDirection?: Direction): SiteConfig {
  const key: Direction = forceDirection ?? (raw.template === 'studio' ? 'dark' : 'organic');
  const seen = new Set<string>();
  const order: { type: (typeof OLD_TYPES)[number]; enabled: boolean }[] = [];
  for (const s of list(raw.sections)) {
    const t = s.type as (typeof OLD_TYPES)[number];
    if (!OLD_TYPES.includes(t) || seen.has(t)) continue;
    seen.add(t);
    order.push({ type: t, enabled: t === 'services' || s.enabled !== false });
  }
  for (const [i, t] of OLD_TYPES.entries()) {
    if (seen.has(t)) continue;
    const later = order.findIndex((x) => OLD_TYPES.indexOf(x.type) > i);
    order.splice(later < 0 ? order.length : later, 0, { type: t, enabled: true });
  }
  const c = content as Record<string, string | undefined>;
  const sections = order.map(({ type, enabled }): Section => {
    switch (type) {
      case 'hero': return section('hero', 'hero', theme.cover_file ? 'photo' : 'text', enabled, {
        headline_pt: c.tagline_pt, headline_en: c.tagline_en, intro_pt: c.intro_pt, intro_en: c.intro_en, photo: theme.cover_file, openings: true,
      });
      case 'services': return section('services', 'services', key === 'dark' ? 'cards' : 'list', enabled, {});
      case 'about': return section('about', 'about', 'text', enabled, { body_pt: c.about_pt, body_en: c.about_en });
      case 'team': return section('team', 'team', 'list', enabled, {});
      case 'gallery': return section('gallery', 'gallery', 'grid', enabled, { photos: list(raw.gallery) });
      case 'testimonials': return section('reviews', 'reviews', 'cards', enabled, {
        items: list(raw.testimonials).map((q) => ({ quote_pt: q.quote_pt, quote_en: q.quote_en, name: q.author })),
      });
      case 'faq': return section('faq', 'faq', 'accordion', enabled, { items: list(raw.faq) });
      case 'visit': return section('hours_location', 'visit', 'columns', enabled, { note_pt: c.hours_note_pt, note_en: c.hours_note_en });
    }
  });
  return { schema: 2, design: designOf({ theme: key }, theme), pages: [{ id: 'home', slug: '', title_pt: 'Início', title_en: 'Home', show_in_nav: false, sections }] };
}

/**
 * Checks a site and lists its problems: page addresses (unique, not reserved,
 * the home page first), limits, and every section's own rules. The returned
 * site is cleaned either way; problems mean it shouldn't be saved.
 */
export function checkSite(raw: unknown, opts: { isPhoto?: (v: string) => boolean; dropInvalid?: boolean; strict?: boolean; legacy?: TenantTheme } = {}): { site: SiteConfig; problems: string[] } {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
  const problems: string[] = [];
  // A design family (schema 3) keeps direction and font set to its closest direction, for code that only knows those.
  const fam = familyDesignOf((o.design && typeof o.design === 'object' ? o.design : {}) as Obj, problems);
  const design: SiteDesign = fam
    ? { direction: FAMILY_INFO[fam.family].legacy, palette: 'custom', font: fontPairFor(FAMILY_INFO[fam.family].legacy, undefined), ...fam }
    : designOf(o, opts.legacy, problems);
  const sectionOpts = fam ? { ...opts, variants: (t: SectionType) => familyVariants(fam.family, t), coerceVariant: !!opts.dropInvalid } : opts;
  const pagesIn = list(o.pages);
  if (pagesIn.length > MAX_PAGES) problems.push(`pages: at most ${MAX_PAGES}`);
  const slugs = new Set<string>();
  const ids = new Set<string>();
  const pages: Page[] = [];
  for (const [i, p] of pagesIn.slice(0, MAX_PAGES).entries()) {
    const at = `pages[${i}].`;
    const slug = typeof p.slug === 'string' ? p.slug.trim() : '';
    if (i === 0 && slug !== '') problems.push(`${at}slug: the first page is the home page and has no address`);
    if (i > 0) {
      const bad = slugProblem(slug);
      if (bad) problems.push(`${at}slug: ${bad}`);
    }
    if (slugs.has(slug)) problems.push(`${at}slug: "${slug}" is used twice`);
    slugs.add(slug);
    const sectionsIn = Array.isArray(p.sections) ? p.sections : [];
    if (sectionsIn.length > MAX_SECTIONS) problems.push(`${at}sections: at most ${MAX_SECTIONS}`);
    const sections: Section[] = [];
    for (const [j, rs] of sectionsIn.slice(0, MAX_SECTIONS).entries()) {
      const r = checkSection(rs, `${at}sections[${j}].`, sectionOpts);
      problems.push(...r.problems);
      if (!r.section || (opts.dropInvalid && r.problems.length)) continue;
      if (ids.has(r.section.id)) r.section.id = newSectionId();
      ids.add(r.section.id);
      sections.push(r.section);
    }
    const title_pt = str(p, 'title_pt', 60);
    if (i > 0 && !title_pt) problems.push(`${at}title_pt: required`);
    pages.push({ id: typeof p.id === 'string' && SECTION_ID_RE.test(p.id) ? p.id : i === 0 ? 'home' : newSectionId(), slug, title_pt, title_en: str(p, 'title_en', 60), show_in_nav: i > 0 && p.show_in_nav !== false, sections });
  }
  if (!pages.length || pages[0].slug !== '') pages.unshift({ id: 'home', slug: '', title_pt: 'Início', title_en: 'Home', show_in_nav: false, sections: [] });
  return { site: { schema: fam ? 3 : 2, design, pages }, problems };
}

/**
 * The site in its current shape, from whatever is stored. The older shape is
 * converted using the business's texts and cover photo; anything unusable is
 * dropped rather than breaking the page.
 */
export function normalizeSite(raw: unknown, legacy: { content?: TenantContent; theme?: TenantTheme } = {}): SiteConfig {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
  if (!Array.isArray(o.pages)) return convertOldSite(o, legacy.content ?? {}, legacy.theme ?? {});
  // Saving refuses invalid sections, so one here comes from elsewhere (an older
  // version, a manual edit): it's skipped, never shown half-broken.
  const { site, problems } = checkSite(o, { dropInvalid: true, legacy: legacy.theme });
  if (problems.length) log.warn('site sections skipped', { problems: problems.slice(0, 10) });
  return site;
}

/** A tenant's (or version's) site, converted if stored in the older shape. */
export function siteOf(t: { site: unknown; content?: TenantContent; theme?: TenantTheme }): SiteConfig {
  return normalizeSite(t.site, t);
}

export function findPage(site: SiteConfig, slug: string): Page | null {
  return site.pages.find((p) => p.slug === slug) ?? null;
}

/** Whether the home page shows a section of this type (for navigation links). */
export function homeHas(site: SiteConfig, type: SectionType): boolean {
  return site.pages[0].sections.some((s) => s.type === type && s.visible);
}

function fieldsOf(v: Pick<SiteVersion, 'name' | 'content' | 'theme' | 'site'>): SiteFields {
  return { name: v.name, content: v.content ?? {}, theme: v.theme ?? {}, site: normalizeSite(v.site, v) };
}

/** Stable comparison so re-applying identical content doesn't create versions. */
export function sameFields(a: SiteFields, b: SiteFields): boolean {
  const canon = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(canon)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== '').sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, canon(x)]))
      : v;
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}

export async function publishedVersion(tenantId: string, tx: Tx = sql): Promise<SiteVersion | null> {
  const [v] = await tx<SiteVersion[]>`select * from site_versions where tenant_id = ${tenantId} and status = 'published'`;
  return v ?? null;
}

export async function draftVersion(tenantId: string, tx: Tx = sql): Promise<SiteVersion | null> {
  const [v] = await tx<SiteVersion[]>`select * from site_versions where tenant_id = ${tenantId} and status = 'draft'`;
  return v ?? null;
}

export async function listVersions(tenantId: string, limit = 30): Promise<SiteVersion[]> {
  return sql<SiteVersion[]>`select * from site_versions where tenant_id = ${tenantId} order by number desc limit ${limit}`;
}

/** The tenant as the public sees it, with a version's site fields swapped in (for previews). */
export function withVersion(tenant: Tenant, v: Pick<SiteVersion, 'name' | 'content' | 'theme' | 'site'>): Tenant {
  const f = fieldsOf(v);
  return { ...tenant, name: f.name, content: f.content, theme: f.theme, site: f.site as unknown as Record<string, unknown> };
}

async function nextNumber(tx: Tx, tenantId: string): Promise<number> {
  const [r] = await tx<{ n: number }[]>`select coalesce(max(number), 0)::int + 1 as n from site_versions where tenant_id = ${tenantId}`;
  return r.n;
}

/** Serialises version changes per tenant. */
async function lockTenant(tx: Tx, tenantId: string): Promise<void> {
  const rows = await tx`select 1 from tenants where id = ${tenantId} for update`;
  if (!rows.length) throw new Error('Unknown tenant');
}

/**
 * Applies a change to the draft, creating the draft from the published
 * version first if there is none. `after` runs in the same transaction with
 * the fields before and after (the editor records section undo history there).
 * Throws SiteError if the result breaks the site rules.
 */
export async function saveDraft(
  tenantId: string, change: (current: SiteFields) => SiteFields, by: string,
  after?: ((tx: Tx, before: SiteFields, next: SiteFields) => Promise<void>) | null,
  opts: { expect?: DraftToken; source?: string } = {},
): Promise<SiteVersion> {
  return sql.begin(async (tx) => {
    await lockTenant(tx, tenantId);
    const draft = await draftVersion(tenantId, tx);
    if (opts.expect && !sameToken(opts.expect, draftToken(draft))) throw new StaleDraftError();
    const base = draft ?? (await publishedVersion(tenantId, tx));
    // A tenant created before it had any version starts from its live fields.
    const [live] = base ? [base] : await tx<SiteVersion[]>`select name, content, theme, site from tenants where id = ${tenantId}`;
    const before = fieldsOf(live);
    const next = change(structuredClone(before));
    const checked = checkSite(next.site);
    if (checked.problems.length) throw new SiteError(checked.problems);
    next.site = checked.site;
    let v: SiteVersion;
    if (draft) {
      // A draft from before the history existed (or after a publish cleared it) starts its history here.
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from draft_revisions where draft_id = ${draft.id}`;
      if (!n) await recordRevision(tx, tenantId, draft.id, draft.head, before, 'base', by);
      // Saving after an undo drops what could have been redone.
      await tx`delete from draft_revisions where draft_id = ${draft.id} and seq > ${draft.head}`;
      [v] = await tx<SiteVersion[]>`
        update site_versions set name = ${next.name}, content = ${tx.json(next.content as never)}, theme = ${tx.json(next.theme as never)},
          site = ${tx.json(next.site as never)}, created_by = ${by}, created_at = now(), changes = changes + 1, head = ${draft.head + 1}, rev = rev + 1
        where id = ${draft.id} returning *`;
      await recordRevision(tx, tenantId, draft.id, draft.head + 1, next, opts.source ?? 'edit', by);
      await tx`delete from draft_revisions where draft_id = ${draft.id} and seq < ${draft.head + 1 - KEEP_DRAFT_REVISIONS}`;
    } else {
      [v] = await tx<SiteVersion[]>`
        insert into site_versions (tenant_id, number, status, name, content, theme, site, created_by, changes, started_at, head, rev)
        values (${tenantId}, ${await nextNumber(tx, tenantId)}, 'draft', ${next.name}, ${tx.json(next.content as never)},
          ${tx.json(next.theme as never)}, ${tx.json(next.site as never)}, ${by}, 1, now(), 1, 1)
        returning *`;
      await recordRevision(tx, tenantId, v.id, 0, before, 'base', by);
      await recordRevision(tx, tenantId, v.id, 1, next, opts.source ?? 'edit', by);
    }
    if (after) await after(tx, before, next);
    return v;
  });
}

// --- Draft history: one undo and redo for everything that changes the draft -----------------
const KEEP_DRAFT_REVISIONS = 60;

/**
 * What an edit was based on: which draft (none: '') and its write generation.
 * Not the history position: after an undo and a new edit the position repeats
 * for a different state, while the generation never does.
 */
export interface DraftToken { draftId: string; rev: number }
export const draftToken = (v: Pick<SiteVersion, 'id' | 'rev'> | null | undefined): DraftToken => ({ draftId: v?.id ?? '', rev: v?.rev ?? 0 });
const sameToken = (a: DraftToken, b: DraftToken): boolean => a.draftId === b.draftId && a.rev === b.rev;

/** The draft changed (another tab, another person, an undo) since the state a save was based on. */
export class StaleDraftError extends Error {
  constructor() { super('The draft has changed since this edit was prepared'); }
}

async function recordRevision(tx: Tx, tenantId: string, draftId: string, seq: number, f: SiteFields, source: string, by: string): Promise<void> {
  await tx`
    insert into draft_revisions (tenant_id, draft_id, seq, name, content, theme, site, source, created_by)
    values (${tenantId}, ${draftId}, ${seq}, ${f.name}, ${tx.json(f.content as never)}, ${tx.json(f.theme as never)}, ${tx.json(f.site as never)}, ${source}, ${by})
    on conflict (draft_id, seq) do update set name = excluded.name, content = excluded.content, theme = excluded.theme, site = excluded.site,
      source = excluded.source, created_by = excluded.created_by, created_at = now()`;
}

/** What the editor is working on right now: the draft, or what is published if there is none, with its token. */
export async function workingFields(tenantId: string): Promise<{ fields: SiteFields; token: DraftToken }> {
  const draft = await draftVersion(tenantId);
  const base = draft ?? (await publishedVersion(tenantId));
  const [live] = base ? [base] : await sql<SiteVersion[]>`select name, content, theme, site from tenants where id = ${tenantId}`;
  return { fields: fieldsOf(live), token: draftToken(draft) };
}

/** Where the draft stands in its history. */
export async function draftSteps(tenantId: string): Promise<DraftToken & { undo: boolean; redo: boolean }> {
  const draft = await draftVersion(tenantId);
  if (!draft) return { draftId: '', rev: 0, undo: false, redo: false };
  const [r] = await sql<{ lo: number | null; hi: number | null }[]>`select min(seq)::int as lo, max(seq)::int as hi from draft_revisions where tenant_id = ${tenantId} and draft_id = ${draft.id}`;
  return { ...draftToken(draft), undo: r.lo !== null && r.lo < draft.head, redo: r.hi !== null && r.hi > draft.head };
}

/**
 * Undo (-1) or redo (+1): the draft takes the neighbouring revision whole
 * (texts, photos, design, business details). Returns null when there is
 * nothing in that direction. Refuses if `expect` names an older state.
 */
export async function stepDraft(tenantId: string, dir: -1 | 1, by: string, expect?: DraftToken): Promise<SiteVersion | null> {
  return sql.begin(async (tx) => {
    await lockTenant(tx, tenantId);
    const draft = await draftVersion(tenantId, tx);
    if (expect && !sameToken(expect, draftToken(draft))) throw new StaleDraftError();
    if (!draft) return null;
    // tenant_id in the WHERE: another business's revisions are never found.
    const [r] = await tx<(SiteFields & { seq: number })[]>`select seq, name, content, theme, site from draft_revisions where tenant_id = ${tenantId} and draft_id = ${draft.id} and seq = ${draft.head + dir}`;
    if (!r) return null;
    const [v] = await tx<SiteVersion[]>`
      update site_versions set name = ${r.name}, content = ${tx.json(r.content as never)}, theme = ${tx.json(r.theme as never)}, site = ${tx.json(r.site as never)},
        head = ${r.seq}, rev = rev + 1, created_by = ${by}, created_at = now(), changes = greatest(changes + ${dir}, 0)
      where id = ${draft.id} returning *`;
    return v;
  });
}

/** Throws the draft away. With `expect`, only the draft the confirmation was shown for: a newer one is kept (StaleDraftError). */
export async function discardDraft(tenantId: string, expect?: DraftToken): Promise<boolean> {
  return sql.begin(async (tx) => {
    await lockTenant(tx, tenantId);
    if (expect && !sameToken(expect, draftToken(await draftVersion(tenantId, tx)))) throw new StaleDraftError();
    const r = await tx`delete from site_versions where tenant_id = ${tenantId} and status = 'draft'`;
    return r.count > 0;
  });
}

async function makeLive(tx: Tx, tenantId: string, v: SiteVersion, userId: string | null, action: string): Promise<void> {
  await tx`update site_versions set status = 'archived' where tenant_id = ${tenantId} and status = 'published' and id <> ${v.id}`;
  await tx`update site_versions set status = 'published', published_at = now() where id = ${v.id}`;
  // What went live is no longer a draft: its undo history ends here.
  await tx`delete from draft_revisions where tenant_id = ${tenantId} and draft_id = ${v.id}`;
  const f = fieldsOf(v);
  await tx`update tenants set name = ${f.name}, content = ${tx.json(f.content as never)}, theme = ${tx.json(f.theme as never)},
    site = ${tx.json(f.site as never)}, updated_at = now() where id = ${tenantId}`;
  await tx`insert into audit_log (tenant_id, user_id, action, details) values (${tenantId}, ${userId}, ${action}, ${tx.json({ version: v.number } as never)})`;
}

/**
 * Publishes the draft. Returns null if there is no draft. With `expect`, only
 * the draft as the owner last saw it: if it has changed since (another tab),
 * nothing is published (StaleDraftError).
 */
export async function publishDraft(tenantId: string, userId: string | null, expect?: DraftToken): Promise<SiteVersion | null> {
  const v = await sql.begin(async (tx) => {
    await lockTenant(tx, tenantId);
    const draft = await draftVersion(tenantId, tx);
    if (expect && !sameToken(expect, draftToken(draft))) throw new StaleDraftError();
    if (!draft) return null;
    await makeLive(tx, tenantId, draft, userId, 'site.publish');
    return draft;
  });
  invalidateTenantCache();
  return v;
}

/**
 * Rolls back by publishing a copy of an earlier version as a new version, so
 * history stays linear ("v7: restored v3"). An open draft is left alone.
 */
export async function restoreVersion(tenantId: string, versionId: string, userId: string | null, by: string): Promise<SiteVersion | null> {
  const v = await sql.begin(async (tx) => {
    await lockTenant(tx, tenantId);
    // tenant_id in the WHERE: a version id from another tenant is simply not found.
    const [old] = await tx<SiteVersion[]>`select * from site_versions where tenant_id = ${tenantId} and id = ${versionId} and status <> 'draft'`;
    if (!old) return null;
    const [copy] = await tx<SiteVersion[]>`
      insert into site_versions (tenant_id, number, status, name, content, theme, site, note, created_by)
      values (${tenantId}, ${await nextNumber(tx, tenantId)}, 'archived', ${old.name}, ${tx.json(old.content as never)},
        ${tx.json(old.theme as never)}, ${tx.json(normalizeSite(old.site, old) as never)}, ${`Restored version ${old.number}`}, ${by})
      returning *`;
    await makeLive(tx, tenantId, copy, userId, 'site.restore');
    return copy;
  });
  invalidateTenantCache();
  return v;
}

/**
 * Publishes the given fields directly (used by the client file script).
 * No-op if they match the published version. Returns the new version or null.
 */
export async function publishFields(tx: Tx, tenantId: string, fields: SiteFields, by: string, note: string): Promise<SiteVersion | null> {
  await lockTenant(tx, tenantId);
  const current = await publishedVersion(tenantId, tx);
  const next = { ...fields, site: normalizeSite(fields.site, fields) };
  if (current && sameFields(fieldsOf(current), next)) return null;
  const [v] = await tx<SiteVersion[]>`
    insert into site_versions (tenant_id, number, status, name, content, theme, site, note, created_by)
    values (${tenantId}, ${await nextNumber(tx, tenantId)}, 'archived', ${next.name}, ${tx.json(next.content as never)},
      ${tx.json(next.theme as never)}, ${tx.json(next.site as never)}, ${note}, ${by})
    returning *`;
  await makeLive(tx, tenantId, v, null, 'site.publish');
  return v;
}

/**
 * Stores a business's site in schema 2 (`design` instead of `theme`). The
 * published site becomes a new version, so the stored schema-1 version stays
 * in the history and can be restored; an open draft is converted in place.
 * Reading already converts (normalizeSite), so the site looks the same before
 * and after. Returns what was converted; does nothing for schema-2 sites.
 */
export async function convertToSchema2(tenantId: string, by: string): Promise<{ published: boolean; draft: boolean }> {
  return sql.begin(async (tx) => {
    await lockTenant(tx, tenantId);
    const out = { published: false, draft: false };
    const isV2 = (site: unknown) => !!site && typeof site === 'object' && Number((site as Obj).schema) >= 2;
    const current = await publishedVersion(tenantId, tx);
    if (current && !isV2(current.site)) {
      const f = fieldsOf(current);
      const [v] = await tx<SiteVersion[]>`
        insert into site_versions (tenant_id, number, status, name, content, theme, site, note, created_by)
        values (${tenantId}, ${await nextNumber(tx, tenantId)}, 'archived', ${f.name}, ${tx.json(f.content as never)},
          ${tx.json(f.theme as never)}, ${tx.json(f.site as never)}, ${'Novo motor de sites (esquema 2)'}, ${by})
        returning *`;
      await makeLive(tx, tenantId, v, null, 'site.convert');
      out.published = true;
    }
    const draft = await draftVersion(tenantId, tx);
    if (draft && !isV2(draft.site)) {
      await tx`update site_versions set site = ${tx.json(normalizeSite(draft.site, draft) as never)} where id = ${draft.id}`;
      out.draft = true;
    }
    return out;
  });
}
