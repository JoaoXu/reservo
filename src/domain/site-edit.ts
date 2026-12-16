// Edits to a site's pages and sections, as pure functions over the site JSON
// (the editor saves each result to the draft with saveDraft, which validates
// it), plus section undo: every change to a section first records its
// previous state in section_revisions.
import { sql, type Tx } from '../db.ts';
import type { Page, SiteConfig } from './tenants.ts';
import { MAX_SECTIONS, SiteError, saveDraft, slugProblem, type DraftToken, type SiteFields } from './sites.ts';
import { SCHEMES, PAIRS, FAMILY_INFO, familyVariants, type Family, type FamilyDesign } from './families.ts';
import { fontPairFor } from './design.ts';
import { SECTION_SPECS, blankSection, checkSection, newSectionId, type Obj, type Section, type SectionType } from './sections.ts';

const KEEP_REVISIONS = 20;

/** A page address from a title: "A nossa história" -> "a-nossa-historia". */
export function slugify(title: string): string {
  return title.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
}

/** Starting points for a new page. */
export const PAGE_TEMPLATES: Record<'blank' | 'historia', { pt: string; en: string; sections: [SectionType, string][] }> = {
  blank: { pt: 'Página em branco', en: 'Blank page', sections: [] },
  historia: { pt: 'A nossa história', en: 'Our story', sections: [['history', 'timeline'], ['text_image', 'image_right'], ['cta', 'centred']] },
};

function pageIndex(site: SiteConfig, pageId: string): number {
  const i = site.pages.findIndex((p) => p.id === pageId);
  if (i < 0) throw new SiteError(['page not found']);
  return i;
}

function withPage(site: SiteConfig, pageId: string, change: (p: Page) => Page): SiteConfig {
  const i = pageIndex(site, pageId);
  return { ...site, pages: site.pages.map((p, j) => (j === i ? change(p) : p)) };
}

export function findSection(site: SiteConfig, pageId: string, sectionId: string): Section | null {
  return site.pages.find((p) => p.id === pageId)?.sections.find((s) => s.id === sectionId) ?? null;
}

function move<T>(list: T[], i: number, dir: 'up' | 'down', min = 0): T[] {
  const j = dir === 'up' ? i - 1 : i + 1;
  if (i < min || j < min || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

// --- Pages -------------------------------------------------------------------------
export function addPage(site: SiteConfig, p: { title_pt: string; title_en: string; slug: string; template: keyof typeof PAGE_TEMPLATES }): { site: SiteConfig; page: Page } {
  const slug = p.slug || slugify(p.title_pt);
  const bad = slugProblem(slug);
  if (bad) throw new SiteError([`slug: ${bad}`]);
  if (site.pages.some((x) => x.slug === slug)) throw new SiteError([`slug: "${slug}" is already used by another page`]);
  const page: Page = {
    id: newSectionId(), slug, title_pt: p.title_pt, title_en: p.title_en, show_in_nav: true,
    sections: PAGE_TEMPLATES[p.template].sections.map(([type, variant]) => {
      const offered = siteVariants(site, type);
      return { ...blankSection(type), variant: offered.includes(variant) ? variant : offered[0] };
    }),
  };
  return { site: { ...site, pages: [...site.pages, page] }, page };
}

/** Renames a page; if its address changes, links to it elsewhere on the site follow. */
export function updatePage(site: SiteConfig, pageId: string, p: { title_pt: string; title_en: string; slug: string; show_in_nav: boolean }): SiteConfig {
  const old = site.pages[pageIndex(site, pageId)];
  if (old.slug === '') return withPage(site, pageId, (x) => ({ ...x, title_pt: p.title_pt || x.title_pt, title_en: p.title_en }));
  const slug = p.slug || slugify(p.title_pt);
  const bad = slugProblem(slug);
  if (bad) throw new SiteError([`slug: ${bad}`]);
  if (site.pages.some((x) => x.id !== pageId && x.slug === slug)) throw new SiteError([`slug: "${slug}" is already used by another page`]);
  const relink = (s: Section): Section => (slug !== old.slug && s.data.link === `page:${old.slug}` ? { ...s, data: { ...s.data, link: `page:${slug}` } } : s);
  return {
    ...site,
    pages: site.pages.map((x) => ({
      ...(x.id === pageId ? { ...x, slug, title_pt: p.title_pt, title_en: p.title_en, show_in_nav: p.show_in_nav } : x),
      sections: x.sections.map(relink),
    })),
  };
}

/** Moves a page in the menu order; the home page stays first. */
export function movePage(site: SiteConfig, pageId: string, dir: 'up' | 'down'): SiteConfig {
  return { ...site, pages: move(site.pages, pageIndex(site, pageId), dir, 1) };
}

export function deletePage(site: SiteConfig, pageId: string): SiteConfig {
  const i = pageIndex(site, pageId);
  if (i === 0) throw new SiteError(['the home page can’t be deleted']);
  return { ...site, pages: site.pages.filter((_, j) => j !== i) };
}

// --- Sections ----------------------------------------------------------------------
export function siteVariants(site: SiteConfig, type: SectionType): readonly string[] {
  return site.design.family ? familyVariants(site.design.family, type) : SECTION_SPECS[type].variants;
}

/** The hero layouts made of words only (themes: «type», earlier designs: «text»): a photo saved on one isn't shown. */
const TEXT_HEROES: readonly string[] = ['type', 'text'];
export const hidesHeroPhoto = (variant: string): boolean => TEXT_HEROES.includes(variant);

/** The hero layout that shows a photo on this site (the soft direction sets it alongside, as at sign-up). */
export function heroPhotoVariant(site: SiteConfig): string {
  const offered = siteVariants(site, 'hero');
  const usual = !site.design.family && site.design.direction === 'soft' ? 'split' : 'photo';
  return offered.includes(usual) ? usual : offered.find((v) => !hidesHeroPhoto(v)) ?? offered[0];
}

/**
 * The layout a section's form should save with. A photo added to a words-only
 * hero, or changed there, moves it to the layout that shows photos. Everything
 * else keeps the submitted layout: other edits, the same photo, no photo, and
 * a layout changed in the same form.
 */
export function layoutForPhoto(site: SiteConfig, before: Section, next: { variant: string; data: Obj }): string {
  const newPhoto = !!next.data.photo && next.data.photo !== before.data.photo;
  return before.type === 'hero' && newPhoto && next.variant === before.variant && hidesHeroPhoto(next.variant)
    ? heroPhotoVariant(site) : next.variant;
}

export function addSection(site: SiteConfig, pageId: string, type: SectionType, variant: string, position?: number): { site: SiteConfig; section: Section } {
  if (!SECTION_SPECS[type] || !siteVariants(site, type).includes(variant)) throw new SiteError(['unknown section type or variant']);
  const section = { ...blankSection(type), variant };
  return { site: withPage(site, pageId, (p) => ({ ...p, sections: insertAt(p.sections, section, position) })), section };
}

/** A copy of a section (new id), placed right after it. */
export function duplicateSection(site: SiteConfig, pageId: string, sectionId: string): { site: SiteConfig; section: Section } {
  const page = site.pages.find((p) => p.id === pageId);
  const at = page ? page.sections.findIndex((s) => s.id === sectionId) : -1;
  if (!page || at < 0) throw new SiteError(['section not found']);
  if (page.sections.length >= MAX_SECTIONS) throw new SiteError([`sections: at most ${MAX_SECTIONS}`]);
  const section: Section = { ...structuredClone(page.sections[at]), id: newSectionId() };
  return { site: withPage(site, pageId, (p) => ({ ...p, sections: [...p.sections.slice(0, at + 1), section, ...p.sections.slice(at + 1)] })), section };
}

function insertAt(list: Section[], section: Section, position = list.length): Section[] {
  if (!Number.isInteger(position) || position < 0 || position > list.length) throw new SiteError(['invalid section position']);
  return [...list.slice(0, position), section, ...list.slice(position)];
}

export function moveSection(site: SiteConfig, pageId: string, sectionId: string, dir: 'up' | 'down' | number): SiteConfig {
  return withPage(site, pageId, (p) => {
    const index = p.sections.findIndex((s) => s.id === sectionId);
    if (index < 0) throw new SiteError(['section not found']);
    const sections = typeof dir === 'number'
      ? insertAt(p.sections.filter((_, i) => i !== index), p.sections[index], dir)
      : move(p.sections, index, dir);
    return { ...p, sections };
  });
}

export function deleteSection(site: SiteConfig, pageId: string, sectionId: string): SiteConfig {
  return withPage(site, pageId, (p) => ({ ...p, sections: p.sections.filter((s) => s.id !== sectionId) }));
}

function replaceSection(site: SiteConfig, pageId: string, section: Section): SiteConfig {
  return withPage(site, pageId, (p) => ({ ...p, sections: p.sections.map((s) => (s.id === section.id ? section : s)) }));
}

/**
 * Changes one section in the draft (content, variant, visibility) and keeps
 * its previous state for undo. The change is checked against the section's
 * rules first; problems are thrown as a SiteError.
 */
export async function saveSection(tenantId: string, pageId: string, sectionId: string, change: (s: Section) => { variant?: string; visible?: boolean; data?: Obj; background?: Section['background'] }, by: string, expect?: DraftToken): Promise<void> {
  await saveDraft(tenantId, (cur) => {
    const s = findSection(cur.site, pageId, sectionId);
    if (!s) throw new SiteError(['section not found']);
    const r = checkSection({ ...s, ...change(s), id: s.id, type: s.type }, '', { strict: true, ...(cur.site.design.family ? { variants: (t: SectionType) => siteVariants(cur.site, t) } : {}) });
    if (r.problems.length) throw new SiteError(r.problems);
    return { ...cur, site: replaceSection(cur.site, pageId, r.section!) };
  }, by, (tx, before) => recordRevision(tx, tenantId, findSection(before.site, pageId, sectionId)!, by), { expect });
}

async function recordRevision(tx: Tx, tenantId: string, section: Section, by: string): Promise<void> {
  await tx`insert into section_revisions (tenant_id, section_id, section, saved_by) values (${tenantId}, ${section.id}, ${tx.json(section as never)}, ${by})`;
  await tx`delete from section_revisions where id in (
    select id from section_revisions where tenant_id = ${tenantId} and section_id = ${section.id} order by saved_at desc offset ${KEEP_REVISIONS})`;
}

/** Which of these sections have an earlier state to go back to. */
export async function undoable(tenantId: string, sectionIds: string[]): Promise<Set<string>> {
  if (!sectionIds.length) return new Set();
  const rows = await sql<{ section_id: string }[]>`select distinct section_id from section_revisions where tenant_id = ${tenantId} and section_id in ${sql(sectionIds)}`;
  return new Set(rows.map((r) => r.section_id));
}

/** Puts a section back as it was before its last change. Returns false if there is nothing to undo. */
export async function undoSection(tenantId: string, pageId: string, sectionId: string, by: string, expect?: DraftToken): Promise<boolean> {
  const [rev] = await sql<{ id: string; section: Section }[]>`
    select id, section from section_revisions where tenant_id = ${tenantId} and section_id = ${sectionId} order by saved_at desc limit 1`;
  if (!rev) return false;
  await saveDraft(tenantId, (cur: SiteFields) => {
    if (!findSection(cur.site, pageId, sectionId)) throw new SiteError(['section not found']);
    return { ...cur, site: replaceSection(cur.site, pageId, { ...rev.section, id: sectionId }) };
  }, by, async (tx) => { await tx`delete from section_revisions where id = ${rev.id}`; }, { expect });
  return true;
}

/**
 * The same site on another design family. Content stays exactly as it is:
 * pages, section order, texts, photos, service categories and team members.
 * Only the design changes, and each section takes the variant of the new
 * family that fits it (a hero keeps its photograph when it has one).
 */
export function switchFamily(site: SiteConfig, family: Family, pick: Partial<Omit<FamilyDesign, 'family'>> = {}): SiteConfig {
  const info = FAMILY_INFO[family];
  const old = site.design;
  const design: FamilyDesign = {
    family,
    scheme: pick.scheme && SCHEMES.includes(pick.scheme) ? pick.scheme : old.family === family && old.scheme ? old.scheme : info.palettes[0],
    fontPair: pick.fontPair && PAIRS.includes(pick.fontPair) ? pick.fontPair : old.family === family && old.fontPair ? old.fontPair : info.fontPairs[0],
    density: pick.density ?? old.density ?? 'regular',
  };
  for (const key of ['buttons', 'corners'] as const) {
    const shape = pick[key] ?? old[key];
    if (shape && shape !== 'default') design[key] = shape;
  }
  const accent = pick.accent ?? old.accent;
  if (accent) design.accent = accent;
  const variantFor = (s: Section): string => {
    const offered = familyVariants(family, s.type);
    if (old.family === family && offered.includes(s.variant)) return s.variant;
    if (s.type === 'hero') {
      const want = s.data.photo ? 'photo' : 'type';
      if (offered.includes(want)) return want;
    }
    return offered.includes(s.variant) ? s.variant : offered[0];
  };
  return {
    schema: 3,
    design: { direction: info.legacy, palette: 'custom', font: fontPairFor(info.legacy, undefined), ...design },
    pages: site.pages.map((p) => ({ ...p, sections: p.sections.map((s) => ({ ...s, variant: variantFor(s) })) })),
  };
}
