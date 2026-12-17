// What every design family draws on: the business's data shaped for display
// (services by category, free times, opening hours, contacts) and the
// sections that look alike in every family (FAQ, reviews, history, text with
// image, announcement, video). Each family module adds its own navigation,
// hero, services, gallery, team, about, visit, call to action and footer.
//
// Markup here uses «cm-» classes styled by public/css/families/core.css with
// the family's tokens, so these sections still take on the family's type and
// colour. Elements an owner edits carry data-mc-field for the editor's live typing.
import { html, paragraphs, type SafeHtml } from '../../lib/html.ts';
import { inTown, loc, t, tb, type Locale, type MsgKey } from '../../lib/i18n.ts';
import { formatMoney, formatTime, minutesToHHMM } from '../../lib/time.ts';
import type { Service, Staff } from '../../domain/bookings.ts';
import { publicAddress } from '../../domain/tenants.ts';
import { youtubeId, type Obj, type Section } from '../../domain/sections.ts';
import { instagramLink, mapLink } from '../contact.ts';
import { displayPhone, whatsappLink } from '../layout.ts';
import { WEEK_ORDER, dayLabel, linkHref, type RenderCtx, type Renderer } from '../sections.ts';
import type { Shell } from './index.ts';

export type Ids = { anchor: string; title: string };
export const tx = (d: Obj, key: string, l: Locale): string => loc(d, key, l);
export const list = (d: Obj, key: string): Obj[] => (Array.isArray(d[key]) ? (d[key] as Obj[]) : []);
export const nameOf = (o: unknown, l: Locale): string => loc(o as Obj, 'name', l);
export const initials = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export function navMark(sh: Shell): SafeHtml {
  if (sh.logo) return html`<img src="${sh.logo}" alt="${sh.name}">`;
  return sh.shortMark ? html`<span class="f-initials" role="img" aria-label="${sh.name}">${sh.shortMark}</span>` : html`${sh.name}`;
}

// Keep existing markup and inline editing targets for sites with no overline.
export function heroHeading(s: Section, l: Locale, heading: SafeHtml): SafeHtml {
  const kicker = tx(s.data, 'kicker', l);
  return kicker ? html`<div class="f-identity"><p class="f-kicker" data-mc-field="kicker">${kicker}</p>${heading}</div>` : heading;
}

/** A section's heading: the owner's title or the family's default wording. */
export function title(s: Section, rc: RenderCtx, ids: Ids, fallback: string, cls = 'f-h2'): SafeHtml {
  return html`<h2 class="${cls}" id="${ids.title}" data-mc-field="title">${tx(s.data, 'title', rc.l) || fallback}</h2>`;
}

/** Services shown by a services section, grouped by category in menu order. */
export function serviceGroups(s: Section, rc: RenderCtx): { name: string; items: Service[] }[] {
  const wanted = (s.data.categories as string[] | undefined) ?? [];
  const groups: { name: string; key: string; items: Service[] }[] = [];
  for (const sv of rc.services) {
    if (wanted.length && !wanted.includes(sv.category)) continue;
    const g = groups.find((x) => x.key === sv.category);
    if (g) g.items.push(sv);
    else groups.push({ key: sv.category, name: (rc.l === 'en' && sv.category_en) || sv.category, items: [sv] });
  }
  return groups;
}

export const bookHref = (serviceId?: string): string => (serviceId ? `/marcar?servico=${serviceId}` : '/marcar');
export const price = (sv: Service, l: Locale): string => formatMoney(sv.price_cents, l);
export const duration = (sv: Service, l: Locale): string => `${sv.duration_min} ${t(l, 'services.min')}`;

/** The next free times for the first service, as links straight into booking. */
export function freeTimes(s: Section, rc: RenderCtx): { service: string; items: { href: string; day: string; time: string }[] } | null {
  const featured = rc.services[0];
  if (rc.paused || s.data.openings === false || !featured) return null;
  return {
    service: `${nameOf(featured, rc.l)}, ${duration(featured, rc.l)}`,
    items: rc.openings.map((o) => ({
      href: `/marcar?servico=${featured.id}&data=${o.date}&hora=${o.start.toISOString()}`,
      day: dayLabel(o.date, rc.tenant, rc.l, o.start),
      time: formatTime(o.start, rc.tenant.timezone, rc.l),
    })),
  };
}

export function hoursRows(rc: RenderCtx): { day: string; value: string; closed: boolean }[] {
  return WEEK_ORDER.map((wd) => {
    const h = rc.hours.get(wd);
    return { day: t(rc.l, `weekday.${wd}` as MsgKey), value: h ? `${minutesToHHMM(h.start)}–${minutesToHHMM(h.end)}` : t(rc.l, 'visit.closed'), closed: !h };
  });
}

/** Address and contact lines, respecting «morada só para quem marca» and home visits. */
export function contact(rc: Pick<RenderCtx, 'tenant' | 'l'>) {
  const c = rc.tenant.content;
  const pub = publicAddress(c);
  const l = rc.l;
  const where = pub.address ? [pub.address, [pub.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean)
    : c.mobile ? [t(l, 'visit.mobile', { town: c.city ? inTown(c.city, l) : '' }).replace(' .', '.')]
    : c.address_private ? [c.city ?? '', t(l, 'visit.private')].filter(Boolean) : c.city ? [c.city] : [];
  const wa = whatsappLink(c.whatsapp, tb(l, rc.tenant.business_type, 'biz.whatsapp_text'));
  const links: { href: string; label: string; external: boolean }[] = [];
  const map = mapLink(c), instagram = instagramLink(c.instagram);
  if (map) links.push({ href: map, label: t(l, 'visit.map'), external: true });
  if (c.phone) links.push({ href: `tel:${c.phone.replace(/\s/g, '')}`, label: displayPhone(c.phone), external: false });
  if (wa) links.push({ href: wa, label: 'WhatsApp', external: true });
  if (c.email) links.push({ href: `mailto:${c.email}`, label: c.email, external: false });
  if (instagram) links.push({ href: instagram, label: 'Instagram', external: true });
  return { where, links, wa, hasAddress: !!pub.address };
}

/** A contact or footer link. Other sites (maps, WhatsApp, Instagram) aren't told which page the visitor came from. */
export const a = (x: { href: string; label: string; external: boolean }, cls = ''): SafeHtml =>
  x.external ? html`<a class="${cls}" href="${x.href}" rel="noopener noreferrer" target="_blank">${x.label}</a>` : html`<a class="${cls}" href="${x.href}">${x.label}</a>`;

/** The people a team section shows. */
export function people(s: Section, rc: RenderCtx): Staff[] {
  const wanted = (s.data.staff as string[] | undefined) ?? [];
  return wanted.length ? rc.staff.filter((p) => wanted.includes(p.id)) : rc.staff;
}

/**
 * A hero's calls to action: one booking button, and WhatsApp as a quiet link
 * beside it. data-book marks the page's own booking buttons: while one is in
 * view, the phone's fixed booking button stays away (public/js/site.js).
 */
export function heroActions(rc: RenderCtx, primary = 'f-btn', secondary = 'f-quiet'): SafeHtml {
  const kind = rc.tenant.business_type;
  const wa = whatsappLink(rc.tenant.content.whatsapp, tb(rc.l, kind, 'biz.whatsapp_text'));
  return html`<a class="${primary}" href="/marcar" data-book>${tb(rc.l, kind, 'hero.book_cta')}</a>${wa ? html`<a class="${secondary}" href="${wa}" rel="noopener" target="_blank">${t(rc.l, 'hero.whatsapp')}</a>` : ''}`;
}

/** Whether a team shows portraits: without any, families set the names in type instead of drawing empty frames. */
export const anyPortrait = (who: Staff[], rc: RenderCtx): boolean => who.some((p) => rc.pics.has(p.photo_file));

/**
 * What a phone's header holds besides the name: the other language, always in
 * view, and the page's links in a panel that opens without JavaScript.
 */
export function phoneNav(sh: Shell): SafeHtml {
  return html`<div class="f-phone">
  ${sh.lang ? html`<a class="f-lang" href="${sh.lang.href}" hreflang="${sh.lang.code}" lang="${sh.lang.code}" aria-label="${sh.lang.label}">${sh.lang.code.toUpperCase()}</a>` : ''}
  ${sh.links.length ? html`<details class="f-menu"><summary>${sh.menu}</summary><nav aria-label="${sh.navLabel}">${sh.links.map((x) => html`<a href="${x.href}">${x.label}</a>`)}</nav></details>` : ''}
</div>`;
}

// --- Sections shared by every family ---------------------------------------------------------
export const common: Record<'history' | 'reviews' | 'faq' | 'text_image' | 'banner' | 'video', Renderer> = {
  history(s, rc, ids) {
    const entries = list(s.data, 'entries').filter((e) => tx(e, 'title', rc.l) || tx(e, 'text', rc.l));
    if (!entries.length) return '';
    return html`<section class="f-sec cm-history" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  ${title(s, rc, ids, t(rc.l, 'history.title'))}
  <ol class="cm-timeline">${entries.map((e) => html`<li>
    ${e.label ? html`<p class="cm-when">${String(e.label)}</p>` : ''}
    <div><h3>${tx(e, 'title', rc.l)}</h3>${paragraphs(tx(e, 'text', rc.l))}</div>
    ${rc.pics.img(e.photo, { alt: rc.pics.alt(e.photo, rc.l), sizes: '(min-width: 900px) 320px, 90vw', cls: 'cm-timeline-photo' })}
  </li>`)}</ol></div></section>`;
  },

  reviews(s, rc, ids) {
    const items = list(s.data, 'items').filter((q) => tx(q, 'quote', rc.l));
    if (!items.length) return '';
    return html`<section class="f-sec cm-reviews" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  ${title(s, rc, ids, t(rc.l, 'testimonials.title'))}
  <ul class="cm-quotes">${items.map((q) => html`<li><blockquote><p>${tx(q, 'quote', rc.l)}</p></blockquote>
    <p class="cm-quote-by">${String(q.name ?? '')}${q.date ? html`<span>${String(q.date)}</span>` : ''}</p></li>`)}</ul></div></section>`;
  },

  faq(s, rc, ids) {
    const items = list(s.data, 'items').filter((q) => tx(q, 'q', rc.l) && tx(q, 'a', rc.l));
    if (!items.length) return '';
    return html`<section class="f-sec cm-faq" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap cm-split">
  ${title(s, rc, ids, t(rc.l, 'faq.title'))}
  <div>${items.map((q) => html`<details class="cm-q"><summary>${tx(q, 'q', rc.l)}</summary>${paragraphs(tx(q, 'a', rc.l))}</details>`)}</div></div></section>`;
  },

  text_image(s, rc, ids) {
    const heading = tx(s.data, 'title', rc.l), body = tx(s.data, 'body', rc.l);
    const photo = rc.pics.img(s.data.photo, { alt: rc.pics.alt(s.data.photo, rc.l), sizes: '(min-width: 900px) 50vw, 100vw', cls: 'cm-ti-photo' });
    if (!heading && !body && !photo && !rc.editing) return '';
    const to = linkHref(s.data.link, rc.site), label = tx(s.data, 'button', rc.l);
    return html`<section class="f-sec cm-ti${s.variant === 'image_right' ? ' is-flip' : ''}${photo ? '' : ' no-photo'}" id="${ids.anchor}"><div class="wrap cm-ti-grid">
  ${photo ? html`<div class="cm-ti-media">${photo}</div>` : ''}
  <div class="cm-ti-text">${heading || rc.editing ? html`<h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>` : ''}<div data-mc-field="body">${paragraphs(body)}</div>
    ${to && label ? (to.external ? html`<a class="f-btn" href="${to.href}" rel="noopener" target="_blank">${label}</a>` : html`<a class="f-btn" href="${to.href}">${label}</a>`) : ''}</div>
</div></section>`;
  },

  banner(s, rc) {
    const message = tx(s.data, 'text', rc.l);
    if (!message) return '';
    const to = linkHref(s.data.link, rc.site);
    const inner = to ? (to.external ? html`<a href="${to.href}" rel="noopener" target="_blank">${message}</a>` : html`<a href="${to.href}">${message}</a>`) : message;
    return s.variant === 'bar' ? html`<p class="cm-bar" role="note">${inner}</p>` : html`<section class="f-sec cm-notice"><div class="wrap"><p role="note">${inner}</p></div></section>`;
  },

  video(s, rc, ids) {
    const id = youtubeId(String(s.data.url ?? ''));
    if (!id) return '';
    const heading = tx(s.data, 'title', rc.l);
    return html`<section class="f-sec cm-video" id="${ids.anchor}"><div class="wrap">
  ${heading ? html`<h2 class="f-h2" id="${ids.title}">${heading}</h2>` : ''}
  <div class="cm-video-frame"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${heading || rc.tenant.name}" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe></div></div></section>`;
  },
};
