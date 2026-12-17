import { noticeDate, noticeCopy, proposalBase, upcoming } from '../domain/terms-notice.ts';
// The sign-up and the other platform pages (the platform's own domain, not a
// business's): /criar, /entrar (sign-in links by email), /verificar/:token
// (confirm the email), /termos and /dpa.
//
// The sign-up asks for the email first and confirms it with a one-time code (or
// Google), then the business in five fields, then
// shows the person's own site in the styles to pick from. A checklist to review
// follows (services, team and hours, photos, where they work), and then a page
// of its own to choose the address, accept the terms and publish.
// Every page is a plain form that works without JavaScript. Progress lives in
// a server-side draft found through an HttpOnly cookie; the emailed link
// /criar/continuar/<token> brings it back in any other browser, which is what
// someone who started inside Instagram's in-app browser needs.
import { aiPickFor, aiSection, signupAiOn } from './signup-ai.ts';
import { SIGNUP_COOKIE } from '../domain/signup.ts';
import type { Locale } from '../lib/i18n.ts';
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
import { SCHEMES, FAMILIES, FAMILY_INFO, FAMILY_PALETTES, isFamily, recommendFamilies, starterScheme, type Family } from '../domain/families.ts';
import { luminance } from '../domain/design.ts';
import { PRESETS, TRADES, uniqueNames, type Trade } from '../domain/presets.ts';
import { parsePriceList } from '../domain/price-list.ts';
import {
  CHECKLIST, CODE_MINUTES, DPA_DATE, DPA_VERSION, PLACES, SignupError, TERMS_VERSION, cancelEmailCode, checkSlug, codePending, confirmEmailCode, createDraft, draftSpec, emailResumeLink, findDraft, redeemDraftLink,
  hasGaps, isProved, openShifts, presetLook, presetServices, presetTeam, publishDraft, reconcileTeam, reviewKey, saveDraftServices, saveDraftStep, saveDraftTeam, sendEmailCode, teamGaps, setDraftEmail, suggestSlug, unreviewed, useToken,
  type ChecklistItem, type Draft, type DraftBusiness, type DraftLook, type DraftPerson, type DraftService, type DraftTeam, type Place, type TeamGaps,
} from '../domain/signup.ts';
import { sql } from '../db.ts';
import { invalidateTenantCache, tenantBaseUrl, type Tenant } from '../domain/tenants.ts';
import type { Service, Staff } from '../domain/bookings.ts';
import { formatMoney } from '../lib/time.ts';
import { displayPhone, sitePage } from './layout.ts';
import { photos, renderPage } from './sections.ts';
import { tr } from './admin/layout.ts';
import { ASSET_VERSION } from './layout.ts';
import { wordmark } from './brand.ts';
import { afterSignupProof, googleButton } from './google.ts';
import { TRIAL_DAYS } from '../domain/plans.ts';

const COOKIE = SIGNUP_COOKIE;
/**
 * The steps shown at the top, short enough for a phone. The checklist's pages belong to the fourth (review);
 * the fifth is the publish page, where the site really goes online. A draft's own stages are still 1 to 4.
 */
const STEPS = [['Conta', 'Account'], ['Negócio', 'Business'], ['Estilo', 'Style'], ['Rever', 'Review'], ['Publicar', 'Publish']] as const;
type Page = 1 | 2 | 3 | 4 | ChecklistItem | 'publicar';
const NAMED = [...CHECKLIST, 'publicar'] as const;
const WEEKDAYS: [number, string, string][] = [[1, 'Segunda', 'Monday'], [2, 'Terça', 'Tuesday'], [3, 'Quarta', 'Wednesday'], [4, 'Quinta', 'Thursday'], [5, 'Sexta', 'Friday'], [6, 'Sábado', 'Saturday'], [0, 'Domingo', 'Sunday']];
const MAX_PEOPLE = 8, MAX_SERVICES = 25, MAX_PHOTOS = 8;

/** A page on the platform domain. `wizard` pages use the platform design system on top of the dashboard's forms. */
export function platformPage(ctx: Ctx, o: { title: string; body: SafeHtml; status?: number; scripts?: string[]; headers?: Record<string, string>; nav?: SafeHtml; noindex?: boolean; home?: string; wizard?: boolean; languageSwitch?: SafeHtml }): Reply {
  const l = ctx.locale;
  const other = l === 'pt' ? 'en' : 'pt';
  const languageQuery = new URLSearchParams(ctx.query);
  languageQuery.set('lang', other);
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
<header class="platform-bar">${o.wizard ? wordmark(o.home ?? '/') : html`<a class="platform-name" href="${o.home ?? '/'}">${config.platformName}</a>`}
  <nav>${o.nav ?? html`<a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a>`} ${o.languageSwitch ?? html`<a href="?${languageQuery.toString()}" hreflang="${other}">${other === 'en' ? 'English' : 'Português'}</a>`}</nav></header>
<main class="platform-main" id="main">${o.body}</main>
${o.wizard && (ctx.path === '/recuperar' || ctx.path === '/entrar' || ctx.path === '/criar/1' || ctx.path === '/criar/inicio' || ctx.path === '/entrar/google/callback') ? html`<footer class="access-links"><a href="/privacidade">${tr(l,'Privacidade','Privacy')}</a><a href="/termos">${tr(l,'Termos','Terms')}</a><a href="mailto:${config.contactEmail || 'ola@marcame.pt'}">${tr(l,'Ajuda','Help')}</a></footer>` : ''}
${(o.scripts ?? []).map((src) => html`<script src="${src}?v=${ASSET_VERSION}" defer></script>`)}
</body>
</html>`;
  return htmlReply(page, o.status ?? 200, { 'cache-control': 'private, no-store', ...(o.headers ?? {}) });
}

function stage(page: Page): 1 | 2 | 3 | 4 {
  return typeof page === 'number' ? page : page === 'fotos' && config.siteFamiliesEnabled ? 3 : 4;
}

function progress(ctx: Ctx, page: Page, reached: number): SafeHtml {
  const l = ctx.locale;
  const now = page === 'publicar' ? 5 : stage(page);
  return html`<ol class="wizard-steps" aria-label="${tr(l, 'Passos', 'Steps')}">${STEPS.map(([pt, en], i) => {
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
  1: ['Crie o site do seu negócio', 'Create your business website'],
  2: ['O seu negócio', 'Your business'],
  3: ['Escolha um começo', 'Pick a starting point'],
  4: ['Reveja o seu site', 'Review your site'],
};
const titleOf = (page: Page): [string, string] => (typeof page === 'number' ? STAGE_TITLES[page] : PAGE_TITLES[page]);

/** One page of the sign-up: progress, title, its form and the buttons. */
function stepPage(ctx: Ctx, d: Draft | null, page: Page, inner: SafeHtml, opts: { errors?: Record<string, string>; multipart?: boolean; submit?: string; scripts?: string[]; intro?: SafeHtml | string; notice?: SafeHtml | ''; back?: string; status?: number; actionQuery?: string; languageSwitch?: SafeHtml; title?: [string, string]; before?: SafeHtml | ''; after?: SafeHtml | '' } = {}): Reply {
  const l = ctx.locale;
  const errors = opts.errors ?? {};
  const [pt, en] = opts.title ?? titleOf(page);
  const back = opts.back ?? (typeof page === 'number' ? (page > 1 ? `/criar/${page - 1}` : '') : '/criar/4');
  const body = html`${d?.assisted_by ? html`<p class="flash flash-reminder">${tr(l, `Criação assistida por ${d.assisted_by}. O responsável não escolhe palavra-passe agora: recebe um email para a escolher.`, `Assisted sign-up by ${d.assisted_by}. The owner doesn’t choose a password now: they get an email to choose one.`)} <a href="/ops">/ops</a></p>` : ''}
  ${progress(ctx, page, d?.step ?? 1)}
  <h1 class="mc-h1">${tr(l, pt, en)}</h1>
  ${opts.intro ? html`<p class="wizard-intro">${opts.intro}</p>` : ''}
  ${opts.notice ?? ''}
  ${errorsBox(ctx, errors)}
  ${opts.before ?? ''}
  <form method="post" action="/criar/${page}${opts.actionQuery ?? ''}" class="form wizard-form" ${opts.multipart ? raw('enctype="multipart/form-data"') : ''}>
    ${inner}
    <p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
    <div class="sticky-actions${page === 'publicar' ? ' is-static' : ''}">
      <button class="mc-btn mc-btn-lg" type="submit">${opts.submit ?? tr(l, 'Continuar', 'Continue')}</button>
      ${back ? html`<a class="mc-btn mc-btn-quiet" href="${back}">${tr(l, 'Voltar', 'Back')}</a>` : ''}
    </div>
  </form>
  ${opts.after ?? ''}
  ${page === 1 ? html`<p class="signup-terms">${tr(l, `Ao publicar, tem ${TRIAL_DAYS} dias grátis. Não precisa de cartão.`, `Your ${TRIAL_DAYS}-day free trial starts when you publish. No card needed.`)}</p>` : ''}`;
  const entry = page === 1 && config.siteFamiliesEnabled ? html`<div class="signup-entry">
    <div>${body}</div>
    <figure>
      <img src="/static/img/home/casa-noir-${l}-wide.webp?v=${ASSET_VERSION}" loading="lazy" alt="" width="1200" height="750">
      <figcaption>${tr(l, 'Casa Lume · Exemplo de um site com marcações', 'Casa Lume · Example of a website with booking')}</figcaption>
    </figure>
  </div>` : body;
  return platformPage(ctx, { title: tr(l, pt, en), body: entry, status: opts.status ?? (Object.keys(errors).length ? 422 : 200), scripts: opts.scripts, wizard: true, noindex: true, languageSwitch: opts.languageSwitch });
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
  const token = await redeemDraftLink(ctx.params.token);
  const d = token ? await findDraft(token) : null;
  // Links are only sent to confirmed emails. One from before codes existed still brings its answers back, to confirm the email first.
  if (!token || !d || (!isProved(d) && !d.data.business)) {
    return platformPage(ctx, { status: 404, wizard: true, noindex: true, title: tr(l, 'Link expirado', 'Link expired'), body: html`<h1 class="mc-h1">${tr(l, 'Este link já não funciona', 'This link no longer works')}</h1>
      <p>${tr(l, 'Os rascunhos ficam guardados 7 dias. Se já publicou o site, entre no painel.', 'Drafts are kept for 7 days. If you already published your site, sign in to the dashboard.')}</p>
      <p class="mc-row"><a class="mc-btn" href="/criar/1">${tr(l, 'Começar de novo', 'Start again')}</a> <a class="mc-btn mc-btn-secondary" href="/entrar">${tr(l, 'Entrar no painel', 'Sign in')}</a></p>` });
  }
  return redirect(resumePath(d), 303, { 'set-cookie': cookie(COOKIE, token, { maxAge: 7 * 86400, secure: isSecureRequest(ctx.req) }) });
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
  // The home page posts here; opening the address again (a bookmark, the address bar) just starts or resumes.
  if (ctx.params.step === 'inicio') return redirect('/criar', 302);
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
    case 'equipa': return stepTeam(ctx, d!, { ...teamGapErrors(d!, ctx.locale), ...errors }, undefined, 200);
    case 'fotos': return stepPhotos(ctx, d!, errors);
    case 'local': return stepPlace(ctx, d!, errors, values);
    case 'publicar': return hasGaps(teamGaps(d!.data)) ? redirect('/criar/4', 302) : stepPublish(ctx, d!, errors, values);
  }
}

export async function signupSave(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  await enforceRateLimit(`signup:${ctx.ip}`, 120, 600);
  if (ctx.params.step === 'inicio' && config.siteFamiliesEnabled) {
    const body = await readBody(ctx);
    const brief = String(body.brief ?? '').trim();
    if (brief.length > 300) throw new HttpError(400, tr(ctx.locale, 'Use até 300 caracteres.', 'Use up to 300 characters.'));
    const existing = await findDraft(ctx.cookies[COOKIE]);
    if (existing && existing.step >= 2) {
      if (brief) await saveDraftStep(existing, { brief, briefLocale: ctx.locale }, existing.step);
      return redirect(brief ? '/criar/2' : resumePath(existing), 303);
    }
    return stepEmail(ctx, existing, {}, { brief, email: existing?.code_email ?? existing?.email ?? '' });
  }
  const page = pageOf(ctx.params.step);
  if (!page) throw new HttpError(404, 'Not found');
  const d = await findDraft(ctx.cookies[COOKIE]);
  if (stage(page) > 1 && (!d || stage(page) > d.step)) return redirect('/criar', 303);
  if (page === 'equipa' || page === 'fotos') return saveWithPhotos(ctx, d!, page);
  const body = await readBody(ctx);
  if (String(body.website ?? '')) return redirect('/criar', 303); // the honeypot: bots fill every field

  if (page === 1) return saveEmail(ctx, d, body);
  if (page === 2) {
    const errs = new FieldErrors();
    const b = readBusiness(body, d!, errs);
    if (errs.errors.public_email) errs.errors.public_email = tr(ctx.locale, 'Escreva um email válido, por exemplo ola@exemplo.pt, ou deixe vazio.', 'Enter a valid email, for example hello@example.com, or leave it empty.');
    const brief = body.brief === undefined ? d!.data.brief : str(body, 'brief', errs, { max: 300, required: false });
    if (!errs.ok) return stepBusiness(ctx, d!, errs.errors, body);
    // A new or changed trade starts from that trade's services, hours and look.
    const fresh = d!.data.business?.trade !== b.trade;
    await saveDraftStep(d!, {
      business: b, brief, briefLocale: brief === d!.data.brief ? d!.data.briefLocale ?? ctx.locale : ctx.locale,
      ...(fresh ? { services: presetServices(b.trade), servicesRev: (d!.data.servicesRev ?? 0) + 1, team: presetTeam(b.trade, b.owner_name), look: { ...presetLook(b.trade), ...keepPhotos(d!.data.look) }, ai: undefined, checked: [] } : {}),
      ...(d!.data.slug ? {} : { slug: suggestSlug(b.name) }),
    }, 3);
    return redirect('/criar/3', 303);
  }
  if (page === 3) {
    const theme = directionOf(body.theme);
    const palette = DIRECTION_INFO[theme].palettes.includes(String(body.palette)) ? String(body.palette) : DIRECTION_INFO[theme].palettes[0];
    const before = d!.data.look ?? presetLook(d!.data.business!.trade);
    if (body.family !== undefined) {
      if (!config.siteFamiliesEnabled || !isFamily(body.family) || !SCHEMES.includes(String(body.palette))) throw new HttpError(400, tr(ctx.locale, 'Escolha um dos temas apresentados.', 'Choose one of the themes shown.'));
      await saveDraftStep(d!, { look: { ...before, family: body.family, scheme: String(body.palette) }, ai: undefined }, 4);
    } else {
      await saveDraftStep(d!, { look: { ...before, family: undefined, scheme: undefined, theme, palette }, ai: undefined }, 4);
    }
    return redirect('/criar/4', 303);
  }
  if (page === 'servicos') {
    if (body.action === 'paste') return pastePriceList(ctx, d!, body);
    const errs = new FieldErrors();
    const origins: string[] = [];
    const services = readServices(body, d!, errs, ctx.locale, origins);
    if (!errs.ok) return stepServices(ctx, d!, errs.errors, { submitted: body });
    // Renamed services keep who does them; what this leaves without anyone is shown on the checklist.
    const saved = await saveDraftServices(d!, services, origins, Number(body.rev));
    if (saved === 'stale') {
      // The rows were made from a list that has changed since: which row is which saved service is no longer known.
      return stepServices(ctx, d!, { _: tr(ctx.locale, 'Os serviços foram alterados noutra janela entretanto. Nada foi guardado. Confira a lista abaixo e guarde outra vez: quem faz cada serviço mantém-se para os serviços com o mesmo nome.', 'The services were changed in another window in the meantime. Nothing was saved. Check the list below and save again: who does each service is kept for services with the same name.') }, { submitted: body, rematch: true });
    }
    return redirect('/criar/4?ok=servicos', 303);
  }
  if (page === 'local') {
    const errs = new FieldErrors();
    const place = readPlace(body, d!, errs, ctx.locale);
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
/** POST /criar/1. `action`: send a code (the default), `resend` it, `verify` it, or `cancel` a change of email. */
async function saveEmail(ctx: Ctx, d: Draft | null, body: Record<string, unknown>): Promise<Reply> {
  const l = ctx.locale;
  const action = String(body.action ?? '');
  if (action === 'verify') return verifyCode(ctx, d, body);
  if (action === 'another') {
    if (!d?.email_verified_at || !d.email || d.assisted_by || d.step !== 2 || d.data.business) return redirect('/criar');
    await emailResumeLink(d.email, ctx.cookies[COOKIE], l);
    return redirect('/criar/2');
  }
  if (action === 'cancel') {
    if (d && isProved(d)) await cancelEmailCode(d);
    return redirect(resumePath(d), 303);
  }
  if (action === 'resend' && !codePending(d)) return redirect('/criar/1', 303);
  const errs = new FieldErrors();
  const email = action === 'resend' ? d!.code_email! : (emailField(body, 'email', errs, true) ?? '').toLowerCase();
  if (!errs.ok) return stepEmail(ctx, d, errs.errors, body);

  const text = String(body.brief ?? '').trim().slice(0, 300);
  const briefOf = (draft: Draft) => (text ? { brief: text, briefLocale: text === draft.data.brief ? draft.data.briefLocale ?? l : l } : {});
  // The founder is there with the owner: no code. The owner confirms the email from the welcome message.
  if (d?.assisted_by) {
    await setDraftEmail(d, email);
    await saveDraftStep(d, briefOf(d), 2);
    return redirect('/criar/2', 303);
  }
  // Already confirmed, and not changing.
  if (d && isProved(d) && d.email === email) {
    if (codePending(d)) await cancelEmailCode(d);
    await saveDraftStep(d, briefOf(d), 2);
    return redirect('/criar/2', 303);
  }

  const waiting = codePending(d) && d.code_email === email && Date.now() - d.code_sent_at!.getTime() < 60_000;
  if (!waiting && !((await rateLimit(`signup-code-ip:${ctx.ip}`, 30, 3600)) && (await rateLimit(`signup-code:${email}`, 5, 3600)))) {
    return { ...stepEmail(ctx, d, { _: tr(l, 'Já pediu vários códigos. Tente de novo daqui a uma hora.', 'You’ve asked for several codes. Try again in an hour.') }, { email, brief: text }), status: 429 };
  }
  const headers: Record<string, string> = {};
  let token = ctx.cookies[COOKIE];
  if (!d) {
    await enforceRateLimit(`signup-new:${ctx.ip}`, 20, 3600);
    const created = await createDraft(ctx.ip);
    d = created.draft;
    token = created.token;
    headers['set-cookie'] = cookie(COOKIE, token, { maxAge: 7 * 86400, secure: isSecureRequest(ctx.req) });
  }
  if (text) await saveDraftStep(d, briefOf(d), 1);
  const sent = waiting ? 'cooldown' : await sendEmailCode(token, email, l);
  if (sent === 'gone') return redirect('/criar', 303);
  if (sent === 'failed') {
    const page = stepEmail(ctx, d, { _: tr(l, 'Não conseguimos enviar o email. Confira o endereço e tente de novo.', 'We couldn’t send the email. Check the address and try again.') }, { email, brief: text });
    return { ...page, headers: { ...page.headers, ...headers } };
  }
  return redirect(`/criar/1${sent === 'cooldown' ? '?codigo=espera' : action === 'resend' ? '?codigo=novo' : ''}`, 303, headers);
}

async function verifyCode(ctx: Ctx, d: Draft | null, body: Record<string, unknown>): Promise<Reply> {
  const l = ctx.locale;
  const token = ctx.cookies[COOKIE];
  const restart = () => stepEmail(ctx, null, { _: tr(l, 'Este código já não serve. Se acabou de confirmar o email, use o link que lhe enviámos; se não, peça outro código.', 'This code no longer works. If you just confirmed your email, use the link we sent you; if not, ask for another code.') }, {});
  if (!d) return restart();
  if (!codePending(d)) return redirect(resumePath(d), 303);
  await enforceRateLimit(`signup-verify:${ctx.ip}`, 60, 3600);
  const code = String(body.code ?? '').replace(/\D/g, '');
  if (code.length !== 6) return stepCode(ctx, d, { code: tr(l, 'Escreva os 6 números do código.', 'Enter the 6 digits of the code.') });
  const r = await confirmEmailCode(token, code);
  if (r.ok) {
    if (!r.draft.data.business && r.draft.step === 2) return afterSignupProof(ctx, r.draft.email!, r.token);
    // Keep an in-progress site at its current step after an email change.
    await emailResumeLink(r.draft.email!, r.token, l);
    return redirect(resumePath(r.draft), 303, { 'set-cookie': cookie(COOKIE, r.token, { maxAge: 7 * 86400, secure: isSecureRequest(ctx.req) }) });
  }
  if (r.reason === 'gone') return restart();
  return stepCode(ctx, d, { code: r.reason === 'expired' ? tr(l, 'Este código expirou. Peça outro abaixo.', 'This code has expired. Ask for another below.')
    : r.reason === 'locked' ? tr(l, 'Demasiadas tentativas. Peça outro código abaixo.', 'Too many tries. Ask for another code below.')
    : r.left === 1 ? tr(l, 'Código errado. Resta uma tentativa.', 'Wrong code. One try left.')
    : tr(l, `Código errado. Restam ${r.left} tentativas.`, `Wrong code. ${r.left} tries left.`) });
}

/** The first step while a code is being waited for. */
function stepCode(ctx: Ctx, d: Draft, errors: Record<string, string>): Reply {
  const l = ctx.locale;
  const state = ctx.query.get('codigo');
  const note = Object.keys(errors).length ? '' : state === 'novo' ? tr(l, 'Enviámos um código novo. O anterior já não funciona.', 'We sent a new code. The previous one no longer works.')
    : state === 'espera' ? tr(l, 'Já lhe enviámos um código. Pode pedir outro um minuto depois do último.', 'We already sent you a code. You can ask for another one minute after the last.') : '';
  const action = (name: string, label: string) => html`<form method="post" action="/criar/1"><input type="hidden" name="action" value="${name}"><button class="mc-btn mc-btn-quiet" type="submit">${label}</button></form>`;
  return stepPage(ctx, d, 1, html`
    <input type="hidden" name="action" value="verify">
    <label>${tr(l, 'Código de 6 dígitos', '6-digit code')}<input class="code-input" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required autofocus ${errors.code ? raw('aria-invalid="true"') : ''}>${fieldErr(ctx, errors, 'code')}
      <small>${tr(l, `Válido durante ${CODE_MINUTES} minutos. Se não o encontrar, veja no spam.`, `Valid for ${CODE_MINUTES} minutes. If you can’t find it, check your spam.`)}</small></label>`, {
    errors, title: ['Confirme o seu email', 'Confirm your email'], submit: tr(l, 'Confirmar', 'Confirm'),
    intro: html`${tr(l, 'Enviámos um código para', 'We sent a code to')} <strong>${d.code_email}</strong>.`,
    notice: note ? html`<p class="mc-notice" role="status">${note}</p>` : '',
    after: html`<div class="code-actions">${action('resend', tr(l, 'Enviar outro código', 'Send another code'))}
      <a class="mc-btn mc-btn-quiet" href="/criar/1?alterar=1">${tr(l, 'Corrigir o email', 'Correct the email')}</a>
      ${isProved(d) ? action('cancel', tr(l, `Manter ${d.email}`, `Keep ${d.email}`)) : ''}</div>`,
  });
}

function stepEmail(ctx: Ctx, d: Draft | null, errors: Record<string, string>, values?: Record<string, unknown>): Reply {
  const l = ctx.locale;
  if (!values && codePending(d) && ctx.query.get('alterar') !== '1') return stepCode(ctx, d, errors);
  const value = String(values?.email ?? d?.code_email ?? d?.email ?? '');
  const brief = String(values?.brief ?? d?.data.brief ?? '');
  // The text written on the home page: shown, so nobody wonders whether to write it again. It is edited on the next page.
  const showBrief = config.siteFamiliesEnabled && !!brief.trim();
  // Until the email is in, that text lives only in this form: changing language posts it again instead of losing it.
  const other = l === 'pt' ? 'en' : 'pt';
  const languageSwitch = showBrief && brief !== d?.data.brief
    ? html`<form class="language-switch" method="post" action="/criar/inicio?lang=${other}"><input type="hidden" name="brief" value="${brief}"><button class="linklike">${other === 'en' ? 'English' : 'Português'}</button></form>`
    : undefined;
  const inner = html`
    <input type="hidden" name="brief" value="${brief}">
    <label>Email<input name="email" type="email" value="${value}" required autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false">${fieldErr(ctx, errors, 'email')}
      <small>${tr(l, 'O email é privado. Serve para entrar no painel e receber avisos de marcações.', 'Your email stays private. Use it to sign in and receive booking alerts.')}</small></label>`;
  return stepPage(ctx, d, 1, inner, {
    errors, languageSwitch,
    title: d?.assisted_by ? ['Email do responsável', 'Owner email'] : d && isProved(d) ? ['Email de acesso', 'Sign-in email'] : undefined,
    submit: !d?.assisted_by && !(d && isProved(d)) ? tr(l,'Enviar código','Send code') : undefined,
    intro: d?.assisted_by ? tr(l, 'O email do responsável. Quando publicar, recebe um link para escolher a palavra-passe.', 'The owner’s email. When you publish, they get a link to choose their password.')
      : d && isProved(d) ? tr(l, `Confirmou ${d.email}. Se o mudar, enviamos um código para o novo endereço.`, `You confirmed ${d.email}. If you change it, we’ll send a code to the new address.`)
      : !d && config.googleClientId && config.googleClientSecret ? tr(l, 'Use a sua conta Google ou receba um código por email.', 'Use Google or get a code by email.')
      : tr(l, 'Enviamos-lhe um código de 6 dígitos para confirmar o email.', 'We’ll send you a 6-digit code to confirm your email.'),
    // Google starts a new draft, so it is offered only where there is none to lose.
    before: d && (isProved(d) || d.data.business) ? '' : googleButton(ctx, 'signup', brief),
    notice: html`${showBrief ? html`<div class="mc-notice brief-kept"><div>
        <p><strong>${tr(l, 'Já temos o seu texto.', 'We have your text.')}</strong> ${tr(l, 'Não precisa de o escrever outra vez; pode alterá-lo no próximo passo.', 'No need to write it again; you can edit it in the next step.')}</p>
        <blockquote>${brief}</blockquote></div></div>` : ''}`,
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
    // A form opened before this field existed doesn't send it: what was saved stays.
    public_email: body.public_email === undefined ? before?.public_email ?? '' : emailField(body, 'public_email', errs, false) ?? '',
    // Asked later, on «Onde atende»: kept if this step is done again.
    place: before?.place ?? 'studio', address: before?.address ?? '', postal_code: before?.postal_code ?? '', instagram: before?.instagram ?? '',
  };
}

function stepBusiness(ctx: Ctx, d: Draft, errors: Record<string, string>, values?: Record<string, unknown>): Reply {
  const l = ctx.locale;
  const b = (values ?? d.data.business ?? {}) as Partial<DraftBusiness> & Record<string, unknown>;
  const v = (k: string) => String(b[k] ?? '');
  const sameWa = values ? values.whatsapp_same === 'on' : !!b.whatsapp && b.whatsapp === b.phone;
  // The public email has autocomplete off: the browser would fill in the private one.
  const inner = html`
    <label>${tr(l, 'Nome do negócio', 'Business name')}<input name="name" value="${v('name')}" maxlength="80" required autocomplete="organization">${fieldErr(ctx, errors, 'name')}</label>
    <fieldset><legend>${tr(l, 'O que faz', 'What you do')}</legend>
      <div class="trade-choices">${TRADES.map((k) => html`<label class="choice trade-choice"><input type="radio" name="trade" value="${k}" ${v('trade') === k ? 'checked' : ''} required> ${tr(l, PRESETS[k].pt, PRESETS[k].en)}</label>`)}</div>
      ${fieldErr(ctx, errors, 'trade')}
    </fieldset>
    <label>${tr(l, 'Localidade', 'Town')}<input name="city" value="${v('city')}" maxlength="60" required autocomplete="address-level2">${fieldErr(ctx, errors, 'city')}</label>
    ${config.siteFamiliesEnabled ? html`<label>${tr(l, 'Apresentação do site (opcional)', 'Website introduction (optional)')}<textarea name="brief" rows="3" maxlength="300">${String(values?.brief ?? d.data.brief ?? '')}</textarea>
      <small>${tr(l, 'Este texto aparece no topo do seu site. Pode alterá-lo no editor.', 'This text appears at the top of your website. You can change it in the editor.')}</small>${fieldErr(ctx, errors, 'brief')}</label>` : ''}
    <label>${tr(l, 'O seu nome', 'Your name')}<input name="owner_name" value="${v('owner_name')}" maxlength="80" required autocomplete="name">${fieldErr(ctx, errors, 'owner_name')}</label>
    <label>${tr(l, 'Telefone para os clientes', 'Phone for customers')}<input name="phone" value="${v('phone')}" type="tel" required autocomplete="tel">${fieldErr(ctx, errors, 'phone')}</label>
    <label class="check"><input type="checkbox" name="whatsapp_same" ${sameWa ? 'checked' : ''}> ${tr(l, 'Também é o meu WhatsApp', 'It’s my WhatsApp too')}</label>
    <label class="wa-other">${tr(l, 'WhatsApp, se for outro número', 'WhatsApp, if it’s another number')}<input name="whatsapp" value="${sameWa ? '' : v('whatsapp')}" type="tel" autocomplete="off">${fieldErr(ctx, errors, 'whatsapp')}</label>
    <label>${tr(l, 'Email público para os clientes (opcional)', 'Public email for customers (optional)')}<input name="public_email" value="${v('public_email')}" type="email" maxlength="254" autocomplete="off" inputmode="email" autocapitalize="off" spellcheck="false" ${errors.public_email ? raw('aria-invalid="true"') : ''}>${fieldErr(ctx, errors, 'public_email')}
      <small>${tr(l, 'Aparece no site. Se deixar vazio, o site não mostra nenhum email. O email com que entra no painel fica privado.', 'Shown on your site. If you leave it empty, the site shows no email. The email you sign in with stays private.')}</small></label>`;
  return stepPage(ctx, d, 2, inner, { errors, submit: tr(l, 'Ver o meu site', 'See my site'), intro: config.siteFamiliesEnabled
    ? tr(l, 'A seguir vê o seu site já com estes dados e escolhe o estilo e as cores. A morada, os preços e a equipa vêm depois.', 'Next you see your site with these details and pick its style and colours. The address, prices and team come later.')
    : tr(l, 'Com isto fazemos três propostas do seu site. A morada e o resto vêm depois.', 'With this we make three proposals of your site. The address and the rest come later.') });
}

// --- 3: three proposals -------------------------------------------------------------------
function nudgesOf(ctx: Ctx): Nudge[] {
  return String(ctx.query.get('ajuste') ?? '').split(',').filter((n): n is Nudge => (NUDGES as readonly string[]).includes(n)).slice(-6);
}

const NUDGE_LABELS: Record<Nudge, [string, string]> = {
  calmo: ['Mais calmo', 'Calmer'], forte: ['Mais forte', 'Bolder'], claro: ['Mais claro', 'Lighter'], escuro: ['Mais escuro', 'Darker'],
};

function signupFamilyProposals(d: Draft, nudges: Nudge[]) {
  const b = d.data.business!, look = d.data.look ?? presetLook(b.trade);
  const picks = recommendFamilies({ type: PRESETS[b.trade].business_type, photos: new Set([look.cover, ...look.photos].filter(Boolean)).size, services: d.data.services?.length ?? 0, staff: d.data.team?.people.length ?? 1 });
  const strength: Record<Family, number> = { aura: 0, sereno: 0, studio: 1, linha: 1, editorial: 2, noir: 3, tipo: 1, future: 3, muse: 2, forma: 1 };
  const count = (n: Nudge) => nudges.filter((v) => v === n).length;
  const bold = count('forte') - count('calmo'), dark = count('escuro') - count('claro');
  const choices = FAMILIES.map((family) => {
    const rank = picks.findIndex((p) => p.family === family);
    const initial = starterScheme(family, PRESETS[b.trade].business_type);
    const palettes = FAMILY_INFO[family].palettes.map((palette, i) => ({ palette, score: (palette === initial ? 0 : -(i + 1) * 0.01) - dark * 4 * luminance(FAMILY_PALETTES[palette].bg) }));
    const best = palettes.sort((a, b) => b.score - a.score)[0];
    return { family, palette: best.palette, score: (rank < 0 ? 0 : 3 - rank) + bold * strength[family] + best.score };
  });
  return choices.sort((a, b) => b.score - a.score).slice(0, 3);
}

async function familyCreator(ctx: Ctx, d: Draft): Promise<Reply> {
  const l = ctx.locale, name = d.data.business!.name;
  const choices = signupFamilyProposals(d, nudgesOf(ctx));
  const asked = ctx.query.get('familia');
  const saved = d.data.look;
  const family = isFamily(asked) ? asked : d.step >= 4 && saved?.family ? saved.family : choices[0].family;
  const info = FAMILY_INFO[family];
  const preferred = ctx.query.get('cores') ?? (saved?.family === family ? saved.scheme : undefined);
  const palette = preferred && SCHEMES.includes(preferred) ? preferred : choices.find((item) => item.family === family)?.palette ?? info.palettes[0];
  const preview = `/criar/previa?familia=${family}&cores=${palette}`;
  const phone = ctx.query.get('vista') === 'mobile';
  const view = phone ? '&vista=mobile' : '';
  // Keep the owner's chosen colours when comparing compositions, never a default from another family.
  const explicit = ctx.query.get('cores');
  const sameColours = explicit && SCHEMES.includes(explicit) ? `&cores=${explicit}` : '';
  function option(f: Family) {
    const item = FAMILY_INFO[f];
    return html`<a class="creator-option option-${f}" href="/criar/3?familia=${f}${sameColours}${view}" ${f === family ? html`aria-current="true"` : ''}>${tr(l, item.pt, item.en)}</a>`;
  }
  const featured = [...new Set([...info.palettes, palette])];
  const device = (mobile: boolean) => html`<a href="/criar/3?familia=${family}${sameColours}${mobile ? '&vista=mobile' : ''}" ${phone === mobile ? html`aria-current="true"` : ''}>${mobile ? tr(l,'Telemóvel','Phone') : tr(l,'Computador','Desktop')}</a>`;
  function paletteLink(key: string) {
    const colours = FAMILY_PALETTES[key];
    return html`<a href="/criar/3?familia=${family}&amp;cores=${key}${view}" ${key === palette ? html`aria-current="true"` : ''}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="${colours.bg}"/><path d="M8 0a8 8 0 0 1 0 16Z" fill="${colours.accent}"/></svg>
      ${tr(l, colours.pt, colours.en)}</a>`;
  }
  const body = html`${progress(ctx, 3, d.step)}
  <section class="creator">
    <h1>${tr(l, 'Um estilo para', 'A style for')} <span>${name}</span></h1>
    <div class="creator-workbench"><aside class="creator-picker">
      <h2>${tr(l, 'Sugestões para si', 'Suggested for you')}</h2>
      <nav class="creator-options" aria-label="${tr(l,'Temas sugeridos','Suggested themes')}">${choices.map(({family: f}) => option(f))}</nav>
      <details class="creator-more"><summary>${tr(l, 'Mais estilos', 'More styles')}${choices.some(c => c.family === family) ? '' : ' · ' + tr(l,info.pt,info.en)}</summary>
        <div class="creator-options">${FAMILIES.filter(f => !choices.some(c => c.family === f)).map(option)}</div></details>
    </aside>
    <div class="creator-stage"><header><strong>${tr(l,info.pt,info.en)}</strong>
      <nav class="creator-device" aria-label="${tr(l,'Pré-visualização','Preview')}">${device(false)}${device(true)}</nav>
      <a href="${preview}${view}">${tr(l,'Ver em grande','Full preview')} ↗</a></header>
      <div class="creator-canvas" ${phone ? html`data-phone` : ''}><iframe src="${preview}&amp;moldura=1" title="${tr(l,'Pré-visualização de','Preview of')} ${name}"></iframe></div>
      <div class="creator-settings">
      <h2 class="creator-palette-label">${tr(l,'Paleta','Palette')}</h2>
      <nav class="creator-palettes" aria-label="${tr(l,'Paleta','Palette')}">${featured.map(paletteLink)}</nav>
      <details class="creator-extra"><summary>${tr(l,'Mais cores','More colours')}</summary>
        <div class="creator-colours">${SCHEMES.filter(k => !featured.includes(k)).map(paletteLink)}</div>
      </details>
      <a class="creator-photos" href="/criar/fotos?familia=${family}&amp;cores=${palette}${view}">${tr(l,'Fotografias do negócio','Business photos')} ↗</a>
      </div>
      <footer><span>${tr(l, info.hint_pt, info.hint_en)}<small>${tr(l,'As próximas vagas aparecem quando publicar o horário.', 'Available times appear once you publish your hours.')}</small></span><form method="post" action="/criar/3"><input type="hidden" name="family" value="${family}"><input type="hidden" name="palette" value="${palette}"><button type="submit">${tr(l,'Usar este estilo','Use this style')} →</button></form></footer>
    </div></div>
  </section>${await aiSection(ctx,d)}<p class="wizard-aside"><a href="/criar/2">${tr(l,'Voltar','Back')}</a></p>`;
  return platformPage(ctx, { title: tr(l,'Escolher estilo','Choose a style'), body, wizard:true, noindex:true, scripts: signupAiOn() ? ['/static/js/signup-ai.js'] : [] });
}

async function stepProposals(ctx: Ctx, d: Draft): Promise<Reply> {
  const l = ctx.locale;
  ctx.framesOwnOrigin = true;
  if (config.siteFamiliesEnabled) return familyCreator(ctx, d);
  const b = d.data.business!;
  const nudges = nudgesOf(ctx);
  const look = d.data.look;
  const three = proposals(PRESETS[b.trade].direction, nudges).map(({ direction, palette }) => ({
      info: DIRECTION_INFO[direction], pal: PALETTES[palette], key: direction, palette, field: 'theme', query: 'tema', current: look && directionOf(look.theme) === direction && look.palette === palette,
    }));
  const href = (n: Nudge) => `/criar/3?ajuste=${[...nudges, n].join(',')}`;
  const body = html`${progress(ctx, 3, d.step)}
  <h1 class="mc-h1">${tr(l, STAGE_TITLES[3][0], STAGE_TITLES[3][1])}</h1>
  <p class="wizard-intro">${tr(l, `Três propostas para ${b.name}, com os seus serviços. Escolha uma: tudo se muda depois.`, `Three proposals for ${b.name}, with your services. Pick one: everything can change later.`)}</p>
  <ol class="proposals" id="propostas">${three.map((p, i) => {
    const { info, pal } = p;
    const q = `${p.query}=${p.key}&cores=${p.palette}`;
    const isCurrent = p.current;
    return html`<li class="proposal">
      <div class="proposal-screen"><iframe src="/criar/previa?${q}&amp;moldura=1" title="${tr(l, `Proposta ${i + 1}`, `Proposal ${i + 1}`)}" loading="${i === 0 ? 'eager' : 'lazy'}" tabindex="-1" aria-hidden="true"></iframe></div>
      <div class="proposal-text">
        <h2 class="mc-h3">${tr(l, info.pt, info.en)}${isCurrent ? html` <span class="mc-tag mc-tag-success">${tr(l, 'A atual', 'Current')}</span>` : ''}</h2>
        <p class="mc-hint">${tr(l, info.hint_pt, info.hint_en)} ${tr(l, `Cores: ${pal.pt.toLowerCase()}.`, `Colours: ${pal.en.toLowerCase()}.`)}</p>
      </div>
      <form method="post" action="/criar/3" class="proposal-actions">
        <input type="hidden" name="${p.field}" value="${p.key}"><input type="hidden" name="palette" value="${p.palette}">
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
  ${await aiSection(ctx, d)}
  <p class="wizard-aside"><a class="mc-btn mc-btn-quiet" href="/criar/2">${tr(l, 'Voltar', 'Back')}</a></p>`;
  return platformPage(ctx, { title: tr(l, STAGE_TITLES[3][0], STAGE_TITLES[3][1]), body, wizard: true, noindex: true, scripts: signupAiOn() ? ['/static/js/signup-ai.js'] : [] });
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
  const family = config.siteFamiliesEnabled && look.family;
  const style = family ? FAMILY_INFO[family] : DIRECTION_INFO[directionOf(look.theme)];
  const colour = family ? FAMILY_PALETTES[look.scheme ?? FAMILY_INFO[family].palettes[0]] : PALETTES[look.palette] ?? PALETTES[style.palettes[0]];
  const done = new Set(d.data.checked ?? []);
  const gaps = teamGaps(d.data);
  const blocked = hasGaps(gaps);
  if (blocked) done.delete('equipa');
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
  <p class="wizard-intro">${tr(l, 'Preenchemos o que é habitual na sua área. Reveja o que quiser: tudo continua a poder mudar no painel.', 'We filled in what’s usual in your trade. Review what you like: everything can still change in the dashboard.')}</p>
  ${ok && (CHECKLIST as readonly string[]).includes(ok) ? html`<p class="mc-notice" role="status">${tr(l, `Guardado: ${PAGE_TITLES[ok as ChecklistItem][0].toLowerCase()}.`, `Saved: ${PAGE_TITLES[ok as ChecklistItem][1].toLowerCase()}.`)}</p>` : ''}
  ${blocked ? html`<p class="flash flash-error" role="alert">${gapText(l, gaps)} ${tr(l, 'Antes de publicar, diga quem faz cada serviço em', 'Before publishing, say who does each service under')} <a href="/criar/equipa">${tr(l, PAGE_TITLES.equipa[0], PAGE_TITLES.equipa[1])}</a>${gaps.unassigned.length ? html`, ${tr(l, 'ou tire o que já não faz em', 'or remove what you no longer offer under')} <a href="/criar/servicos">${tr(l, PAGE_TITLES.servicos[0], PAGE_TITLES.servicos[1])}</a>` : ''}.</p>` : ''}
  <ul class="signup-checklist">${items.map((it) => html`<li class="${done.has(it.key) ? 'is-done' : ''}">
    <a href="/criar/${it.key}">
      <span class="check-mark" aria-hidden="true"></span>
      <span class="check-text"><strong>${tr(l, PAGE_TITLES[it.key][0], PAGE_TITLES[it.key][1])}</strong><span>${it.summary}</span></span>
      <span class="check-state">${blocked && it.key === 'equipa' ? tr(l, 'A corrigir', 'Needs fixing') : done.has(it.key) ? tr(l, 'Revisto', 'Reviewed') : it.optional ? tr(l, 'Opcional', 'Optional') : tr(l, 'Por rever', 'To review')}</span>
    </a></li>`)}
    <li class="is-done"><a href="/criar/3">
      <span class="check-mark" aria-hidden="true"></span>
      <span class="check-text"><strong>${tr(l, 'Estilo', 'Style')}</strong><span>${tr(l, style.pt, style.en)}, ${tr(l, colour.pt.toLowerCase(), colour.en.toLowerCase())}</span></span>
      <span class="check-state">${tr(l, 'Mudar', 'Change')}</span>
    </a></li>
  </ul>
  ${blocked ? '' : html`<p class="mc-hint checklist-next">${tr(l, 'O site ainda não fica online. No próximo passo escolhe o endereço e confirma a publicação.', 'Your site doesn’t go online yet. In the next step you choose its address and confirm.')}</p>`}
  <div class="sticky-actions is-static checklist-actions">
    ${blocked
      ? html`<a class="mc-btn mc-btn-lg" href="/criar/equipa">${tr(l, 'Corrigir equipa e horário', 'Fix team and hours')}</a>`
      : html`<a class="mc-btn mc-btn-lg" href="/criar/publicar">${tr(l, 'Escolher o endereço', 'Choose the address')}</a>`}
    <a class="mc-btn mc-btn-secondary" href="/criar/previa">${tr(l, 'Ver o meu site', 'See my site')}</a>
  </div>`;
  return platformPage(ctx, { title: tr(l, STAGE_TITLES[4][0], STAGE_TITLES[4][1]), body, wizard: true, noindex: true });
}

// --- Services and prices -------------------------------------------------------------------
const quoted = (names: string[]) => names.map((n) => `«${n}»`).join(', ');
/** In words: the services nobody does and the people left with none. Empty when there is nothing to fix. */
function gapText(l: Locale, g: TeamGaps): string {
  const parts: string[] = [];
  if (g.unassigned.length) parts.push(tr(l, `Ninguém faz ${quoted(g.unassigned)}: os clientes não ${g.unassigned.length === 1 ? 'o' : 'os'} poderiam marcar.`, `Nobody does ${quoted(g.unassigned)}: customers could not book ${g.unassigned.length === 1 ? 'it' : 'them'}.`));
  if (g.idle.length) parts.push(tr(l, `${g.idle.join(', ')} ${g.idle.length === 1 ? 'ficou' : 'ficaram'} sem nenhum serviço.`, `${g.idle.join(', ')} ${g.idle.length === 1 ? 'has' : 'have'} no service left.`));
  return parts.join(' ');
}
/** The same gaps as errors on the team form: one line at the top, and one on each person left without a service. */
function teamGapErrors(d: Draft, l: Locale): Record<string, string> {
  const g = teamGaps(d.data);
  if (!hasGaps(g)) return {};
  const errors: Record<string, string> = { _: `${gapText(l, g)} ${tr(l, 'Escolha abaixo quem faz cada serviço e guarde.', 'Choose below who does each service, then save.')}` };
  (d.data.team?.people ?? []).forEach((p, i) => { if (g.idle.includes(p.name)) errors[`services_${i}`] = tr(l, 'Os serviços que fazia foram retirados. Escolha pelo menos um, ou passe a «Todos os serviços».', 'The services they did were removed. Choose at least one, or switch to “Every service”.'); });
  return errors;
}
/** The services in the form. `origins` receives, row for row, the name each one had when the form was made ('' when new). */
function readServices(body: Record<string, unknown>, d: Draft, errs: FieldErrors, locale: Ctx['locale'], origins: string[]): DraftService[] {
  const preset = PRESETS[d.data.business!.trade];
  const categories = [...new Map(preset.services.map((s) => [s.category, s.category_en])).entries()];
  const out: DraftService[] = [];
  origins.length = 0;
  for (let i = 0; i < MAX_SERVICES; i++) {
    const name = String(body[`name_${i}`] ?? '').trim().slice(0, 80);
    if (body[`remove_${i}`] === 'on') continue;
    if (!name) {
      if (body[`duration_${i}`] || body[`price_${i}`]) errs.add(`name_${i}`, 'required');
      continue;
    }
    const duration = Number(body[`duration_${i}`]);
    const priceText = String(body[`price_${i}`] ?? '').replace('€', '').trim();
    const price = Number(priceText.replace(',', '.'));
    if (!(Number.isInteger(duration) && duration >= 5 && duration <= 600)) errs.add(`duration_${i}`, 'invalid');
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(priceText) || price > 10000) errs.add(`price_${i}`, priceText ? 'invalid' : 'required');
    const cat = categories.find(([pt]) => pt === body[`category_${i}`]) ?? categories[0];
    const was = (d.data.services ?? []).find((s) => s.name_pt === name);
    origins.push(String(body[`was_${i}`] ?? '').slice(0, 120));
    out.push({
      name_pt: name, name_en: was?.name_en ?? '', category: cat[0], category_en: cat[1],
      duration_min: Math.round(duration) || 30, price_eur: Math.round(price * 100) / 100 || 0, buffer_min: preset.services[0].buffer_min,
    });
  }
  if (!out.length) errs.add('_', tr(locale, 'Deixe pelo menos um serviço.', 'Keep at least one service.'));
  return uniqueNames(out as never) as unknown as DraftService[];
}

/** «Colar uma lista de preços»: the rows read from the text are shown to check; nothing is saved yet. */
function pastePriceList(ctx: Ctx, d: Draft, submitted: Record<string, unknown>): Reply {
  const text = String(submitted.list ?? '');
  const l = ctx.locale;
  const preset = PRESETS[d.data.business!.trade];
  const parsed = parsePriceList(text.slice(0, 8000), preset.services);
  if (!parsed.length) {
    return stepServices(ctx, d, { _: tr(l, 'Não encontrámos preços nesse texto. Cada linha precisa de um nome e de um preço, por exemplo «Gel 25€ 60min».', 'We found no prices in that text. Each line needs a name and a price, for example “Gel 25€ 60min”.') }, { list: text, submitted });
  }
  const rows: DraftService[] = parsed.map((p) => ({ name_pt: p.name_pt, name_en: '', category: p.category, category_en: p.category_en, duration_min: p.duration_min, price_eur: p.price_eur, buffer_min: preset.services[0].buffer_min }));
  const guessed = parsed.filter((p) => !p.duration_given).length;
  // What saving this list would do to people who do only some services: only services with exactly the same name stay theirs.
  const kept = new Set((d.data.services ?? []).map((s) => s.name_pt));
  const names = rows.map((r) => r.name_pt);
  const after = d.data.team ? teamGaps({ services: rows, team: reconcileTeam(d.data.team, names, new Map(names.filter((n) => kept.has(n)).map((n) => [n, n]))) }) : null;
  return stepServices(ctx, d, {}, {
    rows,
    notice: html`<p class="mc-notice" role="status">${tr(l, `Lemos ${rows.length} ${rows.length === 1 ? 'serviço' : 'serviços'} da sua lista.`, `We read ${rows.length} ${rows.length === 1 ? 'service' : 'services'} from your list.`)}
      ${guessed ? tr(l, `${guessed === 1 ? 'Um não tinha' : `${guessed} não tinham`} duração: pusemos a habitual, confirme.`, `${guessed === 1 ? 'One had' : `${guessed} had`} no duration: we used the usual one, please check.`) : ''}
      ${tr(l, 'Confira e carregue em Guardar.', 'Check them and press Save.')}
      ${after && hasGaps(after) ? tr(l, 'Há pessoas na equipa que fazem só alguns serviços: mantêm os que têm exatamente o mesmo nome nesta lista. Depois de guardar, vai ser preciso rever em «Equipa e horário» quem faz os restantes.', 'Some people in the team do only some services: they keep the ones with exactly the same name in this list. After saving, you will need to review who does the others under “Team and hours”.') : ''}</p>`,
  });
}

function stepServices(ctx: Ctx, d: Draft, errors: Record<string, string>, o: { rows?: DraftService[]; notice?: SafeHtml; list?: string; submitted?: Record<string, unknown>; rematch?: boolean } = {}): Reply {
  const l = ctx.locale;
  const services = o.rows ?? d.data.services ?? [];
  const preset = PRESETS[d.data.business!.trade];
  const categories = [...new Map(preset.services.map((s) => [s.category, s.category_en])).entries()];
  const sent = o.submitted;
  const saved = new Set((d.data.services ?? []).map((sv) => sv.name_pt));
  const rows = sent ? MAX_SERVICES : Math.min(MAX_SERVICES, services.length + 3);
  const inner = html`
    <input type="hidden" name="rev" value="${String(d.data.servicesRev ?? 0)}">
    <details class="paste" ${o.list !== undefined ? 'open' : ''}><summary>${tr(l, 'Colar uma lista de preços', 'Paste a price list')}</summary>
      <label>${tr(l, 'Cole aqui a lista do Instagram, de uma nota ou de uma mensagem: uma linha por serviço.', 'Paste the list from Instagram, a note or a message: one line per service.')}
        <textarea name="list" rows="6" maxlength="8000" placeholder="${tr(l, 'Gel 25€ 60min\nManicure 12,50€\nPedicure 1h 30€', 'Gel 25€ 60min\nManicure 12.50€\nPedicure 1h 30€')}">${o.list ?? ''}</textarea></label>
      <button class="mc-btn mc-btn-secondary" type="submit" name="action" value="paste" formnovalidate>${tr(l, 'Ler a lista', 'Read the list')}</button>
      <small>${tr(l, 'Substitui as linhas abaixo. Nada fica guardado até carregar em Guardar.', 'It replaces the rows below. Nothing is saved until you press Save.')}</small>
    </details>
    <ol class="service-rows" data-add="${tr(l,'Adicionar serviço','Add service')}" data-max="${MAX_SERVICES}" data-remove="${tr(l,'Tirar','Remove')}" data-undo="${tr(l,'Anular','Undo')}" data-removed="${tr(l,'Serviço retirado','Service removed')}" data-required="${tr(l,'Deixe pelo menos um serviço.','Keep at least one service.')}">${Array.from({ length: rows }, (_, i) => {
      if (sent && !(`name_${i}` in sent)) return '';
      const s = services[i];
      const name = String(sent?.[`name_${i}`] ?? s?.name_pt ?? '');
      const minutes = String(sent?.[`duration_${i}`] ?? s?.duration_min ?? '');
      const price = String(sent?.[`price_${i}`] ?? (s ? String(s.price_eur).replace('.', ',') : ''));
      const category = sent?.[`category_${i}`] ?? s?.category;
      const filled = !!(name || minutes || price);
      // Which saved service this row is, so a new name is a rename and not a removal.
      // A pasted row, or one from a list that changed meanwhile, is a saved service only when it has exactly its name.
      const was = o.rematch || (o.rows && s) ? (saved.has(name.trim()) ? name.trim() : '') : sent ? String(sent[`was_${i}`] ?? '') : s?.name_pt ?? '';
      return html`<li class="service-row ${filled ? '' : 'is-new'}">
        ${was ? html`<input type="hidden" name="was_${i}" value="${was}">` : ''}
        <label class="grow">${tr(l, 'Serviço', 'Service')}<input name="name_${i}" value="${name}" maxlength="80" ${s ? '' : html`placeholder="${tr(l, 'Novo serviço', 'New service')}"`}>${fieldErr(ctx, errors, `name_${i}`)}</label>
        <label>${tr(l, 'Categoria', 'Category')}<select name="category_${i}">${categories.map(([pt, en]) => html`<option value="${pt}" ${category === pt ? 'selected' : ''}>${l === 'en' ? en : pt}</option>`)}</select></label>
        <label class="short">${tr(l, 'Minutos', 'Minutes')}<input name="duration_${i}" value="${minutes}" inputmode="numeric" maxlength="3">${fieldErr(ctx, errors, `duration_${i}`)}</label>
        <label class="short">${tr(l, 'Preço (€)', 'Price (€)')}<input name="price_${i}" value="${price}" inputmode="decimal" maxlength="8">${fieldErr(ctx, errors, `price_${i}`)}</label>
        <label class="check remove" ${filled ? '' : 'hidden'}><input type="checkbox" name="remove_${i}" ${sent?.[`remove_${i}`] === 'on' ? 'checked' : ''}> ${tr(l, 'Tirar', 'Remove')}</label>
      </li>`;
    })}</ol>
    <p class="mc-hint service-more-hint">${tr(l, 'Precisa de mais linhas? Guarde e volte a esta página: aparecem linhas novas.', 'Need more rows? Save and come back to this page: new rows appear.')}</p>`;
  return stepPage(ctx, d, 'servicos', inner, {
    errors, notice: o.notice ?? '', scripts: ['/static/js/signup-services.js'], submit: tr(l, 'Guardar', 'Save'),
    intro: tr(l, 'Preenchemos com serviços comuns. Mude nomes, tempos e preços, tire os que não faz, junte os seus ou cole a sua lista.', 'We filled in common services. Change names, times and prices, remove what you don’t do, add your own or paste your list.'),
  });
}

// --- Team and hours, photos: forms that may carry photos ------------------------------------
// A form that does not pass its checks saves nothing: it is shown again exactly as it was filled in, with what to fix.
// Removals (a person, a photo) are only marked until Save; the files go after the save has succeeded.

/** Every file this draft's pages refer to: the look's cover, logo and photos, and the team's photos. */
const lookFiles = (look: DraftLook | undefined): string[] => (look ? [look.cover, look.logo, ...look.photos].filter(Boolean) : []);
const teamFiles = (team: DraftTeam | undefined): string[] => (team ? team.people.map((p) => p.photo).filter(Boolean) : []);

/** Photos nobody refers to any more (replaced, removed, rejected rows, failed saves) are deleted once they are 10 minutes old. */
async function pruneDraftMedia(d: Draft): Promise<void> {
  const used = new Set([...lookFiles(d.data.look), ...teamFiles(d.data.team)]);
  const old = Date.now() - 10 * 60_000;
  for (const m of await draftMedia(d.id, d.tenant_id)) if (!used.has(m.file) && new Date(m.created_at).getTime() < old) await deleteDraftMedia(d.id, d.tenant_id, m.file);
}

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
  const everyUpload = Object.values(uploaded).flat();

  if (page === 'equipa') {
    // Photos this person may carry from an earlier, unsaved attempt: the draft's own, and not the look's.
    const own = new Set((await draftMedia(d.id, d.tenant_id)).map((m) => m.file).filter((f) => !lookFiles(d.data.look).includes(f)));
    const form = readTeamForm(body, uploaded, own);
    // The services changed after this form was made, and a tick is only a name: it may now mean another service.
    // So the ticks are not read against the new list. Each person is shown as saved; the rest of the form stays as typed.
    const staleTeam = () => {
      const savedPeople = new Map((d.data.team?.people ?? []).map((p) => [p.name, p]));
      const current = new Set((d.data.services ?? []).map((s) => s.name_pt));
      for (const p of form.people) {
        const was = savedPeople.get(p.name);
        if (was) { p.scope = was.services === 'all' ? 'all' : 'some'; p.chosen = was.services === 'all' ? [] : was.services.filter((n) => current.has(n)); }
        else if (p.scope === 'some') p.chosen = [];
      }
      return stepTeam(ctx, d, { _: tr(l, 'A lista de serviços mudou entretanto, noutra janela. Nada foi guardado. Quem faz cada serviço aparece abaixo como está guardado: reveja e guarde outra vez.', 'The list of services changed in the meantime, in another window. Nothing was saved. Who does each service is shown below as it is saved: review it and save again.') }, form);
    };
    if (Number(body.svc_rev) !== (d.data.servicesRev ?? 0)) return staleTeam();
    const { team, errors } = checkTeam(form, (d.data.services ?? []).map((s) => s.name_pt), l);
    if (problems.length) errors._ = [errors._, ...problems].filter(Boolean).join(' ');
    if (!team || Object.keys(errors).length) {
      // Nothing is saved. Photos that came with this attempt stay with the form; rows that did not survive lose theirs.
      const carried = new Set(form.people.map((p) => p.photo));
      for (const f of everyUpload) if (!carried.has(f)) await deleteDraftMedia(d.id, d.tenant_id, f);
      errors._ = `${errors._ ?? tr(l, 'Verifique os campos assinalados.', 'Check the fields marked below.')} ${tr(l, 'Nada foi guardado.', 'Nothing was saved.')}`;
      return stepTeam(ctx, d, errors, form);
    }
    const before = teamFiles(d.data.team);
    if ((await saveDraftTeam(d, team, Number(body.svc_rev))) === 'stale') return staleTeam();
    // Only after the save: photos replaced, taken off, or left over from rows that were removed.
    const now = new Set(teamFiles(team));
    for (const f of new Set([...before, ...everyUpload])) if (!now.has(f) && !lookFiles(d.data.look).includes(f)) await deleteDraftMedia(d.id, d.tenant_id, f);
    await pruneDraftMedia(d);
    return redirect('/criar/4?ok=equipa', 303);
  }

  const { look, drop, overflow, spare } = readLook(body, d, uploaded);
  if (overflow.length) problems.push(tr(l, `Só cabem ${MAX_PHOTOS} fotos: ${overflow.length === 1 ? 'a última não foi juntada' : `as últimas ${overflow.length} não foram juntadas`}.`, `Only ${MAX_PHOTOS} photos fit: ${overflow.length === 1 ? 'the last one was not added' : `the last ${overflow.length} were not added`}.`));
  await saveDraftStep(d, { look, ...(problems.length ? {} : { checked: tick(d, 'fotos') }) }, d.step);
  // After the save, so a failure never leaves a reference to a deleted file.
  for (const f of new Set([...drop, ...spare, ...everyUpload.filter((f) => !lookFiles(look).includes(f))])) if (!teamFiles(d.data.team).includes(f)) await deleteDraftMedia(d.id, d.tenant_id, f);
  await pruneDraftMedia(d);
  if (problems.length) {
    // The rest of what was asked is saved; say so, and what was not.
    return stepPhotos(ctx, d, { _: `${problems.join(' ')} ${tr(l, 'O resto das alterações foi guardado.', 'The rest of your changes were saved.')}` });
  }
  const query = photoStyleQuery(ctx);
  return redirect(body.again === '1' ? '/criar/fotos' + query : query || d.step === 3 ? '/criar/3' + query : '/criar/4?ok=fotos', 303);
}

// The team form, as filled in (kept as typed when it is shown again) ----------------------------
interface PersonForm { name: string; photo: string; dropPhoto: boolean; scope: 'all' | 'some'; chosen: string[]; removed: boolean }
interface TeamForm { people: PersonForm[]; hours: Record<number, { open: boolean; from: string; to: string }>; lunch: boolean; staleServices: boolean }

function teamFormOf(t: DraftTeam): TeamForm {
  return {
    people: t.people.map((p) => ({ name: p.name, photo: p.photo, dropPhoto: false, scope: p.services === 'all' ? 'all' : 'some', chosen: p.services === 'all' ? [] : p.services, removed: false })),
    hours: Object.fromEntries(WEEKDAYS.map(([wd]) => { const h = t.hours[wd]; return [wd, { open: !!h, from: h ? hhmm(h[0]) : '09:00', to: h ? hhmm(h[1]) : '19:00' }]; })),
    lunch: t.lunch, staleServices: false,
  };
}

/** What was submitted, as is. Nothing is decided here: checkTeam says whether it can be saved. */
function readTeamForm(body: Record<string, string>, uploaded: Record<string, string[]>, ownPhotos: Set<string>): TeamForm {
  const people: PersonForm[] = [];
  for (let i = 0; i < MAX_PEOPLE; i++) {
    if (body[`person_${i}`] === undefined) continue;
    const name = String(body[`person_${i}`]).trim().slice(0, 80);
    const carried = String(body[`photo_cur_${i}`] ?? '');
    const chosen: string[] = [];
    // Services are ticked by name: a list that changed since the form was made (another tab) is noticed, not misread.
    for (let j = 0; j < 100; j++) if (body[`svc_${i}_${j}`] !== undefined) chosen.push(String(body[`svc_${i}_${j}`]));
    people.push({
      name, photo: uploaded[`photo_${i}`]?.[0] ?? (ownPhotos.has(carried) ? carried : ''), dropPhoto: body[`dropphoto_${i}`] === 'on' && !uploaded[`photo_${i}`]?.[0],
      scope: body[`scope_${i}`] === 'some' ? 'some' : 'all', chosen, removed: body[`remove_${i}`] === 'on',
    });
  }
  const hours: TeamForm['hours'] = {};
  for (const [wd] of WEEKDAYS) hours[wd] = { open: body[`open_${wd}`] === 'on', from: String(body[`from_${wd}`] ?? ''), to: String(body[`to_${wd}`] ?? '') };
  return { people, hours, lunch: body.lunch === 'on', staleServices: false };
}

/** The team to save, or null with what is wrong. Errors are keyed by the form's rows (person_N, services_N) and days (hours_D). */
function checkTeam(form: TeamForm, names: string[], l: Locale): { team: DraftTeam | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const people: DraftPerson[] = [];
  const seen = new Map<string, number>();
  form.people.forEach((p, i) => {
    if (!p.name || p.removed) return;
    const key = p.name.toLocaleLowerCase('pt-PT');
    if (seen.has(key)) errors[`person_${i}`] = tr(l, 'Já há uma pessoa com este nome. Use nomes diferentes.', 'There is already someone with this name. Use different names.');
    seen.set(key, i);
    let services: DraftPerson['services'] = 'all';
    // Ticked services are kept by name; one that is no longer in the list means the services changed meanwhile.
    const known = p.chosen.filter((n) => names.includes(n));
    if (known.length !== p.chosen.length) form.staleServices = true;
    if (p.scope === 'some') {
      if (!known.length) errors[`services_${i}`] = tr(l, 'Escolha pelo menos um serviço, ou passe a «Todos os serviços».', 'Choose at least one service, or switch to “Every service”.');
      else services = names.filter((n) => known.includes(n));
    } else if (known.length) {
      errors[`services_${i}`] = tr(l, 'Marcou serviços, mas «Todos os serviços» está escolhido. Escolha «Só alguns» para guardar a sua seleção, ou desmarque os serviços.', 'You ticked services but “Every service” is chosen. Choose “Only some” to keep your selection, or untick the services.');
    }
    people.push({ name: p.name, photo: p.dropPhoto ? '' : p.photo, services });
  });
  if (form.staleServices) errors._ = tr(l, 'A lista de serviços mudou entretanto. Reveja quem faz cada serviço.', 'The list of services changed in the meantime. Check who does each service.');
  else if (!people.length) errors._ = tr(l, 'Indique pelo menos uma pessoa: quem faz os serviços.', 'Add at least one person: who does the services.');
  else if (!Object.keys(errors).length && people.every((p) => p.services !== 'all')) {
    // Every service needs someone: one that nobody does could never be booked.
    const done = new Set(people.flatMap((p) => p.services as string[]));
    const nobody = names.filter((n) => !done.has(n));
    if (nobody.length) errors._ = tr(l, `Ninguém faz ${quoted(nobody)}. Marque ${nobody.length === 1 ? 'este serviço' : 'estes serviços'} para alguém ou, se já não ${nobody.length === 1 ? 'o' : 'os'} faz, tire-${nobody.length === 1 ? 'o' : 'os'} em «Serviços e preços».`, `Nobody does ${quoted(nobody)}. Tick ${nobody.length === 1 ? 'this service' : 'these services'} for someone or, if you no longer offer ${nobody.length === 1 ? 'it' : 'them'}, remove ${nobody.length === 1 ? 'it' : 'them'} under “Services and prices”.`);
  }
  const hours: DraftTeam['hours'] = {};
  const toMin = (v: string) => (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v) ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) : NaN);
  for (const [wd] of WEEKDAYS) {
    const h = form.hours[wd];
    if (!h.open) { hours[wd] = null; continue; }
    const from = toMin(h.from), to = toMin(h.to);
    if (!(from >= 0 && to <= 1440 && to > from)) { errors[`hours_${wd}`] = tr(l, 'A hora de fecho tem de ser depois da de abertura.', 'Closing time must be after opening time.'); continue; }
    // With the lunch break, a day that fits entirely inside it would have no time left at all.
    if (form.lunch && from >= 13 * 60 && to <= 14 * 60) { errors[`hours_${wd}`] = tr(l, 'Este horário cabe todo na pausa de almoço (13:00–14:00).', 'These hours fit entirely inside the lunch break (13:00–14:00).'); continue; }
    hours[wd] = [from, to];
  }
  if (!Object.keys(errors).length && Object.values(hours).every((h) => !h)) errors._ = tr(l, 'Marque pelo menos um dia aberto.', 'Mark at least one open day.');
  return Object.keys(errors).length ? { team: null, errors } : { team: { people, hours, lunch: form.lunch }, errors };
}

async function stepTeam(ctx: Ctx, d: Draft, errors: Record<string, string>, submitted?: TeamForm, status?: number): Promise<Reply> {
  const l = ctx.locale;
  const form = submitted ?? teamFormOf(d.data.team ?? presetTeam(d.data.business!.trade, d.data.business!.owner_name));
  const services = d.data.services ?? [];
  const media = new Map((await draftMedia(d.id, d.tenant_id)).map((m) => [m.file, m]));
  const rows: (PersonForm | null)[] = [...form.people, ...(form.people.length < MAX_PEOPLE ? [null] : [])];
  const inner = html`
    <input type="hidden" name="svc_rev" value="${String(d.data.servicesRev ?? 0)}">
    <fieldset><legend>${tr(l, 'Quem faz os serviços', 'Who does the services')}</legend>
      <p class="mc-hint">${tr(l, 'Cada pessoa tem a sua agenda: os clientes podem escolher com quem marcar. Se trabalha sozinha, deixe só o seu nome. «Tirar» só tem efeito quando carregar em Guardar, e pode anular até lá.', 'Each person has their own diary: customers can choose who to book with. If you work alone, keep just your name. “Remove” only takes effect when you press Save, and you can undo it until then.')}</p>
      <div class="person-rows" data-remove="${tr(l, 'Tirar', 'Remove')}" data-undo="${tr(l, 'Anular', 'Undo')}" data-removed="${tr(l, 'Pessoa retirada', 'Person removed')}" data-photo-remove="${tr(l, 'Tirar a foto', 'Remove photo')}" data-photo-removed="${tr(l, 'Foto retirada', 'Photo removed')}">
      ${rows.map((p, i) => {
        const photo = p?.photo ? media.get(p.photo) : undefined;
        return html`<fieldset class="row-item person-row ${p?.removed ? 'is-removed' : ''}" data-removable>
          <legend>${p?.name || tr(l, 'Outra pessoa (opcional)', 'Someone else (optional)')}</legend>
          <label>${tr(l, 'Nome', 'Name')}<input name="person_${i}" value="${p?.name ?? ''}" maxlength="80" data-removable-name>${fieldErr(ctx, errors, `person_${i}`)}</label>
          <div class="person-photo ${p?.dropPhoto ? 'is-removed' : ''}" data-removable="photo">
            <label>${tr(l, 'Foto (opcional)', 'Photo (optional)')}${photo ? html`<img class="person-thumb" src="${mediaThumbUrl(photo)}" alt="">` : ''}<input type="file" name="photo_${i}" accept="${IMAGE_ACCEPT}"></label>
            ${photo ? html`<input type="hidden" name="photo_cur_${i}" value="${photo.file}"><label class="check removal"><input type="checkbox" name="dropphoto_${i}" ${p?.dropPhoto ? 'checked' : ''}> ${tr(l, 'Tirar a foto ao guardar', 'Remove the photo when saving')}</label>` : ''}
          </div>
          <fieldset class="person-scope"><legend>${tr(l, 'Serviços que faz', 'Services they do')}</legend>
            <label class="check"><input type="radio" name="scope_${i}" value="all" ${!p || p.scope === 'all' ? 'checked' : ''}> ${tr(l, 'Todos os serviços', 'Every service')}</label>
            <label class="check"><input type="radio" name="scope_${i}" value="some" ${p?.scope === 'some' ? 'checked' : ''}> ${tr(l, 'Só alguns', 'Only some')}</label>
            <details class="person-services" ${p?.scope === 'some' || errors[`services_${i}`] ? 'open' : ''}><summary>${tr(l, 'Escolher os serviços', 'Choose the services')}</summary>
              ${services.map((sv, j) => html`<label class="check"><input type="checkbox" name="svc_${i}_${j}" value="${sv.name_pt}" ${p?.chosen.includes(sv.name_pt) ? 'checked' : ''}> ${sv.name_pt}</label>`)}
            </details>
            ${fieldErr(ctx, errors, `services_${i}`)}
          </fieldset>
          ${p?.name ? html`<label class="check remove removal"><input type="checkbox" name="remove_${i}" ${p.removed ? 'checked' : ''}> ${tr(l, `Tirar ${p.name} ao guardar`, `Remove ${p.name} when saving`)}</label>` : ''}
        </fieldset>`;
      })}
      </div>
    </fieldset>
    <fieldset><legend>${tr(l, 'Horário de abertura', 'Opening hours')}</legend>
      <p class="mc-hint">${tr(l, 'Fica igual para toda a equipa. No painel pode depois dar a cada pessoa o seu horário.', 'It’s the same for the whole team. In the dashboard you can later give each person their own hours.')}</p>
      <table class="hours-edit"><tbody>${WEEKDAYS.map(([wd, pt, en]) => {
        const h = form.hours[wd];
        return html`<tr><th scope="row"><label class="check"><input type="checkbox" name="open_${wd}" ${h.open ? 'checked' : ''}> ${tr(l, pt, en)}</label></th>
          <td><input type="time" name="from_${wd}" value="${h.from}" step="900" aria-label="${tr(l, `${pt}, abre`, `${en}, opens`)}"></td>
          <td><input type="time" name="to_${wd}" value="${h.to}" step="900" aria-label="${tr(l, `${pt}, fecha`, `${en}, closes`)}">${fieldErr(ctx, errors, `hours_${wd}`)}</td></tr>`;
      })}</tbody></table>
      <label class="check"><input type="checkbox" name="lunch" ${form.lunch ? 'checked' : ''}> ${tr(l, 'Pausa para almoço das 13:00 às 14:00', 'Lunch break from 13:00 to 14:00')}</label>
    </fieldset>`;
  return stepPage(ctx, d, 'equipa', inner, { errors, status, multipart: true, submit: tr(l, 'Guardar', 'Save'), scripts: ['/static/js/signup-team.js'] });
}

/** The photos after this save, the files to delete once it has succeeded, and uploads that did not fit. */
function readLook(body: Record<string, string>, d: Draft, uploaded: Record<string, string[]>): { look: DraftLook; drop: string[]; overflow: string[]; spare: string[] } {
  const before = d.data.look ?? presetLook(d.data.business!.trade);
  // Only photos this page shows can be taken out (never a team photo), and only those the person marked.
  const mine = new Set(lookFiles(before));
  const removed = new Set(Object.keys(body).filter((k) => k.startsWith('drop_') && body[k] === 'on').map((k) => k.slice(5)).filter((f) => mine.has(f)));
  const keep = (f: string) => (f && !removed.has(f) ? f : '');
  const added = uploaded.photos ?? [];
  const room = Math.max(0, MAX_PHOTOS - before.photos.filter((f) => keep(f)).length);
  const look: DraftLook = {
    ...before, theme: directionOf(before.theme),
    logo: uploaded.logo?.[0] ?? keep(before.logo),
    cover: uploaded.cover?.[0] ?? keep(before.cover),
    photos: [...before.photos.filter((f) => keep(f)), ...added.slice(0, room)],
  };
  // Uploads that did not fit, and a second cover or logo chosen in the same field: not kept, and deleted after the save.
  const overflow = added.slice(room);
  return { look, drop: [...mine].filter((f) => !lookFiles(look).includes(f)), overflow, spare: [...overflow, ...(uploaded.cover ?? []).slice(1), ...(uploaded.logo ?? []).slice(1)] };
}

function photoStyleQuery(ctx: Ctx): string {
  const family = ctx.query.get('familia');
  if (!config.siteFamiliesEnabled || !isFamily(family)) return '';
  const palette = ctx.query.get('cores') ?? '';
  return '?familia=' + family + (SCHEMES.includes(palette) ? '&cores=' + palette : '') + (ctx.query.get('vista') === 'mobile' ? '&vista=mobile' : '');
}

async function stepPhotos(ctx: Ctx, d: Draft, errors: Record<string, string>): Promise<Reply> {
  const l = ctx.locale;
  const look = d.data.look ?? presetLook(d.data.business!.trade);
  const media = new Map((await draftMedia(d.id, d.tenant_id)).map((m) => [m.file, m]));
  const card = (f: string, name: string, removeLabel: string) => {
    const m = media.get(f);
    return m ? html`<li class="media-card" data-removable data-name="${name}"><img src="${mediaThumbUrl(m)}" alt="${name}"><p class="media-name">${name}</p>
      <label class="check removal"><input type="checkbox" name="drop_${f}"> ${removeLabel}</label></li>` : '';
  };
  const inner = html`
    <label>${tr(l, 'Foto de capa: o espaço, uma marquesa, uma cadeira, o seu trabalho', 'Cover photo: the space, a treatment table, a chair, your work')}<input type="file" name="cover" accept="${IMAGE_ACCEPT}"></label>
    <label>${tr(l, `Mais fotos do espaço e do trabalho (até ${MAX_PHOTOS})`, `More photos of the space and your work (up to ${MAX_PHOTOS})`)}<input type="file" name="photos" accept="${IMAGE_ACCEPT}" multiple></label>
    <label>${tr(l, 'Logótipo (opcional)', 'Logo (optional)')}<input type="file" name="logo" accept="${IMAGE_ACCEPT}"></label>
    <small class="mc-hint">${tr(l, 'Ao telemóvel pode tirar a foto na hora. As melhores fotos do Instagram também servem: guarde-as no telemóvel e escolha-as aqui. A localização GPS e outros dados das fotos são removidos.', 'On a phone you can take the photo right away. Your best Instagram photos work too: save them to your phone and pick them here. GPS location and other photo data are removed.')}</small>
    <p class="mc-hint">${tr(l, '«Tirar» só tem efeito quando carregar em Guardar, e pode anular até lá.', '“Remove” only takes effect when you press Save, and you can undo it until then.')}</p>
    <ul class="media-grid" data-remove="${tr(l, 'Tirar', 'Remove')}" data-undo="${tr(l, 'Anular', 'Undo')}" data-removed="${tr(l, 'Foto retirada', 'Photo removed')}">${[
      card(look.cover, tr(l, 'Capa', 'Cover'), tr(l, 'Tirar a capa ao guardar', 'Remove the cover when saving')),
      ...look.photos.map((f, n) => card(f, tr(l, `Foto ${n + 1}`, `Photo ${n + 1}`), tr(l, `Tirar a foto ${n + 1} ao guardar`, `Remove photo ${n + 1} when saving`))),
      card(look.logo, tr(l, 'Logótipo', 'Logo'), tr(l, 'Tirar o logótipo ao guardar', 'Remove the logo when saving')),
    ]}</ul>
    <button class="mc-btn mc-btn-secondary" type="submit" name="again" value="1">${tr(l, 'Guardar e ver as fotos', 'Save and see the photos')}</button>`;
  const query = photoStyleQuery(ctx);
  return stepPage(ctx, d, 'fotos', inner, {
    errors, multipart: true, actionQuery: query, back: query || d.step === 3 ? '/criar/3' + query : '/criar/4', submit: tr(l, 'Guardar', 'Save'), scripts: ['/static/js/signup-team.js'],
    intro: html`${tr(l, 'Opcional. Sem fotos, o site usa um topo só com texto e cor.', 'Optional. Without photos, the site uses a top with type and colour only.')} <a href="/criar/3${query}">${tr(l, 'Mudar o estilo', 'Change the style')}</a>`,
  });
}

// --- Where you work -----------------------------------------------------------------------
function readPlace(body: Record<string, unknown>, d: Draft, errs: FieldErrors, locale: Ctx["locale"]): DraftBusiness {
  const b = d.data.business!;
  const place: Place = (PLACES as readonly string[]).includes(String(body.place)) ? (body.place as Place) : 'studio';
  const address = str(body, 'address', errs, { max: 120, required: false });
  const postal = str(body, 'postal_code', errs, { max: 12, required: false });
  if (postal && !/^\d{4}(-\d{3})?$/.test(postal)) errs.add('postal_code', tr(locale, 'Use o formato 1234-567.', 'Use the format 1234-567.'));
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
  if (!d?.data.business || !d.data.services || !d.data.team || !isProved(d)) return redirect('/criar', 302);
  const framed = ctx.query.get('moldura') === '1';
  if (framed) ctx.frameSameOrigin = true;
  // ?lingua=en|pt shows the preview in that language without changing the person's own.
  const lingua = ctx.query.get('lingua');
  if (lingua === 'en' || lingua === 'pt') ctx.locale = lingua;
  const asked = ctx.query.get('tema') ?? '';
  const base = d.data.look ?? presetLook(d.data.business.trade);
  const theme: Direction = (DIRECTIONS as readonly string[]).includes(asked) || asked in LEGACY_THEME ? directionOf(asked) : directionOf(base.theme);
  const askedPalette = ctx.query.get('cores') ?? '';
  const palette = DIRECTION_INFO[theme].palettes.includes(askedPalette) ? askedPalette : DIRECTION_INFO[theme].palettes.includes(base.palette) ? base.palette : DIRECTION_INFO[theme].palettes[0];
  const family = ctx.query.get('familia');
  const look: DraftLook = { ...base, theme, palette };
  if (config.siteFamiliesEnabled && isFamily(family)) {
    look.family = family;
    look.scheme = SCHEMES.includes(askedPalette) ? askedPalette : FAMILY_INFO[family].palettes[0];
  } else if (asked) {
    delete look.family;
    delete look.scheme;
  }
  // ?ia=<job>&n=<proposal>: an AI proposal of this draft, built by the same code that will build the business.
  const found = signupAiOn() ? await aiPickFor(d, ctx.query.get('ia'), ctx.query.get('n')) : null;
  const ai = found?.pick ?? null;
  if (ai) { look.family = ai.family; look.scheme = ai.scheme; }
  const spec = draftSpec({ ...d, data: { ...d.data, look, ...(ai ? { ai } : {}), slug: d.data.slug || 'previa' } });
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
  const back = !ai && config.siteFamiliesEnabled && isFamily(family) ? `/criar/3?familia=${family}&cores=${look.scheme}${ctx.query.get('vista') === 'mobile' ? '&vista=mobile' : ''}` : d.step >= 4 && !ai && !asked ? '/criar/4' : '/criar/3';
  // A proposal made from details the draft no longer has says so, framed or not: it can't be chosen any more.
  const obsolete = found?.stale ? html`<p class="preview-bar preview-obsolete" role="alert"><strong>${tr(ctx.locale, 'Proposta desatualizada.', 'Out-of-date proposal.')}</strong> ${tr(ctx.locale, 'Foi criada antes de alterar os seus dados e já não pode ser escolhida. Mostramos o site com os dados atuais.', 'It was made before you changed your details and can no longer be chosen. The site is shown with your current details.')} ${framed ? '' : html`<a href="${back}">${tr(ctx.locale, 'Pedir de novo', 'Ask again')}</a>`}</p>` : '';
  const bar = framed ? obsolete : html`${obsolete}<p class="preview-bar" role="status">${tr(ctx.locale, 'Pré-visualização: o site ainda não está publicado.', 'Preview: the site isn’t published yet.')} <a href="${back}">${tr(ctx.locale, 'Voltar', 'Back')}</a></p>`;
  const page = sitePage(ctx, { title: spec.name, body: html`${bar}${body}`, bodyClass: 'home', embeddedProposal: framed, css: pics.css(), noindex: true });
  ctx.tenant = null;
  return htmlReply(page, 200, { 'cache-control': 'private, no-store' });
}

// --- Address and publish -------------------------------------------------------------------
/** The week in as few lines as it takes: «Segunda a sábado: 10:00–20:00», «Domingo: Fechado». */
function scheduleLines(l: Locale, team: DraftTeam): string[] {
  const groups: { from: number; to: number; text: string }[] = [];
  WEEKDAYS.forEach(([wd], i) => {
    const text = openShifts(team, wd).map(([a, b]) => `${hhmm(a)}–${hhmm(b)}`).join(', ') || tr(l, 'Fechado', 'Closed');
    const last = groups.at(-1);
    if (last?.text === text) last.to = i;
    else groups.push({ from: i, to: i, text });
  });
  return groups.map(({ from, to, text }) => {
    const first = tr(l, WEEKDAYS[from][1], WEEKDAYS[from][2]), last = tr(l, WEEKDAYS[to][1].toLowerCase(), WEEKDAYS[to][2]);
    return `${from === to ? first : to === from + 1 ? `${first} ${tr(l, 'e', 'and')} ${last}` : `${first} ${tr(l, 'a', 'to')} ${last}`}: ${text}`;
  });
}

/** What customers will see and book, from the draft as it would be published, with where to change each part. */
function publishSummary(l: Locale, d: Draft): SafeHtml {
  const b = d.data.business!;
  const pending = unreviewed(d.data);
  const part = (key: string, href: string, [pt, en]: [string, string], lines: (string | SafeHtml)[], toReview = false) => html`<div data-summary="${key}">
      <div class="mc-spread"><div class="mc-row"><h3 class="mc-label">${tr(l, pt, en)}</h3>${toReview ? html`<span class="mc-tag mc-tag-warning">${tr(l, 'Por rever', 'To review')}</span>` : ''}</div>
        <a class="mc-btn mc-btn-quiet" href="${href}" aria-label="${tr(l, `Alterar: ${pt.toLowerCase()}`, `Change: ${en.toLowerCase()}`)}">${tr(l, 'Alterar', 'Change')}</a></div>
      <ul>${lines.map((line) => html`<li>${line}</li>`)}</ul>
    </div>`;
  return html`<section class="mc-panel summary-panel mc-stack" id="publish-summary" aria-labelledby="publish-summary-title">
      <h2 class="mc-h3" id="publish-summary-title">${tr(l, 'O que os clientes vão ver', 'What customers will see')}</h2>
      ${part('servicos', '/criar/servicos', PAGE_TITLES.servicos, (d.data.services ?? []).map((s) => html`${l === 'en' && s.name_en ? s.name_en : s.name_pt} · ${s.duration_min} min · <strong>${formatMoney(Math.round(s.price_eur * 100), l)}</strong>`), pending.services)}
      ${part('horario', '/criar/equipa', ['Horário', 'Opening hours'], scheduleLines(l, d.data.team!), pending.hours)}
      ${part('contactos', '/criar/2', ['Contactos públicos', 'Public contacts'], [
        `${tr(l, 'Telefone', 'Phone')}: ${displayPhone(b.phone)}`,
        ...(b.whatsapp ? [`WhatsApp: ${displayPhone(b.whatsapp)}`] : []),
        b.public_email ? `Email: ${b.public_email}` : tr(l, 'Email: nenhum. O email com que entra no painel fica privado.', 'Email: none. The email you sign in with stays private.'),
      ])}
    </section>`;
}

/** The confirmation asked for only while suggested services or hours were never saved by the person. */
function reviewCheck(ctx: Ctx, d: Draft, errors: Record<string, string>, values?: Record<string, unknown>): SafeHtml | '' {
  const l = ctx.locale;
  const { services, hours } = unreviewed(d.data);
  if (!services && !hours) return '';
  const key = reviewKey(d.data);
  const text = services && hours ? tr(l, 'Confirmo que os serviços, as durações, os preços e o horário acima estão corretos.', 'I confirm that the services, durations, prices and opening hours above are correct.')
    : services ? tr(l, 'Confirmo que os serviços, as durações e os preços acima estão corretos.', 'I confirm that the services, durations and prices above are correct.')
    : tr(l, 'Confirmo que o horário acima está correto.', 'I confirm that the opening hours above are correct.');
  return html`<p class="mc-notice mc-notice-warning" id="review-note">${tr(l, 'O que está «Por rever» ainda não foi confirmado por si. Os clientes vão poder marcar com estes dados.', 'You haven’t confirmed what is marked “To review” yet. Customers will be able to book with these details.')}</p>
    <label class="check"><input type="checkbox" name="reviewed" value="${key}" ${values?.reviewed === key ? 'checked' : ''} required aria-describedby="review-note" ${errors.reviewed ? raw('aria-invalid="true"') : ''}> <span>${text}</span></label>
    ${fieldErr(ctx, errors, 'reviewed')}`;
}

async function stepPublish(ctx: Ctx, d: Draft, errors: Record<string, string>, values?: Record<string, unknown>): Promise<Reply> {
  const l = ctx.locale;
  const b = d.data.business!;
  const slug = String(values?.slug ?? d.data.slug ?? suggestSlug(b.name));
  const inner = html`
    <label>${tr(l, 'Endereço do site', 'Website address')}
      <span class="slug-field"><input name="slug" value="${slug}" maxlength="40" minlength="2" required pattern="[a-z0-9]+(-[a-z0-9]+)*" autocapitalize="off" spellcheck="false" class="js-slug"><span class="slug-domain">.${config.platformDomain}</span></span>
      <small class="js-slug-status" aria-live="polite">${tr(l, 'Letras minúsculas, números e hífenes. Mais tarde pode usar o seu próprio domínio.', 'Lowercase letters, digits and hyphens. Later you can use your own domain.')}</small>
      ${fieldErr(ctx, errors, 'slug')}</label>
    ${publishSummary(l, d)}
    ${reviewCheck(ctx, d, errors, values)}
    <section class="mc-panel summary-panel"><h2 class="mc-h3">${tr(l, 'O que acontece a seguir', 'What happens next')}</h2>
      <ul>
        <li>${d.assisted_by ? tr(l, 'O site fica disponível após a aceitação do responsável.', 'The site goes live after the owner accepts.') : tr(l, 'O site fica online neste endereço, com marcações online.', 'The site goes online at this address, with online booking.')}</li>
        <li>${tr(l, 'Os clientes pagam no dia, no seu espaço. Os pagamentos online (MB WAY, cartão) ligam-se depois, no painel.', 'Customers pay on the day, at your place. Online payments (MB WAY, card) are switched on later, in the dashboard.')}</li>
        <li>${tr(l, 'Fica 30 dias em período experimental, sem compromisso.', 'It starts with a 30-day trial, no commitment.')}</li>
        <li>${d.assisted_by
          ? tr(l, `Enviamos um email para ${d.email ?? b.owner_email} para o confirmar, com um link para escolher a palavra-passe.`, `We email ${d.email ?? b.owner_email} to confirm it, with a link to choose a password.`)
          : tr(l, `Enviamos um email para ${d.email} com um link para entrar no painel.`, `We email ${d.email} a link to sign in to the dashboard.`)}</li>
      </ul>
    </section>
    ${d.assisted_by ? html`<p>${tr(l, 'O responsável deve ler e aceitar os termos de serviço e o acordo de tratamento de dados no painel.', 'The owner must review and accept the terms of service and data processing agreement in the dashboard.')}</p>` : html`
    <label class="check"><input type="checkbox" name="terms" value="${TERMS_VERSION}" ${values?.terms === TERMS_VERSION ? 'checked' : ''} required> <span>${tr(l, 'Aceito os', 'I accept the')} <a href="/termos" target="_blank" rel="noopener">${tr(l, 'termos de serviço', 'terms of service')}</a>.</span></label>
    ${fieldErr(ctx, errors, 'terms')}
    <label class="check"><input type="checkbox" name="dpa" value="${DPA_VERSION}" ${values?.dpa === DPA_VERSION ? 'checked' : ''} required> <span>${tr(l, 'Aceito o', 'I accept the')} <a href="/dpa" target="_blank" rel="noopener">${tr(l, 'acordo de tratamento de dados', 'data processing agreement')}</a> ${tr(l, '(o negócio é responsável pelos dados dos seus clientes; nós tratamo-los em seu nome).', '(the business is responsible for its customers’ data; we process it on its behalf).')}</span></label>
    ${fieldErr(ctx, errors, 'dpa')}`}`;
  return stepPage(ctx, d, 'publicar', inner, { errors, submit: d.assisted_by ? tr(l, 'Enviar ao responsável', 'Send to owner') : tr(l, 'Publicar o meu site', 'Publish my site'), scripts: ['/static/js/signup.js'] });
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
  // Not publishable while a service has nobody to do it: the checklist says what to fix and where.
  if (hasGaps(teamGaps(d.data))) return redirect('/criar/4', 303);
  const errs = new FieldErrors();
  const slug = String(body.slug ?? '').trim().toLowerCase();
  const check = await checkSlug(slug);
  if (check !== 'ok') errs.add('slug', tr(l, SLUG_MESSAGES[check][0], SLUG_MESSAGES[check][1]));
  const pending = unreviewed(d.data);
  const reviewed = String(body.reviewed ?? '');
  // Something was confirmed, but not what the draft says now: it changed in another window.
  const changed = tr(l, 'Os serviços ou o horário mudaram entretanto. Reveja-os acima e confirme outra vez.', 'The services or opening hours changed in the meantime. Check them above and confirm again.');
  if ((pending.services || pending.hours) && reviewed !== reviewKey(d.data)) errs.add('reviewed', reviewed ? changed : tr(l, 'Reveja os dados acima e confirme para publicar.', 'Check the details above and confirm them to publish.'));
  if (!d.assisted_by && body.terms !== TERMS_VERSION) errs.add('terms', tr(l, 'Aceite os termos para continuar.', 'Accept the terms to continue.'));
  if (!d.assisted_by && body.dpa !== DPA_VERSION) errs.add('dpa', tr(l, 'Aceite o acordo de tratamento de dados para continuar.', 'Accept the data processing agreement to continue.'));
  if (!errs.ok) return stepPublish(ctx, d, errs.errors, body);
  await saveDraftStep(d, { slug }, 4);
  try {
    const r = await publishDraft(d, reviewed);
    const clear = cookie(COOKIE, '', { maxAge: 0, secure: isSecureRequest(ctx.req) });
    const site = `${tenantBaseUrl({ slug: r.slug, primary_domain: null })}/`;
    if (!r.loginUrl) {
      const title = tr(l, 'A aguardar o responsável', 'Waiting for the owner');
      return platformPage(ctx, { title, wizard: true, noindex: true, headers: { 'set-cookie': clear }, body: html`<section class="done mc-stack">
        <h1 class="mc-h1">${title}</h1>
        <p>${tr(l, 'O responsável deve entrar no painel e aceitar os documentos para ativar o site.', 'The owner must sign in and accept the documents to activate the site.')}</p>
        <a class="mc-btn" href="/ops/negocios/${r.tenantId}">${tr(l, 'Ver o negócio', 'View business')}</a></section>` });
    }
    // A page, not a redirect: the CSP (form-action 'self') rightly blocks a form
    // from landing on another site, and the new business is another site.
    return platformPage(ctx, { title: tr(l, 'Publicado', 'Published'), wizard: true, noindex: true, headers: { 'set-cookie': clear }, body: html`<section class="done mc-stack">
      <h1 class="mc-h1">${tr(l, 'O seu site está online', 'Your site is online')}</h1>
      <p class="done-link"><a href="${site}" target="_blank" rel="noopener">${site.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></p>
      <p>${tr(l, 'No painel vê as marcações e muda o que quiser no site. Enviámos-lhe também um email com um link para entrar.', 'In the dashboard you see bookings and change anything on the site. We also emailed you a link to sign in.')}</p>
          <p><a class="mc-btn mc-btn-lg" href="${r.loginUrl}">${tr(l, 'Abrir o meu painel', 'Open my dashboard')}</a></p>
          <p class="mc-hint">${tr(l, 'Este botão entra sem palavra-passe durante 5 minutos. Depois, use o link do email ou peça outro em', 'This button signs you in without a password for 5 minutes. After that, use the emailed link or ask for another at')} <a href="/entrar">/entrar</a>.</p>
    </section>` });
  } catch (err) {
    if (!(err instanceof SignupError)) throw err;
    if (err.code === 'slug') return stepPublish(ctx, d, { slug: tr(l, SLUG_MESSAGES.taken[0], SLUG_MESSAGES.taken[1]) }, body);
    if (err.code === 'providers') return redirect('/criar/4', 303);
    if (err.code === 'changed') {
      // Saved in another window between reading the draft and publishing it: shown again as it is now.
      const now = await findDraft(ctx.cookies[COOKIE]);
      return now && now.step >= 4 ? stepPublish(ctx, now, { _: tr(l, 'Os dados mudaram entretanto, noutra janela. Nada foi publicado. Confira-os abaixo e publique outra vez.', 'The details changed in the meantime, in another window. Nothing was published. Check them below and publish again.') }, body) : redirect('/criar', 303);
    }
    if (err.code === 'review') return stepPublish(ctx, d, { reviewed: changed }, body);
    if (err.code === 'limit') return stepPublish(ctx, d, { _: tr(l, 'Este email já criou vários negócios hoje. Tente amanhã ou fale connosco.', 'This email has already created several businesses today. Try tomorrow or contact us.') }, body);
    return redirect('/criar', 303);
  }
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

export function proposedTerms(): string {
  const current = termsText();
  const clause = /^\*\*2\.2\*\* .+$/m;
  if (TERMS_VERSION !== proposalBase || !clause.test(current)) throw new HttpError(404, 'Unavailable');
  return current.replace(clause, '**2.2** Se criar o site por conta própria, confirme o email com o código de seis algarismos que enviamos por email ou use uma conta Google com email verificado. Se prepararmos o site consigo, confirme o email através da ligação de boas-vindas e ative o site no painel. Se o email continuar por confirmar, enviamos um aviso a partir do 10.º dia. A conta pode ser suspensa a partir do 14.º dia, mas só depois de decorridas 96 horas desde o envio do aviso e de terminado qualquer prazo adicional concedido.');
}

export function proposedTermsPage(ctx: Ctx): Reply {
  const date = noticeDate();
  if (!date || !upcoming(date)) throw new HttpError(404, 'Unavailable');
  const copy = noticeCopy(date, ctx.locale==='en');
  return platformPage(ctx, {title:copy.subject,noindex:true,body:html`<article class="prose legal">
    <h1>${copy.subject}</h1><p>${copy.summary}</p>
    <p><a href="${copy.current}">${tr(ctx.locale,'Termos em vigor','Current terms')}</a></p>
    <p>${copy.cancel} <a href="mailto:${copy.contact}">${copy.contact}</a>.</p>
    ${renderMarkdown(proposedTerms())}</article>`});
}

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
