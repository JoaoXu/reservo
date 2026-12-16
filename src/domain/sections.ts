// Section types for the public site. Each type is described once, as data:
// its layout variants and its fields. The same description cleans stored
// content, validates what an owner saves (with readable problems) and, in the
// editor, builds the form. Owner text is plain text only (no HTML); links are
// the booking page, one of the site's pages, or an https address.
import { FILE_RE } from './media.ts';

export const SECTION_TYPES = [
  'hero', 'services', 'team', 'about', 'history', 'gallery', 'reviews', 'faq', 'hours_location', 'text_image', 'banner', 'cta', 'video',
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

export type Obj = Record<string, unknown>;

/**
 * Field kinds. `text` with i18n is stored as <key>_pt and <key>_en.
 * `photo` is a library file name; `photos` a list of { file, alt_pt, alt_en };
 * `ids` a list of names or ids (service categories, team members; empty = all);
 * `link` a target: "booking", "page:<slug>" or an https URL.
 */
export type Field =
  | { key: string; kind: 'text'; max: number; i18n?: boolean; required?: boolean; multiline?: boolean }
  | { key: string; kind: 'bool'; default: boolean }
  | { key: string; kind: 'photo' }
  | { key: string; kind: 'photos'; max: number }
  | { key: string; kind: 'ids' }
  | { key: string; kind: 'link' }
  | { key: string; kind: 'date' }
  | { key: string; kind: 'youtube'; required?: boolean }
  | { key: string; kind: 'list'; max: number; fields: Field[] };

export interface SectionSpec {
  variants: readonly string[];
  fields: Field[];
  /** Name in the editor. */
  pt: string; en: string;
}

const title: Field = { key: 'title', kind: 'text', max: 80, i18n: true };

export const SECTION_SPECS: Record<SectionType, SectionSpec> = {
  hero: {
    pt: 'Destaque (topo da página)', en: 'Hero (top of the page)',
    variants: ['photo', 'split', 'text', 'editorial'],
    fields: [
      { key: 'kicker', kind: 'text', max: 100, i18n: true },
      { key: 'headline', kind: 'text', max: 120, i18n: true },
      { key: 'intro', kind: 'text', max: 300, i18n: true, multiline: true },
      { key: 'photo', kind: 'photo' },
      { key: 'openings', kind: 'bool', default: true },
    ],
  },
  services: {
    pt: 'Serviços e preços', en: 'Services and prices',
    variants: ['list', 'cards', 'board'],
    fields: [title, { key: 'note', kind: 'text', max: 300, i18n: true, multiline: true }, { key: 'categories', kind: 'ids' }],
  },
  team: {
    pt: 'Equipa', en: 'Team',
    variants: ['grid', 'list'],
    fields: [title, { key: 'intro', kind: 'text', max: 300, i18n: true, multiline: true }, { key: 'staff', kind: 'ids' }],
  },
  about: {
    pt: 'Sobre nós', en: 'About us',
    variants: ['text', 'photo_left', 'photo_right'],
    fields: [title, { key: 'body', kind: 'text', max: 3000, i18n: true, multiline: true }, { key: 'photo', kind: 'photo' }, { key: 'photo2', kind: 'photo' }],
  },
  history: {
    pt: 'A nossa história', en: 'Our story',
    variants: ['timeline', 'alternating'],
    fields: [title, {
      key: 'entries', kind: 'list', max: 20, fields: [
        { key: 'label', kind: 'text', max: 40 },
        { key: 'title', kind: 'text', max: 100, i18n: true, required: true },
        { key: 'text', kind: 'text', max: 600, i18n: true, multiline: true },
        { key: 'photo', kind: 'photo' },
      ],
    }],
  },
  gallery: {
    pt: 'Galeria', en: 'Gallery',
    variants: ['grid', 'masonry', 'row'],
    fields: [title, { key: 'captions', kind: 'bool', default: true }, { key: 'photos', kind: 'photos', max: 30 }],
  },
  reviews: {
    pt: 'Opiniões de clientes', en: 'Customer reviews',
    variants: ['cards', 'quote'],
    fields: [title, {
      key: 'items', kind: 'list', max: 12, fields: [
        { key: 'quote', kind: 'text', max: 400, i18n: true, required: true, multiline: true },
        { key: 'name', kind: 'text', max: 60 },
        { key: 'date', kind: 'text', max: 40 },
      ],
    }],
  },
  faq: {
    pt: 'Perguntas frequentes', en: 'FAQ',
    variants: ['accordion'],
    fields: [title, {
      key: 'items', kind: 'list', max: 20, fields: [
        { key: 'q', kind: 'text', max: 160, i18n: true, required: true },
        { key: 'a', kind: 'text', max: 800, i18n: true, required: true, multiline: true },
      ],
    }],
  },
  hours_location: {
    pt: 'Horário e morada', en: 'Hours and address',
    variants: ['columns', 'compact'],
    fields: [title, { key: 'note', kind: 'text', max: 160, i18n: true }],
  },
  text_image: {
    pt: 'Texto e foto', en: 'Text and photo',
    variants: ['image_left', 'image_right'],
    fields: [
      { key: 'title', kind: 'text', max: 100, i18n: true },
      { key: 'body', kind: 'text', max: 2000, i18n: true, multiline: true },
      { key: 'photo', kind: 'photo' },
      { key: 'button', kind: 'text', max: 40, i18n: true },
      { key: 'link', kind: 'link' },
    ],
  },
  banner: {
    pt: 'Aviso', en: 'Announcement',
    variants: ['bar', 'block'],
    fields: [
      { key: 'text', kind: 'text', max: 200, i18n: true, required: true },
      { key: 'until', kind: 'date' },
      { key: 'link', kind: 'link' },
    ],
  },
  cta: {
    pt: 'Convite para marcar', en: 'Booking call to action',
    variants: ['centred', 'split'],
    fields: [
      { key: 'title', kind: 'text', max: 100, i18n: true, required: true },
      { key: 'text', kind: 'text', max: 300, i18n: true, multiline: true },
      { key: 'button', kind: 'text', max: 40, i18n: true },
    ],
  },
  video: {
    pt: 'Vídeo', en: 'Video',
    variants: ['embed'],
    fields: [{ key: 'title', kind: 'text', max: 100, i18n: true }, { key: 'url', kind: 'youtube', required: true }],
  },
};

// --- Cleaning and validation ----------------------------------------------------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PAGE_LINK_RE = /^page:[a-z0-9-]{2,40}$/;

/** The 11-character id of a YouTube watch, share, shorts or embed URL; null otherwise. */
export function youtubeId(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^(www\.|m\.)/, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.slice(1);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.pathname === '/watch' ? u.searchParams.get('v') : (/^\/(embed|shorts|live)\/([^/]+)/.exec(u.pathname)?.[2] ?? null);
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export function validLink(v: string): boolean {
  if (v === 'booking' || PAGE_LINK_RE.test(v)) return true;
  try { return new URL(v).protocol === 'https:' && v.length <= 300; } catch { return false; }
}

function plain(v: unknown): string {
  // Plain text: no control characters, normalised line endings, trimmed.
  return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim() : '';
}

/**
 * Cleans one object against a list of fields. Unknown keys are dropped;
 * problems (too long, missing, malformed) are reported with a path such as
 * "items[2].quote_pt" and the value is trimmed or dropped so the result is
 * always safe to render.
 */
function cleanFields(fields: Field[], raw: Obj, at: string, problems: string[], isPhoto: (v: string) => boolean, required: boolean): Obj {
  const out: Obj = {};
  for (const f of fields) {
    if (f.kind === 'text') {
      const keys = f.i18n ? [`${f.key}_pt`, `${f.key}_en`] : [f.key];
      for (const k of keys) {
        const v = plain(raw[k]);
        if (v.length > f.max) problems.push(`${at}${k}: at most ${f.max} characters`);
        if (v) out[k] = v.slice(0, f.max);
      }
      if (required && f.required && !out[keys[0]] && !(f.i18n && out[keys[1]])) problems.push(`${at}${keys[0]}: required`);
    } else if (f.kind === 'bool') {
      out[f.key] = typeof raw[f.key] === 'boolean' ? raw[f.key] : f.default;
    } else if (f.kind === 'photo') {
      const v = plain(raw[f.key]);
      if (v && !isPhoto(v)) problems.push(`${at}${f.key}: not a photo from the library`);
      if (v && isPhoto(v)) out[f.key] = v;
    } else if (f.kind === 'photos') {
      const list = Array.isArray(raw[f.key]) ? (raw[f.key] as unknown[]) : [];
      if (list.length > f.max) problems.push(`${at}${f.key}: at most ${f.max} photos`);
      out[f.key] = list.slice(0, f.max).flatMap((x, i) => {
        const o = (x && typeof x === 'object' ? x : {}) as Obj;
        const file = plain(o.file);
        if (!isPhoto(file)) { problems.push(`${at}${f.key}[${i}].file: not a photo from the library`); return []; }
        const alt_pt = plain(o.alt_pt).slice(0, 140), alt_en = plain(o.alt_en).slice(0, 140);
        return [{ file, ...(alt_pt ? { alt_pt } : {}), ...(alt_en ? { alt_en } : {}) }];
      });
    } else if (f.kind === 'ids') {
      const list = Array.isArray(raw[f.key]) ? (raw[f.key] as unknown[]) : [];
      out[f.key] = list.map(plain).filter((v) => v && v.length <= 80).slice(0, 60);
    } else if (f.kind === 'link' || f.kind === 'date' || f.kind === 'youtube') {
      const v = plain(raw[f.key]);
      const ok = f.kind === 'link' ? validLink(v) : f.kind === 'date' ? DATE_RE.test(v) && !Number.isNaN(Date.parse(v)) : !!youtubeId(v);
      if (v && !ok) problems.push(`${at}${f.key}: ${f.kind === 'link' ? 'must be the booking page, a page of the site or an https address' : f.kind === 'date' ? 'must be a date (YYYY-MM-DD)' : 'must be a YouTube link'}`);
      if (v && ok) out[f.key] = v;
      if (required && f.kind === 'youtube' && f.required && !out[f.key] && !v) problems.push(`${at}${f.key}: required`);
    } else {
      const list = Array.isArray(raw[f.key]) ? (raw[f.key] as unknown[]) : [];
      if (list.length > f.max) problems.push(`${at}${f.key}: at most ${f.max} items`);
      // A row someone added must be complete, whatever the mode.
      out[f.key] = list.slice(0, f.max).map((x, i) => cleanFields(f.fields, (x && typeof x === 'object' ? x : {}) as Obj, `${at}${f.key}[${i}].`, problems, isPhoto, true));
    }
  }
  return out;
}

export interface Section {
  id: string;
  type: SectionType;
  variant: string;
  visible: boolean;
  data: Obj;
  /** A band behind the section, from the site's palette; absent = the page background. */
  background?: SectionBackground;
}

/** Section backgrounds: the page itself, its surface colour, the accent, or the ink (a dark band). */
export const SECTION_BACKGROUNDS = ['default', 'surface', 'accent', 'ink'] as const;
export type SectionBackground = (typeof SECTION_BACKGROUNDS)[number];

export const SECTION_ID_RE = /^[a-z0-9-]{1,24}$/;

export function newSectionId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Cleans a section and lists what's wrong with it. A section with problems is
 * refused when saved and skipped (and logged) when a page is rendered.
 * `strict` also requires the section's own required fields (a call to action
 * needs its title): used when an owner saves that section's form, and for
 * client files. Otherwise a newly added, still empty section is fine; it just
 * doesn't show until filled in.
 */
export function checkSection(raw: unknown, at = '', opts: { isPhoto?: (v: string) => boolean; strict?: boolean; variants?: (type: SectionType) => readonly string[]; coerceVariant?: boolean } = {}): { section: Section | null; problems: string[] } {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
  const type = o.type as SectionType;
  if (!(SECTION_TYPES as readonly string[]).includes(type)) return { section: null, problems: [`${at}type: unknown section type`] };
  const spec = SECTION_SPECS[type];
  const problems: string[] = [];
  const id = typeof o.id === 'string' && SECTION_ID_RE.test(o.id) ? o.id : newSectionId();
  // A design family has its own variants per type (domain/families.ts). When reading, an unknown
  // one becomes the default instead of costing the section (it may come from another family).
  const variants = opts.variants ? opts.variants(type) : spec.variants;
  let variant = typeof o.variant === 'string' ? o.variant : variants[0];
  if (!variants.includes(variant)) {
    if (!opts.coerceVariant) problems.push(`${at}variant: must be one of ${variants.join(', ')}`);
    variant = variants[0];
  }
  const data = cleanFields(spec.fields, (o.data && typeof o.data === 'object' ? o.data : {}) as Obj, `${at}data.`, problems, opts.isPhoto ?? ((v) => FILE_RE.test(v)), opts.strict ?? false);
  let background: SectionBackground | undefined;
  if (o.background !== undefined && o.background !== 'default') {
    if ((SECTION_BACKGROUNDS as readonly string[]).includes(o.background as string)) background = o.background as SectionBackground;
    else problems.push(`${at}background: must be one of ${SECTION_BACKGROUNDS.join(', ')}`);
  }
  return { section: { id, type, variant, visible: o.visible !== false, data, ...(background ? { background } : {}) }, problems };
}

/** A new section with empty content. */
export function blankSection(type: SectionType, variant?: string): Section {
  return checkSection({ type, variant: variant ?? SECTION_SPECS[type].variants[0], data: {} }).section!;
}

/**
 * A copy of the section with every photo value passed through `fn` (client
 * files use it to swap image paths for library file names).
 */
export function mapSectionPhotos(s: Section, fn: (v: string) => string): Section {
  const walk = (fields: Field[], o: Obj): Obj => {
    const out: Obj = { ...o };
    for (const f of fields) {
      if (f.kind === 'photo' && typeof o[f.key] === 'string') out[f.key] = fn(o[f.key] as string);
      else if (f.kind === 'photos') out[f.key] = ((o[f.key] as Obj[] | undefined) ?? []).map((p) => ({ ...p, file: fn(p.file as string) }));
      else if (f.kind === 'list') out[f.key] = ((o[f.key] as Obj[] | undefined) ?? []).map((row) => walk(f.fields, row));
    }
    return out;
  };
  return { ...s, data: walk(SECTION_SPECS[s.type].fields, s.data) };
}

/** Every photo value a section refers to. */
export function sectionPhotos(s: Section): string[] {
  const found: string[] = [];
  mapSectionPhotos(s, (v) => { found.push(v); return v; });
  return found;
}
