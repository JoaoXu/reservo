// Muse: a fashion campaign for nail and hair studios. The name sits centred in
// the bar; the headline runs the full width above a staggered pair (a colour
// block with the words, a photograph that leaves the page on the right).
// Without a photograph the pair is a colour-block poster and the next free
// times. The gallery and the about photographs repeat the uneven pair.
// Styles: public/css/families/muse.css.
import { html, paragraphs, type SafeHtml } from '../../lib/html.ts';
import { t, tb } from '../../lib/i18n.ts';
import type { Renderer } from '../sections.ts';
import { a, anyPortrait, bookHref, common, contact, duration, freeTimes, heroActions, hoursRows, initials, list, nameOf, people, phoneNav, price, serviceGroups, title, tx } from './shared.ts';
import { categoryIndex } from './category-index.ts';
import type { FamilyModule, Shell } from './index.ts';

function nav(sh: Shell): SafeHtml {
  return html`<header class="ms-nav">
  <nav class="ms-links" aria-label="${sh.navLabel}">${sh.links.map((x) => html`<a href="${x.href}">${x.label}</a>`)}</nav>
  <a class="ms-mark" href="/">${sh.logo ? html`<img src="${sh.logo}" alt="${sh.name}">` : sh.name}</a>
  <div class="ms-side">${sh.lang ? html`<a class="ms-lang" href="${sh.lang.href}" hreflang="${sh.lang.code}" lang="${sh.lang.code}">${sh.lang.label}</a>` : ''}<a class="ms-book" href="/marcar">${sh.book}</a></div>
  ${phoneNav(sh)}
</header>`;
}

function footer(sh: Shell): SafeHtml {
  return html`<footer class="ms-foot"><div class="wrap">
  <p class="ms-foot-name">${sh.name}</p>
  <div class="ms-foot-grid">
    <div>${sh.where.map((x) => html`<p>${x}</p>`)}</div>
    <ul>${sh.contacts.map((x) => html`<li>${a(x)}</li>`)}</ul>
    <ul>${sh.legalLinks.map((x) => html`<li>${a(x)}</li>`)}</ul>
  </div>
  <p class="ms-foot-small">${sh.small}</p>
</div></footer>`;
}

const hero: Renderer = (s, rc) => {
  const { l, pics, tenant } = rc;
  const photo = s.variant === 'type' ? '' : pics.img(s.data.photo, { alt: pics.alt(s.data.photo, l) || tenant.name, sizes: '(min-width: 821px) 60vw, 100vw', eager: true });
  const free = freeTimes(s, rc);
  const intro = tx(s.data, 'intro', l);
  const headline = tx(s.data, 'headline', l) || tenant.name;
  const heading = html`<h1 class="ms-hero-title${headline.length > 44 ? ' is-long' : ''}" data-mc-field="headline">${headline}</h1>`;
  const words = html`${intro ? html`<p class="ms-hero-intro" data-mc-field="intro">${intro}</p>` : ''}<div class="ms-actions">${heroActions(rc)}</div>`;
  const next = free && free.items.length ? html`<aside class="ms-next" aria-labelledby="ms-next">
    <h2 id="ms-next">${t(l, 'hero.next')}</h2><p>${free.service}</p>
    <ul>${free.items.slice(0, 3).map((o) => html`<li><a href="${o.href}"><span>${o.day}</span><strong>${o.time}</strong></a></li>`)}</ul>
  </aside>` : '';
  if (photo) {
    return html`<section class="ms-hero has-photo">
  <div class="wrap">${heading}</div>
  <div class="ms-stage"><div class="ms-hero-media">${photo}</div><div class="ms-block">${words}${next}</div></div>
</section>`;
  }
  return html`<section class="ms-hero"><div class="wrap ms-poster${next ? '' : ' is-single'}">
  <div class="ms-block">${heading}<div class="ms-poster-foot">${words}</div></div>
  ${next}
</div></section>`;
};

const services: Renderer = (s, rc, ids) => {
  const groups = serviceGroups(s, rc);
  if (!groups.length) return '';
  const index = categoryIndex(s, rc, groups);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec ms-services" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="ms-head">${title(s, rc, ids, tb(rc.l, rc.tenant.business_type, 'services.title'))}${note ? html`<p data-mc-field="note">${note}</p>` : ''}</header>
  ${index.nav}
  ${groups.map((g, i) => html`<div class="ms-cat${g.name ? '' : ' no-name'}"${index.target(i)}>
    ${g.name ? html`<h3>${g.name}</h3>` : ''}
    <ul class="ms-cards">${g.items.map((sv) => {
      const desc = tx(sv as never, 'description', rc.l);
      const about = `${s.id}-${sv.id}`;
      return html`<li><a class="ms-card" href="${bookHref(sv.id)}" aria-label="${t(rc.l, 'services.book')}: ${nameOf(sv, rc.l)}" aria-describedby="${about}">
        <span class="ms-card-name">${nameOf(sv, rc.l)}</span>
        <span class="ms-card-about" id="${about}">${desc ? html`<span class="ms-card-desc">${desc}</span> ` : ''}<span class="ms-card-foot"><span>${duration(sv, rc.l)}</span> <strong>${price(sv, rc.l)}</strong></span></span>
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
  return html`<section class="f-sec ms-team${solo ? ' is-solo' : ''}" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="ms-head">${title(s, rc, ids, solo ? t(rc.l, 'team.solo_title') : tb(rc.l, rc.tenant.business_type, 'team.title'))}${intro ? html`<p data-mc-field="intro">${intro}</p>` : ''}</header>
  <ul class="${faces ? 'ms-people' : 'ms-names'}">${who.map((p) => {
    const photo = rc.pics.img(p.photo_file, { alt: '', sizes: '(min-width: 821px) 30vw, 50vw' });
    const role = tx(p as never, 'title', rc.l), bio = tx(p as never, 'bio', rc.l);
    return html`<li>${faces ? html`<div class="ms-face" aria-hidden="true">${photo || initials(p.name)}</div>` : ''}
      <h3>${p.name}</h3>${role || bio ? html`<div class="ms-who">${role ? html`<p class="ms-role">${role}</p>` : ''}${bio ? html`<p>${bio}</p>` : ''}</div>` : ''}</li>`;
  })}</ul>
</div></section>`;
};

const about: Renderer = (s, rc, ids) => {
  const body = tx(s.data, 'body', rc.l), heading = tx(s.data, 'title', rc.l);
  const shots = [s.data.photo, s.data.photo2].filter((file) => rc.pics.has(file));
  if (!body && !heading && !shots.length) return '';
  return html`<section class="f-sec ms-about${shots.length ? '' : ' no-photo'}"${ids.anchor ? html` id="${ids.anchor}"` : ''}><div class="wrap ms-about-grid">
  ${shots.length ? html`<div class="ms-about-media${shots.length > 1 ? ' is-pair' : ''}">${shots.map((file) => rc.pics.img(file, { alt: rc.pics.alt(file, rc.l), sizes: '(min-width: 821px) 45vw, 90vw' }))}</div>` : ''}
  <div class="ms-about-text">${heading ? html`<h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>` : ''}<div class="ms-prose" data-mc-field="body">${paragraphs(body)}</div></div>
</div></section>`;
};

const gallery: Renderer = (s, rc, ids) => {
  const shots = list(s.data, 'photos').filter((p) => rc.pics.has(p.file));
  if (!shots.length) return '';
  // Pairs of one large and one small frame that swap sides; an odd last photograph takes the whole row.
  const cls = (i: number) => {
    if (i === shots.length - 1 && i % 2 === 0) return 'is-full';
    const flip = (i >> 1) % 2 === 1, first = i % 2 === 0;
    return first !== flip ? 'is-big' : flip ? 'is-small is-high' : 'is-small';
  };
  return html`<section class="f-sec ms-gallery" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  <header class="ms-head">${title(s, rc, ids, t(rc.l, 'gallery.title'))}</header>
  <ul class="ms-pairs">${shots.map((p, i) => html`<li class="${cls(i)}">${rc.pics.img(p.file, { alt: tx(p, 'alt', rc.l), sizes: '(min-width: 821px) 58vw, 100vw' })}</li>`)}</ul>
</div></section>`;
};

const visit: Renderer = (s, rc, ids) => {
  const c = contact(rc);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec ms-visit" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap ms-visit-grid">
  <div class="ms-where">${title(s, rc, ids, t(rc.l, c.hasAddress ? 'visit.title' : 'visit.contact_title'))}
    <div>${c.where.map((x, i) => html`<p class="${i === 0 ? 'ms-big' : ''}">${x}</p>`)}</div>
    <ul class="ms-contacts">${c.links.map((x) => html`<li>${a(x)}</li>`)}</ul></div>
  <div class="ms-hours"><table><caption>${t(rc.l, 'visit.hours')}</caption><tbody>${hoursRows(rc).map((h) => html`<tr class="${h.closed ? 'is-closed' : ''}"><th scope="row">${h.day}</th><td>${h.value}</td></tr>`)}</tbody></table>
    ${note ? html`<p class="ms-note" data-mc-field="note">${note}</p>` : ''}</div>
</div></section>`;
};

const cta: Renderer = (s, rc, ids) => {
  const heading = tx(s.data, 'title', rc.l);
  if (!heading) return '';
  const body = tx(s.data, 'text', rc.l);
  return html`<section class="ms-cta" aria-labelledby="${ids.title}"><div class="wrap">
  <h2 id="${ids.title}" data-mc-field="title">${heading}</h2>
  <div class="ms-cta-foot">${body ? html`<p data-mc-field="text">${body}</p>` : ''}
  <a class="f-btn" href="/marcar" data-book>${tx(s.data, 'button', rc.l) || tb(rc.l, rc.tenant.business_type, 'hero.book_cta')}</a></div>
</div></section>`;
};

export const muse: FamilyModule = { nav, footer, sections: { ...common, hero, services, team, about, gallery, hours_location: visit, cta } };
