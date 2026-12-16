// Sereno: understated. The whole site is one narrow column of small, careful
// type, like a well-set letter: a modest headline, one photograph the width of
// the column, a plain list of services, people named in a line each, pictures
// in quiet pairs. No large type, no colour blocks, no effects.
// Styles: public/css/families/sereno.css.
import { html, paragraphs, type SafeHtml } from '../../lib/html.ts';
import { t, tb } from '../../lib/i18n.ts';
import type { Renderer } from '../sections.ts';
import { a, heroHeading, navMark, anyPortrait, bookHref, common, contact, duration, freeTimes, heroActions, hoursRows, list, nameOf, people, phoneNav, price, serviceGroups, title, tx } from './shared.ts';
import { categoryIndex } from './category-index.ts';
import type { FamilyModule, Shell } from './index.ts';

function nav(sh: Shell): SafeHtml {
  return html`<header class="sr-nav"><div class="sr-col sr-nav-row">
  <a class="sr-mark" href="/">${navMark(sh)}</a>
  <nav class="sr-links" aria-label="${sh.navLabel}">${sh.links.map((x) => html`<a href="${x.href}">${x.label}</a>`)}${sh.lang ? html`<a href="${sh.lang.href}" hreflang="${sh.lang.code}">${sh.lang.label}</a>` : ''}<a class="sr-book" href="/marcar">${sh.book}</a></nav>
  ${phoneNav(sh)}
</div></header>`;
}

function footer(sh: Shell): SafeHtml {
  return html`<footer class="sr-foot"><div class="sr-col">
  <p class="sr-foot-name">${sh.name}</p>
  ${sh.where.length ? html`<p>${sh.where.join(', ')}</p>` : ''}
  <ul>${[...sh.contacts, ...sh.legalLinks].map((x) => html`<li>${a(x)}</li>`)}</ul>
  <p class="sr-foot-small">${sh.small}</p>
</div></footer>`;
}

const hero: Renderer = (s, rc) => {
  const { l, pics, tenant } = rc;
  const photo = s.variant === 'type' ? '' : pics.img(s.data.photo, { alt: pics.alt(s.data.photo, l) || tenant.name, sizes: '(min-width: 760px) 680px, 92vw', eager: true });
  const free = freeTimes(s, rc);
  const intro = tx(s.data, 'intro', l);
  const c = contact(rc);
  return html`<section class="sr-hero${photo ? ' has-photo' : ''}"><div class="sr-col">
  ${heroHeading(s, l, html`<h1 class="sr-hero-title" data-mc-field="headline">${tx(s.data, 'headline', l) || tenant.name}</h1>`)}
  ${intro ? html`<p class="sr-hero-intro" data-mc-field="intro">${intro}</p>` : ''}
  <div class="sr-actions">${heroActions(rc)}</div>
  ${photo ? html`<figure class="sr-hero-media">${photo}${c.where.length ? html`<figcaption>${c.where.join(', ')}</figcaption>` : ''}</figure>` : ''}
  ${free && free.items.length ? html`<aside class="sr-next" aria-labelledby="sr-next"><h2 id="sr-next">${t(l, 'hero.next')}</h2><p>${free.service}</p>
    <ul>${free.items.slice(0, 4).map((o) => html`<li><a href="${o.href}"><span>${o.day}</span><strong>${o.time}</strong></a></li>`)}</ul></aside>` : ''}
</div></section>`;
};

const services: Renderer = (s, rc, ids) => {
  const groups = serviceGroups(s, rc);
  if (!groups.length) return '';
  const index = categoryIndex(s, rc, groups);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec sr-services" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="sr-col">
  ${title(s, rc, ids, tb(rc.l, rc.tenant.business_type, 'services.title'))}${note ? html`<p class="sr-lede" data-mc-field="note">${note}</p>` : ''}
  ${index.nav}
  ${groups.map((g, i) => html`<div class="sr-cat"${index.target(i)}>
    ${g.name ? html`<h3>${g.name}</h3>` : ''}
    <ul>${g.items.map((sv) => {
      const desc = tx(sv as never, 'description', rc.l);
      return html`<li><a class="sr-item" href="${bookHref(sv.id)}" aria-label="${t(rc.l, 'services.book')}: ${nameOf(sv, rc.l)}">
        <span class="sr-item-name">${nameOf(sv, rc.l)}</span><span class="sr-item-price">${price(sv, rc.l)}</span>
        <span class="sr-item-meta">${duration(sv, rc.l)}${desc ? html`. ${desc}` : ''}</span>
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
  return html`<section class="f-sec sr-team" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="sr-col">
  ${title(s, rc, ids, solo ? t(rc.l, 'team.solo_title') : tb(rc.l, rc.tenant.business_type, 'team.title'))}${intro ? html`<p class="sr-lede" data-mc-field="intro">${intro}</p>` : ''}
  <ul class="sr-people${faces ? ' has-faces' : ''}">${who.map((p) => {
    const photo = rc.pics.img(p.photo_file, { alt: '', sizes: '64px' });
    const role = tx(p as never, 'title', rc.l), bio = tx(p as never, 'bio', rc.l);
    return html`<li>${faces ? html`<div class="sr-face">${photo}</div>` : ''}<div><h3>${p.name}${role ? html`<span>${role}</span>` : ''}</h3>${bio ? html`<p>${bio}</p>` : ''}</div></li>`;
  })}</ul>
</div></section>`;
};

const about: Renderer = (s, rc, ids) => {
  const body = tx(s.data, 'body', rc.l), heading = tx(s.data, 'title', rc.l);
  const photo = rc.pics.img(s.data.photo, { alt: rc.pics.alt(s.data.photo, rc.l), sizes: '(min-width: 760px) 680px, 92vw' });
  if (!body && !heading && !photo) return '';
  return html`<section class="f-sec sr-about"${ids.anchor ? html` id="${ids.anchor}"` : ''}><div class="sr-col">
  ${heading ? html`<h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>` : ''}
  <div class="sr-prose" data-mc-field="body">${paragraphs(body)}</div>
  ${photo ? html`<figure class="sr-about-media">${photo}</figure>` : ''}
</div></section>`;
};

const gallery: Renderer = (s, rc, ids) => {
  const shots = list(s.data, 'photos').filter((p) => rc.pics.has(p.file));
  if (!shots.length) return '';
  return html`<section class="f-sec sr-gallery" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="sr-col">
  ${title(s, rc, ids, t(rc.l, 'gallery.title'))}
  <div class="sr-pairs${shots.length % 2 ? ' is-odd' : ''}">${shots.map((p) => {
    const caption = tx(p, 'alt', rc.l);
    return html`<figure>${rc.pics.img(p.file, { alt: caption, sizes: '(min-width: 760px) 340px, 46vw' })}${s.data.captions !== false && caption ? html`<figcaption>${caption}</figcaption>` : ''}</figure>`;
  })}</div>
</div></section>`;
};

const visit: Renderer = (s, rc, ids) => {
  const c = contact(rc);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec sr-visit" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="sr-col">
  ${title(s, rc, ids, t(rc.l, c.hasAddress ? 'visit.title' : 'visit.contact_title'))}
  <div class="sr-visit-grid">
    <div>${c.where.map((x) => html`<p>${x}</p>`)}<ul>${c.links.map((x) => html`<li>${a(x)}</li>`)}</ul></div>
    <table><caption>${t(rc.l, 'visit.hours')}</caption><tbody>${hoursRows(rc).map((h) => html`<tr class="${h.closed ? 'is-closed' : ''}"><th scope="row">${h.day}</th><td>${h.value}</td></tr>`)}</tbody></table>
  </div>
  ${note ? html`<p class="sr-note" data-mc-field="note">${note}</p>` : ''}
</div></section>`;
};

const cta: Renderer = (s, rc, ids) => {
  const heading = tx(s.data, 'title', rc.l);
  if (!heading) return '';
  const body = tx(s.data, 'text', rc.l);
  return html`<section class="f-sec sr-cta" aria-labelledby="${ids.title}"><div class="sr-col">
  <h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>
  ${body ? html`<p class="sr-lede" data-mc-field="text">${body}</p>` : ''}
  <a class="f-btn" href="/marcar" data-book>${tx(s.data, 'button', rc.l) || tb(rc.l, rc.tenant.business_type, 'hero.book_cta')}</a>
</div></section>`;
};

export const sereno: FamilyModule = { nav, footer, sections: { ...common, hero, services, team, about, gallery, hours_location: visit, cta } };
