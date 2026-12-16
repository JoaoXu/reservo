// Links from the top of a long services menu to each of its categories. Short
// menus get nothing, so their markup stays as it was. Styles: «cm-jump» in
// public/css/families/core.css.
import { html, type SafeHtml } from '../../lib/html.ts';
import { t } from '../../lib/i18n.ts';
import type { Section } from '../../domain/sections.ts';
import type { RenderCtx } from '../sections.ts';

const MIN_SERVICES = 12;
const MIN_CATEGORIES = 3;

/**
 * `nav` is the list of links; `target(i)` goes inside the opening tag of group
 * i's element. Ids come from the section's own id, so two menus on one page
 * never share one.
 */
export function categoryIndex(s: Section, rc: RenderCtx, groups: { name: string; items: unknown[] }[]): { nav: SafeHtml | ''; target: (i: number) => SafeHtml | '' } {
  const named = groups.map((g, i) => ({ name: g.name.trim(), id: `${s.id}-c${i}` })).filter((g) => g.name);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  if (total < MIN_SERVICES || named.length < MIN_CATEGORIES) return { nav: '', target: () => '' };
  return {
    nav: html`<nav class="cm-jump" aria-label="${t(rc.l, 'services.jump')}"><ul>${named.map((g) => html`<li><a href="#${g.id}">${g.name}</a></li>`)}</ul></nav>`,
    target: (i) => (groups[i].name.trim() ? html` id="${s.id}-c${i}" data-jump` : ''),
  };
}
