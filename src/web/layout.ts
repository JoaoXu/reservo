import { html, raw, type SafeHtml } from '../lib/html.ts';
import { familyFontFiles, familyModule, familyTokensCss, type Shell } from './families/index.ts';
import { contact } from './families/shared.ts';
import { tokensFor, type FamilyDesign } from '../domain/families.ts';
import { loc, t, tb, type Locale } from '../lib/i18n.ts';
import type { Ctx } from '../http/core.ts';
import { publicAddress, type SiteConfig, type Tenant } from '../domain/tenants.ts';
import { homeHas, siteOf } from '../domain/sites.ts';
import { contrast, type FontPair } from '../domain/design.ts';
import { platformHomeUrl } from '../domain/legal.ts';
import { mediaUrl } from '../domain/media.ts';
import { indexable, seoHead, type SeoInfo } from './seo.ts';
import { config } from '../config.ts';

/** The platform's own site (sign-up), linked from every business's footer. */
function platformHome(): string {
  const local = config.platformDomain === 'localhost';
  return `${local ? 'http' : 'https'}://app.${config.platformDomain}${local ? `:${config.port}` : ''}/criar`;
}

export const ASSET_VERSION = '55';

/**
 * The strip at the top of a demo business's public pages: the business is
 * fictional and nothing is charged. Not on drafts, the editor's frame or
 * sign-up previews, which have their own bars. Its stylesheet comes last in
 * the head, so it can move a header laid over the page's top edge below it.
 */
function demoStrip(ctx: Ctx, opts: PageOpts): { css: SafeHtml; strip: SafeHtml } | null {
  if (ctx.tenant?.status !== 'demo' || opts.preview || opts.editing || opts.embeddedProposal) return null;
  const en = ctx.locale === 'en';
  return {
    css: html`<link rel="stylesheet" href="/static/css/demo.css?v=${ASSET_VERSION}">`,
    strip: html`<aside class="demo-strip" aria-label="${en ? 'Demo' : 'Demonstração'}"><p><strong>${en ? 'Demo.' : 'Demonstração.'}</strong> ${en
      ? 'This business is fictional. Use made-up details. No real payment is taken.'
      : 'Este negócio é fictício. Use dados inventados. Nenhum pagamento é real.'} <a href="${platformHomeUrl()}/?lang=${ctx.locale}">${en ? 'Back to' : 'Voltar a'} ${config.platformName}</a></p></aside>`,
  };
}

const DEFAULT_THEME = { ink: '#1d3a35', paper: '#eef2ee', accent: '#7a4e63', soft: '#dfe7e1' };

/** The site's font pairing (always one its direction offers; see designOf). */
export function siteFont(tenant: Tenant): FontPair {
  return siteOf(tenant).design.font;
}

const SERIF = '"Iowan Old Style", "Palatino Linotype", Georgia, serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const FIGTREE = `"Figtree", ${SANS}`;
/**
 * Each pairing: the display face (--serif, used by headings), the body face
 * (--sans) and the files to preload so headings don't jump on load.
 */
const FONT_PAIRS_CSS: Record<FontPair, { display: string; body: string; files: string[] }> = {
  newsreader: { display: `"Newsreader", ${SERIF}`, body: FIGTREE, files: ['/static/fonts/newsreader.woff'] },
  cormorant: { display: `"Cormorant Garamond", ${SERIF}`, body: FIGTREE, files: ['/static/fonts/cormorant-garamond.woff2'] },
  figtree: { display: FIGTREE, body: FIGTREE, files: [] },
  jost: { display: `"Jost", "Futura", ${SANS}`, body: `"Jost", "Futura", ${SANS}`, files: ['/static/fonts/jost.woff2'] },
  oswald: { display: `"Oswald", "Arial Narrow", ${SANS}`, body: FIGTREE, files: ['/static/fonts/oswald.woff2'] },
  schibsted: { display: `"Schibsted Grotesk", ${SANS}`, body: `"Schibsted Grotesk", ${SANS}`, files: ['/static/fonts/schibsted-grotesk.woff2'] },
  instrument: { display: `"Instrument Serif", ${SERIF}`, body: FIGTREE, files: ['/static/fonts/instrument-serif.woff2'] },
  bodoni: { display: `"Bodoni Moda", "Didot", ${SERIF}`, body: FIGTREE, files: ['/static/fonts/bodoni-moda.woff2'] },
};

/**
 * Palette and font tokens as CSS custom properties, in the page's nonce'd
 * style block. Colours are validated hex at save time; --on-accent is
 * whichever of white or the ink reads better on the accent (text on accent
 * bands and buttons).
 */
export function themeStyle(tenant: Tenant, nonce: string, extra = ''): SafeHtml {
  const th = { ...DEFAULT_THEME, ...tenant.theme };
  const hex = (v: string | undefined, d: string) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
  const ink = hex(th.ink, DEFAULT_THEME.ink), paper = hex(th.paper, DEFAULT_THEME.paper);
  const accent = hex(th.accent, DEFAULT_THEME.accent), soft = hex(th.soft, DEFAULT_THEME.soft);
  const onAccent = contrast(accent, '#ffffff') >= contrast(accent, ink) ? '#ffffff' : ink;
  const f = FONT_PAIRS_CSS[siteFont(tenant)];
  return raw(`<style nonce="${nonce}">:root{--ink:${ink};--paper:${paper};--accent:${accent};--soft:${soft};--on-accent:${onAccent};--serif:${f.display};--sans:${f.body}}${extra}</style>`);
}

/** Font files a page preloads for its pairing. */
export function fontFiles(tenant: Tenant): string[] {
  return FONT_PAIRS_CSS[siteFont(tenant)].files;
}

/** Whether the owner wrote anything in English (any filled *_en text in the site); otherwise no language switch. */
function hasEnglish(site: { pages: { title_en?: string; sections: { data: Record<string, unknown> }[] }[] }): boolean {
  const walk = (v: unknown): boolean => {
    if (Array.isArray(v)) return v.some(walk);
    if (v && typeof v === 'object') return Object.entries(v).some(([k, x]) => (k.endsWith('_en') && typeof x === 'string' && x.trim() !== '') || walk(x));
    return false;
  };
  return site.pages.some((p) => !!p.title_en?.trim() && p.title_en !== 'Home' || p.sections.some((s) => walk(s.data)));
}

export function langHref(ctx: Ctx): string {
  const other = ctx.locale === 'pt' ? 'en' : 'pt';
  const q = new URLSearchParams(ctx.query);
  q.set('lang', other);
  return `${ctx.path}?${q.toString()}`;
}

/** A phone number as people read it: Portuguese numbers in threes («+351 912 345 678»); others as stored. */
export function displayPhone(phone: string): string {
  const d = phone.replace(/[\s().-]/g, '');
  const pt = /^(?:\+351|00351)?([29]\d{8})$/.exec(d);
  return pt ? `${d.startsWith('+') || d.startsWith('00') ? '+351 ' : ''}${pt[1].replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')}` : phone;
}

export function whatsappLink(number: string | undefined, text = ''): string {
  if (!number) return '';
  const digits = number.replace(/\D/g, '');
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

interface PageOpts {
  title: string;
  description?: string;
  body: SafeHtml;
  bodyClass?: string;
  scripts?: string[];
  noindex?: boolean;
  /** Showing an unpublished draft to its owner. */
  preview?: boolean;
  /** Inside the site editor's frame: selection script and outlines, no preview bar. */
  editing?: boolean;
  /** A small signup frame already includes the hero booking action. */
  embeddedProposal?: boolean;
  /** Canonical address, link-preview card and schema.org data (public pages only). */
  seo?: SeoInfo;
  /** Extra CSS for this page, built only from validated values (photo colours). */
  css?: string;
  /** Announcements shown above the header. */
  banner?: SafeHtml;
}

/**
 * The page shell of a site on a design family (schema 3): the family's own
 * navigation and footer, its stylesheet and tokens. Pages built from sections
 * (home and the business's own pages) load only the family's styles; booking,
 * legal and error pages keep css/site/base.css for their bodies, which reads
 * the same colours and fonts through the aliases in familyTokensCss.
 */
function familySitePage(ctx: Ctx, opts: PageOpts, tenant: Tenant, site: SiteConfig): SafeHtml {
  const l: Locale = ctx.locale;
  const design = site.design as FamilyDesign;
  const mod = familyModule(design.family);
  const sections = opts.bodyClass === 'home' || opts.bodyClass === 'page';
  const c = tenant.content;
  const demo = demoStrip(ctx, opts);
  const at = contact({ tenant, l });
  const link = (href: string, label: string, external = false) => ({ href, label, external });
  // The hero already identifies the business. Use a short mark only on that home page.
  const hero = opts.bodyClass === 'home' && site.pages.find(p => !p.slug)?.sections.find(s => s.visible && s.type === 'hero');
  const shortMark = hero && loc(hero.data, 'kicker', l) && loc(hero.data, 'headline', l) === tenant.name
    ? (tenant.name.match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()
    : '';
  const shell: Shell = {
    shortMark,
    name: tenant.name,
    logo: mediaUrl(tenant.id, tenant.theme.logo_file),
    navLabel: l === 'en' ? 'Main' : 'Principal',
    menu: 'Menu',
    links: [
      ...(homeHas(site, 'services') ? [link('/#tratamentos', tb(l, tenant.business_type, 'nav.services'))] : []),
      ...(homeHas(site, 'team') ? [link('/#equipa', t(l, 'nav.team'))] : []),
      ...(homeHas(site, 'hours_location') ? [link('/#visite', t(l, 'nav.visit'))] : []),
      ...site.pages.filter((p) => p.slug && p.show_in_nav).map((p) => link(`/${p.slug}`, l === 'en' && p.title_en ? p.title_en : p.title_pt)),
    ],
    lang: l === 'en' || hasEnglish(site) ? { href: langHref(ctx), code: l === 'pt' ? 'en' : 'pt', label: t(l, 'lang.switch') } : null,
    book: t(l, 'nav.book'),
    where: at.where,
    contacts: at.links,
    legalLinks: [link('/privacidade', t(l, 'footer.privacy')), link('/cancelamentos', t(l, 'footer.policy')), link('https://www.livroreclamacoes.pt/', t(l, 'footer.complaints'), true)],
    small: html`© ${new Date().getFullYear()} ${c.legal_name || tenant.name}${c.nif ? html`, NIF ${c.nif}` : ''}. <a href="${platformHome()}" rel="noopener">${t(l, 'footer.powered', { name: config.platformName })}</a>`,
  };
  return html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${opts.title}</title>
${opts.description ? html`<meta name="description" content="${opts.description}">` : ''}
${opts.noindex || !indexable(tenant) ? html`<meta name="robots" content="noindex">` : ''}
${opts.seo && !opts.preview ? seoHead(ctx, tenant, opts.seo, opts.title, opts.description ?? '') : ''}
<meta name="theme-color" content="${tokensFor(design).bg}">
${familyFontFiles(design).map((f) => html`<link rel="preload" href="${f}" as="font" type="${f.endsWith('.woff') ? 'font/woff' : 'font/woff2'}" crossorigin>`)}
${sections ? '' : html`<link rel="stylesheet" href="/static/css/site/base.css?v=${ASSET_VERSION}">`}
<link rel="stylesheet" href="/static/css/families/core.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/families/${design.family}.css?v=${ASSET_VERSION}">
${demo?.css ?? ''}
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
${opts.editing ? html`<link rel="stylesheet" href="/static/css/editor-frame.css?v=${ASSET_VERSION}">` : ''}
${raw(`<style id="family-design" nonce="${ctx.nonce}">${familyTokensCss(design)}</style><style nonce="${ctx.nonce}">:root{--name-n:${Math.max(4, [...tenant.name].length)}}${opts.css ?? ''}</style>`)}
</head>
<body class="${opts.bodyClass ?? ''} fam fam-${design.family}${sections ? ' fam-page' : ''}"${opts.editing || opts.embeddedProposal ? html` data-design-preview` : ''}${opts.editing && shortMark ? html` data-short-mark="${shortMark}"` : ''}>
<a class="skip" href="#main">${l === 'en' ? 'Skip to content' : 'Saltar para o conteúdo'}</a>
${opts.preview && !opts.editing ? html`<div class="preview-bar" role="status">${t(l, 'site.preview_banner')} <a href="/admin/site">${t(l, 'site.preview_back')}</a></div>` : ''}
${demo?.strip ?? ''}
${opts.banner ?? ''}
${mod.nav(shell)}
<main id="main">
${opts.body}
</main>
${mod.footer(shell)}
${sections && !ctx.bookingsPaused && !opts.editing && !opts.embeddedProposal ? html`<a class="f-sticky" href="/marcar">${tb(l, tenant.business_type, 'hero.book_cta')}</a>` : ''}
${sections && !opts.editing ? html`<script src="/static/js/site.js?v=${ASSET_VERSION}" defer></script>` : ''}
${(opts.scripts ?? []).map((s) => html`<script src="${s}?v=${ASSET_VERSION}" defer></script>`)}
${opts.editing ? html`<script src="/static/js/editor-frame.js?v=${ASSET_VERSION}" defer></script>` : ''}
</body>
</html>`;
}

export function sitePage(ctx: Ctx, opts: PageOpts): SafeHtml {
  // Hide standalone booking controls only. Family service cards also contain
  // descriptions and prices, and still lead to the contact and recovery page.
  if (ctx.bookingsPaused) opts = { ...opts, css: (opts.css ?? '') +
    'body a[href="/marcar"],body a.menu-book,body a.ln-go{display:none!important}' };
  const tenant = ctx.tenant!;
  const l: Locale = ctx.locale;
  const logo = mediaUrl(tenant.id, tenant.theme.logo_file);
  const site = siteOf(tenant);
  if (site.design.family) return familySitePage(ctx, opts, tenant, site);
  const font = site.design.font;
  const demo = demoStrip(ctx, opts);
  const navPages = site.pages.filter((p) => p.slug && p.show_in_nav);
  return html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${opts.title}</title>
${opts.description ? html`<meta name="description" content="${opts.description}">` : ''}
${opts.noindex || !indexable(tenant) ? html`<meta name="robots" content="noindex">` : ''}
${opts.seo && !opts.preview ? seoHead(ctx, tenant, opts.seo, opts.title, opts.description ?? '') : ''}
<meta name="theme-color" content="${tenant.theme.paper ?? DEFAULT_THEME.paper}">
${FONT_PAIRS_CSS[font].files.map((f) => html`<link rel="preload" href="${f}" as="font" type="font/${f.endsWith('2') ? 'woff2' : 'woff'}" crossorigin>`)}
<link rel="stylesheet" href="/static/css/site/base.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/site/${site.design.direction}.css?v=${ASSET_VERSION}">
${demo?.css ?? ''}
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
${opts.editing ? html`<link rel="stylesheet" href="/static/css/editor-frame.css?v=${ASSET_VERSION}">` : ''}
${themeStyle(tenant, ctx.nonce, opts.css)}
</head>
<body class="${opts.bodyClass ?? ''} dir-${site.design.direction} font-${font}">
<a class="skip" href="#main">${l === 'en' ? 'Skip to content' : 'Saltar para o conteúdo'}</a>
${opts.preview && !opts.editing ? html`<div class="preview-bar" role="status">${t(l, 'site.preview_banner')} <a href="/admin/site">${t(l, 'site.preview_back')}</a></div>` : ''}
${demo?.strip ?? ''}
${opts.banner ?? ''}
<header class="topbar">
  <a class="wordmark" href="/">${logo ? html`<img src="${logo}" alt="${tenant.name}">` : tenant.name}</a>
  <nav class="topnav" aria-label="${l === 'en' ? 'Main' : 'Principal'}">
    ${homeHas(site, 'services') ? html`<a href="/#tratamentos">${tb(l, tenant.business_type, 'nav.services')}</a>` : ''}
    ${homeHas(site, 'team') ? html`<a href="/#equipa">${t(l, 'nav.team')}</a>` : ''}
    ${homeHas(site, 'hours_location') ? html`<a href="/#visite">${t(l, 'nav.visit')}</a>` : ''}
    ${navPages.map((p) => html`<a href="/${p.slug}">${l === 'en' && p.title_en ? p.title_en : p.title_pt}</a>`)}
    ${l === 'en' || hasEnglish(site) ? html`<a class="lang" href="${langHref(ctx)}" hreflang="${l === 'pt' ? 'en' : 'pt'}">${t(l, 'lang.switch')}</a>` : ''}
  </nav>
  ${ctx.bookingsPaused ? '' : html`<a class="btn btn-small" href="/marcar">${t(l, 'nav.book')}</a>`}
</header>
<main id="main">
${opts.body}
</main>
${siteFooter(ctx)}
${(opts.scripts ?? []).map((s) => html`<script src="${s}?v=${ASSET_VERSION}" defer></script>`)}
${opts.editing ? html`<script src="/static/js/editor-frame.js?v=${ASSET_VERSION}" defer></script>` : ''}
</body>
</html>`;
}

function siteFooter(ctx: Ctx): SafeHtml {
  const tenant = ctx.tenant!;
  const c = tenant.content;
  const l = ctx.locale;
  const year = new Date().getFullYear();
  return html`<footer class="footer">
  <div class="footer-inner">
    <div>
      <p class="footer-name">${tenant.name}</p>
      ${publicAddress(c).address ? html`<p>${c.address}${c.postal_code ? html`<br>${c.postal_code} ${c.city ?? ''}` : ''}</p>` : ''}
    </div>
    <ul class="footer-links">
      <li><a href="/privacidade">${t(l, 'footer.privacy')}</a></li>
      <li><a href="/cancelamentos">${t(l, 'footer.policy')}</a></li>
      <li><a href="https://www.livroreclamacoes.pt/" rel="noopener" target="_blank">${t(l, 'footer.complaints')}</a></li>
    </ul>
  </div>
  <p class="footer-small">© ${year} ${c.legal_name || tenant.name}${c.nif ? html`, NIF ${c.nif}` : ''}. <a href="${platformHome()}" rel="noopener">${t(l, 'footer.powered', { name: config.platformName })}</a></p>
</footer>`;
}
