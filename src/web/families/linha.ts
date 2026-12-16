// Linha: exact and technical. On a computer the navigation is a fixed column
// at the left edge, with the booking button at its foot; the page beside it is
// drawn with fine lines. The hero pairs the headline with a sheet of facts
// (address, contact, next free time) above one wide photograph; services are a
// real table; the gallery is a contact sheet with captions; team and visit
// details are ruled lists. Styles: public/css/families/linha.css.
import { html, paragraphs, type SafeHtml } from '../../lib/html.ts';
import { t, tb } from '../../lib/i18n.ts';
import type { Renderer } from '../sections.ts';
import { a, heroHeading, navMark, anyPortrait, bookHref, common, contact, duration, freeTimes, heroActions, hoursRows, list, nameOf, people, phoneNav, price, serviceGroups, title, tx } from './shared.ts';
import { categoryIndex } from './category-index.ts';
import type { FamilyModule, Shell } from './index.ts';

function nav(sh: Shell): SafeHtml {
  return html`<header class="ln-nav">
  <a class="ln-mark" href="/">${navMark(sh)}</a>
  <nav class="ln-links" aria-label="${sh.navLabel}">${sh.links.map((x) => html`<a href="${x.href}">${x.label}</a>`)}${sh.lang ? html`<a href="${sh.lang.href}" hreflang="${sh.lang.code}">${sh.lang.label}</a>` : ''}</nav>
  <div class="ln-nav-foot">${sh.where.length ? html`<p>${sh.where.join(', ')}</p>` : ''}<a class="ln-book" href="/marcar">${sh.book}</a></div>
  ${phoneNav(sh)}
</header>`;
}

function footer(sh: Shell): SafeHtml {
  return html`<footer class="ln-foot"><div class="wrap ln-foot-grid">
  <div><p class="ln-foot-name">${sh.name}</p>${sh.where.map((x) => html`<p>${x}</p>`)}</div>
  <ul>${sh.contacts.map((x) => html`<li>${a(x)}</li>`)}</ul>
  <ul>${sh.legalLinks.map((x) => html`<li>${a(x)}</li>`)}</ul>
  <p class="ln-foot-small">${sh.small}</p>
</div></footer>`;
}

const hero: Renderer = (s, rc) => {
  const { l, pics, tenant } = rc;
  const photo = s.variant === 'type' ? '' : pics.img(s.data.photo, { alt: pics.alt(s.data.photo, l) || tenant.name, sizes: '(min-width: 1000px) 78vw, 100vw', eager: true });
  const free = freeTimes(s, rc);
  const intro = tx(s.data, 'intro', l);
  const c = contact(rc);
  const first = free?.items[0];
  const phone = c.links.find((x) => x.href.startsWith('tel:'));
  return html`<section class="ln-hero${photo ? ' has-photo' : ''}"><div class="wrap">
  <div class="ln-hero-grid">
    <div class="ln-hero-text">
      ${heroHeading(s, l, html`<h1 class="ln-hero-title" data-mc-field="headline">${tx(s.data, 'headline', l) || tenant.name}</h1>`)}
      ${intro ? html`<p class="ln-hero-intro" data-mc-field="intro">${intro}</p>` : ''}
      <div class="ln-actions">${heroActions(rc)}</div>
    </div>
    <dl class="ln-facts">
      ${c.where.length ? html`<div><dt>${c.hasAddress ? (l === 'en' ? 'Address' : 'Morada') : l === 'en' ? 'Where' : 'Onde'}</dt><dd>${c.where.map((x) => html`<span>${x}</span>`)}</dd></div>` : ''}
      ${phone ? html`<div><dt>${l === 'en' ? 'Phone' : 'Telefone'}</dt><dd>${a(phone)}</dd></div>` : ''}
      ${first ? html`<div><dt>${t(l, 'hero.next')}</dt><dd><a href="${first.href}">${first.day}, ${first.time}</a><span>${free!.service}</span></dd></div>` : ''}
    </dl>
  </div>
  ${photo ? html`<div class="ln-hero-media">${photo}</div>` : ''}
</div></section>`;
};

const services: Renderer = (s, rc, ids) => {
  const groups = serviceGroups(s, rc);
  if (!groups.length) return '';
  const index = categoryIndex(s, rc, groups);
  const note = tx(s.data, 'note', rc.l);
  const en = rc.l === 'en';
  return html`<section class="f-sec ln-services" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap ln-split">
  <header class="ln-side">${title(s, rc, ids, tb(rc.l, rc.tenant.business_type, 'services.title'))}${note ? html`<p data-mc-field="note">${note}</p>` : ''}</header>
  <div>${index.nav}${groups.map((g, i) => html`<table class="ln-table">
    ${g.name ? html`<caption${index.target(i)}>${g.name}</caption>` : ''}
    <thead><tr><th scope="col">${en ? 'Service' : 'Serviço'}</th><th scope="col">${en ? 'Time' : 'Duração'}</th><th scope="col">${en ? 'Price' : 'Preço'}</th><th scope="col"><span class="ln-sr">${t(rc.l, 'services.book')}</span></th></tr></thead>
    <tbody>${g.items.map((sv) => {
      const desc = tx(sv as never, 'description', rc.l);
      return html`<tr><th scope="row">${nameOf(sv, rc.l)}${desc ? html`<small>${desc}</small>` : ''}</th><td>${duration(sv, rc.l)}</td><td class="ln-price">${price(sv, rc.l)}</td>
        <td><a class="ln-go" href="${bookHref(sv.id)}" aria-label="${t(rc.l, 'services.book')}: ${nameOf(sv, rc.l)}">${t(rc.l, 'services.book')}</a></td></tr>`;
    })}</tbody></table>`)}
  </div>
</div></section>`;
};

const team: Renderer = (s, rc, ids) => {
  const who = people(s, rc);
  if (!who.length) return '';
  const solo = who.length === 1;
  const faces = anyPortrait(who, rc);
  const intro = tx(s.data, 'intro', rc.l);
  return html`<section class="f-sec ln-team" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap ln-split">
  <header class="ln-side">${title(s, rc, ids, solo ? t(rc.l, 'team.solo_title') : tb(rc.l, rc.tenant.business_type, 'team.title'))}${intro ? html`<p data-mc-field="intro">${intro}</p>` : ''}</header>
  <ul class="ln-people${faces ? ' has-faces' : ''}">${who.map((p) => {
    const photo = rc.pics.img(p.photo_file, { alt: '', sizes: '96px' });
    const role = tx(p as never, 'title', rc.l), bio = tx(p as never, 'bio', rc.l);
    return html`<li>${faces ? html`<div class="ln-face">${photo}</div>` : ''}<h3>${p.name}</h3><p class="ln-role">${role}</p><p class="ln-bio">${bio}</p></li>`;
  })}</ul>
</div></section>`;
};

const about: Renderer = (s, rc, ids) => {
  const body = tx(s.data, 'body', rc.l), heading = tx(s.data, 'title', rc.l);
  const photo = rc.pics.img(s.data.photo, { alt: rc.pics.alt(s.data.photo, rc.l), sizes: '(min-width: 1000px) 52vw, 100vw' });
  if (!body && !heading && !photo) return '';
  return html`<section class="f-sec ln-about"${ids.anchor ? html` id="${ids.anchor}"` : ''}><div class="wrap ln-split">
  <header class="ln-side">${heading ? html`<h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>` : ''}</header>
  <div class="ln-about-body"><div class="ln-prose" data-mc-field="body">${paragraphs(body)}</div>${photo ? html`<div class="ln-about-media">${photo}</div>` : ''}</div>
</div></section>`;
};

const gallery: Renderer = (s, rc, ids) => {
  const shots = list(s.data, 'photos').filter((p) => rc.pics.has(p.file));
  if (!shots.length) return '';
  return html`<section class="f-sec ln-gallery" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap ln-split">
  <header class="ln-side">${title(s, rc, ids, t(rc.l, 'gallery.title'))}</header>
  <div class="ln-sheet n-${Math.min(shots.length, 4)}">${shots.map((p) => {
    const caption = tx(p, 'alt', rc.l);
    return html`<figure>${rc.pics.img(p.file, { alt: caption, sizes: '(min-width: 1000px) 26vw, 50vw' })}${s.data.captions !== false && caption ? html`<figcaption>${caption}</figcaption>` : ''}</figure>`;
  })}</div>
</div></section>`;
};

const visit: Renderer = (s, rc, ids) => {
  const c = contact(rc);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec ln-visit" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap ln-split">
  <header class="ln-side">${title(s, rc, ids, t(rc.l, c.hasAddress ? 'visit.title' : 'visit.contact_title'))}${note ? html`<p data-mc-field="note">${note}</p>` : ''}</header>
  <div class="ln-visit-grid">
    <div><div class="ln-where">${c.where.map((x) => html`<p>${x}</p>`)}</div><ul class="ln-contacts">${c.links.map((x) => html`<li>${a(x)}</li>`)}</ul></div>
    <table class="ln-hours"><caption>${t(rc.l, 'visit.hours')}</caption><tbody>${hoursRows(rc).map((h) => html`<tr class="${h.closed ? 'is-closed' : ''}"><th scope="row">${h.day}</th><td>${h.value}</td></tr>`)}</tbody></table>
  </div>
</div></section>`;
};

const cta: Renderer = (s, rc, ids) => {
  const heading = tx(s.data, 'title', rc.l);
  if (!heading) return '';
  const body = tx(s.data, 'text', rc.l);
  return html`<section class="ln-cta" aria-labelledby="${ids.title}"><div class="wrap"><div class="ln-cta-box">
  <div><h2 id="${ids.title}" data-mc-field="title">${heading}</h2>${body ? html`<p data-mc-field="text">${body}</p>` : ''}</div>
  <a class="f-btn" href="/marcar" data-book>${tx(s.data, 'button', rc.l) || tb(rc.l, rc.tenant.business_type, 'hero.book_cta')}</a>
</div></div></section>`;
};

export const linha: FamilyModule = { nav, footer, sections: { ...common, hero, services, team, about, gallery, hours_location: visit, cta } };
