// The design families' renderers (site schema 3). The page loop in
// web/sections.ts and the page shell in web/layout.ts dispatch here when a
// site's design names a family; older sites never reach this code.
import type { SafeHtml } from '../../lib/html.ts';
import type { SectionType } from '../../domain/sections.ts';
import { FAMILY_FONTS, tokensFor, type Family, type FamilyDesign } from '../../domain/families.ts';
import type { Renderer } from '../sections.ts';
import { editorial } from './editorial.ts';
import { noir } from './noir.ts';
import { future } from './future.ts';
import { studio } from './studio.ts';
import { aura } from './aura.ts';
import { linha } from './linha.ts';
import { sereno } from './sereno.ts';
import { muse } from './muse.ts';
import { forma } from './forma.ts';
import { tipo } from './tipo.ts';

export interface Link { href: string; label: string; external: boolean }

/** What a family's navigation and footer are given (built once by the page shell). */
export interface Shell {
  shortMark?: string;
  name: string;
  /** The business's logo image, or '' to show its name. */
  logo: string;
  navLabel: string;
  /** The word on a phone's menu button. */
  menu: string;
  links: Link[];
  lang: { href: string; code: string; label: string } | null;
  /** The booking button's wording. */
  book: string;
  /** Address lines the public may see. */
  where: string[];
  contacts: Link[];
  legalLinks: Link[];
  /** The legal line: year, legal name, tax number, platform credit. */
  small: SafeHtml;
}

export interface FamilyModule {
  nav(sh: Shell): SafeHtml;
  footer(sh: Shell): SafeHtml;
  /** Every section type: the compiler refuses a family that misses one. */
  sections: Record<SectionType, Renderer>;
}

const MODULES: Record<Family, FamilyModule> = { studio, editorial, noir, aura, linha, future, sereno, tipo, muse, forma };

export const familyModule = (family: Family): FamilyModule => MODULES[family];
export const familyRenderers = (family: Family): Record<SectionType, Renderer> => MODULES[family].sections;

const SPACE = { compact: 0.78, regular: 1, spacious: 1.22 } as const;

/**
 * A design's colours, fonts and spacing as CSS custom properties, for the
 * page's nonce'd style block. The second group repeats them under the names
 * the booking pages' stylesheet (css/site/base.css) reads, and the --k-*
 * copies let a section band swap colours without a circular reference.
 * Every value is a validated hex colour or a constant from the registry.
 */
export function familyTokensCss(design: FamilyDesign): string {
  return colourCss(design) + typeCss(design.fontPair) + spaceCss(design.density)
    + shapeCss('buttons', design.buttons) + shapeCss('corners', design.corners);
}

export function typeCss(key: string): string {
  const f = FAMILY_FONTS[key] ?? Object.values(FAMILY_FONTS)[0];
  return `:root{--display:${f.display};--body:${f.body};--serif:${f.display};--sans:${f.body}}`;
}

export const spaceCss = (density: FamilyDesign['density']) => `:root{--space:${SPACE[density]}}`;

export function shapeCss(part: 'buttons' | 'corners', shape: FamilyDesign['buttons']): string {
  if (!shape || shape === 'default') return '';
  const radius = shape === 'straight' ? '0px' : shape === 'soft' ? '10px' : part === 'buttons' ? '999px' : '28px';
  const selector = part === 'buttons' ? '.fam-page .f-btn,.fam-page .f-sticky,.fam a[class$="-book"],body.fam .btn' : '.fam-page main img:not(header img, .f-logo)';
  return `${selector}{border-radius:${radius}!important}`;
}

export function colourCss(design: FamilyDesign): string {
  const t = tokensFor(design);
  return `:root{color-scheme:${t.dark ? 'dark' : 'light'};`
    + `--bg:${t.bg};--bg2:${t.bg2};--surface:${t.surface};--text:${t.text};--text2:${t.text2};--muted:${t.muted};--accent:${t.accent};--on-accent:${t.onAccent};--border:${t.border};`
    + `--k-bg:${t.bg};--k-bg2:${t.bg2};--k-text:${t.text};--k-accent:${t.accent};--k-on-accent:${t.onAccent};`
    + `--ink:${t.text};--paper:${t.bg};--soft:${t.bg2};--raised:${t.surface};--line:${t.border};--ink-2:${t.text2}}`;

}

/** The font files a design preloads. */
export function familyFontFiles(design: FamilyDesign): string[] {
  return (FAMILY_FONTS[design.fontPair]?.files ?? []).map((file) => `/static/fonts/${file}`);
}
