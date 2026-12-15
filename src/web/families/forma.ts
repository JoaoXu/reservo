// Forma: warm precision for facial, wax and skin clinics. Everything sits on an
// ordered grid, softened by one large curved corner. The first screen pairs the
// words with a photograph or, without one, with the first treatments on the
// menu; the next free times run underneath as a ruled strip. The treatment menu
// has an index of categories beside panels that line up duration and price.
// Styles: public/css/families/forma.css.
import { html, paragraphs, type SafeHtml } from '../../lib/html.ts';
import { t, tb } from '../../lib/i18n.ts';
import type { Service } from '../../domain/bookings.ts';
import type { RenderCtx, Renderer } from '../sections.ts';
import { a, anyPortrait, bookHref, common, contact, duration, freeTimes, heroActions, hoursRows, initials, list, nameOf, people, phoneNav, price, serviceGroups, title, tx } from './shared.ts';
import type { FamilyModule, Shell } from './index.ts';

function nav(sh: Shell): SafeHtml {
  return html`<header class="fm-nav">
  <a class="fm-mark" href="/">${sh.logo ? html`<img src="${sh.logo}" alt="${sh.name}">` : sh.name}</a>
  <nav class="fm-links" aria-label="${sh.navLabel}">${sh.links.map((x) => html`<a href="${x.href}">${x.label}</a>`)}${sh.lang ? html`<a href="${sh.lang.href}" hreflang="${sh.lang.code}" lang="${sh.lang.code}">${sh.lang.label}</a>` : ''}</nav>
  <a class="fm-book" href="/marcar">${sh.book}</a>
  ${phoneNav(sh)}
</header>`;
}

function footer(sh: Shell): SafeHtml {
  return html`<footer class="fm-foot"><div class="wrap">
  <div class="fm-foot-grid">
    <div><p class="fm-foot-name">${sh.name}</p>${sh.where.map((x) => html`<p>${x}</p>`)}</div>
    <ul>${sh.contacts.map((x) => html`<li>${a(x)}</li>`)}</ul>
    <ul>${sh.legalLinks.map((x) => html`<li>${a(x)}</li>`)}</ul>
  </div>
  <p class="fm-foot-small">${sh.small}</p>
</div></footer>`;
}

/** One treatment as a link into booking. `key` keeps its description's id unique on the page. */
function row(sv: Service, rc: RenderCtx, key: string, full: boolean): SafeHtml {
  const desc = full ? tx(sv as never, 'description', rc.l) : '';
  const id = `${key}-${sv.id}`;
  return html`<li><a class="fm-row" href="${bookHref(sv.id)}" aria-label="${t(rc.l, 'services.book')}: ${nameOf(sv, rc.l)}" aria-describedby="${desc ? `${id}-d ` : ''}${id}-t ${id}-p">
    <span class="fm-name">${nameOf(sv, rc.l)}</span>
    ${desc ? html`<span class="fm-desc" id="${id}-d">${desc}</span>` : ''}
    <span class="fm-dur" id="${id}-t">${duration(sv, rc.l)}</span>
    <strong class="fm-price" id="${id}-p">${price(sv, rc.l)}</strong>
    ${full ? html`<span class="fm-go">${t(rc.l, 'services.book')}</span>` : ''}
  </a></li>`;
}

/** The first treatments of the home page's own menu, so a hidden section or category never shows in the hero. */
function firstTreatments(rc: RenderCtx): Service[] {
  const menu = rc.site.pages[0]?.sections.find((x) => x.type === 'services' && x.visible);
  return menu ? serviceGroups(menu, rc).flatMap((g) => g.items).slice(0, 3) : [];
}

const hero: Renderer = (s, rc) => {
  const { l, pics, tenant } = rc;
  const photo = s.variant === 'type' ? '' : pics.img(s.data.photo, { alt: pics.alt(s.data.photo, l) || tenant.name, sizes: '(min-width: 821px) 54vw, 100vw', eager: true });
  const free = freeTimes(s, rc);
  const intro = tx(s.data, 'intro', l);
  const headline = tx(s.data, 'headline', l) || tenant.name;
  const first = photo ? [] : firstTreatments(rc);
  return html`<section class="fm-hero${photo ? ' has-photo' : first.length ? ' has-menu' : ''}"><div class="wrap">
  <div class="fm-hero-grid">
    <div class="fm-hero-text">
      <h1 class="fm-hero-title${headline.length > 44 ? ' is-long' : ''}" data-mc-field="headline">${headline}</h1>
      ${intro ? html`<p class="fm-hero-intro" data-mc-field="intro">${intro}</p>` : ''}
      <div class="fm-actions">${heroActions(rc)}</div>
    </div>
    ${photo ? html`<div class="fm-hero-media">${photo}</div>` : ''}
    ${first.length ? html`<div class="fm-first"><h2>${tb(l, tenant.business_type, 'services.title')}</h2><ul>${first.map((sv) => row(sv, rc, `${s.id}-first`, false))}</ul></div>` : ''}
  </div>
  ${free && free.items.length ? html`<aside class="fm-next" aria-labelledby="fm-next">
    <div><h2 id="fm-next">${t(l, 'hero.next')}</h2><p>${free.service}</p></div>
    <ul>${free.items.slice(0, 5).map((o) => html`<li><a href="${o.href}"><span>${o.day}</span><strong>${o.time}</strong></a></li>`)}</ul>
  </aside>` : ''}
</div></section>`;
};

const services: Renderer = (s, rc, ids) => {
  const groups = serviceGroups(s, rc);
  if (!groups.length) return '';
  const note = tx(s.data, 'note', rc.l);
  const index = groups.length > 1;
  return html`<section class="f-sec fm-services" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="fm-head">${title(s, rc, ids, tb(rc.l, rc.tenant.business_type, 'services.title'))}${note ? html`<p data-mc-field="note">${note}</p>` : ''}</header>
  <div class="fm-menu${index ? ' has-index' : ''}">
    ${index ? html`<nav class="fm-index" aria-label="${t(rc.l, 'services.jump')}"><ul>${groups.map((g, i) => html`<li><a href="#${s.id}-c${i}">${g.name}</a></li>`)}</ul></nav>` : ''}
    <div class="fm-panels">${groups.map((g, i) => html`<div class="fm-cat" id="${s.id}-c${i}">
      ${g.name ? html`<h3>${g.name}</h3>` : ''}
      <ul>${g.items.map((sv) => row(sv, rc, s.id, true))}</ul></div>`)}</div>
  </div>
</div></section>`;
};

const team: Renderer = (s, rc, ids) => {
  const who = people(s, rc);
  if (!who.length) return '';
  const solo = who.length === 1;
  const faces = anyPortrait(who, rc);
  const intro = tx(s.data, 'intro', rc.l);
  return html`<section class="f-sec fm-team${solo ? ' is-solo' : ''}" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="fm-head">${title(s, rc, ids, solo ? t(rc.l, 'team.solo_title') : tb(rc.l, rc.tenant.business_type, 'team.title'))}${intro ? html`<p data-mc-field="intro">${intro}</p>` : ''}</header>
  <ul class="fm-people${faces ? ' has-faces' : ''}">${who.map((p) => {
    const photo = rc.pics.img(p.photo_file, { alt: '', sizes: '(min-width: 821px) 240px, 40vw' });
    const role = tx(p as never, 'title', rc.l), bio = tx(p as never, 'bio', rc.l);
    return html`<li>${faces ? html`<div class="fm-face" aria-hidden="true">${photo || initials(p.name)}</div>` : ''}
      <div class="fm-who"><h3>${p.name}</h3>${role ? html`<p class="fm-role">${role}</p>` : ''}${bio ? html`<p>${bio}</p>` : ''}</div></li>`;
  })}</ul>
</div></section>`;
};

const about: Renderer = (s, rc, ids) => {
  const body = tx(s.data, 'body', rc.l), heading = tx(s.data, 'title', rc.l);
  const photo = rc.pics.img(s.data.photo, { alt: rc.pics.alt(s.data.photo, rc.l), sizes: '(min-width: 821px) 44vw, 100vw' });
  if (!body && !heading && !photo) return '';
  return html`<section class="f-sec fm-about${photo ? '' : ' no-photo'}"${ids.anchor ? html` id="${ids.anchor}"` : ''}><div class="wrap fm-about-grid">
  <div class="fm-about-text">${heading ? html`<h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>` : ''}<div class="fm-prose" data-mc-field="body">${paragraphs(body)}</div></div>
  ${photo ? html`<div class="fm-about-media">${photo}</div>` : ''}
</div></section>`;
};

const gallery: Renderer = (s, rc, ids) => {
  const shots = list(s.data, 'photos').filter((p) => rc.pics.has(p.file));
  if (!shots.length) return '';
  // The first one or two frames absorb the remainder, so rows of three always close the grid.
  // On a phone the first is full width and the rest go two abreast; is-tail closes an odd count.
  const n = shots.length, rest = n % 3;
  const cls = (i: number) => [
    i === 0 ? (rest === 0 ? 'is-lead' : rest === 1 ? 'is-full' : 'is-wide') : '',
    i > 0 && i === n - 1 && n % 2 === 0 ? 'is-tail' : '',
  ].filter(Boolean).join(' ');
  return html`<section class="f-sec fm-gallery" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="fm-head">${title(s, rc, ids, t(rc.l, 'gallery.title'))}</header>
  <ul class="fm-bento">${shots.map((p, i) => html`<li class="${cls(i)}">${rc.pics.img(p.file, { alt: tx(p, 'alt', rc.l), sizes: i === 0 ? '(min-width: 821px) 66vw, 100vw' : '(min-width: 821px) 33vw, 50vw' })}</li>`)}</ul>
</div></section>`;
};

const visit: Renderer = (s, rc, ids) => {
  const c = contact(rc);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec fm-visit" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="fm-head">${title(s, rc, ids, t(rc.l, c.hasAddress ? 'visit.title' : 'visit.contact_title'))}</header>
  <div class="fm-visit-grid">
    <div class="fm-where"><div>${c.where.map((x, i) => html`<p class="${i === 0 ? 'fm-big' : ''}">${x}</p>`)}</div>
      <ul>${c.links.map((x) => html`<li>${a(x)}</li>`)}</ul></div>
    <div class="fm-hours"><table><caption>${t(rc.l, 'visit.hours')}</caption><tbody>${hoursRows(rc).map((h) => html`<tr class="${h.closed ? 'is-closed' : ''}"><th scope="row">${h.day}</th><td>${h.value}</td></tr>`)}</tbody></table>
      ${note ? html`<p class="fm-note" data-mc-field="note">${note}</p>` : ''}</div>
  </div>
</div></section>`;
};

const cta: Renderer = (s, rc, ids) => {
  const heading = tx(s.data, 'title', rc.l);
  if (!heading) return '';
  const body = tx(s.data, 'text', rc.l);
  return html`<section class="fm-cta" aria-labelledby="${ids.title}"><div class="wrap"><div class="fm-cta-panel">
  <h2 id="${ids.title}" data-mc-field="title">${heading}</h2>
  <div>${body ? html`<p data-mc-field="text">${body}</p>` : ''}
  <a class="f-btn" href="/marcar" data-book>${tx(s.data, 'button', rc.l) || tb(rc.l, rc.tenant.business_type, 'hero.book_cta')}</a></div>
</div></div></section>`;
};

export const forma: FamilyModule = { nav, footer, sections: { ...common, hero, services, team, about, gallery, hours_location: visit, cta } };
