// Noir: dark, cinematic, contemporary. A full-screen photograph with the
// headline anchored at its foot and today's free times as a strip along the
// bottom edge; services as rows on near-black, each row a link into booking;
// the gallery as a horizontal film strip; hours and address in a fine-bordered
// grid. Styles: public/css/families/noir.css.
import { html, paragraphs, type SafeHtml } from '../../lib/html.ts';
import { t, tb } from '../../lib/i18n.ts';
import type { Section } from '../../domain/sections.ts';
import type { RenderCtx, Renderer } from '../sections.ts';
import { a, anyPortrait, bookHref, common, contact, duration, freeTimes, heroActions, hoursRows, initials, list, nameOf, people, phoneNav, price, serviceGroups, title, tx, type Ids } from './shared.ts';
import { categoryIndex } from './category-index.ts';
import type { FamilyModule, Shell } from './index.ts';

function nav(sh: Shell): SafeHtml {
  return html`<header class="nr-nav">
  <a class="nr-mark" href="/">${sh.logo ? html`<img src="${sh.logo}" alt="${sh.name}">` : sh.name}</a>
  <nav class="nr-links" aria-label="${sh.navLabel}">${sh.links.map((x) => html`<a href="${x.href}">${x.label}</a>`)}${sh.lang ? html`<a href="${sh.lang.href}" hreflang="${sh.lang.code}">${sh.lang.label}</a>` : ''}</nav>
  <a class="nr-book" href="/marcar">${sh.book}</a>
  ${phoneNav(sh)}
</header>`;
}

function footer(sh: Shell): SafeHtml {
  return html`<footer class="nr-foot"><div class="wrap">
  <div class="nr-foot-grid">
    <div><p class="nr-foot-name">${sh.name}</p>${sh.where.map((x) => html`<p>${x}</p>`)}</div>
    <ul>${sh.contacts.map((x) => html`<li>${a(x)}</li>`)}</ul>
    <ul>${sh.legalLinks.map((x) => html`<li>${a(x)}</li>`)}</ul>
  </div>
  <p class="nr-foot-mark" aria-hidden="true">${sh.name}</p>
  <p class="nr-foot-small">${sh.small}</p>
</div></footer>`;
}

const hero: Renderer = (s, rc) => {
  const { l, pics, tenant } = rc;
  const photo = s.variant === 'type' ? '' : pics.img(s.data.photo, { alt: pics.alt(s.data.photo, l) || tenant.name, sizes: '(max-width: 820px) 170vw, 100vw', eager: true });
  const free = freeTimes(s, rc);
  const intro = tx(s.data, 'intro', l);
  return html`<section class="nr-hero${photo ? ' has-photo' : ''}">
  ${photo ? html`<div class="nr-hero-media">${photo}</div>` : ''}
  <div class="wrap nr-hero-inner">
    <h1 class="nr-hero-title" data-mc-field="headline">${tx(s.data, 'headline', l) || tenant.name}</h1>
    <div class="nr-hero-side">
      ${intro ? html`<p class="nr-hero-intro" data-mc-field="intro">${intro}</p>` : ''}
      <div class="nr-actions">${heroActions(rc)}</div>
    </div>
  </div>
  ${free ? html`<aside class="nr-strip" aria-labelledby="nr-next"><div class="wrap">
    <h2 id="nr-next">${t(l, 'hero.next')}<span>${free.service}</span></h2>
    ${free.items.length ? html`<ul data-scroll>${free.items.map((o) => html`<li><a href="${o.href}"><span>${o.day}</span><strong>${o.time}</strong></a></li>`)}</ul>` : html`<p>${t(l, 'hero.next_none')}</p>`}
  </div></aside>` : ''}
</section>`;
};

const services: Renderer = (s, rc, ids) => {
  const groups = serviceGroups(s, rc);
  if (!groups.length) return '';
  const index = categoryIndex(s, rc, groups);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec nr-services" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap nr-split">
  <header class="nr-side">${title(s, rc, ids, tb(rc.l, rc.tenant.business_type, 'services.title'))}${note ? html`<p data-mc-field="note">${note}</p>` : ''}</header>
  <div class="nr-menu">${index.nav}${groups.map((g, i) => html`
    ${groups.length > 1 || g.name ? html`<h3 class="nr-cat"${index.target(i)}>${g.name}</h3>` : ''}
    <ul>${g.items.map((sv) => {
      const desc = tx(sv as never, 'description', rc.l);
      return html`<li><a class="nr-row" href="${bookHref(sv.id)}" aria-label="${t(rc.l, 'services.book')}: ${nameOf(sv, rc.l)}">
        <span class="nr-row-name">${nameOf(sv, rc.l)}${desc ? html`<small>${desc}</small>` : ''}</span>
        <span class="nr-row-dur">${duration(sv, rc.l)}</span>
        <span class="nr-row-price">${price(sv, rc.l)}</span>
      </a></li>`;
    })}</ul>`)}
  </div>
</div></section>`;
};

const team: Renderer = (s, rc, ids) => {
  const who = people(s, rc);
  if (!who.length) return '';
  const solo = who.length === 1;
  const faces = anyPortrait(who, rc);
  const intro = tx(s.data, 'intro', rc.l);
  return html`<section class="f-sec nr-team${solo ? ' is-solo' : ''}" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  ${title(s, rc, ids, solo ? t(rc.l, 'team.solo_title') : tb(rc.l, rc.tenant.business_type, 'team.title'))}
  ${intro ? html`<p class="f-lede" data-mc-field="intro">${intro}</p>` : ''}
  <ul class="nr-people${faces ? '' : ' is-text'}">${who.map((p) => {
    const photo = rc.pics.img(p.photo_file, { alt: '', sizes: '(min-width: 900px) 300px, 60vw' });
    const role = tx(p as never, 'title', rc.l), bio = tx(p as never, 'bio', rc.l);
    return html`<li>${photo ? html`<div class="nr-portrait">${photo}</div>` : faces ? html`<div class="nr-portrait nr-mono" aria-hidden="true">${initials(p.name)}</div>` : ''}
      <h3>${p.name}</h3>${role ? html`<p class="nr-role">${role}</p>` : ''}${bio ? html`<p class="nr-bio">${bio}</p>` : ''}</li>`;
  })}</ul>
</div></section>`;
};

const about: Renderer = (s, rc, ids) => {
  const body = tx(s.data, 'body', rc.l), heading = tx(s.data, 'title', rc.l);
  const photo = rc.pics.img(s.data.photo, { alt: rc.pics.alt(s.data.photo, rc.l), sizes: '(min-width: 900px) 40vw, 100vw' });
  if (!body && !heading && !photo) return '';
  return html`<section class="f-sec nr-about${photo ? '' : ' no-photo'}"${ids.anchor ? html` id="${ids.anchor}"` : ''}><div class="wrap nr-about-grid">
  <div class="nr-statement">${heading ? html`<h2 class="f-h2" id="${ids.title}" data-mc-field="title">${heading}</h2>` : ''}<div data-mc-field="body">${paragraphs(body)}</div></div>
  ${photo ? html`<div class="nr-about-media">${photo}</div>` : ''}
</div></section>`;
};

const gallery: Renderer = (s, rc, ids) => {
  const shots = list(s.data, 'photos').filter((p) => rc.pics.has(p.file));
  if (!shots.length) return '';
  return html`<section class="f-sec nr-gallery" id="${ids.anchor}" aria-labelledby="${ids.title}">
  <div class="wrap">${title(s, rc, ids, t(rc.l, 'gallery.title'))}</div>
  <div class="nr-film" tabindex="0" role="group" aria-labelledby="${ids.title}">${shots.map((p) => html`<figure>${rc.pics.img(p.file, { alt: tx(p, 'alt', rc.l), sizes: '(min-width: 900px) 46vw, 82vw' })}</figure>`)}</div>
</section>`;
};

const visit: Renderer = (s, rc, ids) => {
  const c = contact(rc);
  const note = tx(s.data, 'note', rc.l);
  return html`<section class="f-sec nr-visit" id="${ids.anchor}" aria-labelledby="${ids.title}"><div class="wrap">
  ${title(s, rc, ids, t(rc.l, c.hasAddress ? 'visit.title' : 'visit.contact_title'))}
  <div class="nr-cells">
    <div class="nr-cell">${c.where.map((x, i) => html`<p class="${i === 0 ? 'nr-big' : ''}">${x}</p>`)}</div>
    <div class="nr-cell"><ul>${c.links.map((x) => html`<li>${a(x)}</li>`)}</ul></div>
    <div class="nr-cell"><table><caption>${t(rc.l, 'visit.hours')}</caption><tbody>${hoursRows(rc).map((h) => html`<tr class="${h.closed ? 'is-closed' : ''}"><th scope="row">${h.day}</th><td>${h.value}</td></tr>`)}</tbody></table>
      ${note ? html`<p class="nr-note" data-mc-field="note">${note}</p>` : ''}</div>
  </div>
</div></section>`;
};

const cta: Renderer = (s: Section, rc: RenderCtx, ids: Ids) => {
  const heading = tx(s.data, 'title', rc.l);
  if (!heading) return '';
  const body = tx(s.data, 'text', rc.l);
  return html`<section class="nr-cta" aria-labelledby="${ids.title}"><div class="wrap">
  <h2 id="${ids.title}" data-mc-field="title">${heading}</h2>
  ${body ? html`<p data-mc-field="text">${body}</p>` : ''}
  <a class="f-btn" href="/marcar" data-book>${tx(s.data, 'button', rc.l) || tb(rc.l, rc.tenant.business_type, 'hero.book_cta')}</a>
</div></section>`;
};

export const noir: FamilyModule = { nav, footer, sections: { ...common, hero, services, team, about, gallery, hours_location: visit, cta } };
