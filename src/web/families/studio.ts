// Studio: modern and clear. A floating rounded bar; words on one side and a
// tall rounded photograph on the other, with the next free times on a card
// that overlaps the picture; services as soft cards two abreast; the gallery
// as rows of one wide and one narrow frame that swap sides; the visit details
// on two cards; the closing call inside a rounded colour panel.
// Styles: public/css/families/studio.css.
import { html, paragraphs, type SafeHtml } from '../../lib/html.ts';
import { t, tb } from '../../lib/i18n.ts';
import type { Renderer } from '../sections.ts';
import { a, anyPortrait, bookHref, common, contact, duration, freeTimes, heroActions, hoursRows, list, nameOf, people, phoneNav, price, serviceGroups, title, tx } from './shared.ts';
import type { FamilyModule, Shell } from './index.ts';

function nav(sh: Shell): SafeHtml {
  return html`<header class="sd-nav"><div class="sd-bar">
  <a class="sd-mark" href="/">${sh.logo ? html`<img src="${sh.logo}" alt="${sh.name}">` : sh.name}</a>
  <nav class="sd-links" aria-label="${sh.navLabel}">${sh.links.map((x) => html`<a href="${x.href}">${x.label}</a>`)}${sh.lang ? html`<a href="${sh.lang.href}" hreflang="${sh.lang.code}">${sh.lang.label}</a>` : ''}</nav>
  <a class="sd-book" href="/marcar">${sh.book}</a>
  ${phoneNav(sh)}
</div></header>`;
}

function footer(sh: Shell): SafeHtml {
  return html`<footer class="sd-foot"><div class="wrap">
  <div class="sd-foot-grid">
    <div><p class="sd-foot-name">${sh.name}</p>${sh.where.map((x) => html`<p>${x}</p>`)}</div>
    <ul>${sh.contacts.map((x) => html`<li>${a(x)}</li>`)}</ul>
    <ul>${sh.legalLinks.map((x) => html`<li>${a(x)}</li>`)}</ul>
  </div>
  <p class="sd-foot-small">${sh.small}</p>
</div></footer>`;
}

const hero: Renderer = (s, rc) => {
  const { l, pics, tenant } = rc;
  const photo = s.variant === 'type' ? '' : pics.img(s.data.photo, { alt: pics.alt(s.data.photo, l) || tenant.name, sizes: '(min-width: 900px) 46vw, 100vw', eager: true });
  const free = freeTimes(s, rc);
  const intro = tx(s.data, 'intro', l);
  const card = free && free.items.length ? html`<aside class="sd-next" aria-labelledby="sd-next">
    <h2 id="sd-next">${t(l, 'hero.next')}</h2><p>${free.service}</p>
    <ul>${free.items.slice(0, 3).map((o) => html`<li><a href="${o.href}"><span>${o.day}</span><strong>${o.time}</strong></a></li>`)}</ul>
  </aside>` : '';
  return html`<section class="sd-hero${photo ? ' has-photo' : ''}"><div class="wrap sd-hero-grid">
  <div class="sd-hero-text">
    <h1 class="sd-hero-title" data-mc-field="headline">${tx(s.data, 'headline', l) || tenant.name}</h1>
    ${intro ? html`<p class="sd-hero-intro" data-mc-field="intro">${intro}</p>` : ''}
    <div class="sd-actions">${heroActions(rc)}</div>
  </div>
  ${photo ? html`<div class="sd-hero-media">${photo}${card}</div>` : card}
</div></section>`;
};

const services: Renderer = (s, rc, ids) => {
  const groups = serviceGroups(s, rc);
  if (!groups.length) return '';
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec sd-services" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="sd-head">${title(s, rc, ids, tb(rc.l, rc.tenant.business_type, 'services.title'))}${note ? html`<p data-mc-field="note">${note}</p>` : ''}</header>
  ${groups.length > 2 ? html`<nav class="sd-chips" aria-label="${t(rc.l, 'services.jump')}">${groups.map((g, i) => html`<a href="#${s.id}-c${i}">${g.name}</a>`)}</nav>` : ''}
  ${groups.map((g, i) => html`<div class="sd-cat" id="${s.id}-c${i}">
    ${g.name ? html`<h3>${g.name}</h3>` : ''}
    <ul class="sd-cards">${g.items.map((sv) => {
      const desc = tx(sv as never, 'description', rc.l);
      return html`<li><a class="sd-card" href="${bookHref(sv.id)}" aria-label="${t(rc.l, 'services.book')}: ${nameOf(sv, rc.l)}">
        <span class="sd-card-main"><span class="sd-card-name">${nameOf(sv, rc.l)}</span>${desc ? html`<span class="sd-card-desc">${desc}</span>` : ''}<span class="sd-card-dur">${duration(sv, rc.l)}</span></span>
        <strong class="sd-card-price">${price(sv, rc.l)}</strong>
      </a></li>`;
    })}</ul></div>`)}
</div></section>`;
};

const team: Renderer = (s, rc, ids) => {
  const who = people(s, rc);
  if (!who.length) return '';
  const solo = who.length === 1;
  const faces = anyPortrait(who, rc);
  const intro = tx(s.data, 'intro', rc.l);
  return html`<section class="f-sec sd-team${solo ? ' is-solo' : ''}" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="sd-head">${title(s, rc, ids, solo ? t(rc.l, 'team.solo_title') : tb(rc.l, rc.tenant.business_type, 'team.title'))}${intro ? html`<p data-mc-field="intro">${intro}</p>` : ''}</header>
  <ul class="sd-people${faces ? '' : ' is-text'}">${who.map((p) => {
    const photo = rc.pics.img(p.photo_file, { alt: '', sizes: '(min-width: 900px) 280px, 50vw' });
    const role = tx(p as never, 'title', rc.l), bio = tx(p as never, 'bio', rc.l);
    return html`<li>${photo ? html`<div class="sd-face">${photo}</div>` : faces ? html`<div class="sd-face" aria-hidden="true"></div>` : ''}
      <h3>${p.name}</h3>${role ? html`<p class="sd-role">${role}</p>` : ''}${bio ? html`<p class="sd-bio">${bio}</p>` : ''}</li>`;
  })}</ul>
</div></section>`;
};

const about: Renderer = (s, rc, ids) => {
  const body = tx(s.data, 'body', rc.l), heading = tx(s.data, 'title', rc.l);
  const photo = rc.pics.img(s.data.photo, { alt: rc.pics.alt(s.data.photo, rc.l), sizes: '(min-width: 900px) 44vw, 100vw' });
  if (!body && !heading && !photo) return '';
  return html`<section class="f-sec sd-about${photo ? '' : ' no-photo'}"${ids.anchor ? html` id="${ids.anchor}"` : ''}><div class="wrap sd-about-grid">
  ${photo ? html`<div class="sd-about-media">${photo}</div>` : ''}
  <div class="sd-about-text">${heading ? html`<h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>` : ''}<div data-mc-field="body">${paragraphs(body)}</div></div>
</div></section>`;
};

const gallery: Renderer = (s, rc, ids) => {
  const shots = list(s.data, 'photos').filter((p) => rc.pics.has(p.file));
  if (!shots.length) return '';
  // Rows of two (one wide, one narrow, swapping sides), then rows of three: any count fills the grid.
  const pairs = shots.length < 2 ? 0 : (3 - (shots.length % 3)) % 3;
  const cls = (i: number) => (shots.length === 1 ? 'is-full' : i < pairs * 2 ? (((i >> 1) + i) % 2 === 0 ? 'is-wide' : 'is-narrow') : (i - pairs * 2) % 3 === 0 ? 'is-lead' : '');
  return html`<section class="f-sec sd-gallery" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="sd-head">${title(s, rc, ids, t(rc.l, 'gallery.title'))}</header>
  <ul class="sd-bento">${shots.map((p, i) => html`<li class="${cls(i)}">${rc.pics.img(p.file, { alt: tx(p, 'alt', rc.l), sizes: '(min-width: 900px) 60vw, 100vw' })}</li>`)}</ul>
</div></section>`;
};

const visit: Renderer = (s, rc, ids) => {
  const c = contact(rc);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec sd-visit" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="sd-head">${title(s, rc, ids, t(rc.l, c.hasAddress ? 'visit.title' : 'visit.contact_title'))}</header>
  <div class="sd-visit-grid">
    <div class="sd-panel">${c.where.map((x, i) => html`<p class="${i === 0 ? 'sd-big' : ''}">${x}</p>`)}
      <ul class="sd-contacts">${c.links.map((x) => html`<li>${a(x)}</li>`)}</ul></div>
    <div class="sd-panel"><table><caption>${t(rc.l, 'visit.hours')}</caption><tbody>${hoursRows(rc).map((h) => html`<tr class="${h.closed ? 'is-closed' : ''}"><th scope="row">${h.day}</th><td>${h.value}</td></tr>`)}</tbody></table>
      ${note ? html`<p class="sd-note" data-mc-field="note">${note}</p>` : ''}</div>
  </div>
</div></section>`;
};

const cta: Renderer = (s, rc, ids) => {
  const heading = tx(s.data, 'title', rc.l);
  if (!heading) return '';
  const body = tx(s.data, 'text', rc.l);
  return html`<section class="sd-cta" aria-labelledby="${ids.title}"><div class="wrap"><div class="sd-cta-panel">
  <div><h2 id="${ids.title}" data-mc-field="title">${heading}</h2>${body ? html`<p data-mc-field="text">${body}</p>` : ''}</div>
  <a class="f-btn f-btn--invert" href="/marcar" data-book>${tx(s.data, 'button', rc.l) || tb(rc.l, rc.tenant.business_type, 'hero.book_cta')}</a>
</div></div></section>`;
};

export const studio: FamilyModule = { nav, footer, sections: { ...common, hero, services, team, about, gallery, hours_location: visit, cta } };
