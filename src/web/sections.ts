// Renders the sections of a page. Markup is shared by every theme; each
// section carries `sec-<type> v-<variant>` classes and the theme's stylesheet
// lays it out (public/css/site/<direction>.css). Section content is plain text,
// always escaped; photos come only from this business's own library.
import { html, paragraphs, raw, safeUrl, type SafeHtml } from '../lib/html.ts';
import { inTown, t, tb, loc, type Locale, type MsgKey } from '../lib/i18n.ts';
import { formatMoney, formatTime, localDateStr, addDays, minutesToHHMM } from '../lib/time.ts';
import { log } from '../lib/log.ts';
import { mediaSrcset, mediaUrl, type Media } from '../domain/media.ts';
import type { Service, Staff } from '../domain/bookings.ts';
import { publicAddress, type Page, type SiteConfig, type Tenant } from '../domain/tenants.ts';
import { youtubeId, type Obj, type Section } from '../domain/sections.ts';
import { instagramLink, mapLink } from './contact.ts';
import { displayPhone, whatsappLink } from './layout.ts';
import { familyRenderers } from './families/index.ts';

/**
 * Library photos for one page: an <img> offering every stored width (srcset),
 * and the photo's own colour shown while it loads (collected into the page's
 * nonce'd style block, since the CSP forbids style=""). Files that aren't in
 * this business's library render nothing.
 */
export function photos(media: Map<string, Media>) {
  // One class per photo carries its placeholder colour and focal point, in the
  // page's nonce'd style block (no inline styles; values come from the database
  // as validated hex colours and integers).
  const rules = new Set<string>();
  return {
    has: (file: unknown) => typeof file === 'string' && media.has(file),
    alt: (file: unknown, l: Locale) => (typeof file === 'string' && media.has(file) ? loc(media.get(file) as unknown as Obj, 'alt', l) : ''),
    img(file: unknown, o: { alt: string; sizes: string; cls?: string; eager?: boolean }): SafeHtml | '' {
      const m = typeof file === 'string' ? media.get(file) : undefined;
      if (!m) return '';
      const focal = (m.focal_x ?? 50) !== 50 || (m.focal_y ?? 50) !== 50;
      const ph = m.color || focal ? `ph-${m.file.slice(0, 12)}` : '';
      if (ph) rules.add(`.${ph}{${[m.color ? `background-color:${m.color}` : '', focal ? `object-position:${m.focal_x}% ${m.focal_y}%` : ''].filter(Boolean).join(';')}}`);
      return html`<img class="${[o.cls, ph].filter(Boolean).join(' ')}" src="${mediaUrl(m.tenant_id, m.file)}" srcset="${mediaSrcset(m)}" sizes="${o.sizes}" width="${m.width}" height="${m.height}" alt="${o.alt}" ${o.eager ? raw('fetchpriority="high"') : raw('loading="lazy" decoding="async"')}>`;
    },
    css: () => [...rules].join(''),
  };
}
export type Photos = ReturnType<typeof photos>;

export interface Opening { date: string; start: Date }

/** Everything a page's sections can draw on. */
export interface RenderCtx {
  tenant: Tenant;
  site: SiteConfig;
  l: Locale;
  services: Service[];
  staff: Staff[];
  hours: Map<number, { start: number; end: number }>;
  openings: Opening[];
  paused?: boolean;
  pics: Photos;
  /** The site editor's preview: each section carries data-mc-section / data-mc-type markers. */
  editing?: boolean;
}

export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
/** Anchors the navigation links to (first section of each type on the home page). */
const ANCHORS: Partial<Record<Section['type'], string>> = {
  services: 'tratamentos', team: 'equipa', hours_location: 'visite', gallery: 'galeria', faq: 'perguntas', reviews: 'opinioes', history: 'historia',
};

export const text = (d: Obj, key: string, l: Locale): string => loc(d, key, l);
export const rows = (d: Obj, key: string): Obj[] => (Array.isArray(d[key]) ? (d[key] as Obj[]) : []);

export function dayLabel(date: string, tenant: Tenant, l: Locale, startUtc: Date): string {
  const today = localDateStr(new Date(), tenant.timezone);
  if (date === today) return t(l, 'hero.today');
  if (date === addDays(today, 1)) return t(l, 'hero.tomorrow');
  // Short («Qua., 16»): it sits in a small tile next to the time.
  const label = new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : 'pt-PT', { timeZone: tenant.timezone, weekday: 'short', day: 'numeric' }).format(startUtc);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function monogram(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

/** Where a section's link goes: the booking page, a page of this site, or an https address. */
export function linkHref(v: unknown, site: SiteConfig): { href: string; external: boolean } | null {
  if (v === 'booking') return { href: '/marcar', external: false };
  if (typeof v === 'string' && v.startsWith('page:')) {
    const slug = v.slice(5);
    return site.pages.some((p) => p.slug === slug) ? { href: `/${slug}`, external: false } : null;
  }
  const url = safeUrl(typeof v === 'string' ? v : '');
  return url && url.startsWith('https:') ? { href: url, external: true } : null;
}

function linkButton(label: string, target: unknown, rc: RenderCtx, cls = 'btn'): SafeHtml | '' {
  const to = linkHref(target, rc.site);
  if (!to || !label) return '';
  return to.external ? html`<a class="${cls}" href="${to.href}" rel="noopener" target="_blank">${label}</a>` : html`<a class="${cls}" href="${to.href}">${label}</a>`;
}

function heading(title: string, id: string, fallback: string): SafeHtml {
  return html`<h2 class="section-title" id="${id}">${title || fallback}</h2>`;
}

function serviceRow(s: Service, l: Locale): SafeHtml {
  const desc = loc(s as unknown as Obj, 'description', l);
  return html`<li class="menu-item">
    <div class="menu-text">
      <h3>${loc(s as unknown as Obj, 'name', l)}</h3>
      ${desc ? html`<p>${desc}</p>` : ''}
    </div>
    <div class="menu-meta">
      <span class="menu-duration">${s.duration_min} ${t(l, 'services.min')}</span>
      <span class="menu-price">${formatMoney(s.price_cents, l)}</span>
      <a class="menu-book" href="/marcar?servico=${s.id}" aria-label="${t(l, 'services.book')}: ${loc(s as unknown as Obj, 'name', l)}">${t(l, 'services.book')}</a>
    </div>
  </li>`;
}

function staffCard(s: Staff, l: Locale, pics: Photos, big: boolean, solo = false): SafeHtml {
  const photo = pics.img(s.photo_file, { alt: '', sizes: big ? '(min-width: 760px) 300px, 50vw' : '120px', cls: 'person-photo' });
  const title = loc(s as unknown as Obj, 'title', l);
  const bio = loc(s as unknown as Obj, 'bio', l);
  // A single person without a photo is introduced in words only: a big monogram box would look empty.
  return html`<li class="person${photo ? '' : ' no-photo'}">
    ${photo || (solo ? '' : html`<span class="person-photo person-mono" aria-hidden="true">${monogram(s.name)}</span>`)}
    <div>
      <h3>${s.name}</h3>
      ${title ? html`<p class="person-title">${title}</p>` : ''}
      ${bio ? html`<p>${bio}</p>` : ''}
    </div>
  </li>`;
}

export type Renderer = (s: Section, rc: RenderCtx, ids: { anchor: string; title: string }) => SafeHtml | '';

const RENDER: Record<Section['type'], Renderer> = {
  hero(s, rc) {
    const { tenant, l, pics } = rc;
    const d = s.data;
    const kind = tenant.business_type;
    const wa = whatsappLink(tenant.content.whatsapp, tb(l, kind, 'biz.whatsapp_text'));
    const headline = text(d, 'headline', l) || tenant.name;
    const intro = text(d, 'intro', l);
    const featured = rc.services[0];
    const photo = s.variant === 'text' ? '' : pics.img(d.photo, { alt: pics.alt(d.photo, l) || tenant.name, sizes: s.variant === 'split' ? '(min-width: 860px) 50vw, 100vw' : '100vw', eager: true });
    const openings = !rc.paused && d.openings !== false && featured ? html`<aside class="openings" aria-labelledby="openings-title">
    <h2 id="openings-title">${t(l, 'hero.next')}</h2>
    <p class="openings-service">${loc(featured as unknown as Obj, 'name', l)}, ${featured.duration_min} ${t(l, 'services.min')}</p>
    ${rc.openings.length ? html`<ul class="openings-list">
      ${rc.openings.map((o) => html`<li><a href="/marcar?servico=${featured.id}&amp;data=${o.date}&amp;hora=${o.start.toISOString()}">
        <span class="openings-day">${dayLabel(o.date, tenant, l, o.start)}</span>
        <span class="openings-time">${formatTime(o.start, tenant.timezone, l)}</span></a></li>`)}
    </ul>` : html`<p class="muted">${t(l, 'hero.next_none')}</p>`}
  </aside>` : '';
    return html`<div class="sec-hero v-${s.variant}${photo ? ' has-photo' : ''}">
<section class="hero">
  <div class="hero-copy">
    ${text(d, 'kicker', l) ? html`<p data-mc-field="kicker">${text(d, 'kicker', l)}</p>` : ''}
    <h1 class="hero-title">${headline}</h1>
    ${intro ? html`<p class="hero-intro">${intro}</p>` : ''}
    <div class="hero-actions">
      <a class="btn" href="/marcar">${tb(l, kind, 'hero.book_cta')}</a>
      ${wa ? html`<a class="btn btn-quiet" href="${wa}" rel="noopener" target="_blank">${t(l, 'hero.whatsapp')}</a>` : ''}
    </div>
  </div>
  <svg class="tide" viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <path class="tide-a" d="M0 70 C150 40 300 100 450 70 S750 40 900 70 S1100 100 1200 70 V120 H0Z"/>
    <path class="tide-b" d="M0 85 C200 60 350 110 550 85 S850 60 1000 85 S1150 105 1200 85 V120 H0Z"/>
  </svg>
  ${openings}
</section>
${photo ? html`<figure class="cover">${photo}</figure>` : ''}
</div>`;
  },

  services(s, rc, ids) {
    const { l } = rc;
    const wanted = rows(s.data, 'categories') as unknown as string[];
    const groups: { name: string; label: string; items: Service[] }[] = [];
    for (const sv of rc.services) {
      if (wanted.length && !wanted.includes(sv.category)) continue;
      const g = groups.find((x) => x.name === sv.category);
      if (g) g.items.push(sv); else groups.push({ name: sv.category, label: (l === 'en' && sv.category_en) || sv.category, items: [sv] });
    }
    if (!groups.length) return '';
    const note = text(s.data, 'note', l);
    // A long menu in several categories gets links to jump to each one.
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    const jump = groups.length > 2 && total >= 12 && groups.every((g) => g.label);
    const gid = (i: number) => `${ids.anchor || `s-${s.id}`}-${i + 1}`;
    return html`<section class="section sec-services v-${s.variant}${total === 1 ? ' is-single' : ''}" id="${ids.anchor}" aria-labelledby="${ids.title}">
  ${heading(text(s.data, 'title', l), ids.title, tb(l, rc.tenant.business_type, 'services.title'))}
  ${note ? html`<p class="section-note">${note}</p>` : ''}
  ${jump ? html`<nav class="menu-jump" aria-label="${t(l, 'services.jump')}"><ul>${groups.map((g, i) => html`<li><a href="#${gid(i)}">${g.label}</a></li>`)}</ul></nav>` : ''}
  ${groups.map((g, i) => html`<div class="menu-group"${jump ? html` id="${gid(i)}"` : ''}>
    ${g.label ? html`<h3 class="menu-category">${g.label}</h3>` : ''}
    <ul class="menu">${g.items.map((sv) => serviceRow(sv, l))}</ul>
  </div>`)}
</section>`;
  },

  team(s, rc, ids) {
    const { l } = rc;
    const wanted = rows(s.data, 'staff') as unknown as string[];
    const people = wanted.length ? rc.staff.filter((p) => wanted.includes(p.id)) : rc.staff;
    if (!people.length) return '';
    const intro = text(s.data, 'intro', l);
    // One person: a first-person «about me» instead of a one-item team grid.
    const solo = people.length === 1;
    return html`<section class="section sec-team v-${solo ? 'solo' : s.variant}" id="${ids.anchor}" aria-labelledby="${ids.title}">
  ${heading(text(s.data, 'title', l), ids.title, solo ? t(l, 'team.solo_title') : tb(l, rc.tenant.business_type, 'team.title'))}
  ${intro ? html`<p class="section-note">${intro}</p>` : ''}
  <ul class="people">${people.map((p) => staffCard(p, l, rc.pics, solo || s.variant === 'grid', solo))}</ul>
</section>`;
  },

  about(s, rc, ids) {
    const { l, pics } = rc;
    const body = text(s.data, 'body', l);
    const title = text(s.data, 'title', l);
    const shots = s.variant === 'text' ? [] : [s.data.photo, s.data.photo2].filter((f) => pics.has(f));
    if (!body && !title && !shots.length) return '';
    const copy = html`${title ? html`<h2 class="section-title" id="${ids.title}">${title}</h2>` : ''}${rc.editing ? html`<div data-mc-field="body">${paragraphs(body)}</div>` : paragraphs(body)}`;
    if (!shots.length) return html`<section class="section about sec-about v-text"${ids.anchor ? html` id="${ids.anchor}"` : ''}>${copy}</section>`;
    return html`<section class="section about sec-about v-${s.variant}"${ids.anchor ? html` id="${ids.anchor}"` : ''}>
  <div class="split">
    <div class="split-text">${copy}</div>
    <div class="split-media${shots.length > 1 ? ' two' : ''}">${shots.map((f) => html`<figure>${pics.img(f, { alt: pics.alt(f, l), sizes: '(min-width: 860px) 45vw, 100vw' })}</figure>`)}</div>
  </div>
</section>`;
  },

  history(s, rc, ids) {
    const { l, pics } = rc;
    const entries = rows(s.data, 'entries').filter((e) => text(e, 'title', l));
    if (!entries.length) return '';
    return html`<section class="section sec-history v-${s.variant}" id="${ids.anchor}" aria-labelledby="${ids.title}">
  ${heading(text(s.data, 'title', l), ids.title, t(l, 'history.title'))}
  <ol class="timeline">${entries.map((e) => html`<li class="timeline-entry">
    ${e.label ? html`<p class="timeline-label">${e.label as string}</p>` : ''}
    <div class="timeline-body">
      <h3>${text(e, 'title', l)}</h3>
      ${paragraphs(text(e, 'text', l))}
      ${pics.has(e.photo) ? html`<figure>${pics.img(e.photo, { alt: pics.alt(e.photo, l), sizes: '(min-width: 760px) 420px, 100vw' })}</figure>` : ''}
    </div>
  </li>`)}</ol>
</section>`;
  },

  gallery(s, rc, ids) {
    const { l, pics } = rc;
    const shown = rows(s.data, 'photos').filter((p) => pics.has(p.file));
    if (!shown.length) return '';
    const sizes = s.variant === 'row' ? '(min-width: 760px) 360px, 80vw' : '(min-width: 1100px) 260px, (min-width: 760px) 33vw, (min-width: 500px) 50vw, 100vw';
    return html`<section class="section gallery sec-gallery v-${s.variant}" id="${ids.anchor}" aria-labelledby="${ids.title}">
  ${heading(text(s.data, 'title', l), ids.title, t(l, 'gallery.title'))}
  <ul class="gallery-grid">${shown.map((p) => html`<li>${pics.img(p.file, { alt: text(p, 'alt', l) || pics.alt(p.file, l), sizes })}</li>`)}</ul>
</section>`;
  },

  reviews(s, rc, ids) {
    const { l } = rc;
    const items = rows(s.data, 'items').filter((q) => text(q, 'quote', l));
    if (!items.length) return '';
    return html`<section class="section quotes sec-reviews v-${s.variant}" id="${ids.anchor}" aria-labelledby="${ids.title}">
  ${heading(text(s.data, 'title', l), ids.title, t(l, 'testimonials.title'))}
  <ul class="quote-list">${items.map((q) => html`<li><figure>
    <blockquote><p>${text(q, 'quote', l)}</p></blockquote>
    ${q.name || q.date ? html`<figcaption>${[q.name, q.date].filter(Boolean).join(', ')}</figcaption>` : ''}
  </figure></li>`)}</ul>
</section>`;
  },

  faq(s, rc, ids) {
    const { l } = rc;
    const items = rows(s.data, 'items').map((f) => ({ q: text(f, 'q', l), a: text(f, 'a', l) })).filter((f) => f.q && f.a);
    if (!items.length) return '';
    return html`<section class="section faq sec-faq v-${s.variant}" id="${ids.anchor}" aria-labelledby="${ids.title}">
  ${heading(text(s.data, 'title', l), ids.title, t(l, 'faq.title'))}
  ${items.map((f) => html`<details class="faq-item"><summary>${f.q}</summary>${paragraphs(f.a)}</details>`)}
</section>`;
  },

  hours_location(s, rc, ids) {
    const { tenant, l } = rc;
    const c = { ...tenant.content, ...publicAddress(tenant.content) };
    const wa = whatsappLink(c.whatsapp, tb(l, tenant.business_type, 'biz.whatsapp_text'));
    const map = mapLink(c), instagram = instagramLink(c.instagram);
    const note = text(s.data, 'note', l);
    return html`<section class="section visit sec-hours_location v-${s.variant}" id="${ids.anchor}" aria-labelledby="${ids.title}">
  ${heading(text(s.data, 'title', l), ids.title, t(l, c.address ? 'visit.title' : 'visit.contact_title'))}
  <div class="visit-grid">
    <div>
      ${c.address ? html`<p class="visit-address">${c.address}${c.postal_code ? html`<br>${c.postal_code} ${c.city ?? ''}` : ''}</p>`
        : c.mobile ? html`<p class="visit-address">${t(l, 'visit.mobile', { town: c.city ? inTown(c.city, l) : '' }).replace(' .', '.')}</p>`
        : c.address_private ? html`<p class="visit-address">${c.city ? html`${c.city}<br>` : ''}${t(l, 'visit.private')}</p>` : ''}
      <p class="visit-links">
        ${map ? html`<a href="${map}" rel="noopener noreferrer" target="_blank">${t(l, 'visit.map')}</a>` : ''}
        ${c.phone ? html`<a href="tel:${c.phone.replace(/\s/g, '')}">${t(l, 'visit.call')} ${displayPhone(c.phone)}</a>` : ''}
        ${wa ? html`<a href="${wa}" rel="noopener" target="_blank">WhatsApp</a>` : ''}
        ${c.email ? html`<a href="mailto:${c.email}">${c.email}</a>` : ''}
        ${instagram ? html`<a href="${instagram}" rel="noopener noreferrer" target="_blank">Instagram</a>` : ''}
      </p>
    </div>
    <div>
      <h3 class="hours-title">${t(l, 'visit.hours')}</h3>
      <table class="hours">
        <tbody>
        ${WEEK_ORDER.map((wd) => {
          const h = rc.hours.get(wd);
          return html`<tr><th scope="row">${t(l, `weekday.${wd}` as MsgKey)}</th><td>${h ? `${minutesToHHMM(h.start)}–${minutesToHHMM(h.end)}` : t(l, 'visit.closed')}</td></tr>`;
        })}
        </tbody>
      </table>
      ${note ? html`<p class="muted">${note}</p>` : ''}
    </div>
  </div>
</section>`;
  },

  text_image(s, rc, ids) {
    const { l, pics } = rc;
    const title = text(s.data, 'title', l);
    const body = text(s.data, 'body', l);
    if (!title && !body && !rc.editing) return '';
    const photo = pics.img(s.data.photo, { alt: pics.alt(s.data.photo, l), sizes: '(min-width: 860px) 45vw, 100vw' });
    return html`<section class="section sec-text_image v-${s.variant}"${ids.anchor ? html` id="${ids.anchor}"` : ''}>
  <div class="split">
    <div class="split-text">
      ${title || rc.editing ? html`<h2 class="section-title" data-mc-field="title">${title}</h2>` : ''}
      ${rc.editing ? html`<div data-mc-field="body">${paragraphs(body)}</div>` : paragraphs(body)}
      ${linkButton(text(s.data, 'button', l), s.data.link, rc, 'btn btn-quiet')}
    </div>
    ${photo ? html`<div class="split-media"><figure>${photo}</figure></div>` : ''}
  </div>
</section>`;
  },

  banner(s, rc) {
    const { l } = rc;
    const msg = text(s.data, 'text', l);
    if (!msg) return '';
    const to = linkHref(s.data.link, rc.site);
    const inner = to ? (to.external ? html`<a href="${to.href}" rel="noopener" target="_blank">${msg}</a>` : html`<a href="${to.href}">${msg}</a>`) : html`${msg}`;
    return html`<aside class="banner sec-banner v-${s.variant}" role="note"><p>${inner}</p></aside>`;
  },

  cta(s, rc) {
    const { l } = rc;
    const title = text(s.data, 'title', l);
    if (!title) return '';
    const body = text(s.data, 'text', l);
    return html`<section class="section sec-cta v-${s.variant}">
  <div class="cta-copy">
    <h2 class="section-title">${title}</h2>
    ${body ? html`<p>${body}</p>` : ''}
  </div>
  <p class="cta-action"><a class="btn" href="/marcar">${text(s.data, 'button', l) || tb(l, rc.tenant.business_type, 'hero.book_cta')}</a></p>
</section>`;
  },

  video(s, rc, ids) {
    const { l } = rc;
    const id = youtubeId(typeof s.data.url === 'string' ? s.data.url : '');
    if (!id) return '';
    const title = text(s.data, 'title', l);
    return html`<section class="section sec-video v-${s.variant}"${ids.anchor ? html` id="${ids.anchor}"` : ''}>
  ${title ? html`<h2 class="section-title">${title}</h2>` : ''}
  <div class="video-frame"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${title || 'YouTube'}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
</section>`;
  },
};

/** Banners whose end date has passed are hidden (the day itself still shows it). */
function expired(s: Section, tenant: Tenant): boolean {
  return s.type === 'banner' && typeof s.data.until === 'string' && localDateStr(new Date(), tenant.timezone) > s.data.until;
}

/**
 * A page's visible sections. Top-bar banners are returned separately (they
 * go above the header). A section that throws is skipped and logged, so one
 * bad section never takes the page down.
 */
export function renderPage(page: Page, rc: RenderCtx): { body: SafeHtml; topBanners: SafeHtml } {
  const seen = new Set<string>();
  const parts: (SafeHtml | '')[] = [];
  const bars: (SafeHtml | '')[] = [];
  for (const s of page.sections) {
    if (!s.visible || (rc.paused && s.type==='cta') || expired(s, rc.tenant)) continue;
    const first = !seen.has(s.type);
    seen.add(s.type);
    const anchor = first && page.slug === '' ? ANCHORS[s.type] ?? '' : `s-${s.id}`;
    try {
      // A design family brings its own markup for every section type; older sites use the renderers above.
      const render = rc.site.design.family ? familyRenderers(rc.site.design.family) : RENDER;
      const out = render[s.type](s, rc, { anchor, title: `${s.type}-${s.id}-title` });
      (s.type === 'banner' && s.variant === 'bar' ? bars : parts).push(decorate(out, s, !!rc.editing));
    } catch (err) {
      log.warn('section skipped', { tenant: rc.tenant.slug, section: s.id, type: s.type, err });
    }
  }
  return { body: html`${parts}`, topBanners: html`${bars}` };
}

/**
 * Adds attributes to a rendered section's outer element: its background band
 * (data-bg) and, in the editor, its markers. Ids, types and backgrounds are
 * validated identifiers, so they are safe in an attribute.
 */
function decorate(out: SafeHtml | '', s: Section, editing: boolean): SafeHtml | '' {
  if (!out) return out;
  const attrs = `${s.background ? ` data-bg="${s.background}"` : ''}${editing ? ` data-mc-section="${s.id}" data-mc-type="${s.type}"` : ''}`;
  return attrs ? raw(out.value.replace(/^(\s*<[a-z]+)/, `$1${attrs}`)) : out;
}

/** Whether a page needs the next-openings lookup. */
export function needsOpenings(page: Page): boolean {
  return page.sections.some((s) => s.type === 'hero' && s.visible && s.data.openings !== false);
}
