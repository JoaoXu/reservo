// Future: bold, geometric, high-tech. Navigation as a ruled grid of cells; a
// headline that fills the width; the photograph in a hard-edged frame with an
// accent block offset behind it, and the free times as a grid of cells;
// services as square tiles that invert on hover; a strict square gallery; an
// accent band to close. Styles: public/css/families/future.css.
import { html, paragraphs, type SafeHtml } from '../../lib/html.ts';
import { t, tb } from '../../lib/i18n.ts';
import type { Renderer } from '../sections.ts';
import { a, bookHref, common, contact, duration, freeTimes, heroActions, hoursRows, initials, list, nameOf, people, price, serviceGroups, title, tx, anyPortrait, phoneNav } from './shared.ts';
import type { FamilyModule, Shell } from './index.ts';

function nav(sh: Shell): SafeHtml {
  return html`<header class="fu-nav">
  <a class="fu-mark" href="/">${sh.logo ? html`<img src="${sh.logo}" alt="${sh.name}">` : sh.name}</a>
  <nav class="fu-links" aria-label="${sh.navLabel}">${sh.links.map((x) => html`<a href="${x.href}">${x.label}</a>`)}${sh.lang ? html`<a href="${sh.lang.href}" hreflang="${sh.lang.code}">${sh.lang.label}</a>` : ''}</nav>
  <a class="fu-book" href="/marcar">${sh.book}</a>
  ${phoneNav(sh)}
</header>`;
}

function footer(sh: Shell): SafeHtml {
  return html`<footer class="fu-foot"><div class="wrap fu-foot-grid">
  <p class="fu-foot-mark">${sh.name}</p>
  <div>${sh.where.map((x) => html`<p>${x}</p>`)}</div>
  <ul>${sh.contacts.map((x) => html`<li>${a(x)}</li>`)}</ul>
  <ul>${sh.legalLinks.map((x) => html`<li>${a(x)}</li>`)}</ul>
  <p class="fu-foot-small">${sh.small}</p>
</div></footer>`;
}

const hero: Renderer = (s, rc) => {
  const { l, pics, tenant } = rc;
  const photo = s.variant === 'type' ? '' : pics.img(s.data.photo, { alt: pics.alt(s.data.photo, l) || tenant.name, sizes: '(min-width: 900px) 52vw, 100vw', eager: true });
  const free = freeTimes(s, rc);
  const intro = tx(s.data, 'intro', l);
  return html`<section class="fu-hero${photo ? ' has-photo' : ''}"><div class="wrap">
  <h1 class="fu-hero-title" data-mc-field="headline">${tx(s.data, 'headline', l) || tenant.name}</h1>
  <div class="fu-hero-grid">
    <div class="fu-hero-text">
      ${intro ? html`<p class="fu-hero-intro" data-mc-field="intro">${intro}</p>` : ''}
      <div class="fu-actions">${heroActions(rc)}</div>
    </div>
    ${photo ? html`<div class="fu-frame">${photo}</div>` : ''}
    ${free ? html`<aside class="fu-slots" aria-labelledby="fu-next">
      <h2 id="fu-next">${t(l, 'hero.next')}<span>${free.service}</span></h2>
      ${free.items.length ? html`<ul>${free.items.map((o) => html`<li><a href="${o.href}"><span>${o.day}</span><strong>${o.time}</strong></a></li>`)}</ul>` : html`<p>${t(l, 'hero.next_none')}</p>`}
    </aside>` : ''}
  </div>
</div></section>`;
};

const services: Renderer = (s, rc, ids) => {
  const groups = serviceGroups(s, rc);
  if (!groups.length) return '';
  const note = tx(s.data, 'note', rc.l);
  const rowsVariant = s.variant === 'rows';
  return html`<section class="f-sec fu-services${rowsVariant ? ' is-rows' : ''}" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="fu-head">${title(s, rc, ids, tb(rc.l, rc.tenant.business_type, 'services.title'))}${note ? html`<p data-mc-field="note">${note}</p>` : ''}</header>
  ${groups.length > 2 ? html`<nav class="fu-tabs" aria-label="${t(rc.l, 'services.jump')}">${groups.map((g, i) => html`<a href="#${s.id}-c${i}">${g.name}</a>`)}</nav>` : ''}
  ${groups.map((g, i) => html`<div class="fu-cat" id="${s.id}-c${i}">
    ${g.name ? html`<h3>${g.name}</h3>` : ''}
    <ul class="fu-tiles">${g.items.map((sv) => {
      const desc = tx(sv as never, 'description', rc.l);
      return html`<li><a class="fu-tile" href="${bookHref(sv.id)}" aria-label="${t(rc.l, 'services.book')}: ${nameOf(sv, rc.l)}">
        <span class="fu-tile-name">${nameOf(sv, rc.l)}</span>
        ${desc ? html`<span class="fu-tile-desc">${desc}</span>` : ''}
        <span class="fu-tile-meta"><span>${duration(sv, rc.l)}</span><strong>${price(sv, rc.l)}</strong></span>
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
  return html`<section class="f-sec fu-team${solo ? ' is-solo' : ''}" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="fu-head">${title(s, rc, ids, solo ? t(rc.l, 'team.solo_title') : tb(rc.l, rc.tenant.business_type, 'team.title'))}${intro ? html`<p data-mc-field="intro">${intro}</p>` : ''}</header>
  <ul class="fu-people${faces ? '' : ' is-text'}">${who.map((p) => {
    const photo = rc.pics.img(p.photo_file, { alt: '', sizes: '(min-width: 900px) 300px, 50vw' });
    const role = tx(p as never, 'title', rc.l), bio = tx(p as never, 'bio', rc.l);
    return html`<li>${photo ? html`<div class="fu-face">${photo}</div>` : faces ? html`<div class="fu-face fu-mono" aria-hidden="true">${initials(p.name)}</div>` : ''}
      <div class="fu-person"><h3>${p.name}</h3>${role ? html`<p class="fu-role">${role}</p>` : ''}${bio ? html`<p class="fu-bio">${bio}</p>` : ''}</div></li>`;
  })}</ul>
</div></section>`;
};

const about: Renderer = (s, rc, ids) => {
  const body = tx(s.data, 'body', rc.l), heading = tx(s.data, 'title', rc.l);
  const photo = rc.pics.img(s.data.photo, { alt: rc.pics.alt(s.data.photo, rc.l), sizes: '(min-width: 900px) 44vw, 100vw' });
  if (!body && !heading && !photo) return '';
  return html`<section class="f-sec fu-about${photo ? '' : ' no-photo'}"${ids.anchor ? html` id="${ids.anchor}"` : ''}><div class="wrap fu-about-grid">
  <div class="fu-about-text">${heading ? html`<h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>` : ''}<div data-mc-field="body">${paragraphs(body)}</div></div>
  ${photo ? html`<div class="fu-frame fu-frame--flip">${photo}</div>` : ''}
</div></section>`;
};

const gallery: Renderer = (s, rc, ids) => {
  const shots = list(s.data, 'photos').filter((p) => rc.pics.has(p.file));
  if (!shots.length) return '';
  // Rows of two wide frames, then rows of three squares: any count fills the grid exactly.
  const pairs = shots.length < 2 ? 0 : (3 - (shots.length % 3)) % 3;
  return html`<section class="f-sec fu-gallery" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="fu-head">${title(s, rc, ids, t(rc.l, 'gallery.title'))}</header>
  <ul class="fu-grid">${shots.map((p, i) => html`<li class="${i < pairs * 2 || shots.length === 1 ? 'is-half' : (i - pairs * 2) % 3 === 0 ? 'is-lead' : ''}">${rc.pics.img(p.file, { alt: tx(p, 'alt', rc.l), sizes: '(min-width: 900px) 50vw, 100vw' })}</li>`)}</ul>
</div></section>`;
};

const visit: Renderer = (s, rc, ids) => {
  const c = contact(rc);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec fu-visit" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap fu-visit-grid">
  <div class="fu-visit-where">
    ${title(s, rc, ids, t(rc.l, c.hasAddress ? 'visit.title' : 'visit.contact_title'))}
    ${c.where.map((x, i) => html`<p class="${i === 0 ? 'fu-big' : ''}">${x}</p>`)}
    <ul>${c.links.map((x) => html`<li>${a(x)}</li>`)}</ul>
  </div>
  <div class="fu-visit-hours"><table><caption>${t(rc.l, 'visit.hours')}</caption><tbody>${hoursRows(rc).map((h) => html`<tr class="${h.closed ? 'is-closed' : ''}"><th scope="row">${h.day}</th><td>${h.value}</td></tr>`)}</tbody></table>
    ${note ? html`<p class="fu-note" data-mc-field="note">${note}</p>` : ''}</div>
</div></section>`;
};

const cta: Renderer = (s, rc, ids) => {
  const heading = tx(s.data, 'title', rc.l);
  if (!heading) return '';
  const body = tx(s.data, 'text', rc.l);
  return html`<section class="fu-cta" aria-labelledby="${ids.title}"><div class="wrap">
  <h2 id="${ids.title}" data-mc-field="title">${heading}</h2>
  <div>${body ? html`<p data-mc-field="text">${body}</p>` : ''}
  <a class="f-btn f-btn--invert" href="/marcar" data-book>${tx(s.data, 'button', rc.l) || tb(rc.l, rc.tenant.business_type, 'hero.book_cta')}</a></div>
</div></section>`;
};

export const future: FamilyModule = { nav, footer, sections: { ...common, hero, services, team, about, gallery, hours_location: visit, cta } };
