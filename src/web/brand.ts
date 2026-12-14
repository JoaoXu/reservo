// The Marca-me brand in markup: «the mark» (an angled pen tick, the act of
// marking a time) and the wordmark, where the mark stands in for the hyphen.
// The name comes from config (PLATFORM_NAME); it is never hard-coded.
import { html, raw, type SafeHtml } from '../lib/html.ts';
import { config } from '../config.ts';

const MARK_PATH = '<path d="M1.7 11.4 3.7 15.9 10.3 2.1" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>';

/** The mark on its own (favicon, selected slots, confirmations). Decorative unless a label is given. */
export function mark(cls = 'mc-mark', label = ''): SafeHtml {
  return raw(`<svg class="${cls}" viewBox="0 0 12 18"${label ? ` role="img" aria-label="${label.replace(/"/g, '&quot;')}"` : ' aria-hidden="true"'}>${MARK_PATH}</svg>`);
}

/**
 * The wordmark: the name with the mark in place of its hyphen («Marca✓me»),
 * or after the name when it has none. Screen readers get the plain name.
 */
export function wordmark(href = '/'): SafeHtml {
  const name = config.platformName;
  const i = name.indexOf('-');
  const [a, b] = i > 0 ? [name.slice(0, i), name.slice(i + 1)] : [name, ''];
  return html`<a class="mc-wordmark" href="${href}" aria-label="${name}"><span aria-hidden="true">${a}</span>${mark('', '')}${b ? html`<span aria-hidden="true">${b}</span>` : ''}</a>`;
}
