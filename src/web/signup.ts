// The sign-up and the other platform pages (the platform's own domain, not a
// business's): /criar, /entrar (sign-in links by email), /verificar/:token
// (confirm the email), /termos and /dpa.
//
// The sign-up asks for the email first, then the business in five fields, then
// shows three proposals of the person's own site. A checklist follows
// (services, team and hours, photos, where they work) and then publishing.
// Every page is a plain form that works without JavaScript. Progress lives in
// a server-side draft found through an HttpOnly cookie; the emailed link
// /criar/continuar/<token> brings it back in any other browser, which is what
// someone who started inside Instagram's in-app browser needs.
import { html, raw, type SafeHtml } from '../lib/html.ts';
import { renderMarkdown } from '../lib/markdown.ts';
import { TERMS_DATE, platformHomeUrl } from '../domain/legal.ts';
import { readFileSync } from 'node:fs';
import { FieldErrors, email as emailField, phone as phoneField, str } from '../lib/validate.ts';
import { config } from '../config.ts';
import { HttpError, checkSameOrigin, cookie, htmlReply, isSecureRequest, jsonReply, readBody, redirect, type Ctx, type Reply } from '../http/core.ts';
import { enforceRateLimit, rateLimit } from '../http/guards.ts';
import { readMultipart } from '../http/multipart.ts';
import { IMAGE_ACCEPT, ImageError, looksHeic } from '../lib/images.ts';
import { MediaError, addMedia, deleteDraftMedia, draftMedia, mediaThumbUrl } from '../domain/media.ts';
import { DIRECTIONS, DIRECTION_INFO, LEGACY_THEME, NUDGES, PALETTES, directionOf, proposals, type Direction, type Nudge } from '../domain/design.ts';
import { PRESETS, TRADES, uniqueNames, type Trade } from '../domain/presets.ts';
import { parsePriceList } from '../domain/price-list.ts';
import {
  CHECKLIST, DPA_DATE, DPA_VERSION, PLACES, SignupError, TERMS_VERSION, checkSlug, createDraft, draftSpec, emailResumeLink, emailSignInLinks, findDraft,
  presetLook, presetServices, presetTeam, publishDraft, saveDraftStep, setDraftEmail, suggestSlug, useToken,
  type ChecklistItem, type Draft, type DraftBusiness, type DraftLook, type DraftService, type DraftTeam, type Place,
} from '../domain/signup.ts';
import { sql } from '../db.ts';
import { invalidateTenantCache, tenantBaseUrl, type Tenant } from '../domain/tenants.ts';
import type { Service, Staff } from '../domain/bookings.ts';
import { sitePage } from './layout.ts';
import { photos, renderPage } from './sections.ts';
import { tr } from './admin/layout.ts';
import { ASSET_VERSION } from './layout.ts';
import { mark } from './brand.ts';

const COOKIE = 'signup';
/** The four stages shown at the top. The checklist's pages belong to the fourth. */
const STAGES = [['Email', 'Email'], ['O negócio', 'Your business'], ['Estilo', 'Style'], ['Falta pouco', 'Almost there']] as const;
type Page = 1 | 2 | 3 | 4 | ChecklistItem | 'publicar';
const NAMED = [...CHECKLIST, 'publicar'] as const;
const WEEKDAYS: [number, string, string][] = [[1, 'Segunda', 'Monday'], [2, 'Terça', 'Tuesday'], [3, 'Quarta', 'Wednesday'], [4, 'Quinta', 'Thursday'], [5, 'Sexta', 'Friday'], [6, 'Sábado', 'Saturday'], [0, 'Domingo', 'Sunday']];
const MAX_PEOPLE = 8, MAX_SERVICES = 25, MAX_PHOTOS = 8;

/** A page on the platform domain. `wizard` pages use the platform design system on top of the dashboard's forms. */
export function platformPage(ctx: Ctx, o: { title: string; body: SafeHtml; status?: number; scripts?: string[]; headers?: Record<string, string>; nav?: SafeHtml; noindex?: boolean; home?: string; wizard?: boolean }): Reply {
  const l = ctx.locale;
  const other = l === 'pt' ? 'en' : 'pt';
  const page = html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}"${o.wizard ? raw(' class="mc"') : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${o.noindex ? html`<meta name="robots" content="noindex, nofollow">
` : ''}<title>${o.title} | ${config.platformName}</title>
<link rel="stylesheet" href="/static/css/admin.css?v=${ASSET_VERSION}">
${o.wizard ? html`<link rel="preload" href="/static/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/platform.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/signup.css?v=${ASSET_VERSION}">` : ''}
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
</head>
<body class="admin platform${o.wizard ? ' wizard' : ''}">
<header class="platform-bar"><a class="platform-name" href="${o.home ?? '/'}">${o.wizard ? html`${mark()} ` : ''}${config.platformName}</a>
  <nav>${o.nav ?? html`<a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a>`} <a href="?lang=${other}" hreflang="${other}">${other === 'en' ? 'English' : 'Português'}</a></nav></header>
<main class="platform-main" id="main">${o.body}</main>
${(o.scripts ?? []).map((src) => html`<script src="${src}?v=${ASSET_VERSION}" defer></script>`)}
</body>
</html>`;
  return htmlReply(page, o.status ?? 200, { 'cache-control': 'private, no-store', ...(o.headers ?? {}) });
}

function stage(page: Page): 1 | 2 | 3 | 4 {
  return typeof page === 'number' ? page : 4;
}

function progress(ctx: Ctx, page: Page, reached: number): SafeHtml {
  const l = ctx.locale;
  const now = stage(page);
  return html`<ol class="wizard-steps" aria-label="${tr(l, 'Passos', 'Steps')}">${STAGES.map(([pt, en], i) => {
    const n = i + 1;
    const label = html`<span class="n">${n}</span><span class="t">${tr(l, pt, en)}</span>`;
    return html`<li ${n === now ? html`aria-current="step"` : ''} class="${n < now || n <= reached ? 'done' : ''}">${n <= reached && n !== now ? html`<a href="/criar/${n}">${label}</a>` : label}</li>`;
  })}</ol>`;
}

function errorsBox(ctx: Ctx, errors: Record<string, string>): SafeHtml | '' {
  if (!Object.keys(errors).length) return '';
  return html`<p class="flash flash-error" role="alert">${errors._ ?? tr(ctx.locale, 'Verifique os campos assinalados.', 'Check the fields marked below.')}</p>`;
}

function fieldErr(ctx: Ctx, errors: Record<string, string>, k: string): SafeHtml | '' {
  const l = ctx.locale;
  const e = errors[k];
  if (!e) return '';
  return html`<span class="field-error" role="alert">${e === 'required' ? tr(l, 'Preencha este campo.', 'Fill in this field.') : e === 'invalid' ? tr(l, 'Verifique este valor.', 'Check this value.') : e}</span>`;
}

const PAGE_TITLES: Record<Exclude<Page, number>, [string, string]> = {
  servicos: ['Serviços e preços', 'Services and prices'],
  equipa: ['Equipa e horário', 'Team and hours'],
  fotos: ['Fotos e logótipo', 'Photos and logo'],
  local: ['Onde atende', 'Where you work'],
  publicar: ['Endereço e publicar', 'Address and publish'],
};
const STAGE_TITLES: Record<1 | 2 | 3 | 4, [string, string]> = {
  1: ['Comece pelo seu email', 'Start with your email'],
  2: ['O seu negócio', 'Your business'],
  3: ['Escolha um começo', 'Pick a starting point'],
  4: ['Falta pouco', 'Almost there'],
};
const titleOf = (page: Page): [string, string] => (typeof page === 'number' ? STAGE_TITLES[page] : PAGE_TITLES[page]);

/** One page of the sign-up: progress, title, its form and the buttons. */
function stepPage(ctx: Ctx, d: Draft | null, page: Page, inner: SafeHtml, opts: { errors?: Record<string, string>; multipart?: boolean; submit?: string; scripts?: string[]; intro?: SafeHtml | string; notice?: SafeHtml | ''; back?: string; status?: number } = {}): Reply {
  const l = ctx.locale;
  const errors = opts.errors ?? {};
  const [pt, en] = titleOf(page);
  const back = opts.back ?? (typeof page === 'number' ? (page > 1 ? `/criar/${page - 1}` : '') : '/criar/4');
  const body = html`${d?.assisted_by ? html`<p class="flash flash-reminder">${tr(l, `Criação assistida por ${d.assisted_by}. O responsável não escolhe palavra-passe agora: recebe um email para a escolher.`, `Assisted sign-up by ${d.assisted_by}. The owner doesn’t choose a password now: they get an email to choose one.`)} <a href="/ops">/ops</a></p>` : ''}
  ${progress(ctx, page, d?.step ?? 1)}
  <h1 class="mc-h1">${tr(l, pt, en)}</h1>
  ${opts.intro ? html`<p class="wizard-intro">${opts.intro}</p>` : ''}
  ${opts.notice ?? ''}
  ${errorsBox(ctx, errors)}
  <form method="post" action="/criar/${page}" class="form wizard-form" ${opts.multipart ? raw('enctype="multipart/form-data"') : ''}>
    ${inner}
    <p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
    <div class="sticky-actions">
      <button class="mc-btn mc-btn-lg" type="submit">${opts.submit ?? tr(l, 'Continuar', 'Continue')}</button>
      ${back ? html`<a class="mc-btn mc-btn-quiet" href="${back}">${tr(l, 'Voltar', 'Back')}</a>` : ''}
    </div>
  </form>`;
  return platformPage(ctx, { title: tr(l, pt, en), body, status: opts.status ?? (Object.keys(errors).length ? 422 : 200), scripts: opts.scripts, wizard: true, noindex: true });
}

// --- Entry points --------------------------------------------------------------------
/** Where a draft carries on: the furthest stage it reached. */
const resumePath = (d: Draft | null) => `/criar/${Math.min(Math.max(d?.step ?? 1, 1), 4)}`;

export async function signupStart(ctx: Ctx): Promise<Reply> {
  return redirect(resumePath(await findDraft(ctx.cookies[COOKIE])), 302);
}

/** GET /criar/continuar/:token: the emailed link. Puts the draft in this browser and carries on. */
export async function signupResume(ctx: Ctx): Promise<Reply> {
  const l = ctx.locale;
  await enforceRateLimit(`resume-ip:${ctx.ip}`, 30, 3600);
  const d = await findDraft(ctx.params.token);
  if (!d) {
    return platformPage(ctx, { status: 404, wizard: true, noindex: true, title: tr(l, 'Link expirado', 'Link expired'), body: html`<h1 class="mc-h1">${tr(l, 'Este link já não funciona', 'This link no longer works')}</h1>
      <p>${tr(l, 'Os rascunhos ficam guardados 7 dias. Se já publicou o site, entre no painel.', 'Drafts are kept for 7 days. If you already published your site, sign in to the dashboard.')}</p>
      <p class="mc-row"><a class="mc-btn" href="/criar/1">${tr(l, 'Começar de novo', 'Start again')}</a> <a class="mc-btn mc-btn-secondary" href="/entrar">${tr(l, 'Entrar no painel', 'Sign in')}</a></p>` });
  }
  return redirect(resumePath(d), 303, { 'set-cookie': cookie(COOKIE, ctx.params.token, { maxAge: 7 * 86400, secure: isSecureRequest(ctx.req) }) });
}

/** From /ops: a founder starts the sign-up with an owner. It replaces any draft this browser had. */
export async function startAssisted(ctx: Ctx, founderEmail: string): Promise<Reply> {
  const created = await createDraft(ctx.ip, founderEmail);
  return redirect('/criar/1', 303, { 'set-cookie': cookie(COOKIE, created.token, { maxAge: 7 * 86400, secure: isSecureRequest(ctx.req) }) });
}

function pageOf(v: string): Page | null {
  if (/^[1-4]$/.test(v)) return Number(v) as 1 | 2 | 3 | 4;
  return (NAMED as readonly string[]).includes(v) ? (v as Page) : null;
}

export async function signupStep(ctx: Ctx, errors: Record<string, string> = {}, values?: Record<string, unknown>): Promise<Reply> {
  const page = pageOf(ctx.params.step);
  if (!page) throw new HttpError(404, 'Not found');
  const d = await findDraft(ctx.cookies[COOKIE]);
  if (stage(page) > 1 && (!d || stage(page) > d.step)) return redirect(resumePath(d), 302);
  switch (page) {
    case 1: return stepEmail(ctx, d, errors, values);
    case 2: return stepBusiness(ctx, d!, errors, values);
    case 3: return stepProposals(ctx, d!);
    case 4: return stepChecklist(ctx, d!);
    case 'servicos': return stepServices(ctx, d!, errors);
    case 'equipa': return stepTeam(ctx, d!, errors);
    case 'fotos': return stepPhotos(ctx, d!, errors);
    case 'local': return stepPlace(ctx, d!, errors, values);
    case 'publicar': return stepPublish(ctx, d!, errors, values);
  }
}

export async function signupSave(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  await enforceRateLimit(`signup:${ctx.ip}`, 120, 600);
  const page = pageOf(ctx.params.step);
  if (!page) throw new HttpError(404, 'Not found');
  let d = await findDraft(ctx.cookies[COOKIE]);
  if (stage(page) > 1 && (!d || stage(page) > d.step)) return redirect('/criar', 303);
  if (page === 'equipa' || page === 'fotos') return saveWithPhotos(ctx, d!, page);
  const body = await readBody(ctx);
  if (String(body.website ?? '')) return redirect('/criar', 303); // the honeypot: bots fill every field

  if (page === 1) {
    const errs = new FieldErrors();
    const email = (emailField(body, 'email', errs, true) ?? '').toLowerCase();
    if (!errs.ok) return stepEmail(ctx, d, errs.errors, body);
    const headers: Record<string, string> = {};
    let token = ctx.cookies[COOKIE];
    let changed = true;
    if (!d) {
      await enforceRateLimit(`signup-new:${ctx.ip}`, 20, 3600);
      const created = await createDraft(ctx.ip, null, email);
      d = created.draft;
      token = created.token;
      headers['set-cookie'] = cookie(COOKIE, token, { maxAge: 7 * 86400, secure: isSecureRequest(ctx.req) });
    } else {
      changed = d.email !== email;
      if (changed) await setDraftEmail(d, email);
    }
    // The link to carry on elsewhere. Not for assisted sign-ups (the founder is
    // there with the owner), and at most three a day to one address.
    if (changed && !d.assisted_by && token && (await rateLimit(`resume:${email}`, 3, 86400))) await emailResumeLink(email, token);
    await saveDraftStep(d, {}, 2);
    return redirect('/criar/2', 303, headers);
  }
  if (page === 2) {
    const errs = new FieldErrors();
    const b = readBusiness(body, d!, errs);
    if (!errs.ok) return stepBusiness(ctx, d!, errs.errors, body);
    // A new or changed trade starts from that trade's services, hours and look.
    const fresh = d!.data.business?.trade !== b.trade;
    await saveDraftStep(d!, {
      business: b,
      ...(fresh ? { services: presetServices(b.trade), team: presetTeam(b.trade, b.owner_name), look: { ...presetLook(b.trade), ...keepPhotos(d!.data.look) }, checked: [] } : {}),
      ...(d!.data.slug ? {} : { slug: suggestSlug(b.name) }),
    }, 3);
    return redirect('/criar/3', 303);
  }
  if (page === 3) {
    const theme = directionOf(body.theme);
    const palette = DIRECTION_INFO[theme].palettes.includes(String(body.palette)) ? String(body.palette) : DIRECTION_INFO[theme].palettes[0];
    const before = d!.data.look ?? presetLook(d!.data.business!.trade);
    await saveDraftStep(d!, { look: { ...before, theme, palette } }, 4);
    return redirect('/criar/4', 303);
  }
  if (page === 'servicos') {
    if (body.action === 'paste') return pastePriceList(ctx, d!, String(body.list ?? ''));
    const errs = new FieldErrors();
    const services = readServices(body, d!, errs);
    if (!errs.ok) return stepServices(ctx, d!, errs.errors, { rows: services });
    await saveDraftStep(d!, { services, checked: tick(d!, 'servicos') }, 4);
    return redirect('/criar/4?ok=servicos', 303);
  }
  if (page === 'local') {
    const errs = new FieldErrors();
    const place = readPlace(body, d!, errs);
    if (!errs.ok) return stepPlace(ctx, d!, errs.errors, body);
    await saveDraftStep(d!, { business: place, checked: tick(d!, 'local') }, 4);
    return redirect('/criar/4?ok=local', 303);
  }
  if (page === 'publicar') return publish(ctx, d!, body);
  return redirect('/criar/4', 303);
}

const keepPhotos = (look?: DraftLook) => (look ? { logo: look.logo, cover: look.cover, photos: look.photos } : {});
const tick = (d: Draft, item: ChecklistItem): ChecklistItem[] => [...new Set([...(d.data.checked ?? []), item])];

// --- 1: email ----------------------------------------------------------------------------
function stepEmail(ctx: Ctx, d: Draft | null, errors: Record<string, string>, values?: Record<string, unknown>): Reply {
  const l = ctx.locale;
  const value = String(values?.email ?? d?.email ?? '');
  const inner = html`
    <label>Email<input name="email" type="email" value="${value}" required autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false">${fieldErr(ctx, errors, 'email')}
      <small>${tr(l, 'Para entrar no painel e receber as marcações. Enviamos-lhe já um link para continuar noutro telemóvel ou computador.', 'To sign in to the dashboard and get bookings. We email you a link right away to carry on on another phone or computer.')}</small></label>`;
  return stepPage(ctx, d, 1, inner, {
    errors,
    intro: tr(l, 'Em poucos minutos tem um site com marcações online, feito com o que nos contar. Pode mudar tudo depois.', 'In a few minutes you’ll have a website with online booking, made from what you tell us. You can change everything later.'),
    notice: html`<p class="mc-hint wizard-aside">${tr(l, 'Já tem um site connosco?', 'Already have a site with us?')} <a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a></p>`,
  });
}

// --- 2: the business ---------------------------------------------------------------------
function readBusiness(body: Record<string, unknown>, d: Draft, errs: FieldErrors): DraftBusiness {
  const trade = (TRADES as readonly string[]).includes(String(body.trade)) ? (body.trade as Trade) : (errs.add('trade', 'required'), 'massagem');
  const phone = phoneField(body, 'phone', errs, true);
  const sameWa = body.whatsapp_same === 'on';
  const before = d.data.business;
  return {
    name: str(body, 'name', errs, { max: 80 }), trade,
    city: str(body, 'city', errs, { max: 60 }),
    owner_name: str(body, 'owner_name', errs, { max: 80 }),
    phone, whatsapp: sameWa ? phone : phoneField(body, 'whatsapp', errs, !sameWa && !!String(body.whatsapp ?? '').trim()),
    owner_email: d.email ?? before?.owner_email ?? '',
    // Asked later, on «Onde atende»: kept if this step is done again.
    place: before?.place ?? 'studio', address: before?.address ?? '', postal_code: before?.postal_code ?? '', instagram: before?.instagram ?? '',
  };
}

function stepBusiness(ctx: Ctx, d: Draft, errors: Record<string, string>, values?: Record<string, unknown>): Reply {
  const l = ctx.locale;
  const b = (values ?? d.data.business ?? {}) as Partial<DraftBusiness> & Record<string, unknown>;
  const v = (k: string) => String(b[k] ?? '');
  const sameWa = values ? values.whatsapp_same === 'on' : !b.whatsapp || b.whatsapp === b.phone;
  const inner = html`
    <label>${tr(l, 'Nome do negócio', 'Business name')}<input name="name" value="${v('name')}" maxlength="80" required autocomplete="organization">${fieldErr(ctx, errors, 'name')}</label>
    <fieldset><legend>${tr(l, 'O que faz', 'What you do')}</legend>
      <div class="trade-choices">${TRADES.map((k) => html`<label class="choice trade-choice"><input type="radio" name="trade" value="${k}" ${v('trade') === k ? 'checked' : ''} required> ${tr(l, PRESETS[k].pt, PRESETS[k].en)}</label>`)}</div>
      ${fieldErr(ctx, errors, 'trade')}
    </fieldset>
    <label>${tr(l, 'Localidade', 'Town')}<input name="city" value="${v('city')}" maxlength="60" required autocomplete="address-level2">${fieldErr(ctx, errors, 'city')}</label>
    <label>${tr(l, 'O seu nome', 'Your name')}<input name="owner_name" value="${v('owner_name')}" maxlength="80" required autocomplete="name">${fieldErr(ctx, errors, 'owner_name')}</label>
    <label>${tr(l, 'Telefone para os clientes', 'Phone for customers')}<input name="phone" value="${v('phone')}" type="tel" required autocomplete="tel">${fieldErr(ctx, errors, 'phone')}</label>
    <label class="check"><input type="checkbox" name="whatsapp_same" ${sameWa ? 'checked' : ''}> ${tr(l, 'Também é o meu WhatsApp', 'It’s my WhatsApp too')}</label>
    <label class="wa-other">${tr(l, 'WhatsApp, se for outro número', 'WhatsApp, if it’s another number')}<input name="whatsapp" value="${sameWa ? '' : v('whatsapp')}" type="tel" autocomplete="tel">${fieldErr(ctx, errors, 'whatsapp')}</label>`;
  return stepPage(ctx, d, 2, inner, { errors, submit: tr(l, 'Ver o meu site', 'See my site'), intro: tr(l, 'Com isto fazemos três propostas do seu site. A morada e o resto vêm depois.', 'With this we make three proposals of your site. The address and the rest come later.') });
}

// --- 3: three proposals -------------------------------------------------------------------
function nudgesOf(ctx: Ctx): Nudge[] {
  return String(ctx.query.get('ajuste') ?? '').split(',').filter((n): n is Nudge => (NUDGES as readonly string[]).includes(n)).slice(-6);
}

const NUDGE_LABELS: Record<Nudge, [string, string]> = {
  calmo: ['Mais calmo', 'Calmer'], forte: ['Mais forte', 'Bolder'], claro: ['Mais claro', 'Lighter'], escuro: ['Mais escuro', 'Darker'],
};

function stepProposals(ctx: Ctx, d: Draft): Reply {
  const l = ctx.locale;
  ctx.framesOwnOrigin = true;
  const b = d.data.business!;
  const nudges = nudgesOf(ctx);
  const three = proposals(PRESETS[b.trade].direction, nudges);
  const current = d.data.look ? { direction: directionOf(d.data.look.theme), palette: d.data.look.palette } : null;
  const href = (n: Nudge) => `/criar/3?ajuste=${[...nudges, n].join(',')}`;
  const body = html`${progress(ctx, 3, d.step)}
  <h1 class="mc-h1">${tr(l, STAGE_TITLES[3][0], STAGE_TITLES[3][1])}</h1>
  <p class="wizard-intro">${tr(l, `Três propostas para ${b.name}, com os seus serviços. Escolha uma: tudo se muda depois.`, `Three proposals for ${b.name}, with your services. Pick one: everything can change later.`)}</p>
  <ol class="proposals" id="propostas">${three.map((p, i) => {
    const info = DIRECTION_INFO[p.direction];
    const pal = PALETTES[p.palette];
    const q = `tema=${p.direction}&cores=${p.palette}`;
    const isCurrent = current?.direction === p.direction && current.palette === p.palette;
    return html`<li class="proposal">
      <div class="proposal-screen"><iframe src="/criar/previa?${q}&amp;moldura=1" title="${tr(l, `Proposta ${i + 1}`, `Proposal ${i + 1}`)}" loading="${i === 0 ? 'eager' : 'lazy'}" tabindex="-1" aria-hidden="true"></iframe></div>
      <div class="proposal-text">
        <h2 class="mc-h3">${tr(l, info.pt, info.en)}${isCurrent ? html` <span class="mc-tag mc-tag-success">${tr(l, 'A atual', 'Current')}</span>` : ''}</h2>
        <p class="mc-hint">${tr(l, info.hint_pt, info.hint_en)} ${tr(l, `Cores: ${pal.pt.toLowerCase()}.`, `Colours: ${pal.en.toLowerCase()}.`)}</p>
      </div>
      <form method="post" action="/criar/3" class="proposal-actions">
        <input type="hidden" name="theme" value="${p.direction}"><input type="hidden" name="palette" value="${p.palette}">
        <button class="mc-btn ${i === 0 ? '' : 'mc-btn-secondary'}" type="submit">${tr(l, 'Escolher esta', 'Choose this one')}</button>
        <a class="mc-btn mc-btn-quiet" href="/criar/previa?${q}">${tr(l, 'Ver em grande', 'See it full size')}</a>
      </form>
    </li>`;
  })}</ol>
  <nav class="nudges mc-row" aria-label="${tr(l, 'Ajustar as propostas', 'Adjust the proposals')}">
    <p>${tr(l, 'Não é bem isto?', 'Not quite it?')}</p>
    ${NUDGES.map((n) => html`<a class="mc-btn mc-btn-secondary mc-btn-sm" href="${href(n)}" rel="nofollow">${tr(l, NUDGE_LABELS[n][0], NUDGE_LABELS[n][1])}</a>`)}
    ${nudges.length ? html`<a class="mc-btn mc-btn-quiet mc-btn-sm" href="/criar/3">${tr(l, 'Repor', 'Reset')}</a>` : ''}
  </nav>
  <p class="wizard-aside"><a class="mc-btn mc-btn-quiet" href="/criar/2">${tr(l, 'Voltar', 'Back')}</a></p>`;
  return platformPage(ctx, { title: tr(l, STAGE_TITLES[3][0], STAGE_TITLES[3][1]), body, wizard: true, noindex: true });
}

// --- 4: the checklist ---------------------------------------------------------------------
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

const PLACE_LABELS: Record<Place, [string, string, string, string]> = {
  studio: ['Tenho um espaço', 'I have a place', 'A morada aparece no site, com o mapa.', 'The address shows on the site, with the map.'],
  home: ['Trabalho em casa', 'I work from home', 'A morada não aparece no site: segue só com a confirmação de cada marcação.', 'The address isn’t on the site: it goes only with each booking confirmation.'],
  mobile: ['Vou a casa das clientes', 'I go to customers’ homes', 'O site diz que atende ao domicílio na sua localidade.', 'The site says you come to customers in your town.'],
};

function stepChecklist(ctx: Ctx, d: Draft): Reply {
  const l = ctx.locale;
  const b = d.data.business!;
  const look = d.data.look ?? presetLook(b.trade);
  const done = new Set(d.data.checked ?? []);
  const services = d.data.services ?? [];
  const team = d.data.team ?? presetTeam(b.trade, b.owner_name);
  const open = WEEKDAYS.filter(([wd]) => team.hours[wd]).map(([, pt, en]) => tr(l, pt, en).slice(0, 3).toLowerCase());
  const photoCount = look.photos.length + (look.cover ? 1 : 0) + (look.logo ? 1 : 0);
  const place = b.place ?? 'studio';
  const prices = services.map((s) => s.price_eur);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const euro = (v: number) => `${String(v).replace('.', ',')} €`;
  const items: { key: ChecklistItem; summary: string; optional: boolean }[] = [
    { key: 'servicos', summary: services.length ? tr(l, `${services.length} serviços, de ${euro(lo)} a ${euro(hi)}`, `${services.length} services, from ${euro(lo)} to ${euro(hi)}`) : tr(l, 'Nenhum serviço', 'No services'), optional: false },
    { key: 'equipa', summary: `${team.people.map((p) => p.name).join(', ')}; ${open.join(', ')}`, optional: false },
    { key: 'fotos', summary: photoCount ? tr(l, `${photoCount} ${photoCount === 1 ? 'foto' : 'fotos'}`, `${photoCount} ${photoCount === 1 ? 'photo' : 'photos'}`) : tr(l, 'Sem fotos o site fica só com texto e cor, e fica bem assim.', 'Without photos the site uses type and colour only, and looks fine that way.'), optional: true },
    { key: 'local', summary: `${tr(l, PLACE_LABELS[place][0], PLACE_LABELS[place][1])}${place === 'studio' && b.address ? `: ${b.address}` : ''}`, optional: true },
  ];
  const ok = ctx.query.get('ok');
  const body = html`${progress(ctx, 4, d.step)}
  <h1 class="mc-h1">${tr(l, STAGE_TITLES[4][0], STAGE_TITLES[4][1])}</h1>
  <p class="wizard-intro">${tr(l, 'Preenchemos o que é habitual na sua área. Reveja o que quiser e publique: tudo continua a poder mudar no painel.', 'We filled in what’s usual in your trade. Review what you like and publish: everything can still change in the dashboard.')}</p>
  ${ok && (CHECKLIST as readonly string[]).includes(ok) ? html`<p class="mc-notice" role="status">${tr(l, `Guardado: ${PAGE_TITLES[ok as ChecklistItem][0].toLowerCase()}.`, `Saved: ${PAGE_TITLES[ok as ChecklistItem][1].toLowerCase()}.`)}</p>` : ''}
  <ul class="signup-checklist">${items.map((it) => html`<li class="${done.has(it.key) ? 'is-done' : ''}">
    <a href="/criar/${it.key}">
      <span class="check-mark" aria-hidden="true"></span>
      <span class="check-text"><strong>${tr(l, PAGE_TITLES[it.key][0], PAGE_TITLES[it.key][1])}</strong><span>${it.summary}</span></span>
      <span class="check-state">${done.has(it.key) ? tr(l, 'Revisto', 'Reviewed') : it.optional ? tr(l, 'Opcional', 'Optional') : tr(l, 'Por rever', 'To review')}</span>
    </a></li>`)}
    <li class="is-done"><a href="/criar/3">
      <span class="check-mark" aria-hidden="true"></span>
      <span class="check-text"><strong>${tr(l, 'Estilo', 'Style')}</strong><span>${tr(l, DIRECTION_INFO[directionOf(look.theme)].pt, DIRECTION_INFO[directionOf(look.theme)].en)}, ${tr(l, (PALETTES[look.palette]?.pt ?? '').toLowerCase(), (PALETTES[look.palette]?.en ?? '').toLowerCase())}</span></span>
      <span class="check-state">${tr(l, 'Mudar', 'Change')}</span>
    </a></li>
  </ul>
  <div class="sticky-actions checklist-actions">
    <a class="mc-btn mc-btn-lg" href="/criar/publicar">${tr(l, 'Publicar o meu site', 'Publish my site')}</a>
    <a class="mc-btn mc-btn-secondary" href="/criar/previa">${tr(l, 'Ver o meu site', 'See my site')}</a>
  </div>`;
  return platformPage(ctx, { title: tr(l, STAGE_TITLES[4][0], STAGE_TITLES[4][1]), body, wizard: true, noindex: true });
}

// --- Services and prices -------------------------------------------------------------------
function readServices(body: Record<string, unknown>, d: Draft, errs: FieldErrors): DraftService[] {
  const preset = PRESETS[d.data.business!.trade];
  const categories = [...new Map(preset.services.map((s) => [s.category, s.category_en])).entries()];
  const out: DraftService[] = [];
  for (let i = 0; i < MAX_SERVICES; i++) {
    const name = String(body[`name_${i}`] ?? '').trim().slice(0, 80);
    if (!name || body[`remove_${i}`] === 'on') continue;
    const duration = Number(body[`duration_${i}`]);
    const price = Number(String(body[`price_${i}`] ?? '').replace(',', '.').replace('€', '').trim());
    if (!(duration >= 5 && duration <= 600)) errs.add(`duration_${i}`, 'invalid');
    if (!(price >= 0 && price <= 10000)) errs.add(`price_${i}`, 'invalid');
    const cat = categories.find(([pt]) => pt === body[`category_${i}`]) ?? categories[0];
    const was = (d.data.services ?? []).find((s) => s.name_pt === name);
    out.push({
      name_pt: name, name_en: was?.name_en ?? '', category: cat[0], category_en: cat[1],
      duration_min: Math.round(duration) || 30, price_eur: Math.round(price * 100) / 100 || 0, buffer_min: preset.services[0].buffer_min,
    });
  }
  if (!out.length) errs.add('_', tr('pt', 'Deixe pelo menos um serviço.', 'Keep at least one service.'));
  return uniqueNames(out as never) as unknown as DraftService[];
}

/** «Colar uma lista de preços»: the rows read from the text are shown to check; nothing is saved yet. */
function pastePriceList(ctx: Ctx, d: Draft, text: string): Reply {
  const l = ctx.locale;
  const preset = PRESETS[d.data.business!.trade];
  const parsed = parsePriceList(text.slice(0, 8000), preset.services);
  if (!parsed.length) {
    return stepServices(ctx, d, { _: tr(l, 'Não encontrámos preços nesse texto. Cada linha precisa de um nome e de um preço, por exemplo «Gel 25€ 60min».', 'We found no prices in that text. Each line needs a name and a price, for example “Gel 25€ 60min”.') }, { list: text });
  }
  const rows: DraftService[] = parsed.map((p) => ({ name_pt: p.name_pt, name_en: '', category: p.category, category_en: p.category_en, duration_min: p.duration_min, price_eur: p.price_eur, buffer_min: preset.services[0].buffer_min }));
  const guessed = parsed.filter((p) => !p.duration_given).length;
  return stepServices(ctx, d, {}, {
    rows,
    notice: html`<p class="mc-notice" role="status">${tr(l, `Lemos ${rows.length} ${rows.length === 1 ? 'serviço' : 'serviços'} da sua lista.`, `We read ${rows.length} ${rows.length === 1 ? 'service' : 'services'} from your list.`)}
      ${guessed ? tr(l, `${guessed === 1 ? 'Um não tinha' : `${guessed} não tinham`} duração: pusemos a habitual, confirme.`, `${guessed === 1 ? 'One had' : `${guessed} had`} no duration: we used the usual one, please check.`) : ''}
      ${tr(l, 'Confira e carregue em Guardar.', 'Check them and press Save.')}</p>`,
  });
}

function stepServices(ctx: Ctx, d: Draft, errors: Record<string, string>, o: { rows?: DraftService[]; notice?: SafeHtml; list?: string } = {}): Reply {
  const l = ctx.locale;
  const services = o.rows ?? d.data.services ?? [];
  const preset = PRESETS[d.data.business!.trade];
  const categories = [...new Map(preset.services.map((s) => [s.category, s.category_en])).entries()];
  const rows = Math.min(MAX_SERVICES, services.length + 3);
  const inner = html`
    <details class="paste" ${o.list !== undefined ? 'open' : ''}><summary>${tr(l, 'Colar uma lista de preços', 'Paste a price list')}</summary>
      <label>${tr(l, 'Cole aqui a lista do Instagram, de uma nota ou de uma mensagem: uma linha por serviço.', 'Paste the list from Instagram, a note or a message: one line per service.')}
        <textarea name="list" rows="6" maxlength="8000" placeholder="${tr(l, 'Gel 25€ 60min\nManicure 12,50€\nPedicure 1h 30€', 'Gel 25€ 60min\nManicure 12.50€\nPedicure 1h 30€')}">${o.list ?? ''}</textarea></label>
      <button class="mc-btn mc-btn-secondary" type="submit" name="action" value="paste" formnovalidate>${tr(l, 'Ler a lista', 'Read the list')}</button>
      <small>${tr(l, 'Substitui as linhas abaixo. Nada fica guardado até carregar em Guardar.', 'It replaces the rows below. Nothing is saved until you press Save.')}</small>
    </details>
    <ol class="service-rows">${Array.from({ length: rows }, (_, i) => {
      const s = services[i];
      return html`<li class="service-row ${s ? '' : 'is-new'}">
        <label class="grow">${tr(l, 'Serviço', 'Service')}<input name="name_${i}" value="${s?.name_pt ?? ''}" maxlength="80" ${s ? '' : html`placeholder="${tr(l, 'Novo serviço', 'New service')}"`}></label>
        <label>${tr(l, 'Categoria', 'Category')}<select name="category_${i}">${categories.map(([pt, en]) => html`<option value="${pt}" ${s?.category === pt ? 'selected' : ''}>${l === 'en' ? en : pt}</option>`)}</select></label>
        <label class="short">${tr(l, 'Minutos', 'Minutes')}<input name="duration_${i}" value="${s?.duration_min ?? ''}" inputmode="numeric" maxlength="3">${fieldErr(ctx, errors, `duration_${i}`)}</label>
        <label class="short">${tr(l, 'Preço (€)', 'Price (€)')}<input name="price_${i}" value="${s ? String(s.price_eur).replace('.', ',') : ''}" inputmode="decimal" maxlength="8">${fieldErr(ctx, errors, `price_${i}`)}</label>
        ${s ? html`<label class="check remove"><input type="checkbox" name="remove_${i}"> ${tr(l, 'Tirar', 'Remove')}</label>` : ''}
      </li>`;
    })}</ol>
    <p class="mc-hint">${tr(l, 'Precisa de mais linhas? Guarde e volte a esta página: aparecem linhas novas.', 'Need more rows? Save and come back to this page: new rows appear.')}</p>`;
  return stepPage(ctx, d, 'servicos', inner, {
    errors, notice: o.notice ?? '', submit: tr(l, 'Guardar', 'Save'),
    intro: tr(l, 'Preenchemos com serviços comuns. Mude nomes, tempos e preços, tire os que não faz, junte os seus ou cole a sua lista.', 'We filled in common services. Change names, times and prices, remove what you don’t do, add your own or paste your list.'),
  });
}

// --- Team and hours, photos: forms that may carry photos ------------------------------------
async function saveWithPhotos(ctx: Ctx, d: Draft, page: 'equipa' | 'fotos'): Promise<Reply> {
  const l = ctx.locale;
  const uploaded: Record<string, string[]> = {};
  const problems: string[] = [];
  const body = await readMultipart(ctx, { maxFileBytes: config.media.maxBytes, maxFiles: 12, maxFields: 500 }, async (f) => {
    if (!f.name && !f.data.length) return; // an empty file input
    if (f.tooLarge) { problems.push(tr(l, `${f.name}: maior do que ${config.media.maxBytes / 1024 / 1024} MB.`, `${f.name}: larger than ${config.media.maxBytes / 1024 / 1024} MB.`)); return; }
    try {
      const m = await addMedia(d.tenant_id, f.data, { draftId: d.id, name: f.name.replace(/\.[^.]+$/, ''), by: 'signup' });
      (uploaded[f.field] ??= []).push(m.file);
    } catch (err) {
      if (err instanceof ImageError) problems.push(looksHeic(f.name)
        ? tr(l, `${f.name}: foto HEIC do iPhone. Escolha-a pela app Fotos (não pela app Ficheiros) e é convertida sozinha.`, `${f.name}: an iPhone HEIC photo. Pick it from the Photos app (not the Files app) and it converts by itself.`)
        : tr(l, `${f.name}: não é uma imagem JPEG, PNG ou WebP.`, `${f.name}: not a JPEG, PNG or WebP image.`));
      else if (err instanceof MediaError) problems.push(tr(l, 'Já tem o máximo de fotos para esta fase. Pode juntar mais depois, no painel.', 'You have the most photos for now. You can add more later, in the dashboard.'));
      else throw err;
    }
  });
  if (String(body.website ?? '')) return redirect('/criar', 303);
  if (page === 'equipa') {
    const errs = new FieldErrors();
    const team = readTeam(body, d, uploaded, errs);
    const ok = errs.ok && !problems.length;
    await saveDraftStep(d, { team, ...(ok ? { checked: tick(d, 'equipa') } : {}) }, 4);
    if (!ok) return stepTeam(ctx, d, { ...errs.errors, ...(problems.length ? { _: problems.join(' ') } : {}) });
    return redirect('/criar/4?ok=equipa', 303);
  }
  const look = await readLook(body, d, uploaded);
  await saveDraftStep(d, { look, ...(problems.length ? {} : { checked: tick(d, 'fotos') }) }, 4);
  if (problems.length) return stepPhotos(ctx, d, { _: problems.join(' ') });
  return redirect(body.again === '1' ? '/criar/fotos' : '/criar/4?ok=fotos', 303);
}

function readTeam(body: Record<string, string>, d: Draft, uploaded: Record<string, string[]>, errs: FieldErrors): DraftTeam {
  const names = (d.data.services ?? []).map((s) => s.name_pt);
  const before = d.data.team?.people ?? [];
  const people = [];
  for (let i = 0; i < MAX_PEOPLE; i++) {
    const name = String(body[`person_${i}`] ?? '').trim().slice(0, 80);
    if (!name || body[`remove_${i}`] === 'on') continue;
    const all = body[`all_${i}`] === 'on';
    const chosen = names.filter((_, j) => body[`svc_${i}_${j}`] === 'on');
    people.push({ name, photo: uploaded[`photo_${i}`]?.[0] ?? (before[i]?.name === name ? before[i].photo : ''), services: all || !chosen.length ? 'all' as const : chosen });
  }
  if (!people.length) errs.add('_', tr('pt', 'Indique pelo menos uma pessoa: quem faz os serviços.', 'Add at least one person: who does the services.'));
  const hours: DraftTeam['hours'] = {};
  const toMin = (v: string) => (/^\d{2}:\d{2}$/.test(v) ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) : NaN);
  for (const [wd] of WEEKDAYS) {
    if (body[`open_${wd}`] !== 'on') { hours[wd] = null; continue; }
    const from = toMin(String(body[`from_${wd}`] ?? '')), to = toMin(String(body[`to_${wd}`] ?? ''));
    if (!(from >= 0 && to <= 1440 && to > from)) { errs.add(`hours_${wd}`, 'invalid'); hours[wd] = null; continue; }
    hours[wd] = [from, to];
  }
  if (Object.values(hours).every((h) => !h) && !errs.errors._) errs.add('_', tr('pt', 'Marque pelo menos um dia aberto.', 'Mark at least one open day.'));
  return { people, hours, lunch: body.lunch === 'on' };
}

async function stepTeam(ctx: Ctx, d: Draft, errors: Record<string, string>): Promise<Reply> {
  const l = ctx.locale;
  const team = d.data.team ?? presetTeam(d.data.business!.trade, d.data.business!.owner_name);
  const services = d.data.services ?? [];
  const media = new Map((await draftMedia(d.id, d.tenant_id)).map((m) => [m.file, m]));
  const rows = Math.min(MAX_PEOPLE, team.people.length + 1);
  const inner = html`
    <fieldset><legend>${tr(l, 'Quem faz os serviços', 'Who does the services')}</legend>
      <p class="mc-hint">${tr(l, 'Cada pessoa tem a sua agenda: os clientes podem escolher com quem marcar. Se trabalha sozinha, deixe só o seu nome.', 'Each person has their own diary: customers can choose who to book with. If you work alone, keep just your name.')}</p>
      ${Array.from({ length: rows }, (_, i) => {
        const p = team.people[i];
        const photo = p?.photo ? media.get(p.photo) : undefined;
        return html`<fieldset class="row-item person-row"><legend>${p ? p.name : tr(l, 'Outra pessoa (opcional)', 'Someone else (optional)')}</legend>
          <label>${tr(l, 'Nome', 'Name')}<input name="person_${i}" value="${p?.name ?? ''}" maxlength="80"></label>
          <label>${tr(l, 'Foto (opcional)', 'Photo (optional)')}${photo ? html`<img class="person-thumb" src="${mediaThumbUrl(photo)}" alt="">` : ''}<input type="file" name="photo_${i}" accept="${IMAGE_ACCEPT}"></label>
          <label class="check"><input type="checkbox" name="all_${i}" ${!p || p.services === 'all' ? 'checked' : ''}> ${tr(l, 'Faz todos os serviços', 'Does every service')}</label>
          <details ${p && p.services !== 'all' ? 'open' : ''}><summary>${tr(l, 'Só alguns serviços', 'Only some services')}</summary>
            ${services.map((s, j) => html`<label class="check"><input type="checkbox" name="svc_${i}_${j}" ${p && p.services !== 'all' && p.services.includes(s.name_pt) ? 'checked' : ''}> ${s.name_pt}</label>`)}
          </details>
          ${p && i > 0 ? html`<label class="check remove"><input type="checkbox" name="remove_${i}"> ${tr(l, 'Tirar', 'Remove')}</label>` : ''}
        </fieldset>`;
      })}
    </fieldset>
    <fieldset><legend>${tr(l, 'Horário de abertura', 'Opening hours')}</legend>
      <p class="mc-hint">${tr(l, 'Fica igual para toda a equipa. No painel pode depois dar a cada pessoa o seu horário.', 'It’s the same for the whole team. In the dashboard you can later give each person their own hours.')}</p>
      <table class="hours-edit"><tbody>${WEEKDAYS.map(([wd, pt, en]) => {
        const h = team.hours[wd];
        return html`<tr><th scope="row"><label class="check"><input type="checkbox" name="open_${wd}" ${h ? 'checked' : ''}> ${tr(l, pt, en)}</label></th>
          <td><input type="time" name="from_${wd}" value="${h ? hhmm(h[0]) : '09:00'}" step="900" aria-label="${tr(l, `${pt}, abre`, `${en}, opens`)}"></td>
          <td><input type="time" name="to_${wd}" value="${h ? hhmm(h[1]) : '19:00'}" step="900" aria-label="${tr(l, `${pt}, fecha`, `${en}, closes`)}">${fieldErr(ctx, errors, `hours_${wd}`)}</td></tr>`;
      })}</tbody></table>
      <label class="check"><input type="checkbox" name="lunch" ${team.lunch ? 'checked' : ''}> ${tr(l, 'Pausa para almoço das 13:00 às 14:00', 'Lunch break from 13:00 to 14:00')}</label>
    </fieldset>`;
  return stepPage(ctx, d, 'equipa', inner, { errors, multipart: true, submit: tr(l, 'Guardar', 'Save') });
}

async function readLook(body: Record<string, string>, d: Draft, uploaded: Record<string, string[]>): Promise<DraftLook> {
  const before = d.data.look ?? presetLook(d.data.business!.trade);
  // Photos the person took out are deleted (files too); new ones are added, up to the limit.
  const removed = new Set(Object.keys(body).filter((k) => k.startsWith('drop_') && body[k] === 'on').map((k) => k.slice(5)));
  for (const file of removed) await deleteDraftMedia(d.id, d.tenant_id, file);
  const keep = (f: string) => (f && !removed.has(f) ? f : '');
  return {
    theme: directionOf(before.theme), palette: before.palette,
    logo: uploaded.logo?.[0] ?? keep(before.logo),
    cover: uploaded.cover?.[0] ?? keep(before.cover),
    photos: [...before.photos.filter((f) => keep(f)), ...(uploaded.photos ?? [])].slice(0, MAX_PHOTOS),
  };
}

async function stepPhotos(ctx: Ctx, d: Draft, errors: Record<string, string>): Promise<Reply> {
  const l = ctx.locale;
  const look = d.data.look ?? presetLook(d.data.business!.trade);
  const media = new Map((await draftMedia(d.id, d.tenant_id)).map((m) => [m.file, m]));
  const thumb = (f: string, label: string) => {
    const m = media.get(f);
    return m ? html`<li class="media-card"><img src="${mediaThumbUrl(m)}" alt=""><label class="check"><input type="checkbox" name="drop_${f}"> ${tr(l, 'Tirar', 'Remove')} ${label}</label></li>` : '';
  };
  const inner = html`
    <label>${tr(l, 'Foto de capa: o espaço, uma marquesa, uma cadeira, o seu trabalho', 'Cover photo: the space, a treatment table, a chair, your work')}<input type="file" name="cover" accept="${IMAGE_ACCEPT}"></label>
    <label>${tr(l, `Mais fotos do espaço e do trabalho (até ${MAX_PHOTOS})`, `More photos of the space and your work (up to ${MAX_PHOTOS})`)}<input type="file" name="photos" accept="${IMAGE_ACCEPT}" multiple></label>
    <label>${tr(l, 'Logótipo (opcional)', 'Logo (optional)')}<input type="file" name="logo" accept="${IMAGE_ACCEPT}"></label>
    <small class="mc-hint">${tr(l, 'Ao telemóvel pode tirar a foto na hora. As melhores fotos do Instagram também servem: guarde-as no telemóvel e escolha-as aqui. A localização GPS e outros dados das fotos são removidos.', 'On a phone you can take the photo right away. Your best Instagram photos work too: save them to your phone and pick them here. GPS location and other photo data are removed.')}</small>
    <ul class="media-grid">${[thumb(look.cover, tr(l, 'a capa', 'the cover')), ...look.photos.map((f) => thumb(f, '')), thumb(look.logo, tr(l, 'o logótipo', 'the logo'))]}</ul>
    <button class="mc-btn mc-btn-secondary" type="submit" name="again" value="1">${tr(l, 'Guardar e ver as fotos', 'Save and see the photos')}</button>`;
  return stepPage(ctx, d, 'fotos', inner, {
    errors, multipart: true, submit: tr(l, 'Guardar', 'Save'),
    intro: html`${tr(l, 'Opcional. Sem fotos, o site usa um topo só com texto e cor.', 'Optional. Without photos, the site uses a top with type and colour only.')} <a href="/criar/3">${tr(l, 'Mudar o estilo', 'Change the style')}</a>`,
  });
}

// --- Where you work -----------------------------------------------------------------------
function readPlace(body: Record<string, unknown>, d: Draft, errs: FieldErrors): DraftBusiness {
  const b = d.data.business!;
  const place: Place = (PLACES as readonly string[]).includes(String(body.place)) ? (body.place as Place) : 'studio';
  const address = str(body, 'address', errs, { max: 120, required: false });
  const postal = str(body, 'postal_code', errs, { max: 12, required: false });
  if (postal && !/^\d{4}(-\d{3})?$/.test(postal)) errs.add('postal_code', tr('pt', 'Use o formato 1234-567.', 'Use the format 1234-567.'));
  return {
    ...b, place, address, postal_code: postal,
    city: str(body, 'city', errs, { max: 60 }) || b.city,
    instagram: str(body, 'instagram', errs, { max: 40, required: false }).replace(/^@?/, '@').replace(/^@$/, ''),
  };
}

function stepPlace(ctx: Ctx, d: Draft, errors: Record<string, string>, values?: Record<string, unknown>): Reply {
  const l = ctx.locale;
  const b = { ...d.data.business!, ...(values ?? {}) } as DraftBusiness & Record<string, unknown>;
  const place = (PLACES as readonly string[]).includes(String(b.place)) ? (b.place as Place) : 'studio';
  const inner = html`
    <fieldset><legend>${tr(l, 'Onde faz o seu trabalho', 'Where you do your work')}</legend>
      <div class="place-choices">${PLACES.map((k) => html`<label class="choice place-choice"><input type="radio" name="place" value="${k}" ${place === k ? 'checked' : ''}>
        <span><strong>${tr(l, PLACE_LABELS[k][0], PLACE_LABELS[k][1])}</strong><small>${tr(l, PLACE_LABELS[k][2], PLACE_LABELS[k][3])}</small></span></label>`)}</div>
    </fieldset>
    <label>${tr(l, 'Morada (opcional)', 'Address (optional)')}<input name="address" value="${String(b.address ?? '')}" maxlength="120" autocomplete="street-address">${fieldErr(ctx, errors, 'address')}</label>
    <div class="row">
      <label>${tr(l, 'Código postal', 'Postcode')}<input name="postal_code" value="${String(b.postal_code ?? '')}" maxlength="12" autocomplete="postal-code" inputmode="numeric" placeholder="1234-567">${fieldErr(ctx, errors, 'postal_code')}</label>
      <label>${tr(l, 'Localidade', 'Town')}<input name="city" value="${String(b.city ?? '')}" maxlength="60" required autocomplete="address-level2">${fieldErr(ctx, errors, 'city')}</label>
    </div>
    <label>${tr(l, 'Instagram (opcional)', 'Instagram (optional)')}<input name="instagram" value="${String(b.instagram ?? '')}" maxlength="40" placeholder="@" autocapitalize="off" spellcheck="false"></label>`;
  return stepPage(ctx, d, 'local', inner, { errors, submit: tr(l, 'Guardar', 'Save') });
}

// --- Preview ---------------------------------------------------------------------------------
/** The person's own site as it will be, in a chosen style, before it exists. In the proposals it is framed by this page. */
export async function signupPreview(ctx: Ctx): Promise<Reply> {
  const d = await findDraft(ctx.cookies[COOKIE]);
  if (!d?.data.business || !d.data.services || !d.data.team) return redirect('/criar', 302);
  const framed = ctx.query.get('moldura') === '1';
  if (framed) ctx.frameSameOrigin = true;
  const asked = ctx.query.get('tema') ?? '';
  const base = d.data.look ?? presetLook(d.data.business.trade);
  const theme: Direction = (DIRECTIONS as readonly string[]).includes(asked) || asked in LEGACY_THEME ? directionOf(asked) : directionOf(base.theme);
  const askedPalette = ctx.query.get('cores') ?? '';
  const palette = DIRECTION_INFO[theme].palettes.includes(askedPalette) ? askedPalette : DIRECTION_INFO[theme].palettes.includes(base.palette) ? base.palette : DIRECTION_INFO[theme].palettes[0];
  const look = { ...base, theme, palette };
  const spec = draftSpec({ ...d, data: { ...d.data, look, slug: d.data.slug || 'previa' } });
  // No free times exist before the business does: the preview leaves that panel out.
  for (const sec of spec.site.layout.pages[0].sections) if (sec.type === 'hero') sec.data.openings = false;
  const tenant = {
    id: d.tenant_id, slug: spec.slug, name: spec.name, status: 'trial', business_type: spec.business_type, timezone: 'Europe/Lisbon', default_locale: 'pt',
    content: spec.site.content, theme: spec.site.theme, site: spec.site.layout as unknown as Record<string, unknown>, primary_domain: null,
    email_verified_at: null, created_via: 'self',
  } as unknown as Tenant;
  const services: Service[] = spec.services.map((s, i) => ({ ...s, id: `s${i}`, active: true, sort: i }));
  const staff: Staff[] = spec.staff.map((p, i) => ({ id: `p${i}`, tenant_id: d.tenant_id, name: p.name, title_pt: '', title_en: '', bio_pt: '', bio_en: '', photo_file: p.photo, active: true, sort: i }));
  const hours = new Map<number, { start: number; end: number }>();
  for (const [wd, h] of Object.entries(d.data.team.hours)) if (h) hours.set(Number(wd), { start: h[0], end: h[1] });
  const pics = photos(new Map((await draftMedia(d.id, d.tenant_id)).map((m) => [m.file, m])));
  ctx.tenant = tenant;
  const { body } = renderPage(spec.site.layout.pages[0], { tenant, site: spec.site.layout, l: ctx.locale, services, staff, hours, openings: [], pics });
  const back = d.step >= 4 ? '/criar/4' : '/criar/3';
  const bar = framed ? '' : html`<p class="preview-bar" role="status">${tr(ctx.locale, 'Pré-visualização: o site ainda não está publicado.', 'Preview: the site isn’t published yet.')} <a href="${back}">${tr(ctx.locale, 'Voltar', 'Back')}</a></p>`;
  const page = sitePage(ctx, { title: spec.name, body: html`${bar}${body}`, bodyClass: 'home', css: pics.css(), noindex: true });
  ctx.tenant = null;
  return htmlReply(page, 200, { 'cache-control': 'private, no-store' });
}

// --- Address and publish -------------------------------------------------------------------
async function stepPublish(ctx: Ctx, d: Draft, errors: Record<string, string>, values?: Record<string, unknown>): Promise<Reply> {
  const l = ctx.locale;
  const b = d.data.business!;
  const slug = String(values?.slug ?? d.data.slug ?? suggestSlug(b.name));
  const inner = html`
    <label>${tr(l, 'Endereço do site', 'Website address')}
      <span class="slug-field"><input name="slug" value="${slug}" maxlength="40" required pattern="[a-z0-9-]{2,40}" autocapitalize="off" spellcheck="false" class="js-slug"><span class="slug-domain">.${config.platformDomain}</span></span>
      <small class="js-slug-status" aria-live="polite">${tr(l, 'Letras minúsculas, números e hífenes. Mais tarde pode usar o seu próprio domínio.', 'Lowercase letters, digits and hyphens. Later you can use your own domain.')}</small>
      ${fieldErr(ctx, errors, 'slug')}</label>
    <section class="mc-panel summary-panel"><h2 class="mc-h3">${tr(l, 'O que acontece a seguir', 'What happens next')}</h2>
      <ul>
        <li>${tr(l, 'O site fica online neste endereço, com marcações online.', 'The site goes online at this address, with online booking.')}</li>
        <li>${tr(l, 'Os clientes pagam no dia, no seu espaço. Os pagamentos online (MB WAY, cartão) ligam-se depois, no painel.', 'Customers pay on the day, at your place. Online payments (MB WAY, card) are switched on later, in the dashboard.')}</li>
        <li>${tr(l, 'Fica 30 dias em período experimental, sem compromisso.', 'It starts with a 30-day trial, no commitment.')}</li>
        <li>${tr(l, `Enviamos um email para ${d.email ?? b.owner_email} para o confirmar, com um link para entrar no painel.`, `We email ${d.email ?? b.owner_email} to confirm it, with a link to sign in to the dashboard.`)}</li>
      </ul>
    </section>
    <label class="check"><input type="checkbox" name="terms" ${values?.terms === 'on' ? 'checked' : ''} required> <span>${tr(l, 'Aceito os', 'I accept the')} <a href="/termos" target="_blank" rel="noopener">${tr(l, 'termos de serviço', 'terms of service')}</a>.</span></label>
    ${fieldErr(ctx, errors, 'terms')}
    <label class="check"><input type="checkbox" name="dpa" ${values?.dpa === 'on' ? 'checked' : ''} required> <span>${tr(l, 'Aceito o', 'I accept the')} <a href="/dpa" target="_blank" rel="noopener">${tr(l, 'acordo de tratamento de dados', 'data processing agreement')}</a> ${tr(l, '(o negócio é responsável pelos dados dos seus clientes; nós tratamo-los em seu nome).', '(the business is responsible for its customers’ data; we process it on its behalf).')}</span></label>
    ${fieldErr(ctx, errors, 'dpa')}`;
  return stepPage(ctx, d, 'publicar', inner, { errors, submit: tr(l, 'Publicar o meu site', 'Publish my site'), scripts: ['/static/js/signup.js'] });
}

const SLUG_MESSAGES: Record<string, [string, string]> = {
  invalid: ['Use 2 a 40 letras minúsculas, números e hífenes.', 'Use 2 to 40 lowercase letters, digits and hyphens.'],
  reserved: ['Este endereço está reservado. Escolha outro.', 'This address is reserved. Pick another.'],
  taken: ['Este endereço já está a ser usado. Escolha outro.', 'This address is already taken. Pick another.'],
  ok: ['Disponível.', 'Available.'],
};

/** Live check while typing the address. */
export async function signupSlugCheck(ctx: Ctx): Promise<Reply> {
  await enforceRateLimit(`slug:${ctx.ip}`, 120, 60);
  const slug = String(ctx.query.get('slug') ?? '').trim().toLowerCase();
  const r = await checkSlug(slug);
  return jsonReply({ ok: r === 'ok', reason: r, message: tr(ctx.locale, SLUG_MESSAGES[r][0], SLUG_MESSAGES[r][1]), host: `${slug}.${config.platformDomain}` });
}

async function publish(ctx: Ctx, d: Draft, body: Record<string, unknown>): Promise<Reply> {
  const l = ctx.locale;
  const errs = new FieldErrors();
  const slug = String(body.slug ?? '').trim().toLowerCase();
  const check = await checkSlug(slug);
  if (check !== 'ok') errs.add('slug', tr(l, SLUG_MESSAGES[check][0], SLUG_MESSAGES[check][1]));
  if (body.terms !== 'on') errs.add('terms', tr(l, 'Aceite os termos para continuar.', 'Accept the terms to continue.'));
  if (body.dpa !== 'on') errs.add('dpa', tr(l, 'Aceite o acordo de tratamento de dados para continuar.', 'Accept the data processing agreement to continue.'));
  if (!errs.ok) return stepPublish(ctx, d, errs.errors, body);
  await saveDraftStep(d, { slug }, 4);
  try {
    const r = await publishDraft(d);
    const clear = cookie(COOKIE, '', { maxAge: 0, secure: isSecureRequest(ctx.req) });
    const site = `${tenantBaseUrl({ slug: r.slug, primary_domain: null })}/`;
    // A page, not a redirect: the CSP (form-action 'self') rightly blocks a form
    // from landing on another site, and the new business is another site.
    return platformPage(ctx, { title: tr(l, 'Publicado', 'Published'), wizard: true, noindex: true, headers: { 'set-cookie': clear }, body: html`<section class="done mc-stack">
      <h1 class="mc-h1">${tr(l, 'O seu site está online', 'Your site is online')}</h1>
      <p class="done-link"><a href="${site}" target="_blank" rel="noopener">${site.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></p>
      ${r.loginUrl
        ? html`<p>${tr(l, 'No painel vê as marcações e muda o que quiser no site. Enviámos-lhe também um email com um link para entrar e para confirmar o endereço.', 'In the dashboard you see bookings and change anything on the site. We also emailed you a link to sign in and to confirm your address.')}</p>
          <p><a class="mc-btn mc-btn-lg" href="${r.loginUrl}">${tr(l, 'Abrir o meu painel', 'Open my dashboard')}</a></p>
          <p class="mc-hint">${tr(l, 'Este botão entra sem palavra-passe durante 5 minutos. Depois, use o link do email ou peça outro em', 'This button signs you in without a password for 5 minutes. After that, use the emailed link or ask for another at')} <a href="/entrar">/entrar</a>.</p>`
        : html`<p>${tr(l, 'Enviámos ao responsável um email para escolher a palavra-passe e confirmar o email.', 'We emailed the owner a link to choose their password and confirm their email.')}</p>
          <p><a class="mc-btn" href="/ops/negocios/${r.tenantId}">${tr(l, 'Ver o negócio em /ops', 'See the business in /ops')}</a></p>`}
    </section>` });
  } catch (err) {
    if (!(err instanceof SignupError)) throw err;
    if (err.code === 'slug') return stepPublish(ctx, d, { slug: tr(l, SLUG_MESSAGES.taken[0], SLUG_MESSAGES.taken[1]) }, body);
    if (err.code === 'limit') return stepPublish(ctx, d, { _: tr(l, 'Este email já criou vários negócios hoje. Tente amanhã ou fale connosco.', 'This email has already created several businesses today. Try tomorrow or contact us.') }, body);
    return redirect('/criar', 303);
  }
}

// --- Sign in by email, confirm the email, documents ----------------------------------------
export function signInPage(ctx: Ctx, sent = false): Reply {
  const l = ctx.locale;
  return platformPage(ctx, { title: tr(l, 'Entrar', 'Sign in'), body: html`<h1>${tr(l, 'Entrar no painel', 'Sign in to the dashboard')}</h1>
    ${sent ? html`<p class="flash flash-ok" role="status">${tr(l, 'Se houver um negócio com esse email, enviámos um link para entrar. Veja a caixa de correio (e o spam).', 'If a business uses that email, we sent a sign-in link. Check your inbox (and spam).')}</p>` : ''}
    <form method="post" action="/entrar" class="form">
      <label>Email<input name="email" type="email" required autocomplete="email"></label>
      <p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
      <button class="btn" type="submit">${tr(l, 'Enviar link para entrar', 'Email me a sign-in link')}</button>
    </form>
    <p class="muted">${tr(l, 'Ainda não tem site?', 'No website yet?')} <a href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a></p>` });
}

export async function signInSubmit(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const body = await readBody(ctx);
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 254);
  // Same answer whatever happens: it never says whether an address has a business.
  if (!String(body.website ?? '') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    && (await rateLimit(`entrar-ip:${ctx.ip}`, 10, 3600)) && (await rateLimit(`entrar:${email}`, 3, 3600))) {
    await emailSignInLinks(email);
  }
  return signInPage(ctx, true);
}

export async function verifyEmail(ctx: Ctx): Promise<Reply> {
  const l = ctx.locale;
  const t = await useToken(ctx.params.token, ['verify']);
  if (!t) {
    return platformPage(ctx, { status: 404, title: tr(l, 'Link inválido', 'Invalid link'), body: html`<h1>${tr(l, 'Este link já foi usado ou expirou', 'This link was used already or has expired')}</h1>
      <p><a href="/entrar">${tr(l, 'Entrar no painel', 'Sign in to the dashboard')}</a></p>` });
  }
  // Confirming also brings back a site that was suspended for not confirming
  // (never one a founder suspended).
  const lift = sql`status = 'suspended' and suspended_reason = 'unverified'`;
  const [tenant] = await sql<{ slug: string; name: string }[]>`
    update tenants set email_verified_at = coalesce(email_verified_at, now()),
      status = case when ${lift} then coalesce(suspended_from, 'trial') else status end,
      suspended_from = case when ${lift} then null else suspended_from end,
      suspended_reason = case when ${lift} then null else suspended_reason end, updated_at = now()
    where id = ${t.tenant_id} returning slug, name`;
  invalidateTenantCache();
  return platformPage(ctx, { title: tr(l, 'Email confirmado', 'Email confirmed'), body: html`<h1>${tr(l, 'Email confirmado', 'Email confirmed')}</h1>
    <p>${tr(l, `Obrigado. O site de ${tenant.name} pode agora aparecer no Google.`, `Thank you. ${tenant.name}’s site can now appear on Google.`)}</p>
    <p><a class="btn" href="https://${tenant.slug}.${config.platformDomain}/admin">${tr(l, 'Ir para o painel', 'Go to the dashboard')}</a></p>` });
}

const TERMS_SOURCE = readFileSync(new URL('../legal/termos.pt.md', import.meta.url), 'utf8');
const DPA_SOURCE = readFileSync(new URL('../legal/dpa.pt.md', import.meta.url), 'utf8');

/** A legal text with the platform's own details filled in. */
function fillLegal(source: string): string {
  const unknown = '[a indicar]';
  return source
    .replaceAll('{{PLATFORM}}', config.platformName)
    .replaceAll('{{DOMAIN}}', config.platformDomain)
    .replaceAll('{{HOME_URL}}', platformHomeUrl())
    .replaceAll('{{LEGAL_NAME}}', config.legal.name || unknown)
    .replaceAll('{{LEGAL_NIF}}', config.legal.nif || unknown)
    .replaceAll('{{LEGAL_ADDRESS}}', config.legal.address || unknown)
    .replaceAll('{{CONTACT_EMAIL}}', config.contactEmail || unknown);
}

/** The terms of service, filled in. */
export const termsText = (): string => fillLegal(TERMS_SOURCE);
/** The DPA's text with the platform's own details filled in (annex I). */
export const dpaText = (): string => fillLegal(DPA_SOURCE);

const legalDate = (l: string, iso: string): string =>
  new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : 'pt-PT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));

export function termsPage(ctx: Ctx): Reply {
  const l = ctx.locale;
  const date = legalDate(l, TERMS_DATE);
  return platformPage(ctx, { title: tr(l, 'Termos de serviço', 'Terms of service'), body: html`<article class="prose legal">
    <h1>Termos de serviço</h1>
    <p class="muted">${tr(l, `Versão ${TERMS_VERSION}, de ${date}.`, `Version ${TERMS_VERSION}, ${date}. These terms are in Portuguese.`)}</p>
    ${renderMarkdown(termsText())}</article>` });
}

export function dpaPage(ctx: Ctx): Reply {
  const l = ctx.locale;
  const date = legalDate(l, DPA_DATE);
  return platformPage(ctx, { title: tr(l, 'Acordo de tratamento de dados', 'Data processing agreement'), body: html`<article class="prose legal">
    <h1>Acordo de Tratamento de Dados Pessoais</h1>
    <p class="muted">${tr(l, `Versão ${DPA_VERSION}, de ${date}.`, `Version ${DPA_VERSION}, ${date}. This agreement is in Portuguese.`)}</p>
    ${renderMarkdown(dpaText())}</article>`,
    // Annex I names the person running the platform, address included: kept out of search engines.
    noindex: true });
}
