// Tipo: a poster. The first screen is a block of colour with the headline set
// as large as the page allows; a photograph, when there is one, is a small
// print in the corner. Services are a list in poster type with thick rules;
// names of the team stand in the same type; photographs run as one tight
// strip; the closing call is a second block in ink. Made for businesses with
// few photographs or none. Styles: public/css/families/tipo.css.
import { html, paragraphs, type SafeHtml } from '../../lib/html.ts';
import { t, tb } from '../../lib/i18n.ts';
import type { Renderer } from '../sections.ts';
import { a, anyPortrait, bookHref, common, contact, duration, freeTimes, heroActions, hoursRows, list, nameOf, people, phoneNav, price, serviceGroups, title, tx } from './shared.ts';
import type { FamilyModule, Shell } from './index.ts';

function nav(sh: Shell): SafeHtml {
  return html`<header class="tp-nav">
  <a class="tp-mark" href="/">${sh.logo ? html`<img src="${sh.logo}" alt="${sh.name}">` : sh.name}</a>
  <nav class="tp-links" aria-label="${sh.navLabel}">${sh.links.map((x) => html`<a href="${x.href}">${x.label}</a>`)}${sh.lang ? html`<a href="${sh.lang.href}" hreflang="${sh.lang.code}">${sh.lang.label}</a>` : ''}</nav>
  <a class="tp-book" href="/marcar">${sh.book}</a>
  ${phoneNav(sh)}
</header>`;
}

function footer(sh: Shell): SafeHtml {
  return html`<footer class="tp-foot"><div class="wrap tp-foot-grid">
  <div><p class="tp-foot-name">${sh.name}</p>${sh.where.map((x) => html`<p>${x}</p>`)}</div>
  <ul>${sh.contacts.map((x) => html`<li>${a(x)}</li>`)}</ul>
  <ul>${sh.legalLinks.map((x) => html`<li>${a(x)}</li>`)}</ul>
  <p class="tp-foot-small">${sh.small}</p>
</div></footer>`;
}

const hero: Renderer = (s, rc) => {
  const { l, pics, tenant } = rc;
  const photo = s.variant === 'type' ? '' : pics.img(s.data.photo, { alt: pics.alt(s.data.photo, l) || tenant.name, sizes: '(min-width: 900px) 320px, 40vw', eager: true });
  const free = freeTimes(s, rc);
  const intro = tx(s.data, 'intro', l);
  return html`<section class="tp-hero${photo ? ' has-photo' : ''}">
  <div class="tp-block"><div class="wrap">
    <h1 class="tp-hero-title" data-mc-field="headline">${tx(s.data, 'headline', l) || tenant.name}</h1>
    <div class="tp-hero-foot">
      <div class="tp-hero-text">${intro ? html`<p class="tp-hero-intro" data-mc-field="intro">${intro}</p>` : ''}
        <div class="tp-actions">${heroActions(rc, 'f-btn f-btn--invert', 'f-quiet')}</div></div>
      ${photo ? html`<div class="tp-print">${photo}</div>` : ''}
    </div>
  </div></div>
  ${free && free.items.length ? html`<aside class="tp-next" aria-labelledby="tp-next"><div class="wrap">
    <h2 id="tp-next">${t(l, 'hero.next')}<span>${free.service}</span></h2>
    <ul data-scroll>${free.items.map((o) => html`<li><a href="${o.href}"><span>${o.day}</span><strong>${o.time}</strong></a></li>`)}</ul>
  </div></aside>` : ''}
</section>`;
};

const services: Renderer = (s, rc, ids) => {
  const groups = serviceGroups(s, rc);
  if (!groups.length) return '';
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec tp-services" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="tp-head">${title(s, rc, ids, tb(rc.l, rc.tenant.business_type, 'services.title'))}${note ? html`<p data-mc-field="note">${note}</p>` : ''}</header>
  ${groups.map((g) => html`<div class="tp-cat">
    ${g.name ? html`<h3>${g.name}</h3>` : ''}
    <ul>${g.items.map((sv) => {
      const desc = tx(sv as never, 'description', rc.l);
      return html`<li><a class="tp-row" href="${bookHref(sv.id)}" aria-label="${t(rc.l, 'services.book')}: ${nameOf(sv, rc.l)}">
        <span class="tp-row-name">${nameOf(sv, rc.l)}</span><span class="tp-row-price">${price(sv, rc.l)}</span>
        <span class="tp-row-meta">${duration(sv, rc.l)}${desc ? html`. ${desc}` : ''}</span>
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
  return html`<section class="f-sec tp-team" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="tp-head">${title(s, rc, ids, solo ? t(rc.l, 'team.solo_title') : tb(rc.l, rc.tenant.business_type, 'team.title'))}${intro ? html`<p data-mc-field="intro">${intro}</p>` : ''}</header>
  <ul class="tp-people${faces ? ' has-faces' : ''}">${who.map((p) => {
    const photo = rc.pics.img(p.photo_file, { alt: '', sizes: '120px' });
    const role = tx(p as never, 'title', rc.l), bio = tx(p as never, 'bio', rc.l);
    return html`<li>${faces ? html`<div class="tp-face">${photo}</div>` : ''}<h3>${p.name}</h3><div class="tp-who">${role ? html`<p class="tp-role">${role}</p>` : ''}${bio ? html`<p>${bio}</p>` : ''}</div></li>`;
  })}</ul>
</div></section>`;
};

const about: Renderer = (s, rc, ids) => {
  const body = tx(s.data, 'body', rc.l), heading = tx(s.data, 'title', rc.l);
  const photo = rc.pics.img(s.data.photo, { alt: rc.pics.alt(s.data.photo, rc.l), sizes: '(min-width: 900px) 320px, 60vw' });
  if (!body && !heading && !photo) return '';
  return html`<section class="f-sec tp-about"${ids.anchor ? html` id="${ids.anchor}"` : ''}><div class="wrap tp-about-grid">
  <div class="tp-about-text">${heading ? html`<h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>` : ''}<div class="tp-prose" data-mc-field="body">${paragraphs(body)}</div></div>
  ${photo ? html`<div class="tp-print">${photo}</div>` : ''}
</div></section>`;
};

const gallery: Renderer = (s, rc, ids) => {
  const shots = list(s.data, 'photos').filter((p) => rc.pics.has(p.file));
  if (!shots.length) return '';
  return html`<section class="f-sec tp-gallery" id="${ids.anchor}" aria-labelledby="${ids.title}">
  <div class="wrap"><header class="tp-head">${title(s, rc, ids, t(rc.l, 'gallery.title'))}</header></div>
  <ul class="tp-strip">${shots.map((p) => html`<li>${rc.pics.img(p.file, { alt: tx(p, 'alt', rc.l), sizes: '(min-width: 900px) 25vw, 50vw' })}</li>`)}</ul>
</section>`;
};

const visit: Renderer = (s, rc, ids) => {
  const c = contact(rc);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec tp-visit" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="tp-head">${title(s, rc, ids, t(rc.l, c.hasAddress ? 'visit.title' : 'visit.contact_title'))}</header>
  <div class="tp-visit-grid">
    <div class="tp-where">${c.where.map((x, i) => html`<p class="${i === 0 ? 'tp-big' : ''}">${x}</p>`)}<ul>${c.links.map((x) => html`<li>${a(x)}</li>`)}</ul></div>
    <div><table><caption>${t(rc.l, 'visit.hours')}</caption><tbody>${hoursRows(rc).map((h) => html`<tr class="${h.closed ? 'is-closed' : ''}"><th scope="row">${h.day}</th><td>${h.value}</td></tr>`)}</tbody></table>
      ${note ? html`<p class="tp-note" data-mc-field="note">${note}</p>` : ''}</div>
  </div>
</div></section>`;
};

const cta: Renderer = (s, rc, ids) => {
  const heading = tx(s.data, 'title', rc.l);
  if (!heading) return '';
  const body = tx(s.data, 'text', rc.l);
  return html`<section class="tp-cta" aria-labelledby="${ids.title}"><div class="wrap">
  <h2 id="${ids.title}" data-mc-field="title">${heading}</h2>
  <div class="tp-cta-foot">${body ? html`<p data-mc-field="text">${body}</p>` : ''}
  <a class="f-btn" href="/marcar" data-book>${tx(s.data, 'button', rc.l) || tb(rc.l, rc.tenant.business_type, 'hero.book_cta')}</a></div>
</div></section>`;
};

export const tipo: FamilyModule = { nav, footer, sections: { ...common, hero, services, team, about, gallery, hours_location: visit, cta } };
