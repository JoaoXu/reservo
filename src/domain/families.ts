// Design families (site schema 3). A family is a complete design: its own
// markup for navigation, hero, services, gallery and footer
// (src/web/families/<family>.ts), its stylesheet, its curated palettes and its
// font pairs. Section types and their content are shared with older sites, so
// content survives a change of family; section *variants* belong to a family.
//
// Older sites (schema 2, "directions") keep rendering through the frozen
// renderer in src/web/sections.ts; nothing here touches them.
import { contrast, type Direction } from './design.ts';
import { accessibleAccent } from './colour.ts';
import type { Obj, SectionType } from './sections.ts';

/** The themes, in the order the gallery shows them. */
export const FAMILIES = ['studio', 'editorial', 'noir', 'aura', 'linha', 'future', 'sereno', 'tipo', 'muse', 'forma'] as const;
export type Family = (typeof FAMILIES)[number];
export const DENSITIES = ['compact', 'regular', 'spacious'] as const;
export type Density = (typeof DENSITIES)[number];

/** The colour roles every family stylesheet is written against. */
export interface Tokens {
  bg: string; bg2: string; surface: string;
  text: string; text2: string; muted: string;
  accent: string; onAccent: string; border: string;
}
export interface FamilyPalette extends Tokens { pt: string; en: string; dark: boolean }

export const FAMILY_PALETTES: Record<string, FamilyPalette> = {
  petala: { pt: 'Pétala', en: 'Petal', dark: false, bg: '#fff8f6', bg2: '#f5e5e3', surface: '#ffffff', text: '#321f26', text2: '#50353e', muted: '#73545f', accent: '#842f4b', onAccent: '#ffffff', border: '#ddc6ca' },
  agua: { pt: 'Água', en: 'Sea glass', dark: false, bg: '#f5f9f8', bg2: '#e1eeec', surface: '#ffffff', text: '#142f2e', text2: '#2b4947', muted: '#486360', accent: '#195b57', onAccent: '#ffffff', border: '#bed5d2' },
  // Éditorial: paper and ink, with one deep colour at most.
  tinta: { pt: 'Tinta', en: 'Ink', dark: false, bg: '#f5f3ef', bg2: '#ebe7e0', surface: '#ffffff', text: '#151311', text2: '#4a4540', muted: '#6b655e', accent: '#151311', onAccent: '#f5f3ef', border: '#d6d0c6' },
  bordeus: { pt: 'Bordéus', en: 'Oxblood', dark: false, bg: '#f6f1ee', bg2: '#ece3de', surface: '#ffffff', text: '#211c1c', text2: '#4f4545', muted: '#6f6363', accent: '#681d31', onAccent: '#f6f1ee', border: '#dbcec8' },
  veludo: { pt: 'Veludo', en: 'Velvet', dark: true, bg: '#2b0d16', bg2: '#35121d', surface: '#401825', text: '#f6f1ee', text2: '#dcc8c8', muted: '#b99fa2', accent: '#f6f1ee', onAccent: '#2b0d16', border: '#57262f' },
  // Noir: near-black, never black and gold.
  carvao: { pt: 'Carvão', en: 'Charcoal', dark: true, bg: '#0b0b0c', bg2: '#121214', surface: '#19191c', text: '#f4f4f2', text2: '#b8b8b4', muted: '#8e8e8a', accent: '#e8e4da', onAccent: '#0b0b0c', border: '#2a2a2e' },
  brasa: { pt: 'Brasa', en: 'Ember', dark: true, bg: '#0d0b0a', bg2: '#151210', surface: '#1d1916', text: '#f5f1ec', text2: '#bdb5ac', muted: '#958c82', accent: '#ff5a2b', onAccent: '#0d0b0a', border: '#2e2824' },
  meianoite: { pt: 'Meia-noite', en: 'Midnight', dark: true, bg: '#090d16', bg2: '#0f1522', surface: '#151d2c', text: '#f4f7ff', text2: '#aeb8cc', muted: '#8792aa', accent: '#6c95ff', onAccent: '#090d16', border: '#232d40' },
  // Future: clean monochrome with one vivid, controlled accent.
  cobalto: { pt: 'Cobalto', en: 'Cobalt', dark: false, bg: '#ffffff', bg2: '#f2f3f5', surface: '#ffffff', text: '#0a0a0b', text2: '#3f4147', muted: '#62656d', accent: '#2b4bff', onAccent: '#ffffff', border: '#d9dbe0' },
  sinal: { pt: 'Sinal', en: 'Signal', dark: false, bg: '#f4f4f1', bg2: '#e9e9e4', surface: '#ffffff', text: '#0c0c0c', text2: '#3d3d3a', muted: '#5f5f5a', accent: '#f0431a', onAccent: '#0c0c0c', border: '#d2d2cc' },
  orbita: { pt: 'Órbita', en: 'Orbit', dark: true, bg: '#0a0a0c', bg2: '#111114', surface: '#18181c', text: '#f5f5f7', text2: '#b4b4bc', muted: '#8a8a94', accent: '#9ae6ff', onAccent: '#0a0a0c', border: '#26262c' },
  // Studio: soft neutral surfaces with one confident colour.
  porcelana: { pt: 'Porcelana', en: 'Porcelain', dark: false, bg: '#fbfbf9', bg2: '#f0f0ec', surface: '#ffffff', text: '#17181a', text2: '#44474c', muted: '#63676e', accent: '#1f5c4a', onAccent: '#ffffff', border: '#dcdcd6' },
  mineral: { pt: 'Mineral', en: 'Mineral', dark: false, bg: '#eef1f4', bg2: '#e1e6ec', surface: '#ffffff', text: '#131a22', text2: '#3e4955', muted: '#566170', accent: '#1d4ed8', onAccent: '#ffffff', border: '#cbd3dc' },
  grafite: { pt: 'Grafite', en: 'Graphite', dark: true, bg: '#141517', bg2: '#1b1d20', surface: '#23262a', text: '#f3f4f5', text2: '#b9bdc4', muted: '#8f949d', accent: '#aab6ff', onAccent: '#141517', border: '#2e3136' },
  // Aura: natural, low-contrast surfaces; deep greens and plum.
  sal: { pt: 'Sal', en: 'Salt', dark: false, bg: '#f4f2ec', bg2: '#e8e5db', surface: '#fbfaf6', text: '#23302b', text2: '#46534d', muted: '#586560', accent: '#2f5d50', onAccent: '#f4f2ec', border: '#d7d3c6' },
  duna: { pt: 'Duna', en: 'Dune', dark: false, bg: '#efe9e1', bg2: '#e2dace', surface: '#f8f4ee', text: '#2b2330', text2: '#50465a', muted: '#60566a', accent: '#5a3d6b', onAccent: '#f6f1ea', border: '#d3c9bc' },
  floresta: { pt: 'Floresta', en: 'Forest', dark: true, bg: '#16241f', bg2: '#1c2d27', surface: '#233730', text: '#eef0e6', text2: '#c3cabb', muted: '#9aa594', accent: '#e3d9b8', onAccent: '#16241f', border: '#2f463d' },
  // Linha: drawing-office white, black lines, one signal colour.
  tecnico: { pt: 'Técnico', en: 'Technical', dark: false, bg: '#ffffff', bg2: '#f4f4f3', surface: '#ffffff', text: '#111111', text2: '#444444', muted: '#666666', accent: '#d42a1b', onAccent: '#ffffff', border: '#d4d4d2' },
  planta: { pt: 'Planta', en: 'Blueprint', dark: false, bg: '#f3f5f9', bg2: '#e6eaf2', surface: '#ffffff', text: '#0f1b33', text2: '#3a4763', muted: '#55617b', accent: '#0f3fd1', onAccent: '#ffffff', border: '#cdd4e1' },
  ardosia: { pt: 'Ardósia', en: 'Slate', dark: true, bg: '#12161b', bg2: '#181d24', surface: '#1f252d', text: '#eef1f4', text2: '#b3bcc7', muted: '#8792a0', accent: '#7fd1c3', onAccent: '#12161b', border: '#2a323c' },
  // Sereno: quiet paper tones, no bright colour.
  linho: { pt: 'Linho', en: 'Linen', dark: false, bg: '#f7f6f3', bg2: '#edebe6', surface: '#ffffff', text: '#2a2a28', text2: '#4d4c49', muted: '#676662', accent: '#2a2a28', onAccent: '#f7f6f3', border: '#dddad3' },
  nevoa: { pt: 'Névoa', en: 'Mist', dark: false, bg: '#f1f4f5', bg2: '#e4e9eb', surface: '#ffffff', text: '#22303a', text2: '#44545f', muted: '#5a6974', accent: '#2f4f63', onAccent: '#f1f4f5', border: '#d0d8dc' },
  sombra: { pt: 'Sombra', en: 'Shade', dark: true, bg: '#1e1f21', bg2: '#25272a', surface: '#2c2f32', text: '#ecebe7', text2: '#bfbdb7', muted: '#99978f', accent: '#ecebe7', onAccent: '#1e1f21', border: '#3a3d41' },
  // Keep the stored keys for published themes and saved proposals.
  cartaz: { pt: 'Marfim', en: 'Ivory', dark: false, bg: '#faf8f4', bg2: '#efeae3', surface: '#ffffff', text: '#29241f', text2: '#574f47', muted: '#70665c', accent: '#48362b', onAccent: '#fffaf3', border: '#d9d2c8' },
  menta: { pt: 'Sálvia', en: 'Sage', dark: false, bg: '#eff1eb', bg2: '#e2e7dc', surface: '#fafbf7', text: '#222c26', text2: '#47554a', muted: '#566453', accent: '#384d40', onAccent: '#f8faf4', border: '#cbd3c7' },
  amarelo: { pt: 'Café', en: 'Espresso', dark: true, bg: '#211d1b', bg2: '#2c2724', surface: '#342e2a', text: '#faf4ed', text2: '#dbd0c6', muted: '#b7a99e', accent: '#e2c6ad', onAccent: '#271f1a', border: '#514943' },
};

const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const SERIF = '"Iowan Old Style", "Palatino Linotype", Georgia, serif';
/** Display and text faces, with the files a page preloads. All open-licence (OFL), self-hosted. */
export const FAMILY_FONTS: Record<string, { pt: string; en: string; display: string; body: string; files: string[] }> = {
  'serif-instrument': { pt: 'Instrument Serif com Instrument Sans', en: 'Instrument Serif with Instrument Sans', display: `"Instrument Serif", ${SERIF}`, body: `"Instrument Sans", ${SANS}`, files: ['instrument-serif.woff2', 'instrument-sans.woff2'] },
  'bodoni-instrument': { pt: 'Bodoni com Instrument Sans', en: 'Bodoni with Instrument Sans', display: `"Bodoni Moda", "Didot", ${SERIF}`, body: `"Instrument Sans", ${SANS}`, files: ['bodoni-moda.woff2', 'instrument-sans.woff2'] },
  'grotesk-inter': { pt: 'Space Grotesk com Inter', en: 'Space Grotesk with Inter', display: `"Space Grotesk", ${SANS}`, body: `"Inter", ${SANS}`, files: ['space-grotesk.woff2', 'inter.woff2'] },
  schibsted: { pt: 'Schibsted Grotesk', en: 'Schibsted Grotesk', display: `"Schibsted Grotesk", ${SANS}`, body: `"Schibsted Grotesk", ${SANS}`, files: ['schibsted-grotesk.woff2'] },
  instrument: { pt: 'Instrument Sans', en: 'Instrument Sans', display: `"Instrument Sans", ${SANS}`, body: `"Instrument Sans", ${SANS}`, files: ['instrument-sans.woff2'] },
  'cormorant-figtree': { pt: 'Cormorant Garamond com Figtree', en: 'Cormorant Garamond with Figtree', display: `"Cormorant Garamond", ${SERIF}`, body: `"Figtree", ${SANS}`, files: ['cormorant-garamond.woff2', 'figtree.woff'] },
  'fraunces-figtree': { pt: 'Fraunces com Figtree', en: 'Fraunces with Figtree', display: `"Fraunces", ${SERIF}`, body: `"Figtree", ${SANS}`, files: ['fraunces.woff2', 'figtree.woff'] },
  'jost-inter': { pt: 'Jost com Inter', en: 'Jost with Inter', display: `"Jost", "Futura", ${SANS}`, body: `"Inter", ${SANS}`, files: ['jost.woff2', 'inter.woff2'] },
  'newsreader-figtree': { pt: 'Newsreader com Figtree', en: 'Newsreader with Figtree', display: `"Newsreader", ${SERIF}`, body: `"Figtree", ${SANS}`, files: ['newsreader.woff', 'figtree.woff'] },
  'oswald-inter': { pt: 'Oswald com Inter', en: 'Oswald with Inter', display: `"Oswald", "Arial Narrow", ${SANS}`, body: `"Inter", ${SANS}`, files: ['oswald.woff2', 'inter.woff2'] },
  'sora-inter': { pt: 'Sora com Inter', en: 'Sora with Inter', display: `"Sora", ${SANS}`, body: `"Inter", ${SANS}`, files: ['sora.woff2', 'inter.woff2'] },
};

interface FamilyInfo {
  pt: string; en: string; hint_pt: string; hint_en: string;
  /** What older code that only knows directions sees (share image, sharing kit): the closest direction. */
  legacy: Direction;
  palettes: string[];
  fontPairs: string[];
  /** Variants per section type; a type not listed has the single variant 'default'. */
  variants: Partial<Record<SectionType, string[]>>;
}

export const FAMILY_INFO: Record<Family, FamilyInfo> = {
  muse: {
    pt: 'Muse', en: 'Muse',
    hint_pt: 'Uma montra assimétrica para unhas, cortes e cor.',
    hint_en: 'An asymmetric showcase for nail art, cuts and colour.',
    legacy: 'editorial', palettes: ['petala', 'bordeus', 'veludo'], fontPairs: ['serif-instrument', 'instrument'],
    variants: { hero: ['photo', 'type'], services: ['cards'], gallery: ['bento'], banner: ['bar', 'block'] },
  },
  forma: {
    pt: 'Forma', en: 'Forma',
    hint_pt: 'Tratamentos fáceis de comparar, da depilação aos cuidados de rosto.',
    hint_en: 'Easy-to-compare treatments, from waxing to facials.',
    legacy: 'minimal', palettes: ['agua', 'linho', 'floresta'], fontPairs: ['instrument', 'newsreader-figtree'],
    variants: { hero: ['photo', 'type'], services: ['cards'], gallery: ['bento'], banner: ['bar', 'block'] },
  },
  studio: {
    pt: 'Studio', en: 'Studio',
    hint_pt: 'Moderno e claro: texto de um lado, fotografia do outro, cartões suaves. Serve a quase todos os negócios.',
    hint_en: 'Modern and clear: words on one side, photograph on the other, soft cards. Suits almost any business.',
    legacy: 'minimal', palettes: ['porcelana', 'mineral', 'grafite'], fontPairs: ['schibsted', 'instrument'],
    variants: { hero: ['photo', 'type'], services: ['cards'], gallery: ['bento'], banner: ['bar', 'block'] },
  },
  aura: {
    pt: 'Aura', en: 'Aura',
    hint_pt: 'Calmo e natural: tudo centrado, serifa leve, fotografias em arco. Para spas, massagem e bem-estar.',
    hint_en: 'Calm and natural: everything centred, a light serif, arched photographs. For spas, massage and wellness.',
    legacy: 'organic', palettes: ['sal', 'duna', 'floresta'], fontPairs: ['cormorant-figtree', 'fraunces-figtree'],
    variants: { hero: ['photo', 'type'], services: ['menu'], gallery: ['columns'], banner: ['bar', 'block'] },
  },
  linha: {
    pt: 'Linha', en: 'Linha',
    hint_pt: 'Rigoroso e técnico: menu lateral, linhas finas, serviços em tabela. Para clínicas de estética e estúdios de precisão.',
    hint_en: 'Exact and technical: a side menu, fine lines, services in a table. For aesthetic clinics and precision studios.',
    legacy: 'minimal', palettes: ['tecnico', 'planta', 'ardosia'], fontPairs: ['jost-inter', 'grotesk-inter'],
    variants: { hero: ['photo', 'type'], services: ['table'], gallery: ['sheet'], banner: ['bar', 'block'] },
  },
  sereno: {
    pt: 'Sereno', en: 'Sereno',
    hint_pt: 'Discreto: uma só coluna estreita, letra pequena e cuidada, nada a gritar. Para quem trabalha sozinho ou prefere sossego.',
    hint_en: 'Understated: one narrow column, small careful type, nothing shouting. For people who work alone or prefer quiet.',
    legacy: 'soft', palettes: ['linho', 'nevoa', 'sombra'], fontPairs: ['newsreader-figtree', 'fraunces-figtree'],
    variants: { hero: ['photo', 'type'], services: ['list'], gallery: ['pairs'], banner: ['bar', 'block'] },
  },
  tipo: {
    pt: 'Tipo', en: 'Tipo',
    hint_pt: 'Tipografia elegante, tons naturais e espaço para uma fotografia de capa.',
    hint_en: 'Fine serif lettering, natural tones and room for a full-width cover photo.',
    legacy: 'editorial', palettes: ['cartaz', 'menta', 'amarelo'], fontPairs: ['bodoni-instrument', 'fraunces-figtree', 'oswald-inter'],
    variants: { hero: ['photo', 'type'], services: ['poster'], gallery: ['strip'], banner: ['bar', 'block'] },
  },
  editorial: {
    pt: 'Éditorial', en: 'Éditorial',
    hint_pt: 'Como uma revista de moda: títulos em serifa enormes, fotos grandes, muito espaço. Para cabeleireiros e marcas de beleza.',
    hint_en: 'Like a fashion magazine: huge serif headlines, large photos, lots of space. For hair salons and beauty brands.',
    legacy: 'editorial', palettes: ['tinta', 'bordeus', 'veludo'], fontPairs: ['serif-instrument', 'bodoni-instrument'],
    variants: { hero: ['photo', 'type'], services: ['index'], gallery: ['spread'], banner: ['bar', 'block'] },
  },
  noir: {
    pt: 'Noir', en: 'Noir',
    hint_pt: 'Escuro e cinematográfico: fotografia de ecrã inteiro, contraste forte, marcação sempre à vista. Para barbearias e grooming.',
    hint_en: 'Dark and cinematic: full-screen photography, strong contrast, booking always in view. For barbershops and grooming.',
    legacy: 'dark', palettes: ['carvao', 'brasa', 'meianoite'], fontPairs: ['grotesk-inter', 'sora-inter'],
    variants: { hero: ['photo', 'type'], services: ['rows'], gallery: ['strip'], banner: ['bar', 'block'] },
  },
  future: {
    pt: 'Future', en: 'Future',
    hint_pt: 'Geométrico e tecnológico: tipografia enorme, grelha rigorosa, uma cor viva. Para estúdios de estética e unhas.',
    hint_en: 'Geometric and high-tech: huge type, a strict grid, one vivid colour. For aesthetic and nail studios.',
    legacy: 'minimal', palettes: ['cobalto', 'sinal', 'orbita'], fontPairs: ['sora-inter', 'grotesk-inter'],
    variants: { hero: ['photo', 'type'], services: ['tiles', 'rows'], gallery: ['grid'], banner: ['bar', 'block'] },
  },
};

export const isFamily = (v: unknown): v is Family => (FAMILIES as readonly string[]).includes(v as string);

export function familyVariants(family: Family, type: SectionType): readonly string[] {
  return FAMILY_INFO[family].variants[type] ?? ['default'];
}

/** The family part of a site's design. */
export interface FamilyDesign {
  family: Family;
  /** A palette of this family (FAMILY_PALETTES). */
  scheme: string;
  fontPair: string;
  density: Density;
  buttons?: Shape;
  corners?: Shape;
  /** The owner's own brand colour; shown as the accent once made accessible. */
  accent?: string;
}

export const SHAPES = ['default', 'straight', 'soft', 'round'] as const;
export type Shape = typeof SHAPES[number];
export const SCHEMES = Object.keys(FAMILY_PALETTES);
export const PAIRS = Object.keys(FAMILY_FONTS);

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The family design stored in a site's `design`, or null for an older site.
 * Unknown values fall back to the family's defaults; `problems` (when given)
 * lists what a save must refuse.
 */
export function familyDesignOf(d: Obj, problems?: string[]): FamilyDesign | null {
  if (d.family === undefined) return null;
  if (!isFamily(d.family)) {
    problems?.push(`design.family: must be one of ${FAMILIES.join(', ')}`);
    return null;
  }
  const info = FAMILY_INFO[d.family];
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    if (d[key] === undefined || allowed.includes(d[key] as T)) return (d[key] as T) ?? fallback;
    problems?.push(`design.${key}: must be one of ${allowed.join(', ')}`);
    return fallback;
  };
  const design: FamilyDesign = {
    family: d.family,
    scheme: pick('scheme', SCHEMES, info.palettes[0]),
    fontPair: pick('fontPair', PAIRS, info.fontPairs[0]),
    density: pick('density', DENSITIES, 'regular'),
  };
  for (const key of ['buttons', 'corners'] as const) {
    const shape = pick(key, SHAPES, 'default');
    if (shape !== 'default') design[key] = shape;
  }
  if (typeof d.accent === 'string' && d.accent) {
    if (HEX.test(d.accent)) design.accent = d.accent.toLowerCase();
    else problems?.push('design.accent: must be a colour like #2b4bff');
  }
  return design;
}

/** The colours a design renders with: its palette, with the owner's brand colour (made accessible) as the accent. */
export function tokensFor(design: FamilyDesign): Tokens & { dark: boolean; accentAdjusted: boolean } {
  const p = FAMILY_PALETTES[design.scheme] ?? FAMILY_PALETTES[FAMILY_INFO[design.family].palettes[0]];
  const { pt: _pt, en: _en, ...tokens } = p;
  if (!design.accent) return { ...tokens, accentAdjusted: false };
  const a = accessibleAccent(design.accent, p.bg);
  return { ...tokens, accent: a.accent, onAccent: a.onAccent, accentAdjusted: a.adjusted };
}

/** The four colours older code reads from a tenant's theme (share image, sharing kit, app icon, booking pages). */
export function familyTheme(design: FamilyDesign): { ink: string; paper: string; accent: string; soft: string; palette: 'custom' } {
  const t = tokensFor(design);
  return { ink: t.text, paper: t.bg, accent: t.accent, soft: t.bg2, palette: 'custom' };
}

/** Contrast failures of a token set (WCAG AA: 4.5:1 for text, 3:1 for the accent as an interface colour). */
export function tokenProblems(t: Tokens): string[] {
  const pairs: [string, string, string, number][] = [
    ['text on bg', t.text, t.bg, 4.5], ['text on bg2', t.text, t.bg2, 4.5], ['text on surface', t.text, t.surface, 4.5],
    ['text2 on bg', t.text2, t.bg, 4.5], ['text2 on bg2', t.text2, t.bg2, 4.5], ['text2 on surface', t.text2, t.surface, 4.5],
    ['muted on bg', t.muted, t.bg, 4.5], ['muted on bg2', t.muted, t.bg2, 4.5],
    ['onAccent on accent', t.onAccent, t.accent, 4.5], ['accent on bg', t.accent, t.bg, 3],
  ];
  return pairs.filter(([, a, b, min]) => contrast(a, b) < min).map(([name, a, b, min]) => `${name}: ${contrast(a, b).toFixed(2)}:1, needs ${min}:1 (${a} on ${b})`);
}

/** Starting design for a family. */
export function defaultFamilyDesign(family: Family): FamilyDesign {
  const info = FAMILY_INFO[family];
  return { family, scheme: info.palettes[0], fontPair: info.fontPairs[0], density: 'regular' };
}

// --- Suggestions --------------------------------------------------------------------------
/** What we know about a business when suggesting themes. Counts only; nothing personal. */
// First suggestion only. Saved designs and explicit palette choices always take precedence.
export function starterScheme(family: Family, type: string): string {
  if (family === 'aura' && type === 'nails') return 'duna';
  if (family === 'editorial' && type === 'salon') return 'bordeus';
  if (family === 'sereno' && type === 'massage') return 'nevoa';
  return FAMILY_INFO[family].palettes[0];
}

export interface BusinessFacts { type: string; photos: number; services: number; staff: number }

const BY_TYPE: Record<string, Family[]> = {
  barber: ['noir', 'tipo', 'studio'], salon: ['editorial', 'studio', 'aura'], massage: ['aura', 'sereno', 'studio'],
  nails: ['muse', 'aura', 'future'], beauty: ['forma', 'linha', 'studio'],
};
const TYPE_WORD: Record<string, [string, string]> = {
  barber: ['barbearias', 'barbershops'], salon: ['cabeleireiros', 'hair salons'], massage: ['massagem e bem-estar', 'massage and wellness'],
  nails: ['estúdios de unhas', 'nail studios'], beauty: ['estética', 'beauty studios'],
};

/**
 * Three themes for this business, best first, each with the reason in one
 * line. Rules, not a model: the kind of business, whether it has photographs,
 * how long its menu is, whether it is one person. (With AI on, the editor
 * replaces these with generated proposals.)
 */
export function recommendFamilies(f: BusinessFacts): { family: Family; pt: string; en: string }[] {
  const score = new Map<Family, number>(FAMILIES.map((x) => [x, 0]));
  const why = new Map<Family, [string, string]>();
  const add = (family: Family, n: number, pt?: string, en?: string) => {
    score.set(family, (score.get(family) ?? 0) + n);
    if (pt && en && n > 0 && !why.has(family)) why.set(family, [pt, en]);
  };
  if (f.type === 'nails') add('muse', 3);
  if (f.type === 'beauty' && f.services <= 25) add('forma', 4);
  if (f.photos === 0) {
    add('tipo', 6, 'Sem fotografias, o nome e os serviços ficam em destaque.', 'Without photos, the design puts your name and services first.');
    add('sereno', 3, 'Funciona bem sem fotografias: texto calmo e direto.', 'Works well without photos: calm, direct text.');
    add('linha', 2, 'Funciona bem sem fotografias: informação clara, em linhas finas.', 'Works well without photos: clear information on fine lines.');
    // Match the photo-free compositions to the trade. A long menu still favours Linha.
    const short = f.services <= 25;
    if (short && f.type === 'salon') add('editorial', 4, 'Uma capa tipográfica com os próximos horários.', 'A typographic cover with upcoming times.');
    else add('editorial', -3);
    if (short && f.type === 'barber') add('noir', 6, 'Contraste forte, com preços e horários em destaque.', 'High contrast with prominent prices and times.');
    else add('noir', -4);
    if (short && f.type === 'nails') add('aura', 7, 'Um desenho floral e uma lista de serviços leve.', 'A floral illustration and a light service menu.');
    else add('aura', -3);
  } else if (f.photos >= 5) {
    add('editorial', 1); add('noir', 1); add('aura', 1);
  }
  if (f.services > 25) {
    add('linha', 4, 'Tem muitos serviços: a tabela mantém-nos fáceis de comparar.', 'You have many services: the table keeps them easy to compare.');
    add('studio', 1); add('tipo', -3); add('aura', -1);
  }
  if (f.staff <= 1) add('sereno', 2, 'Trabalha sozinho: um site sossegado, sem nada a mais.', 'You work alone: a quiet site with nothing extra.');
  const word = TYPE_WORD[f.type] ?? TYPE_WORD.beauty;
  (BY_TYPE[f.type] ?? BY_TYPE.beauty).forEach((family, i) => add(family, 3 - i, `Pensado para ${word[0]}.`, `Made for ${word[1]}.`));
  return [...score.entries()].sort((a, b) => b[1] - a[1] || FAMILIES.indexOf(a[0]) - FAMILIES.indexOf(b[0])).slice(0, 3).map(([family]) => {
    const [pt, en] = why.get(family) ?? [FAMILY_INFO[family].hint_pt, FAMILY_INFO[family].hint_en];
    return { family, pt, en };
  });
}
