// The look of the three demo businesses on the current design families, applied
// to what is already in the database. Nothing is reseeded: bookings, payments,
// services, team, photos and drafts stay. The site that was live stays in the
// site history, where it can be restored.
//
// Change the look in DEMO_STYLES. Command: scripts/style-demos.ts.
import { readFile } from 'node:fs/promises';
import { addMedia } from '../src/domain/media.ts';
import { parseClientSpec } from '../src/domain/provision.ts';
import { mapSectionPhotos } from '../src/domain/sections.ts';
import { join } from 'node:path';
import { sql, type Tx } from '../src/db.ts';
import { config } from '../src/config.ts';
import { FAMILY_INFO, familyTheme, tokenProblems, tokensFor, type Density, type Family, type FamilyDesign } from '../src/domain/families.ts';
import { contentFileName, mediaKey, mediaUrl, readLocal } from '../src/domain/media.ts';
import type { Obj } from '../src/domain/sections.ts';
import { switchFamily } from '../src/domain/site-edit.ts';
import { checkSite, draftVersion, publishFields, publishedVersion, siteOf } from '../src/domain/sites.ts';
import { invalidateTenantCache, type SiteConfig } from '../src/domain/tenants.ts';

export interface DemoStyle {
  /** All three must match the business in the database, or nothing is changed. */
  slug: string; name: string; businessType: string;
  family: Family; scheme: string; fontPair: string; density: Density;
  hero: {
    /** A photo in clients/<slug>/ that the seed put in the business's library. */
    photo: string;
    /** Framing (percent), set only while the photo still has the default 50/50. */
    focal?: [number, number];
    /** Without these, the published texts stay. */
    headline?: { pt: string; en: string };
  };
  /** The earlier hero photo: takes the new one's place in the gallery, so no picture repeats or disappears. */
  previousHero?: { photo: string; alt_pt: string; alt_en: string };
  /** Hides announcements on the home page (their text is kept). */
  hideBanners?: boolean;
  /** Makes <slug>.<platform domain> primary again; own domains stay attached. */
  platformPrimary?: boolean;
}

export const DEMO_STYLES: readonly DemoStyle[] = [
  {
    // Warm burgundy, with crisp type to frame the tortoiseshell manicure.
    slug: 'esmalte', name: 'Esmalte', businessType: 'nails',
    family: 'muse', scheme: 'bordeus', fontPair: 'instrument', density: 'spacious',
    hero: { photo: 'tartaruga.jpg', focal: [58, 64], headline: { pt: 'Preto, âmbar e brilho.', en: 'Black, amber and gloss.' } },
    previousHero: { photo: 'manicure.jpg', alt_pt: 'Aplicação de gel com pincel fino', alt_en: 'Applying gel with a fine brush' },
    hideBanners: true,
  },
  {
    // The dark green page continues the shadows of the oil photograph.
    slug: 'mare', name: 'Maré', businessType: 'massage',
    family: 'sereno', scheme: 'floresta', fontPair: 'newsreader-figtree', density: 'spacious',
    hero: { photo: 'oleos.jpg' },
  },
  {
    // Near-black with electric blue. The short headline leaves the barber in view.
    slug: 'navalha', name: 'Navalha', businessType: 'barber',
    family: 'noir', scheme: 'meianoite', fontPair: 'grotesk-inter', density: 'regular',
    hero: { photo: 'corte.jpg', focal: [18, 30], headline: { pt: 'Corte ao milímetro.', en: 'Cut to the millimetre.' } },
    previousHero: { photo: 'cadeiras.jpg', alt_pt: 'Três cadeiras de barbeiro e parede de tijolo', alt_en: 'Three barber chairs and a brick wall' },
    platformPrimary: true,
  },
];

/** Who the new version is by, in the site history. Not a setup script's name, so tenant:apply won't replace it silently. */
export const STYLED_BY = 'demo:style';
const CLIENTS_DIR = join(import.meta.dirname, '..', 'clients');

export class DemoStyleError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Nothing was changed:\n  ${problems.join('\n  ')}`);
    this.problems = problems;
  }
}

export interface DemoReport { slug: string; name: string; changes: string[]; warnings: string[] }

class DryRun extends Error {
  readonly reports: DemoReport[];
  constructor(reports: DemoReport[]) { super('dry run'); this.reports = reports; }
}

/**
 * The library file of a seeded photo: by content (the seed names files by
 * hash), or by its original name when exactly one photo has it. Gallery order
 * isn't used: after an edit it could silently pick another picture.
 */
export async function resolvePhoto(tx: Tx, tenantId: string, slug: string, photo: string): Promise<string | null> {
  const source = await readFile(join(CLIENTS_DIR, slug, photo)).catch(() => null);
  if (source) {
    const [row] = await tx<{ file: string }[]>`select file from media where tenant_id = ${tenantId} and file = ${contentFileName(source)}`;
    if (row) return row.file;
  }
  const named = await tx<{ file: string }[]>`select file from media where tenant_id = ${tenantId} and lower(name) = ${photo.toLowerCase()}`;
  return named.length === 1 ? named[0].file : null;
}

/** Whether the image itself is in storage, not just its row. */
async function isStored(tenantId: string, file: string): Promise<boolean> {
  if (config.media.storage !== 's3') return !!(await readLocal(mediaKey(tenantId, file)));
  return fetch(mediaUrl(tenantId, file), { method: 'HEAD', signal: AbortSignal.timeout(10_000) }).then((r) => r.ok, () => false);
}

function familyPick(style: DemoStyle): Omit<FamilyDesign, 'family'> {
  return { scheme: style.scheme, fontPair: style.fontPair, density: style.density };
}

/** The same site in a demo's style. Pure, and the same again when applied to its own result. */
export function styledSite(site: SiteConfig, style: DemoStyle, photo: string, previousHero: string | null): SiteConfig {
  // Only the older fields go in, so a colour or shape picked for another family doesn't carry over.
  const { direction, palette, font } = site.design;
  const next = structuredClone(switchFamily({ ...site, design: { direction, palette, font } }, style.family, familyPick(style)));
  const sections = next.pages[0].sections;
  const hero = sections.find((s) => s.type === 'hero');
  if (!hero) throw new DemoStyleError([`${style.slug}: the home page has no hero section`]);

  const before = hero.data.photo;
  const { headline } = style.hero;
  hero.variant = 'photo';
  hero.visible = true;
  // `openings` shows the next free times, read from the real agenda.
  hero.data = { ...hero.data, photo, openings: true, ...(headline ? { headline_pt: headline.pt, headline_en: headline.en } : {}) };

  if (style.previousHero && previousHero && before === previousHero && before !== photo) {
    const { alt_pt, alt_en } = style.previousHero;
    for (const gallery of sections.filter((s) => s.type === 'gallery')) {
      const photos = (gallery.data.photos ?? []) as Obj[];
      if (photos.some((p) => p.file === previousHero)) continue;
      gallery.data = { ...gallery.data, photos: photos.map((p) => (p.file === photo ? { file: previousHero, alt_pt, alt_en } : p)) };
    }
  }
  if (style.hideBanners) for (const s of sections) if (s.type === 'banner') s.visible = false;
  return next;
}

async function makePlatformPrimary(tx: Tx, tenantId: string, slug: string, report: DemoReport): Promise<void> {
  const domain = `${slug}.${config.platformDomain}`;
  const [row] = await tx<{ tenant_id: string; is_primary: boolean; status: string }[]>`
    select tenant_id, is_primary, status from tenant_domains where domain = ${domain} for update`;
  if (!row || row.tenant_id !== tenantId || row.status !== 'active') {
    report.warnings.push(`${domain} is not an active address of this business; the primary domain was left as it is`);
    return;
  }
  if (row.is_primary) return;
  const [old] = await tx<{ domain: string }[]>`update tenant_domains set is_primary = false where tenant_id = ${tenantId} and is_primary returning domain`;
  await tx`update tenant_domains set is_primary = true where tenant_id = ${tenantId} and domain = ${domain}`;
  report.changes.push(`primary address: ${domain}${old ? ` (${old.domain} stays attached)` : ''}`);
}

// Older installations used a different gallery and placeholder reviews.
// Refresh only the demo pages and missing photos. Never re-provision a business.
async function sourcePages(tx: Tx, id: string, style: DemoStyle, apply: boolean, report: DemoReport) {
  const { slug } = style;
  if (!DEMO_STYLES.includes(style)) throw new DemoStyleError(['Only the bundled examples can be refreshed']);
  const spec = parseClientSpec(JSON.parse(await readFile(join(CLIENTS_DIR, slug + '.json'), 'utf8')));
  if (spec.slug !== slug || spec.status !== 'demo' || spec.name !== style.name || spec.business_type !== style.businessType)
    throw new DemoStyleError(['Invalid bundled demo']);
  const files = new Map<string,string>();
  for (const path of spec.site.images.paths) {
    if (!path.startsWith(slug + '/') || !/^[a-z]+\/[a-z]+\.jpg$/.test(path)) throw new DemoStyleError(['Unexpected demo image path']);
    const data = await readFile(join(CLIENTS_DIR, path));
    const file = contentFileName(data);
    files.set(path, file);
    const [existing] = await tx`select 1 from media where tenant_id=${id} and file=${file}`;
    if (!existing) {
      report.changes.push('add demo photo ' + path);
      if (apply) await addMedia(id, data, { tx, name: path.split('/')[1], by: STYLED_BY, contentHash: true });
    }
    if ((existing || apply) && !(await isStored(id, file))) throw new DemoStyleError([path + ' could not be verified']);
  }
  const layout = spec.site.layout;
  return { files, site: { ...layout, pages: layout.pages.map(p => ({
    ...p, sections: p.sections.map(s => mapSectionPhotos(s, path => files.get(path) ?? path)),
  })) }};
}

async function styleOne(tx: Tx, style: DemoStyle, refresh: boolean, apply: boolean): Promise<DemoReport> {
  const fail = (...problems: string[]) => new DemoStyleError(problems.map((p) => `${style.slug}: ${p}`));
  const design: FamilyDesign = { family: style.family, ...familyPick(style) };
  const unreadable = tokenProblems(tokensFor(design));
  if (unreadable.length) throw fail(...unreadable);

  const [t] = await tx<{ id: string; name: string; status: string; business_type: string }[]>`
    select id, name, status, business_type from tenants where slug = ${style.slug} for update`;
  if (!t) throw fail('not found; seed the demos first');
  if (t.status !== 'demo') throw fail(`its status is "${t.status}", not "demo"`);
  if (t.name !== style.name) throw fail(`its name is "${t.name}", not "${style.name}"`);
  if (t.business_type !== style.businessType) throw fail(`its type is "${t.business_type}", not "${style.businessType}"`);
  const current = await publishedVersion(t.id, tx);
  if (!current) throw fail('no published version to keep in the history');

  const report: DemoReport = { slug: style.slug, name: style.name, changes: [], warnings: [] };
  const source = refresh ? await sourcePages(tx, t.id, style, apply, report) : null;
  const resolve = (name: string) => source ? source.files.get(style.slug + '/' + name) ?? null : resolvePhoto(tx, t.id, style.slug, name);
  const photo = await resolve(style.hero.photo);
  if (!photo) throw fail(`${style.hero.photo} is not in the photo library`);
  if (!source && !(await isStored(t.id, photo))) throw fail(`${style.hero.photo} is in the library but its file can't be read`);
  const previousHero = style.previousHero ? await resolve(style.previousHero.photo) : null;

  const site = styledSite(source?.site ?? siteOf(current), style, photo, previousHero);
  const library = new Set((await tx<{ file: string }[]>`select file from media where tenant_id = ${t.id}`).map((m) => m.file));
  if (source && !apply) for (const file of source.files.values()) library.add(file);
  const { problems } = checkSite(site, { strict: true, isPhoto: (f) => library.has(f) });
  if (problems.length) throw fail(...problems);

  const look = `${FAMILY_INFO[style.family].en}, ${style.scheme}, ${style.fontPair}`;
  const theme = { ...current.theme, ...familyTheme(design) };
  const v = await publishFields(tx, t.id, { name: current.name, content: current.content, theme, site }, STYLED_BY, `Demo: ${look}`);
  if (v) report.changes.push(`site version ${v.number}: ${look}, ${style.hero.photo} (version ${current.number} stays in the history)`);
  if (v && (await draftVersion(t.id, tx))) report.warnings.push('there is an unpublished draft, left as it is; publishing it would replace this look');

  if (style.hero.focal) {
    const [x, y] = style.hero.focal;
    const framed = await tx`update media set focal_x = ${x}, focal_y = ${y} where tenant_id = ${t.id} and file = ${photo} and focal_x = 50 and focal_y = 50 returning id`;
    if (framed.length) report.changes.push(`framing of ${style.hero.photo}: ${x}/${y}`);
  }
  if (style.platformPrimary) await makePlatformPrimary(tx, t.id, style.slug, report);
  return report;
}

/**
 * Styles the demos in one transaction: all of them, or none if anything is
 * wrong. Without `apply` it does the same work and rolls it back, so the
 * report is what would really happen. Running it again changes nothing.
 */
export async function styleDemos(opts: { apply?: boolean; styles?: readonly DemoStyle[]; refresh?: boolean } = {}): Promise<DemoReport[]> {
  try {
    const reports = await sql.begin(async (tx) => {
      const done: DemoReport[] = [];
      const problems: string[] = [];
      // Always in the same order, so two runs can't lock each other out.
      for (const style of [...(opts.styles ?? DEMO_STYLES)].sort((a, b) => a.slug.localeCompare(b.slug))) {
        try {
          done.push(await styleOne(tx, style, !!opts.refresh, !!opts.apply));
        } catch (err) {
          if (!(err instanceof DemoStyleError)) throw err;
          problems.push(...err.problems);
        }
      }
      if (problems.length) throw new DemoStyleError(problems);
      if (!opts.apply) throw new DryRun(done);
      return done;
    });
    invalidateTenantCache();
    return reports;
  } catch (err) {
    if (err instanceof DryRun) return err.reports;
    throw err;
  }
}
