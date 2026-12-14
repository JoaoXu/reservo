// The curated design choices for a business's site: a direction (a complete
// brand system: composition, type, buttons, corners, spacing, image
// treatment), a font pairing and a colour palette. Owners pick from these (or
// a custom palette that passes the contrast rules), so every site stays
// readable and on-brand. Each direction has its own stylesheet
// (public/css/site/<direction>.css) on top of the shared base (site/base.css).

export const DIRECTIONS = ['organic', 'soft', 'dark', 'editorial', 'minimal'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** Site JSON before schema 2 named the design "theme"; this is the direction each became. */
export const LEGACY_THEME: Record<string, Direction> = { spa: 'organic', salao: 'soft', barbearia: 'dark' };

// All fonts are self-hosted (see public/fonts).
export const FONT_PAIRS = ['newsreader', 'cormorant', 'figtree', 'jost', 'oswald', 'schibsted', 'instrument', 'bodoni'] as const;
export type FontPair = (typeof FONT_PAIRS)[number];

/** Font settings before schema 2; this is the pairing each became. */
export const LEGACY_FONT: Record<string, FontPair> = { serif: 'newsreader', sans: 'figtree', condensed: 'oswald', geometric: 'jost' };

export const FONT_INFO: Record<FontPair, { pt: string; en: string }> = {
  newsreader: { pt: 'Serifada e calma (Newsreader + Figtree)', en: 'Calm serif (Newsreader + Figtree)' },
  cormorant: { pt: 'Clássica e delicada (Cormorant + Figtree)', en: 'Delicate classic (Cormorant + Figtree)' },
  figtree: { pt: 'Sem serifa, simples (Figtree)', en: 'Simple sans-serif (Figtree)' },
  jost: { pt: 'Geométrica e leve (Jost)', en: 'Light geometric (Jost)' },
  oswald: { pt: 'Estreita e forte (Oswald + Figtree)', en: 'Bold condensed (Oswald + Figtree)' },
  schibsted: { pt: 'Moderna e firme (Schibsted Grotesk)', en: 'Firm modern (Schibsted Grotesk)' },
  instrument: { pt: 'Editorial, de revista (Instrument Serif + Figtree)', en: 'Magazine editorial (Instrument Serif + Figtree)' },
  bodoni: { pt: 'Contraste alto, de moda (Bodoni Moda + Figtree)', en: 'High-contrast fashion (Bodoni Moda + Figtree)' },
};

export const DIRECTION_INFO: Record<Direction, { pt: string; en: string; hint_pt: string; hint_en: string; fonts: FontPair[]; palettes: string[] }> = {
  organic: {
    pt: 'Orgânico', en: 'Organic',
    hint_pt: 'Calmo e natural, títulos serifados e uma linha de maré. Para massagem, spa e bem-estar.',
    hint_en: 'Calm and natural, serif headings and a tide line. For massage, spa and wellness.',
    fonts: ['newsreader', 'cormorant', 'figtree'], palettes: ['salvia', 'terracota', 'oceano', 'oliva'],
  },
  soft: {
    pt: 'Suave', en: 'Soft',
    hint_pt: 'Claro e delicado, muito espaço e fotos em arco como um espelho. Para unhas, beleza e cabeleireiros.',
    hint_en: 'Light and delicate, lots of space and arched photos like a mirror. For nails, beauty and hair.',
    fonts: ['jost', 'newsreader', 'cormorant'], palettes: ['rosa', 'coral', 'menta', 'lilas'],
  },
  dark: {
    pt: 'Escuro', en: 'Dark',
    hint_pt: 'Escuro e forte, letras estreitas e uma tabela de preços como na montra. Para barbearias.',
    hint_en: 'Dark and bold, condensed type and a price board like a shop window. For barbers.',
    fonts: ['oswald', 'schibsted', 'figtree'], palettes: ['carvao', 'noite', 'sangue', 'oficina'],
  },
  editorial: {
    pt: 'Editorial', en: 'Editorial',
    hint_pt: 'Como uma revista: títulos grandes, fotos que saem da grelha, composição assimétrica. Para cabeleireiros e estúdios com boas fotos.',
    hint_en: 'Like a magazine: big headlines, photos breaking the grid, asymmetric layouts. For hair salons and studios with good photos.',
    fonts: ['instrument', 'bodoni'], palettes: ['jornal', 'vinho', 'grafite'],
  },
  minimal: {
    pt: 'Minimalista', en: 'Minimal',
    hint_pt: 'Só o essencial: o nome em grande, muito espaço, uma lista de preços limpa. Funciona bem sem fotos.',
    hint_en: 'Just the essentials: the name set large, lots of space, a clean price list. Works well without photos.',
    fonts: ['schibsted', 'figtree'], palettes: ['branco', 'cinza', 'azul'],
  },
};

/** A direction key from anything stored (a direction, or an older theme name). */
export function directionOf(v: unknown): Direction {
  if ((DIRECTIONS as readonly string[]).includes(v as string)) return v as Direction;
  return LEGACY_THEME[v as string] ?? 'organic';
}

/** The font pairing a direction allows, from a pair or an older font name; defaults to the direction's first. */
export function fontPairFor(direction: Direction, font: unknown): FontPair {
  const pair = (FONT_PAIRS as readonly string[]).includes(font as string) ? (font as FontPair) : LEGACY_FONT[font as string];
  const allowed = DIRECTION_INFO[direction].fonts;
  return pair && allowed.includes(pair) ? pair : allowed[0];
}

export interface Palette { ink: string; paper: string; accent: string; soft: string }

/** Presets, all checked against the contrast rules in the tests. */
export const PALETTES: Record<string, Palette & { pt: string; en: string }> = {
  salvia: { pt: 'Sálvia', en: 'Sage', ink: '#1d3a35', paper: '#eef2ee', accent: '#7a4e63', soft: '#dfe7e1' },
  terracota: { pt: 'Terracota', en: 'Terracotta', ink: '#3b2a22', paper: '#f7f1ea', accent: '#9a3f24', soft: '#ece0d3' },
  oceano: { pt: 'Oceano', en: 'Ocean', ink: '#13314a', paper: '#eef3f7', accent: '#1d6585', soft: '#dbe7ee' },
  oliva: { pt: 'Oliveira', en: 'Olive', ink: '#2b3020', paper: '#f4f3ec', accent: '#5e5c1e', soft: '#e5e3d4' },
  rosa: { pt: 'Rosa antigo', en: 'Dusty rose', ink: '#3d2830', paper: '#fbf4f4', accent: '#9c3656', soft: '#f2e2e6' },
  lilas: { pt: 'Lilás', en: 'Lilac', ink: '#2c2540', paper: '#f7f5fc', accent: '#6b47b8', soft: '#ebe5f7' },
  menta: { pt: 'Menta', en: 'Mint', ink: '#173a33', paper: '#f2faf7', accent: '#0f7a62', soft: '#dcf1ea' },
  coral: { pt: 'Coral', en: 'Coral', ink: '#3a2420', paper: '#fff6f2', accent: '#b23a24', soft: '#fbe3da' },
  carvao: { pt: 'Carvão e latão', en: 'Charcoal and brass', ink: '#1c1c1c', paper: '#f2f0eb', accent: '#7a5a12', soft: '#e3dfd5' },
  noite: { pt: 'Noite', en: 'Night', ink: '#16181d', paper: '#efece6', accent: '#8a5a14', soft: '#e0dbd1' },
  sangue: { pt: 'Sangue de boi', en: 'Oxblood', ink: '#1e1414', paper: '#f1ece6', accent: '#8c2a2a', soft: '#e3d9d0' },
  oficina: { pt: 'Oficina', en: 'Workshop green', ink: '#1b2420', paper: '#ecefe9', accent: '#4e6a2c', soft: '#dbe1d6' },
  jornal: { pt: 'Jornal', en: 'Newsprint', ink: '#121316', paper: '#f4f4f1', accent: '#2f4596', soft: '#e6e5e0' },
  vinho: { pt: 'Vinho', en: 'Wine', ink: '#1d1416', paper: '#f6f1ef', accent: '#7c1d38', soft: '#ebdfda' },
  grafite: { pt: 'Grafite', en: 'Graphite', ink: '#1c2024', paper: '#eef0f1', accent: '#3d5c4f', soft: '#dde1e3' },
  branco: { pt: 'Branco', en: 'White', ink: '#141619', paper: '#ffffff', accent: '#2e5c50', soft: '#f1f2f1' },
  cinza: { pt: 'Cinza quente', en: 'Warm grey', ink: '#1e1f22', paper: '#f4f3f0', accent: '#6a4a33', soft: '#e7e5e0' },
  azul: { pt: 'Azul', en: 'Blue', ink: '#10233a', paper: '#f7f9fb', accent: '#2758a0', soft: '#e5ecf4' },
};

export const DEFAULT_PALETTE = 'salvia';

// --- Contrast (WCAG 2.x) ------------------------------------------------------
function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text is small (15-17px) everywhere these colours meet, so all pairs need 4.5:1. */
export const CONTRAST_RULES: { a: keyof Palette; b: keyof Palette; pt: string; en: string }[] = [
  { a: 'ink', b: 'paper', pt: 'texto sobre o fundo', en: 'text on the background' },
  { a: 'ink', b: 'soft', pt: 'texto sobre as superfícies', en: 'text on surfaces' },
  { a: 'accent', b: 'paper', pt: 'destaque sobre o fundo', en: 'highlight on the background' },
];
export const MIN_CONTRAST = 4.5;

/** Contrast problems for a palette, empty if it's readable. */
export function contrastProblems(p: Palette): { rule: (typeof CONTRAST_RULES)[number]; ratio: number }[] {
  return CONTRAST_RULES
    .map((rule) => ({ rule, ratio: contrast(p[rule.a], p[rule.b]) }))
    .filter((x) => x.ratio < MIN_CONTRAST);
}

// --- Sign-up proposals ------------------------------------------------------------------
export const NUDGES = ['calmo', 'forte', 'claro', 'escuro'] as const;
export type Nudge = (typeof NUDGES)[number];
export interface Proposal { direction: Direction; palette: string }

/** How bold a direction reads, from calm (0) to strong (3). */
const STRENGTH: Record<Direction, number> = { organic: 0, soft: 1, minimal: 1, editorial: 2, dark: 3 };
/** For each trade direction, the two directions that make the most useful alternatives to it. */
const ALTERNATIVES: Record<Direction, [Direction, Direction]> = {
  organic: ['editorial', 'minimal'], soft: ['minimal', 'editorial'], dark: ['editorial', 'minimal'],
  editorial: ['organic', 'dark'], minimal: ['soft', 'dark'],
};

/** How dark a look feels, 0 (light) to 1: the dark direction is dark; otherwise its accent and page colour decide. */
function darkness(direction: Direction, p: Palette): number {
  if (direction === 'dark') return 1;
  return 0.6 * (1 - luminance(p.accent)) + 0.4 * (1 - luminance(p.paper));
}

/**
 * Three starting looks for a new business, always in three different
 * directions: the trade's own, then two alternatives far from it. Each nudge
 * («mais calmo», «mais forte», «mais claro», «mais escuro») re-ranks every
 * direction and palette; nudges add up, so two «mais escuro» go further.
 */
export function proposals(tradeDirection: Direction, nudges: readonly Nudge[] = []): Proposal[] {
  const pull = (n: Nudge) => nudges.filter((x) => x === n).length;
  const scored = DIRECTIONS.flatMap((d) => DIRECTION_INFO[d].palettes.map((palette, i) => {
    const p = PALETTES[palette];
    const base = d === tradeDirection ? 3 : ALTERNATIVES[tradeDirection].includes(d) ? 2 - ALTERNATIVES[tradeDirection].indexOf(d) * 0.1 : 0;
    const s = STRENGTH[d], k = darkness(d, p);
    const score = base - i * 0.05
      + (pull('forte') - pull('calmo')) * (s - 1.5) * 1.2
      + (pull('escuro') - pull('claro')) * (k - 0.4) * 4;
    return { direction: d, palette, score };
  }));
  scored.sort((a, b) => b.score - a.score);
  const out: Proposal[] = [];
  for (const c of scored) {
    if (out.some((o) => o.direction === c.direction)) continue;
    out.push({ direction: c.direction, palette: c.palette });
    if (out.length === 3) break;
  }
  return out;
}
