// Éditorial: a fashion magazine. A masthead with the name centred between
// thin rules; an opening spread with a very large serif headline over a tall
// photograph and a narrow column of text; services set like a contents page in
// two columns; the gallery as a spread (one large picture, two small, captions);
// the visit details set like a colophon. Styles: public/css/families/editorial.css.
import { html, paragraphs, type SafeHtml } from '../../lib/html.ts';
import { t, tb } from '../../lib/i18n.ts';
import type { Renderer } from '../sections.ts';
import { a, heroHeading, navMark, bookHref, common, contact, duration, freeTimes, heroActions, hoursRows, initials, list, nameOf, people, price, serviceGroups, title, tx, anyPortrait, phoneNav } from './shared.ts';
import { categoryIndex } from './category-index.ts';
import type { FamilyModule, Shell } from './index.ts';

function nav(sh: Shell): SafeHtml {
  const half = Math.ceil(sh.links.length / 2);
  return html`<header class="et-nav">
  <nav class="et-links et-links--a" aria-label="${sh.navLabel}">${sh.links.slice(0, half).map((x) => html`<a href="${x.href}">${x.label}</a>`)}</nav>
  <a class="et-mark" href="/">${navMark(sh)}</a>
  <nav class="et-links et-links--b" aria-label="${sh.navLabel} 2">${sh.links.slice(half).map((x) => html`<a href="${x.href}">${x.label}</a>`)}${sh.lang ? html`<a href="${sh.lang.href}" hreflang="${sh.lang.code}">${sh.lang.label}</a>` : ''}<a class="et-book" href="/marcar">${sh.book}</a></nav>
  ${phoneNav(sh)}
</header>`;
}

function footer(sh: Shell): SafeHtml {
  return html`<footer class="et-foot"><div class="wrap">
  <p class="et-foot-mark">${sh.name}</p>
  <div class="et-foot-cols">
    <div>${sh.where.map((x) => html`<p>${x}</p>`)}</div>
    <ul>${sh.contacts.map((x) => html`<li>${a(x)}</li>`)}</ul>
    <ul>${sh.legalLinks.map((x) => html`<li>${a(x)}</li>`)}</ul>
  </div>
  <p class="et-foot-small">${sh.small}</p>
</div></footer>`;
}

const hero: Renderer = (s, rc) => {
  const { l, pics, tenant } = rc;
  const photo = s.variant === 'type' ? '' : pics.img(s.data.photo, { alt: pics.alt(s.data.photo, l) || tenant.name, sizes: '(min-width: 900px) 58vw, 100vw', eager: true });
  const free = freeTimes(s, rc);
  const intro = tx(s.data, 'intro', l);
  return html`<section class="et-hero${photo ? ' has-photo' : ''}"><div class="wrap">
  ${heroHeading(s, l, html`<h1 class="et-hero-title" data-mc-field="headline">${tx(s.data, 'headline', l) || tenant.name}</h1>`)}
  <div class="et-hero-grid">
    <div class="et-hero-text">
      ${intro ? html`<p class="et-hero-intro" data-mc-field="intro">${intro}</p>` : ''}
      <div class="et-actions">${heroActions(rc)}</div>
      ${free && free.items.length ? html`<aside class="et-agenda" aria-labelledby="et-next">
        <h2 id="et-next">${t(l, 'hero.next')}</h2>
        <p>${free.service}</p>
        <ul>${free.items.slice(0, 4).map((o) => html`<li><a href="${o.href}"><span>${o.day}</span><strong>${o.time}</strong></a></li>`)}</ul>
      </aside>` : ''}
    </div>
    ${photo ? html`<div class="et-hero-media">${photo}</div>` : ''}
  </div>
</div></section>`;
};

const services: Renderer = (s, rc, ids) => {
  const groups = serviceGroups(s, rc);
  if (!groups.length) return '';
  const index = categoryIndex(s, rc, groups);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec et-services" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="et-head">${title(s, rc, ids, tb(rc.l, rc.tenant.business_type, 'services.title'))}${note ? html`<p data-mc-field="note">${note}</p>` : ''}</header>
  ${index.nav}
  <div class="et-index">${groups.map((g, i) => html`<section class="et-cat"${index.target(i)}>
    ${g.name ? html`<h3>${g.name}</h3>` : ''}
    <ul>${g.items.map((sv) => {
      const desc = tx(sv as never, 'description', rc.l);
      return html`<li><a href="${bookHref(sv.id)}" aria-label="${t(rc.l, 'services.book')}: ${nameOf(sv, rc.l)}">
        <span class="et-item"><span class="et-item-name">${nameOf(sv, rc.l)}</span><span class="et-item-price">${price(sv, rc.l)}</span></span>
        <span class="et-item-meta">${duration(sv, rc.l)}${desc ? html`. ${desc}` : ''}</span></a></li>`;
    })}</ul></section>`)}
  </div>
</div></section>`;
};

const team: Renderer = (s, rc, ids) => {
  const who = people(s, rc);
  if (!who.length) return '';
  const solo = who.length === 1;
  const faces = anyPortrait(who, rc);
  const intro = tx(s.data, 'intro', rc.l);
  return html`<section class="f-sec et-team${solo ? ' is-solo' : ''}" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="et-head">${title(s, rc, ids, solo ? t(rc.l, 'team.solo_title') : tb(rc.l, rc.tenant.business_type, 'team.title'))}${intro ? html`<p data-mc-field="intro">${intro}</p>` : ''}</header>
  <ul class="et-people${faces ? '' : ' is-text'}">${who.map((p) => {
    const photo = rc.pics.img(p.photo_file, { alt: '', sizes: '(min-width: 900px) 280px, 46vw' });
    const role = tx(p as never, 'title', rc.l), bio = tx(p as never, 'bio', rc.l);
    return html`<li>${photo ? html`<div class="et-portrait">${photo}</div>` : faces ? html`<div class="et-portrait et-initial" aria-hidden="true">${initials(p.name).slice(0, 1)}</div>` : ''}
      <h3>${p.name}</h3><div class="et-who">${role ? html`<p class="et-role">${role}</p>` : ''}${bio ? html`<p class="et-bio">${bio}</p>` : ''}</div></li>`;
  })}</ul>
</div></section>`;
};

const about: Renderer = (s, rc, ids) => {
  const body = tx(s.data, 'body', rc.l), heading = tx(s.data, 'title', rc.l);
  const shots = [s.data.photo, s.data.photo2].filter((f) => rc.pics.has(f));
  if (!body && !heading && !shots.length) return '';
  return html`<section class="f-sec et-about${shots.length ? '' : ' no-photo'}"${ids.anchor ? html` id="${ids.anchor}"` : ''}><div class="wrap et-about-grid">
  <div class="et-about-text">${heading ? html`<h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>` : ''}<div class="et-prose" data-mc-field="body">${paragraphs(body)}</div></div>
  ${shots.length ? html`<div class="et-about-media">${shots.map((f) => rc.pics.img(f, { alt: rc.pics.alt(f, rc.l), sizes: '(min-width: 900px) 34vw, 100vw' }))}</div>` : ''}
</div></section>`;
};

const gallery: Renderer = (s, rc, ids) => {
  const shots = list(s.data, 'photos').filter((p) => rc.pics.has(p.file));
  if (!shots.length) return '';
  return html`<section class="f-sec et-gallery" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="et-head">${title(s, rc, ids, t(rc.l, 'gallery.title'))}</header>
  <div class="et-spread${shots.length % 2 ? ' is-odd' : ''}">${shots.map((p) => {
    const caption = tx(p, 'alt', rc.l);
    return html`<figure>${rc.pics.img(p.file, { alt: caption, sizes: '(min-width: 900px) 50vw, 100vw' })}${s.data.captions !== false && caption ? html`<figcaption>${caption}</figcaption>` : ''}</figure>`;
  })}</div>
</div></section>`;
};

const visit: Renderer = (s, rc, ids) => {
  const c = contact(rc);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec et-visit" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="et-head">${title(s, rc, ids, t(rc.l, c.hasAddress ? 'visit.title' : 'visit.contact_title'))}</header>
  <div class="et-colophon">
    <div>${c.where.map((x) => html`<p>${x}</p>`)}</div>
    <ul>${c.links.map((x) => html`<li>${a(x)}</li>`)}</ul>
    <div><table><caption>${t(rc.l, 'visit.hours')}</caption><tbody>${hoursRows(rc).map((h) => html`<tr class="${h.closed ? 'is-closed' : ''}"><th scope="row">${h.day}</th><td>${h.value}</td></tr>`)}</tbody></table>
      ${note ? html`<p class="et-note" data-mc-field="note">${note}</p>` : ''}</div>
  </div>
</div></section>`;
};

const cta: Renderer = (s, rc, ids) => {
  const heading = tx(s.data, 'title', rc.l);
  if (!heading) return '';
  const body = tx(s.data, 'text', rc.l);
  return html`<section class="et-cta" aria-labelledby="${ids.title}"><div class="wrap">
  <h2 id="${ids.title}" data-mc-field="title">${heading}</h2>
  ${body ? html`<p data-mc-field="text">${body}</p>` : ''}
  <a class="f-btn" href="/marcar" data-book>${tx(s.data, 'button', rc.l) || tb(rc.l, rc.tenant.business_type, 'hero.book_cta')}</a>
</div></section>`;
};

export const editorial: FamilyModule = { nav, footer, sections: { ...common, hero, services, team, about, gallery, hours_location: visit, cta } };
