// What search engines and link previews see of a business's site: the
// canonical address, Open Graph / Twitter tags (the card WhatsApp, Instagram
// and Facebook show for a shared link), the business as schema.org data, and
// robots.txt / sitemap.xml. Drafts, previews, unverified sites and the
// fictional demo businesses are never offered to search engines.
import { html, jsonForScript, type SafeHtml } from '../lib/html.ts';
import type { Locale } from '../lib/i18n.ts';
import type { Ctx, Reply } from '../http/core.ts';
import { sql } from '../db.ts';
import { TERMS_DATE, platformHomeUrl } from '../domain/legal.ts';
import { mediaUrl } from '../domain/media.ts';
import { siteOf } from '../domain/sites.ts';
import { tenantBaseUrl, type Tenant } from '../domain/tenants.ts';
import { contactJsonLd } from './contact.ts';
import { studioHours } from './site.ts';

export interface SeoInfo {
  /** Path of this page on the site ("/", "/historia", "/marcar"). */
  path: string;
  /** A library photo for the preview card (usually the hero's), or none. */
  imageFile?: string | null;
  /** schema.org data for the business (home page only). */
  jsonLd?: SafeHtml;
}

/** An absolute URL for a library file (the media base is relative in development). */
function absoluteMedia(t: Tenant, file: string | null | undefined): string {
  const u = mediaUrl(t.id, file);
  if (!u) return '';
  return /^https?:\/\//.test(u) ? u : `${tenantBaseUrl(t)}${u}`;
}

/** Whether search engines may index this business's site at all. Demo businesses are fictional: never. */
export function indexable(t: Tenant): boolean {
  return !!t.email_verified_at && t.status !== 'suspended' && t.status !== 'demo';
}

/** Canonical, Open Graph and Twitter tags for a page. */
export function seoHead(ctx: Ctx, t: Tenant, info: SeoInfo, title: string, description: string): SafeHtml {
  const l: Locale = ctx.locale;
  const canonical = `${tenantBaseUrl(t)}${info.path}${l === 'en' && t.default_locale !== 'en' ? '?lang=en' : ''}`;
  // A photo of the business if it has one; otherwise its generated card (name, trade, town in its own design).
  const image = absoluteMedia(t, info.imageFile) || `${tenantBaseUrl(t)}/og.png${l === 'en' ? '?lang=en' : ''}`;
  return html`<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${t.name}">
<meta property="og:title" content="${title}">
${description ? html`<meta property="og:description" content="${description}">` : ''}
<meta property="og:url" content="${canonical}">
<meta property="og:locale" content="${l === 'en' ? 'en_GB' : 'pt_PT'}">
<meta property="og:image" content="${image}">
<meta name="twitter:card" content="summary_large_image">
${info.jsonLd ?? ''}`;
}

/** The schema.org type that fits each business type. */
const SCHEMA_TYPE: Record<Tenant['business_type'], string> = {
  massage: 'HealthAndBeautyBusiness', salon: 'HairSalon', barber: 'HairSalon', nails: 'NailSalon', beauty: 'BeautySalon',
};
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** The business as schema.org data: name, address, contacts, hours, photo. Only facts the owner entered; nothing for a demo, which isn't a real business. */
export async function businessJsonLd(t: Tenant, imageFile?: string | null): Promise<SafeHtml> {
  if (t.status === 'demo') return html``;
  const c = t.content;
  const hours = await studioHours(t.id);
  const image = absoluteMedia(t, imageFile) || absoluteMedia(t, t.theme.logo_file);
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': SCHEMA_TYPE[t.business_type] ?? 'LocalBusiness',
    name: t.name,
    url: tenantBaseUrl(t),
    ...(image ? { image } : {}),
    ...(c.phone ? { telephone: c.phone } : {}),
    ...(c.email ? { email: c.email } : {}),
    ...contactJsonLd(c),
    ...(hours.size ? { openingHoursSpecification: [...hours].map(([d, h]) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: DAYS[d], opens: hhmm(h.start), closes: hhmm(h.end) })) } : {}),  };
  return html`<script type="application/ld+json">${jsonForScript(data)}</script>`;
}

const text = (body: string): Reply => ({ status: 200, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' }, body });

/**
 * robots.txt for a business's site: its pages, never the dashboard, bookings
 * or payments. A demo's pages stay open to crawlers (with no sitemap): they
 * have to read a page to see its noindex.
 */
export function robotsTxt(ctx: Ctx): Reply {
  const t = ctx.tenant!;
  if (!indexable(t) && t.status !== 'demo') return text('User-agent: *\nDisallow: /\n');
  return text(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /reserva\nDisallow: /pay\nDisallow: /api\n${indexable(t) ? `\nSitemap: ${tenantBaseUrl(t)}/sitemap.xml\n` : ''}`);
}

/** robots.txt on the platform's own host: the home page and terms, not sign-up steps or accounts. */
export function platformRobotsTxt(): Reply {
  return text(`User-agent: *\nAllow: /\nDisallow: /criar\nDisallow: /entrar\nDisallow: /verificar\nDisallow: /ops\nDisallow: /dpa\n\nSitemap: ${platformHomeUrl()}/sitemap.xml\n`);
}

interface SitemapUrl { loc: string; lastmod?: string }

function sitemapReply(urls: SitemapUrl[]): Reply {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
  return { status: 200, headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' }, body };
}

/**
 * The platform's own sitemap.xml: the home page, tour and terms, in Portuguese
 * and English, at the addresses the home page declares canonical. Never the
 * DPA (it names a person, see dpaPage), sign-up, accounts or the demos.
 */
export function platformSitemapXml(): Reply {
  const base = platformHomeUrl();
  return sitemapReply([
    { loc: `${base}/` },
    { loc: `${base}/?lang=en` },
    { loc: `${base}/como-funciona` },
    { loc: `${base}/como-funciona?lang=en` },
    { loc: `${base}/termos`, lastmod: TERMS_DATE },
    { loc: `${base}/termos?lang=en`, lastmod: TERMS_DATE },
  ]);
}

/** sitemap.xml: the home page, the pages shown in the menu, and booking. Empty when not indexable. */
export async function sitemapXml(ctx: Ctx): Promise<Reply> {
  const t = ctx.tenant!;
  const base = tenantBaseUrl(t);
  let urls: SitemapUrl[] = [];
  if (indexable(t)) {
    const [v] = await sql<{ published_at: Date | null }[]>`
      select published_at from site_versions where tenant_id = ${t.id} and status = 'published' order by published_at desc nulls last limit 1`;
    const lastmod = v?.published_at ? v.published_at.toISOString().slice(0, 10) : undefined;
    const site = siteOf(t);
    urls = [
      { loc: `${base}/`, lastmod },
      ...site.pages.filter((p) => p.slug && p.show_in_nav).map((p) => ({ loc: `${base}/${p.slug}`, lastmod })),
      { loc: `${base}/marcar` },
    ];
  }
  return sitemapReply(urls);
}

