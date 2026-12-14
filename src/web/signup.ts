// The sign-up wizard and the other platform pages (the platform's own
// domain, not a business's): /criar in five steps, /entrar (sign-in links by
// email), /verificar/:token (confirm the email), /termos and /dpa. Every step
// is a plain form that works without JavaScript; progress lives in a server
// side draft found through an HttpOnly cookie, so a refresh or coming back
// days later loses nothing.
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
import { MediaError, addMedia, deleteDraftMedia, draftMedia, mediaThumbUrl, type Media } from '../domain/media.ts';
import { DIRECTIONS, DIRECTION_INFO, LEGACY_THEME, PALETTES, directionOf, type Direction } from '../domain/design.ts';
import { PRESETS, TRADES, uniqueNames, type Trade } from '../domain/presets.ts';
import {
  DPA_DATE, DPA_VERSION, SignupError, TERMS_VERSION, checkSlug, createDraft, draftSpec, emailSignInLinks, findDraft, presetLook, presetServices, presetTeam,
  publishDraft, saveDraftStep, starterSite, suggestSlug, useToken, type Draft, type DraftBusiness, type DraftLook, type DraftService, type DraftTeam,
} from '../domain/signup.ts';
import { sql } from '../db.ts';
import { invalidateTenantCache, tenantBaseUrl, type Tenant } from '../domain/tenants.ts';
import type { Service, Staff } from '../domain/bookings.ts';
import { sitePage } from './layout.ts';
import { photos, renderPage } from './sections.ts';
import { tr } from './admin/layout.ts';
import { ASSET_VERSION } from './layout.ts';

const COOKIE = 'signup';
const STEPS = [['O negócio', 'Your business'], ['Serviços', 'Services'], ['Equipa e horário', 'Team and hours'], ['Aspeto', 'Look'], ['Endereço e publicar', 'Address and publish']] as const;
const WEEKDAYS: [number, string, string][] = [[1, 'Segunda', 'Monday'], [2, 'Terça', 'Tuesday'], [3, 'Quarta', 'Wednesday'], [4, 'Quinta', 'Thursday'], [5, 'Sexta', 'Friday'], [6, 'Sábado', 'Saturday'], [0, 'Domingo', 'Sunday']];
const MAX_PEOPLE = 8, MAX_SERVICES = 25, MAX_PHOTOS = 8;

/** A page on the platform domain: the dashboard's look, no navigation (/ops brings its own). */
export function platformPage(ctx: Ctx, o: { title: string; body: SafeHtml; status?: number; scripts?: string[]; headers?: Record<string, string>; nav?: SafeHtml; noindex?: boolean; home?: string }): Reply {
  const l = ctx.locale;
  const other = l === 'pt' ? 'en' : 'pt';
  const page = html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${o.noindex ? html`<meta name="robots" content="noindex, nofollow">
` : ''}<title>${o.title} | ${config.platformName}</title>
<link rel="stylesheet" href="/static/css/admin.css?v=${ASSET_VERSION}">
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
</head>
<body class="admin platform">
<header class="platform-bar"><a class="platform-name" href="${o.home ?? '/'}">${config.platformName}</a>
  <nav>${o.nav ?? html`<a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a>`} <a href="?lang=${other}" hreflang="${other}">${other === 'en' ? 'English' : 'Português'}</a></nav></header>
<main class="platform-main" id="main">${o.body}</main>
${(o.scripts ?? []).map((src) => html`<script src="${src}?v=${ASSET_VERSION}" defer></script>`)}
</body>
</html>`;
  return htmlReply(page, o.status ?? 200, { 'cache-control': 'private, no-store', ...(o.headers ?? {}) });
}

function progress(ctx: Ctx, step: number, reached: number): SafeHtml {
  const l = ctx.locale;
  return html`<ol class="wizard-steps" aria-label="${tr(l, 'Passos', 'Steps')}">${STEPS.map(([pt, en], i) => {
    const n = i + 1;
    const label = html`<span class="n">${n}</span><span class="t">${tr(l, pt, en)}</span>`;
    return html`<li ${n === step ? html`aria-current="step"` : ''} class="${n < step || n <= reached ? 'done' : ''}">${n <= reached && n !== step ? html`<a href="/criar/${n}">${label}</a>` : label}</li>`;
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

function stepPage(ctx: Ctx, d: Draft | null, step: number, inner: SafeHtml, opts: { errors?: Record<string, string>; multipart?: boolean; submit?: string; scripts?: string[] } = {}): Reply {
  const l = ctx.locale;
  const errors = opts.errors ?? {};
  const body = html`${d?.assisted_by ? html`<p class="flash flash-reminder">${tr(l, `Criação assistida por ${d.assisted_by}. O responsável não escolhe palavra-passe agora: recebe um email para a escolher.`, `Assisted sign-up by ${d.assisted_by}. The owner doesn’t choose a password now: they get an email to choose one.`)} <a href="/ops">/ops</a></p>` : ''}
  ${progress(ctx, step, d?.step ?? 1)}
  <h1>${tr(l, STEPS[step - 1][0], STEPS[step - 1][1])}</h1>
  ${errorsBox(ctx, errors)}
  <form method="post" action="/criar/${step}" class="form wizard-form" ${opts.multipart ? raw('enctype="multipart/form-data"') : ''}>
    ${inner}
    <p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
    <div class="sticky-actions">
      <button class="btn" type="submit">${opts.submit ?? tr(l, 'Continuar', 'Continue')}</button>
      ${step > 1 ? html`<a class="btn btn-quiet" href="/criar/${step - 1}">${tr(l, 'Voltar', 'Back')}</a>` : ''}
    </div>
  </form>`;
  return platformPage(ctx, { title: tr(l, STEPS[step - 1][0], STEPS[step - 1][1]), body, status: Object.keys(errors).length ? 422 : 200, scripts: opts.scripts });
}

// --- Entry points --------------------------------------------------------------------
export async function signupStart(ctx: Ctx): Promise<Reply> {
  const d = await findDraft(ctx.cookies[COOKIE]);
  return redirect(`/criar/${Math.min(d?.step ?? 1, 5)}`, 302);
}

/** From /ops: a founder starts the wizard with an owner. It replaces any draft this browser had. */
export async function startAssisted(ctx: Ctx, founderEmail: string): Promise<Reply> {
  const created = await createDraft(ctx.ip, founderEmail);
  return redirect('/criar/1', 303, { 'set-cookie': cookie(COOKIE, created.token, { maxAge: 7 * 86400, secure: isSecureRequest(ctx.req) }) });
}

export async function signupStep(ctx: Ctx, errors: Record<string, string> = {}, values?: Record<string, unknown>): Promise<Reply> {
  const step = Number(ctx.params.step);
  if (!(step >= 1 && step <= 5)) throw new HttpError(404, 'Not found');
  const d = await findDraft(ctx.cookies[COOKIE]);
  if (step > 1 && (!d || step > d.step)) return redirect(`/criar/${d ? d.step : 1}`, 302);
  if (step === 1) return stepBusiness(ctx, d, errors, values);
  if (step === 2) return stepServices(ctx, d!, errors);
  if (step === 3) return stepTeam(ctx, d!, errors);
  if (step === 4) return stepLook(ctx, d!, errors);
  return stepAddress(ctx, d!, errors, values);
}

export async function signupSave(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  await enforceRateLimit(`signup:${ctx.ip}`, 120, 600);
  const step = Number(ctx.params.step);
  if (!(step >= 1 && step <= 5)) throw new HttpError(404, 'Not found');
  let d = await findDraft(ctx.cookies[COOKIE]);
  if (step > 1 && (!d || step > d.step)) return redirect('/criar', 303);
  if (step === 3 || step === 4) return saveWithPhotos(ctx, d!, step);
  const body = await readBody(ctx);
  if (String(body.website ?? '')) return redirect('/criar', 303); // the honeypot: bots fill every field
  if (step === 1) {
    const errs = new FieldErrors();
    const b = readBusiness(body, errs);
    if (!errs.ok) return signupStep(ctx, errs.errors, body);
    const headers: Record<string, string> = {};
    if (!d) {
      const created = await createDraft(ctx.ip);
      d = created.draft;
      headers['set-cookie'] = cookie(COOKIE, created.token, { maxAge: 7 * 86400, secure: isSecureRequest(ctx.req) });
    }
    // A new or changed trade starts from that trade's services, hours and look.
    const fresh = d.data.business?.trade !== b.trade;
    await saveDraftStep(d, {
      business: b,
      ...(fresh ? { services: presetServices(b.trade), team: presetTeam(b.trade, b.owner_name), look: { ...presetLook(b.trade), ...keepPhotos(d.data.look) } } : {}),
      ...(d.data.slug ? {} : { slug: suggestSlug(b.name) }),
    }, 2);
    return redirect('/criar/2', 303, headers);
  }
  if (step === 2) {
    const errs = new FieldErrors();
    const services = readServices(body, d!, errs);
    if (!errs.ok) return stepServices(ctx, d!, errs.errors);
    await saveDraftStep(d!, { services }, 3);
    return redirect('/criar/3', 303);
  }
  return publish(ctx, d!, body);
}

const keepPhotos = (look?: DraftLook) => (look ? { logo: look.logo, cover: look.cover, photos: look.photos } : {});

// --- Step 1: the business --------------------------------------------------------------
function readBusiness(body: Record<string, unknown>, errs: FieldErrors): DraftBusiness {
  const trade = (TRADES as readonly string[]).includes(String(body.trade)) ? (body.trade as Trade) : (errs.add('trade', 'required'), 'massagem');
  const phone = phoneField(body, 'phone', errs, true);
  const sameWa = body.whatsapp_same === 'on';
  return {
    name: str(body, 'name', errs, { max: 80 }), trade,
    address: str(body, 'address', errs, { max: 120 }), postal_code: str(body, 'postal_code', errs, { max: 12 }), city: str(body, 'city', errs, { max: 60 }),
    phone, whatsapp: sameWa ? phone : phoneField(body, 'whatsapp', errs, false),
    instagram: str(body, 'instagram', errs, { max: 40, required: false }).replace(/^@?/, '@').replace(/^@$/, ''),
    owner_name: str(body, 'owner_name', errs, { max: 80 }),
    owner_email: (emailField(body, 'owner_email', errs, true) ?? '').toLowerCase(),
    owner_phone: phoneField(body, 'owner_phone', errs, true),
  };
}

function stepBusiness(ctx: Ctx, d: Draft | null, errors: Record<string, string>, values?: Record<string, unknown>): Reply {
  const l = ctx.locale;
  const b = (values ?? d?.data.business ?? {}) as Partial<DraftBusiness> & Record<string, unknown>;
  const v = (k: string) => String(b[k] ?? '');
  const sameWa = values ? values.whatsapp_same === 'on' : !b.whatsapp || b.whatsapp === b.phone;
  const inner = html`
    <p class="muted">${tr(l, 'Em cerca de dez minutos fica com um site com marcações online. Pode mudar tudo depois.', 'In about ten minutes you’ll have a website with online booking. You can change everything later.')}</p>
    <label>${tr(l, 'Nome do negócio', 'Business name')}<input name="name" value="${v('name')}" maxlength="80" required autocomplete="organization">${fieldErr(ctx, errors, 'name')}</label>
    <fieldset><legend>${tr(l, 'O que faz', 'What you do')}</legend>
      <div class="trade-choices">${TRADES.map((k) => html`<label class="choice trade-choice"><input type="radio" name="trade" value="${k}" ${v('trade') === k ? 'checked' : ''} required> ${tr(l, PRESETS[k].pt, PRESETS[k].en)}</label>`)}</div>
      ${fieldErr(ctx, errors, 'trade')}
    </fieldset>
    <label>${tr(l, 'Morada', 'Address')}<input name="address" value="${v('address')}" maxlength="120" required autocomplete="street-address">${fieldErr(ctx, errors, 'address')}</label>
    <div class="row">
      <label>${tr(l, 'Código postal', 'Postcode')}<input name="postal_code" value="${v('postal_code')}" maxlength="12" required autocomplete="postal-code" inputmode="numeric">${fieldErr(ctx, errors, 'postal_code')}</label>
      <label>${tr(l, 'Localidade', 'Town')}<input name="city" value="${v('city')}" maxlength="60" required autocomplete="address-level2">${fieldErr(ctx, errors, 'city')}</label>
    </div>
    <label>${tr(l, 'Telefone do negócio', 'Business phone')}<input name="phone" value="${v('phone')}" type="tel" required autocomplete="tel">${fieldErr(ctx, errors, 'phone')}</label>
    <label class="check"><input type="checkbox" name="whatsapp_same" ${sameWa ? 'checked' : ''}> ${tr(l, 'O WhatsApp é o mesmo número', 'WhatsApp is the same number')}</label>
    <label>${tr(l, 'WhatsApp (se for outro número)', 'WhatsApp (if it’s another number)')}<input name="whatsapp" value="${sameWa ? '' : v('whatsapp')}" type="tel">${fieldErr(ctx, errors, 'whatsapp')}</label>
    <label>${tr(l, 'Instagram (opcional)', 'Instagram (optional)')}<input name="instagram" value="${v('instagram')}" maxlength="40" placeholder="@"></label>
    <fieldset><legend>${tr(l, 'Quem fica responsável', 'Who runs it')}</legend>
      <label>${tr(l, 'O seu nome', 'Your name')}<input name="owner_name" value="${v('owner_name')}" maxlength="80" required autocomplete="name">${fieldErr(ctx, errors, 'owner_name')}</label>
      <label>Email<input name="owner_email" value="${v('owner_email')}" type="email" required autocomplete="email">${fieldErr(ctx, errors, 'owner_email')}<small>${tr(l, 'Para entrar no painel e receber as marcações.', 'To sign in to the dashboard and get bookings.')}</small></label>
      <label>${tr(l, 'Telemóvel', 'Mobile')}<input name="owner_phone" value="${v('owner_phone')}" type="tel" required autocomplete="tel">${fieldErr(ctx, errors, 'owner_phone')}</label>
    </fieldset>`;
  return stepPage(ctx, d, 1, inner, { errors });
}

// --- Step 2: services --------------------------------------------------------------------
function readServices(body: Record<string, unknown>, d: Draft, errs: FieldErrors): DraftService[] {
  const preset = PRESETS[d.data.business!.trade];
  const categories = [...new Map(preset.services.map((s) => [s.category, s.category_en])).entries()];
  const out: DraftService[] = [];
  for (let i = 0; i < MAX_SERVICES; i++) {
    const name = String(body[`name_${i}`] ?? '').trim().slice(0, 80);
    if (!name || body[`remove_${i}`] === 'on') continue;
    const duration = Number(body[`duration_${i}`]);
    const price = Number(String(body[`price_${i}`] ?? '').replace(',', '.'));
    if (!(duration >= 5 && duration <= 600)) errs.add(`duration_${i}`, 'invalid');
    if (!(price >= 0 && price <= 10000)) errs.add(`price_${i}`, 'invalid');
    const cat = categories.find(([pt]) => pt === body[`category_${i}`]) ?? categories[0];
    const was = (d.data.services ?? [])[i];
    out.push({
      name_pt: name, name_en: was && was.name_pt === name ? was.name_en : '', category: cat[0], category_en: cat[1],
      duration_min: Math.round(duration) || 30, price_eur: Math.round(price * 100) / 100 || 0, buffer_min: preset.services[0].buffer_min,
    });
  }
  if (!out.length) errs.add('_', tr('pt', 'Deixe pelo menos um serviço.', 'Keep at least one service.'));
  return uniqueNames(out as never) as unknown as DraftService[];
}

function stepServices(ctx: Ctx, d: Draft, errors: Record<string, string>): Reply {
  const l = ctx.locale;
  const services = d.data.services ?? [];
  const preset = PRESETS[d.data.business!.trade];
  const categories = [...new Map(preset.services.map((s) => [s.category, s.category_en])).entries()];
  const rows = Math.min(MAX_SERVICES, services.length + 3);
  const inner = html`
    <p class="muted">${tr(l, 'Preenchemos com serviços comuns. Mude nomes, tempos e preços, tire os que não faz e acrescente os seus.', 'We filled in common services. Change names, times and prices, remove what you don’t do and add your own.')}</p>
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
    <p class="muted">${tr(l, 'Precisa de mais linhas? Continue e volte a este passo: aparecem linhas novas.', 'Need more rows? Continue and come back to this step: new rows appear.')}</p>`;
  return stepPage(ctx, d, 2, inner, { errors });
}

// --- Steps 3 and 4: forms that may carry photos -------------------------------------------
async function saveWithPhotos(ctx: Ctx, d: Draft, step: 3 | 4): Promise<Reply> {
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
  if (step === 3) {
    const errs = new FieldErrors();
    const team = readTeam(body, d, uploaded, errs);
    await saveDraftStep(d, { team }, errs.ok && !problems.length ? 4 : 3);
    if (!errs.ok || problems.length) return stepTeam(ctx, d, { ...errs.errors, ...(problems.length ? { _: problems.join(' ') } : {}) });
    return redirect('/criar/4', 303);
  }
  const look = await readLook(body, d, uploaded);
  await saveDraftStep(d, { look }, problems.length ? 4 : 5);
  if (problems.length) return stepLook(ctx, d, { _: problems.join(' ') });
  return redirect(body.again === '1' ? '/criar/4' : '/criar/5', 303);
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

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

async function stepTeam(ctx: Ctx, d: Draft, errors: Record<string, string>): Promise<Reply> {
  const l = ctx.locale;
  const team = d.data.team ?? presetTeam(d.data.business!.trade, d.data.business!.owner_name);
  const services = d.data.services ?? [];
  const media = new Map((await draftMedia(d.id, d.tenant_id)).map((m) => [m.file, m]));
  const rows = Math.min(MAX_PEOPLE, team.people.length + 2);
  const inner = html`
    <fieldset><legend>${tr(l, 'Quem faz os serviços', 'Who does the services')}</legend>
      <p class="muted">${tr(l, 'Cada pessoa tem a sua agenda: os clientes podem escolher com quem marcar.', 'Each person has their own diary: customers can choose who to book with.')}</p>
      ${Array.from({ length: rows }, (_, i) => {
        const p = team.people[i];
        const photo = p?.photo ? media.get(p.photo) : undefined;
        return html`<fieldset class="row-item person-row"><legend>${i + 1}</legend>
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
      <p class="muted">${tr(l, 'Fica igual para toda a equipa. No painel pode depois dar a cada pessoa o seu horário.', 'It’s the same for the whole team. In the dashboard you can later give each person their own hours.')}</p>
      <table class="hours-edit"><tbody>${WEEKDAYS.map(([wd, pt, en]) => {
        const h = team.hours[wd];
        return html`<tr><th scope="row"><label class="check"><input type="checkbox" name="open_${wd}" ${h ? 'checked' : ''}> ${tr(l, pt, en)}</label></th>
          <td><input type="time" name="from_${wd}" value="${h ? hhmm(h[0]) : '09:00'}" step="900" aria-label="${tr(l, `${pt}, abre`, `${en}, opens`)}"></td>
          <td><input type="time" name="to_${wd}" value="${h ? hhmm(h[1]) : '19:00'}" step="900" aria-label="${tr(l, `${pt}, fecha`, `${en}, closes`)}">${fieldErr(ctx, errors, `hours_${wd}`)}</td></tr>`;
      })}</tbody></table>
      <label class="check"><input type="checkbox" name="lunch" ${team.lunch ? 'checked' : ''}> ${tr(l, 'Pausa para almoço das 13:00 às 14:00', 'Lunch break from 13:00 to 14:00')}</label>
    </fieldset>`;
  return stepPage(ctx, d, 3, inner, { errors, multipart: true });
}

// --- Step 4: look --------------------------------------------------------------------------
async function readLook(body: Record<string, string>, d: Draft, uploaded: Record<string, string[]>): Promise<DraftLook> {
  const before = d.data.look ?? presetLook(d.data.business!.trade);
  const theme: Direction = (DIRECTIONS as readonly string[]).includes(body.theme) ? (body.theme as Direction) : directionOf(before.theme);
  const palette = DIRECTION_INFO[theme].palettes.includes(body.palette) ? body.palette : DIRECTION_INFO[theme].palettes.includes(before.palette) ? before.palette : DIRECTION_INFO[theme].palettes[0];
  // Photos the person took out are deleted (files too); new ones are added, up to the limit.
  const removed = new Set(Object.keys(body).filter((k) => k.startsWith('drop_') && body[k] === 'on').map((k) => k.slice(5)));
  for (const file of removed) await deleteDraftMedia(d.id, d.tenant_id, file);
  const keep = (f: string) => (f && !removed.has(f) ? f : '');
  return {
    theme, palette,
    logo: uploaded.logo?.[0] ?? keep(before.logo),
    cover: uploaded.cover?.[0] ?? keep(before.cover),
    photos: [...before.photos.filter((f) => keep(f)), ...(uploaded.photos ?? [])].slice(0, MAX_PHOTOS),
  };
}

/** A small drawing of the person's own site in a theme: name, headline, cover. */
function themeMini(name: string, headline: string, k: Direction, cover?: Media): SafeHtml {
  return html`<span class="mini mini-${k}" aria-hidden="true">
    <span class="mini-bar"><span class="mini-name">${name}</span><span class="mini-btn"></span></span>
    <span class="mini-hero"><span class="mini-title">${headline}</span>${cover ? html`<img class="mini-photo" src="${mediaThumbUrl(cover)}" alt="">` : html`<span class="mini-photo"></span>`}</span>
    <span class="mini-rows"><i></i><i></i><i></i></span>
  </span>`;
}

async function stepLook(ctx: Ctx, d: Draft, errors: Record<string, string>): Promise<Reply> {
  const l = ctx.locale;
  const b = d.data.business!;
  const look = d.data.look ?? presetLook(b.trade);
  const media = new Map((await draftMedia(d.id, d.tenant_id)).map((m) => [m.file, m]));
  const headline = starterSite({ ...d.data, business: b, look }).pages[0].sections[0].data.headline_pt as string;
  const thumb = (f: string, label: string, name: string) => {
    const m = media.get(f);
    return m ? html`<li class="media-card"><img src="${mediaThumbUrl(m)}" alt=""><label class="check"><input type="checkbox" name="drop_${f}"> ${tr(l, 'Tirar', 'Remove')} ${label}</label></li>` : '';
  };
  // Swatches go in a nonce'd style block: the CSP forbids style="".
  const swatches = Object.entries(PALETTES).map(([k, p]) => `.sw-${k} i:nth-child(1){background:${p.ink}}.sw-${k} i:nth-child(2){background:${p.paper}}.sw-${k} i:nth-child(3){background:${p.accent}}.sw-${k} i:nth-child(4){background:${p.soft}}`).join('');
  const current = directionOf(look.theme);
  const p0 = PALETTES[look.palette] ?? PALETTES[DIRECTION_INFO[current].palettes[0]];
  const vars = `:root{--ink:${p0.ink};--paper:${p0.paper};--accent:${p0.accent};--soft:${p0.soft}}`;
  const inner = html`${raw(`<style nonce="${ctx.nonce}">${swatches}${vars}</style>`)}
    <p class="muted">${tr(l, 'Pode saltar este passo e escolher depois. Sem fotos, o site usa um topo só com texto.', 'You can skip this step and choose later. Without photos, the site uses a text-only top.')}</p>
    <fieldset><legend>${tr(l, 'Estilo', 'Style')}</legend>
      <div class="theme-cards">${DIRECTIONS.map((k) => html`<label class="theme-card">
        <input type="radio" name="theme" value="${k}" ${current === k ? 'checked' : ''}>
        ${themeMini(b.name, headline, k, look.cover ? media.get(look.cover) : undefined)}
        <span class="theme-card-text"><strong>${tr(l, DIRECTION_INFO[k].pt, DIRECTION_INFO[k].en)}</strong><small>${tr(l, DIRECTION_INFO[k].hint_pt, DIRECTION_INFO[k].hint_en)}</small>
          <a href="/criar/previa?tema=${k}" target="_blank" rel="noopener">${tr(l, 'Ver o meu site neste tema', 'See my site in this theme')}</a></span>
      </label>`)}</div>
    </fieldset>
    <fieldset><legend>${tr(l, 'Cores', 'Colours')}</legend>
      <div class="palettes">${DIRECTION_INFO[current].palettes.map((k) => html`<label class="check choice palette sw-${k}"><input type="radio" name="palette" value="${k}" ${look.palette === k ? 'checked' : ''}>
        <span class="swatch" aria-hidden="true"><i></i><i></i><i></i><i></i></span> ${tr(l, PALETTES[k].pt, PALETTES[k].en)}</label>`)}</div>
      <small>${tr(l, 'Se mudar de tema, as cores passam às desse tema.', 'If you change theme, the colours switch to that theme’s.')}</small>
    </fieldset>
    <fieldset><legend>${tr(l, 'Fotos', 'Photos')}</legend>
      <label>${tr(l, 'Logótipo (opcional)', 'Logo (optional)')}<input type="file" name="logo" accept="${IMAGE_ACCEPT}"></label>
      <label>${tr(l, 'Foto de capa: o espaço, uma marquesa, uma cadeira', 'Cover photo: the space, a treatment table, a chair')}<input type="file" name="cover" accept="${IMAGE_ACCEPT}"></label>
      <label>${tr(l, `Mais fotos do espaço e do trabalho (até ${MAX_PHOTOS})`, `More photos of the space and your work (up to ${MAX_PHOTOS})`)}<input type="file" name="photos" accept="${IMAGE_ACCEPT}" multiple></label>
      <small>${tr(l, 'Ao telemóvel pode tirar a foto na hora. A localização GPS e outros dados das fotos são removidos.', 'On a phone you can take the photo right away. GPS location and other photo data are removed.')}</small>
      <ul class="media-grid">${[thumb(look.logo, tr(l, 'o logótipo', 'the logo'), 'logo'), thumb(look.cover, tr(l, 'a capa', 'the cover'), 'cover'), ...look.photos.map((f) => thumb(f, '', 'photo'))]}</ul>
      <button class="btn btn-quiet" type="submit" name="again" value="1">${tr(l, 'Guardar e ver as fotos', 'Save and see the photos')}</button>
    </fieldset>`;
  return stepPage(ctx, d, 4, inner, { errors, multipart: true });
}

/** The person's own site as it will be, in a chosen theme, before it exists. */
export async function signupPreview(ctx: Ctx): Promise<Reply> {
  const d = await findDraft(ctx.cookies[COOKIE]);
  if (!d?.data.business || !d.data.look || !d.data.services || !d.data.team) return redirect('/criar', 302);
  const asked = ctx.query.get('tema') ?? '';
  const theme: Direction = (DIRECTIONS as readonly string[]).includes(asked) || asked in LEGACY_THEME ? directionOf(asked) : directionOf(d.data.look.theme);
  const look = { ...d.data.look, theme, palette: DIRECTION_INFO[theme].palettes.includes(d.data.look.palette) ? d.data.look.palette : DIRECTION_INFO[theme].palettes[0] };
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
  ctx.tenant = tenant;
  const page = sitePage(ctx, { title: spec.name, body: html`<p class="preview-bar" role="status">${tr(ctx.locale, 'Pré-visualização: o site ainda não está publicado.', 'Preview: the site isn’t published yet.')} <a href="/criar/4">${tr(ctx.locale, 'Voltar', 'Back')}</a></p>${body}`, bodyClass: 'home', css: pics.css(), noindex: true });
  ctx.tenant = null;
  return htmlReply(page, 200, { 'cache-control': 'private, no-store' });
}

// --- Step 5: address, summary, publish -------------------------------------------------
async function stepAddress(ctx: Ctx, d: Draft, errors: Record<string, string>, values?: Record<string, unknown>): Promise<Reply> {
  const l = ctx.locale;
  const b = d.data.business!;
  const slug = String(values?.slug ?? d.data.slug ?? suggestSlug(b.name));
  const look = d.data.look ?? presetLook(b.trade);
  const inner = html`
    <label>${tr(l, 'Endereço do site', 'Website address')}
      <span class="slug-field"><input name="slug" value="${slug}" maxlength="40" required pattern="[a-z0-9-]{2,40}" autocapitalize="off" spellcheck="false" class="js-slug"><span class="slug-domain">.${config.platformDomain}</span></span>
      <small class="js-slug-status" aria-live="polite">${tr(l, 'Letras minúsculas, números e hífenes. Mais tarde pode usar o seu próprio domínio.', 'Lowercase letters, digits and hyphens. Later you can use your own domain.')}</small>
      ${fieldErr(ctx, errors, 'slug')}</label>
    <section class="panel summary-panel"><h2>${tr(l, 'Resumo', 'Summary')}</h2>
      <dl class="facts">
        <div><dt>${tr(l, 'Negócio', 'Business')}</dt><dd>${b.name}, ${tr(l, PRESETS[b.trade].pt, PRESETS[b.trade].en).toLowerCase()} · ${b.city}</dd></div>
        <div><dt>${tr(l, 'Serviços', 'Services')}</dt><dd>${(d.data.services ?? []).length} <a href="/criar/2">${tr(l, 'mudar', 'change')}</a></dd></div>
        <div><dt>${tr(l, 'Equipa', 'Team')}</dt><dd>${(d.data.team?.people ?? []).map((p) => p.name).join(', ')} <a href="/criar/3">${tr(l, 'mudar', 'change')}</a></dd></div>
        <div><dt>${tr(l, 'Estilo', 'Style')}</dt><dd>${tr(l, DIRECTION_INFO[directionOf(look.theme)].pt, DIRECTION_INFO[directionOf(look.theme)].en)}, ${tr(l, `${look.photos.length + (look.cover ? 1 : 0)} fotos`, `${look.photos.length + (look.cover ? 1 : 0)} photos`)} <a href="/criar/4">${tr(l, 'mudar', 'change')}</a></dd></div>
        <div><dt>${tr(l, 'Pagamentos', 'Payments')}</dt><dd>${tr(l, 'No dia, no espaço. Os pagamentos online ligam-se depois, no painel.', 'On the day, at your place. Online payments are switched on later, in the dashboard.')}</dd></div>
      </dl>
      <p class="muted">${tr(l, 'Fica em período experimental de 30 dias, sem compromisso. Os textos iniciais do site são um ponto de partida: reveja-os no painel.', 'It starts with a 30-day trial, no commitment. The site’s starter texts are a starting point: review them in the dashboard.')}</p>
    </section>
    <label class="check"><input type="checkbox" name="terms" ${values?.terms === 'on' ? 'checked' : ''} required> <span>${tr(l, 'Aceito os', 'I accept the')} <a href="/termos" target="_blank" rel="noopener">${tr(l, 'termos de serviço', 'terms of service')}</a>.</span></label>
    ${fieldErr(ctx, errors, 'terms')}
    <label class="check"><input type="checkbox" name="dpa" ${values?.dpa === 'on' ? 'checked' : ''} required> <span>${tr(l, 'Aceito o', 'I accept the')} <a href="/dpa" target="_blank" rel="noopener">${tr(l, 'acordo de tratamento de dados', 'data processing agreement')}</a> ${tr(l, '(o negócio é responsável pelos dados dos seus clientes; nós tratamo-los em seu nome).', '(the business is responsible for its customers’ data; we process it on its behalf).')}</span></label>
    ${fieldErr(ctx, errors, 'dpa')}`;
  return stepPage(ctx, d, 5, inner, { errors, submit: tr(l, 'Publicar o meu site', 'Publish my site'), scripts: ['/static/js/signup.js'] });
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
  if (!errs.ok) return stepAddress(ctx, d, errs.errors, body);
  await saveDraftStep(d, { slug }, 5);
  try {
    const r = await publishDraft(d);
    const clear = cookie(COOKIE, '', { maxAge: 0, secure: isSecureRequest(ctx.req) });
    const site = `${tenantBaseUrl({ slug: r.slug, primary_domain: null })}/`;
    // A page, not a redirect: the CSP (form-action 'self') rightly blocks a form
    // from landing on another site, and the new business is another site.
    return platformPage(ctx, { title: tr(l, 'Publicado', 'Published'), headers: { 'set-cookie': clear }, body: html`<section class="done">
      <h1>${tr(l, 'O seu site está online', 'Your site is online')}</h1>
      <p><a href="${site}" target="_blank" rel="noopener">${site.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></p>
      ${r.loginUrl
        ? html`<p>${tr(l, 'Enviámos-lhe um email para confirmar o endereço. No painel vê as marcações e muda o que quiser no site.', 'We emailed you to confirm your address. In the dashboard you see bookings and change anything on the site.')}</p>
          <p><a class="btn" href="${r.loginUrl}">${tr(l, 'Abrir o meu painel', 'Open my dashboard')}</a></p>
          <p class="muted">${tr(l, 'Este botão entra sem palavra-passe durante 5 minutos. Depois, peça um link em', 'This button signs you in without a password for 5 minutes. After that, ask for a link at')} <a href="/entrar">/entrar</a>.</p>`
        : html`<p>${tr(l, 'Enviámos ao responsável um email para escolher a palavra-passe e confirmar o email.', 'We emailed the owner a link to choose their password and confirm their email.')}</p>
          <p><a class="btn" href="/ops/negocios/${r.tenantId}">${tr(l, 'Ver o negócio em /ops', 'See the business in /ops')}</a></p>`}
    </section>` });
  } catch (err) {
    if (!(err instanceof SignupError)) throw err;
    if (err.code === 'slug') return stepAddress(ctx, d, { slug: tr(l, SLUG_MESSAGES.taken[0], SLUG_MESSAGES.taken[1]) }, body);
    if (err.code === 'limit') return stepAddress(ctx, d, { _: tr(l, 'Este email já criou vários negócios hoje. Tente amanhã ou fale connosco.', 'This email has already created several businesses today. Try tomorrow or contact us.') }, body);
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
