import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { billingPage, checkout, portal } from './web/admin/billing.ts';
import { config } from './config.ts';
import { closeDb } from './db.ts';
import { log } from './lib/log.ts';
import { html } from './lib/html.ts';
import { pickLocale } from './lib/i18n.ts';
import {
  HttpError, Router, clientIp, cookie, htmlReply, isPlatformHost, isSecureRequest, jsonReply, movedPlatformHost, newNonce, parseCookies, requestHost, securityHeaders,
  type Ctx, type Handler, type Reply,
} from './http/core.ts';
import { loadSession } from './http/guards.ts';
import { awaitingOwner, tenantBaseUrl, tenantForHost, type Tenant } from './domain/tenants.ts';
import { startJobLoop } from './domain/jobs.ts';
import { customPage, homePage, policyPage, privacyPage } from './web/site.ts';
import { reschedulePage, rescheduleSubmit } from './web/reschedule.ts';
import { apiBookingStatus, apiCreateBooking, apiDays, apiSlots, bookingIcs, bookingPage, cancelByCustomer, manageBookingPage, paymentPage } from './web/booking.ts';
import { cron, domainProbe, fiscalWebhook, healthz, mockCheckoutPage, mockCheckoutSubmit, readyz, stripeWebhook } from './web/hooks.ts';
import {
  acceptLegal, accountPage, changeLanguage, changePassword, loginPage, loginSubmit, logout, requireAdmin, requireOwner, resendVerification, setPasswordPage, setPasswordSubmit,
  tokenSignIn, tokenSignInPage,
} from './web/admin/auth.ts';
import {
  dpaPage, signupPreview, signupResume, signupSave, signupSlugCheck, signupStart, signupStep, proposedTermsPage, termsPage, verifyEmail,
} from './web/signup.ts';
import { platformPrivacy } from './web/platform-privacy.ts';
import { recoveryPage, recoverySubmit } from './web/recovery.ts';
import { googleStart, googleCallback, signInPage, signInSubmit } from './web/google.ts';
import { devDirection, devFamily } from './web/site.ts';
import { draftStep, familyApply, accentPreview } from './web/admin/themes.ts';
import { aiApply, aiCancel, aiEdit, aiGenerate, aiJob } from './web/admin/ai.ts';
import { aiSignupCancel, aiSignupChoose, aiSignupGenerate, aiSignupJob } from './web/signup-ai.ts';
import { stopAi } from './ai/jobs.ts';
import { designGallery } from './web/design-gallery.ts';
import { ogImage } from './web/og-image.ts';
import { platformRobotsTxt, platformSitemapXml, robotsTxt, sitemapXml } from './web/seo.ts';
import { editorPage } from './web/admin/editor.ts';
import { adminSlots, agenda, bookingAction, bookingDetail, bookingList, bookingPay, bookingRefund, newBookingForm, newBookingSubmit } from './web/admin/bookings.ts';
import { invoicingPage, invoicingSave } from './web/admin/salon-invoicing.ts';
import { serviceForm, serviceSave, servicesPage, staffForm, staffSave, teamPage, timeOffAdd, timeOffDelete, timeOffPage } from './web/admin/catalog.ts';
import { settingsPage, settingsSave, stripeOnboard, stripeReturn } from './web/admin/settings.ts';
import { pageAdd, pageDelete, pageDeleteConfirm, pageMove, siteAdminPage, siteDiscard, sitePublish, siteRestore, siteSave } from './web/admin/site.ts';
import { hideOnboarding } from './web/admin/onboarding.ts';
import { contactSubmit, homePage as platformHomePage, tourPage } from './web/home.ts';
import {
  opsAssisted, opsBusiness, opsDelivery, opsContactHandled, opsContacts, opsExtend, opsHome, opsTermsPreview, opsRetryTerms, opsRetryVerification, opsImpersonate, opsLoginPage, opsLoginSubmit, opsLogout, opsReactivate, opsSetupPage, opsSetupSubmit, opsSuspend,
  requireFounder,
} from './web/ops.ts';
import {
  pageEditor, pageSave, sectionAdd, sectionChooser, sectionDelete, sectionDeleteConfirm, sectionEditor, sectionMove, sectionSave, sectionToggle, sectionDuplicate, sectionUndo,
} from './web/admin/pages.ts';
import { shareFile, sharePage } from './web/admin/share.ts';
import { morePage } from './web/admin/more.ts';
import { feedCreate, feedIcs, feedRevoke, phonePage } from './web/admin/phone.ts';
import { appIcon, manifest, pushRemove, pushSubscribe, pushTest, serviceWorker } from './web/admin/push.ts';
import { localMedia, mediaDelete, mediaFocal, mediaPage, mediaSave, mediaUpload, ownerUpload } from './web/admin/media.ts';
import { customerErase, customersCsv, customersPage } from './web/admin/customers.ts';
import { sitePage } from './web/layout.ts';

// Routes that work on any host (platform domain or studio domain).
const platform = new Router()
  .get('/healthz', healthz)
  .get('/readyz', readyz)
  .get('/.well-known/reservo-domain', domainProbe)
  .post('/internal/cron', cron)
  .get('/media/t/:tenant/:file', localMedia)
  .post('/hooks/stripe/billing', fiscalWebhook)
  .post('/hooks/stripe', stripeWebhook);

/** The platform's own pages, on its domain (bare, www. or app.) when no business uses that host. */
const signup = new Router()
  .get('/', (ctx) => platformHomePage(ctx))
  .get('/como-funciona', tourPage)
  .post('/contacto', contactSubmit)
  .get('/criar', signupStart)
  .get('/criar/endereco', signupSlugCheck)
  .get('/criar/previa', signupPreview)
  .post('/criar/ia/gerar', aiSignupGenerate)
  .get('/criar/ia/:id', aiSignupJob)
  .post('/criar/ia/:id/cancelar', aiSignupCancel)
  .post('/criar/ia/:id/escolher', aiSignupChoose)
  .get('/criar/continuar/:token', signupResume)
  .get('/criar/:step', (ctx) => signupStep(ctx))
  .post('/criar/:step', signupSave)
  .get('/recuperar', (ctx) => recoveryPage(ctx))
  .post('/recuperar', recoverySubmit)
  .get('/entrar', (ctx) => signInPage(ctx))
  .post('/entrar', signInSubmit)
  .post('/entrar/google', googleStart)
  .get('/entrar/google/callback', googleCallback)
  .get('/verificar/:token', verifyEmail)
  .get('/privacidade', platformPrivacy)
  .get('/termos', termsPage)
  .get('/termos/proposta-2026-12-17', proposedTermsPage)
  .get('/robots.txt', platformRobotsTxt)
  .get('/sitemap.xml', platformSitemapXml)
  .get('/_design', designGallery)
  .get('/dpa', dpaPage);

/** The founder admin, only on app.<domain> (its cookie is host-only and SameSite=Strict). */
const f = requireFounder;
const ops = new Router()
  .get('/ops', f(opsHome))
  .get('/ops/termos/proposta-2026-12-17', f(opsTermsPreview))
  .post('/ops/faturacao/envio', f(opsDelivery))
  .post('/ops/verificacao/repetir', f(opsRetryVerification))
  .post('/ops/termos/repetir', f(opsRetryTerms))
  .get('/ops/entrar', (ctx) => opsLoginPage(ctx))
  .post('/ops/entrar', opsLoginSubmit)
  .post('/ops/sair', f(opsLogout))
  .get('/ops/configurar/:token', (ctx) => opsSetupPage(ctx))
  .post('/ops/configurar/:token', opsSetupSubmit)
  .post('/ops/criar', f(opsAssisted))
  .get('/ops/contactos', f(opsContacts))
  .post('/ops/contactos/:id/tratado', f(opsContactHandled))
  .get('/ops/negocios/:id', f(opsBusiness))
  .post('/ops/negocios/:id/suspender', f(opsSuspend))
  .post('/ops/negocios/:id/reativar', f(opsReactivate))
  .post('/ops/negocios/:id/prolongar', f(opsExtend))
  .post('/ops/negocios/:id/entrar-como', f(opsImpersonate));

function isPlatformRoot(host: string): boolean {
  const d = config.platformDomain;
  return host === d || host === `www.${d}` || host === `app.${d}`;
}

/**
 * Public pages on a business's other hosts (www., the platform subdomain) move
 * to its primary own domain once that is active. The dashboard, previews and
 * API calls stay where they are, so the platform address keeps working as a
 * fallback. A day's cache, not forever: a lapsed domain must be undoable.
 */
function primaryDomainRedirect(ctx: Ctx, t: Tenant): Reply | null {
  const primary = t.primary_domain;
  if (!primary || isPlatformHost(primary) || ctx.host === primary) return null;
  if (ctx.method !== 'GET' && ctx.method !== 'HEAD') return null;
  if (/^\/(admin|api)(\/|$)/.test(ctx.path) || ctx.query.has('preview')) return null;
  return { status: 301, headers: { location: tenantBaseUrl(t) + ctx.url.pathname + ctx.url.search, 'cache-control': 'public, max-age=86400' } };
}

// Routes on a studio's own site.
const a = requireAdmin, o = requireOwner;
const site = new Router()
  .get('/', homePage)
  .get('/marcar', bookingPage)
  .get('/privacidade', privacyPage)
  .get('/cancelamentos', policyPage)
  .get('/api/slots', apiSlots)
  .get('/api/days', apiDays)
  .post('/api/bookings', apiCreateBooking)
  .get('/api/reserva/:ref/estado', apiBookingStatus)
  .get('/reserva/:ref', manageBookingPage)
  .get('/reserva/:ref/pagamento', paymentPage)
  .get('/reserva/:ref/calendario.ics', bookingIcs)
  .post('/reserva/:ref/cancelar', cancelByCustomer)
  .get('/reserva/:ref/alterar', (ctx) => reschedulePage(ctx))
  .post('/reserva/:ref/alterar', rescheduleSubmit)
  .get('/pay/mock-checkout/:paymentId', mockCheckoutPage)
  .post('/pay/mock-checkout/:paymentId', mockCheckoutSubmit)
  // Owner dashboard
  .get('/admin/login', loginPage)
  .post('/admin/login', loginSubmit)
  .get('/admin/entrar/:token', tokenSignInPage)
  .post('/admin/entrar/:token', tokenSignIn)
  .get('/admin/palavra-passe/:token', (ctx) => setPasswordPage(ctx))
  .post('/admin/palavra-passe/:token', setPasswordSubmit)
  .post('/admin/onboarding/verify', o(resendVerification))
  .post('/admin/onboarding/hide', o(hideOnboarding))
  .post('/admin/logout', a(logout))
  .get('/admin', a(agenda))
  .get('/admin/bookings', a(bookingList))
  .get('/admin/bookings/new', a((ctx) => newBookingForm(ctx)))
  .post('/admin/bookings/new', a(newBookingSubmit))
  .get('/admin/bookings/:id', a(bookingDetail))
  .post('/admin/bookings/:id/action', a(bookingAction))
  .post('/admin/bookings/:id/pay', a(bookingPay))
  .post('/admin/bookings/:id/refund', o(bookingRefund))
  .get('/admin/faturacao', o((ctx) => invoicingPage(ctx)))
  .post('/admin/faturacao/:kind/:id', o(invoicingSave))
  .get('/admin/api/slots', a(adminSlots))
  .get('/admin/services', a(servicesPage))
  .get('/admin/services/new', o((ctx) => serviceForm(ctx)))
  .post('/admin/services/new', o(serviceSave))
  .get('/admin/services/:id', o((ctx) => serviceForm(ctx)))
  .post('/admin/services/:id', o(serviceSave))
  .get('/admin/team', a(teamPage))
  .get('/admin/team/new', o((ctx) => staffForm(ctx)))
  .post('/admin/team/new', o(staffSave))
  .get('/admin/team/:id', o((ctx) => staffForm(ctx)))
  .post('/admin/team/:id', o(staffSave))
  .get('/admin/time-off', a((ctx) => timeOffPage(ctx)))
  .post('/admin/time-off', a(timeOffAdd))
  .post('/admin/time-off/:id/delete', a(timeOffDelete))
  .get('/admin/media', o((ctx) => mediaPage(ctx)))
  .post('/admin/media/upload', ownerUpload(mediaUpload))
  .post('/admin/media/focal', o(mediaFocal))
  .post('/admin/media/:id/delete', o(mediaDelete))
  .post('/admin/media/:id', o(mediaSave))
  .get('/admin/site', o((ctx) => siteAdminPage(ctx)))
  .post('/admin/site', o(siteSave))
  .post('/admin/site/publish', o(sitePublish))
  .get('/admin/site/accent-preview', o(accentPreview))
  .post('/admin/site/family', o(familyApply))
  .post('/admin/site/ai/generate', o(aiGenerate))
  .post('/admin/site/ai/edit', o(aiEdit))
  .get('/admin/site/ai/jobs/:id', o(aiJob))
  .post('/admin/site/ai/jobs/:id/apply', o(aiApply))
  .post('/admin/site/ai/jobs/:id/cancel', o(aiCancel))
  .post('/admin/site/undo', o((ctx) => draftStep(ctx, -1)))
  .post('/admin/site/redo', o((ctx) => draftStep(ctx, 1)))
  .post('/admin/site/discard', o(siteDiscard))
  .post('/admin/site/versions/:id/restore', o(siteRestore))
  .post('/admin/site/pages', o(pageAdd))
  .get('/admin/site/pages/:pid', o((ctx) => pageEditor(ctx)))
  .post('/admin/site/pages/:pid', o(pageSave))
  .post('/admin/site/pages/:pid/move', o(pageMove))
  .get('/admin/site/pages/:pid/delete', o(pageDeleteConfirm))
  .post('/admin/site/pages/:pid/delete', o(pageDelete))
  .get('/admin/site/pages/:pid/add', o(sectionChooser))
  .post('/admin/site/pages/:pid/sections', o(sectionAdd))
  .get('/admin/site/editor', o(editorPage))
  .get('/admin/site/pages/:pid/sections/:sid', o((ctx) => sectionEditor(ctx)))
  .post('/admin/site/pages/:pid/sections/:sid', o(sectionSave))
  .post('/admin/site/pages/:pid/sections/:sid/move', o(sectionMove))
  .post('/admin/site/pages/:pid/sections/:sid/toggle', o(sectionToggle))
  .post('/admin/site/pages/:pid/sections/:sid/undo', o(sectionUndo))
  .post('/admin/site/pages/:pid/sections/:sid/duplicate', o(sectionDuplicate))
  .get('/admin/site/pages/:pid/sections/:sid/delete', o(sectionDeleteConfirm))
  .post('/admin/site/pages/:pid/sections/:sid/delete', o(sectionDelete))
  .get('/admin/settings', o((ctx) => settingsPage(ctx)))
  .post('/admin/settings', o(settingsSave))
  .get('/admin/settings/stripe', o(stripeOnboard))
  .get('/admin/settings/stripe/return', o(stripeReturn))
  .get('/admin/customers', o(customersPage))
  .get('/admin/customers.csv', o(customersCsv))
  .post('/admin/customers/:id/erase', o(customerErase))
  .get('/admin/billing', o(billingPage))
  .post('/admin/billing/checkout', o(checkout))
  .post('/admin/billing/portal', o(portal))
  .get('/admin/account', a((ctx) => accountPage(ctx)))
  .get('/admin/telemovel', a((ctx) => phonePage(ctx)))
  .get('/admin/mais', a(morePage))
  .get('/admin/partilhar', a(sharePage))
  .get('/admin/partilhar/:file', a(shareFile))
  .post('/admin/telemovel/calendario', o(feedCreate))
  .post('/admin/telemovel/calendario/:id/apagar', o(feedRevoke))
  .post('/admin/push', a(pushSubscribe))
  .post('/admin/push/teste', a(pushTest))
  .post('/admin/push/:id/apagar', a(pushRemove))
  .get('/admin/sw.js', serviceWorker)
  .get('/admin/manifest.webmanifest', manifest)
  .get('/admin/icon/:size', appIcon)
  .post('/admin/account/password', a(changePassword))
  .post('/admin/account/language', a(changeLanguage))
  .post('/admin/legal', o(acceptLegal))
  .post('/admin/dpa', o(acceptLegal)) // the notice's address until 13 Dec 2026
  .get('/robots.txt', robotsTxt)
  .get('/og.png', ogImage)
  .get('/calendario/:token', feedIcs)
  .get('/sitemap.xml', sitemapXml)
  // Pages the business added (/<address>); last, so the app's own paths win.
  .get('/:page', customPage);

// --- Static files -------------------------------------------------------------
const PUBLIC_DIR = join(import.meta.dirname, '..', 'public');
const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};
const staticCache = new Map<string, { body: Buffer; etag: string; type: string }>();

async function serveStatic(ctx: Ctx): Promise<Reply | null> {
  if (!ctx.path.startsWith('/static/')) return null;
  const rel = normalize(ctx.path.slice('/static/'.length)).replace(/^(\.\.(\/|\\|$))+/, '');
  const type = TYPES[extname(rel)];
  if (!type || rel.includes('..')) return { status: 404, body: 'Not found' };
  let entry = config.isProd ? staticCache.get(rel) : undefined;
  if (!entry) {
    const file = join(PUBLIC_DIR, rel);
    if (!file.startsWith(PUBLIC_DIR)) return { status: 404, body: 'Not found' };
    try {
      if (!(await stat(file)).isFile()) return { status: 404, body: 'Not found' };
      const body = await readFile(file);
      entry = { body, type, etag: `"${createHash('sha1').update(body).digest('base64url').slice(0, 16)}"` };
      if (config.isProd) staticCache.set(rel, entry);
    } catch { return { status: 404, body: 'Not found' }; }
  }
  if (ctx.req.headers['if-none-match'] === entry.etag) return { status: 304, headers: { etag: entry.etag } };
  const versioned = ctx.query.has('v');
  return {
    status: 200,
    headers: {
      'content-type': entry.type, etag: entry.etag,
      'cache-control': versioned && config.isProd ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      ...(extname(rel).startsWith('.woff') ? { 'access-control-allow-origin': '*' } : {}),
    },
    body: entry.body,
  };
}

// --- Request handling ---------------------------------------------------------
function errorPage(ctx: Ctx, status: number, message: string): Reply {
  if (ctx.path.startsWith('/api/') || ctx.path.startsWith('/admin/api/') || ctx.path.startsWith('/hooks/')) return jsonReply({ error: message }, status);
  const l = ctx.locale;
  const body = html`<section class="section prose"><h1>${status === 404 ? (l === 'en' ? 'Page not found' : 'Página não encontrada') : status === 429 ? (l === 'en' ? 'Slow down' : 'Demasiados pedidos') : l === 'en' ? 'Something went wrong' : 'Algo correu mal'}</h1>
    <p>${message}</p><p><a class="btn" href="/">${l === 'en' ? 'Go to the home page' : 'Ir para o início'}</a></p></section>`;
  if (ctx.tenant) return htmlReply(sitePage(ctx, { title: String(status), body, noindex: true }), status);
  return htmlReply(html`<!doctype html><meta charset="utf-8"><title>${status}</title><p>${message}</p>`, status);
}

function chooseLocale(ctx: Ctx): { locale: 'pt' | 'en'; setCookie?: string } {
  const fallback = ctx.tenant?.default_locale ?? 'pt';
  const q = ctx.query.get('lang');
  // A draft preview (the editor's frame) shows a language without making it the visitor's choice.
  if (q === 'pt' || q === 'en') return { locale: q, setCookie: ctx.query.has('preview') ? undefined : cookie('lang', q, { maxAge: 31536000, secure: isSecureRequest(ctx.req), httpOnly: false }) };
  if (ctx.cookies.lang) return { locale: pickLocale(ctx.cookies.lang, fallback) };
  // First visit: tourists whose browser isn't Portuguese get English.
  const al = String(ctx.req.headers['accept-language'] ?? '').toLowerCase();
  if (al && !al.startsWith('pt') && fallback === 'pt') return { locale: 'en' };
  return { locale: fallback };
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const started = performance.now();
  let url: URL;
  try { url = new URL(req.url ?? '/', 'http://x'); } catch { res.writeHead(400).end('Bad request'); return; }
  const ctx: Ctx = {
    req, res, method: req.method ?? 'GET', url, path: url.pathname.replace(/\/+$/, '') || '/', params: {}, query: url.searchParams,
    host: requestHost(req), ip: clientIp(req), cookies: parseCookies(req.headers.cookie), tenant: null, locale: 'pt', session: null, nonce: newNonce(),
  };
  const secure = isSecureRequest(req);
  let reply: Reply;
  const extraCookies: string[] = [];
  try {
    // The platform's old domain: same name, same path on the current one.
    // 308 keeps the method and body (forms, webhooks); a day's cache, so a
    // mistake can be undone.
    const movedHost = movedPlatformHost(ctx.host);
    const stat = movedHost ? null : await serveStatic(ctx);
    if (movedHost) {
      const status = ctx.method === 'GET' || ctx.method === 'HEAD' ? 301 : 308;
      reply = { status, headers: { location: `${secure ? 'https' : 'http'}://${movedHost}${url.pathname}${url.search}`, 'cache-control': 'public, max-age=86400' } };
    } else if (stat) reply = stat;
    else {
      const p = platform.match(ctx.method, ctx.path);
      if (p && p !== 'method') {
        ctx.params = p.params;
        reply = await p.handler(ctx);
      } else {
        ctx.tenant = await tenantForHost(ctx.host);
        if (ctx.tenant) ctx.tenant = devFamily(ctx, devDirection(ctx, ctx.tenant));
        const moved = ctx.tenant && primaryDomainRedirect(ctx, ctx.tenant);
        if (!ctx.tenant && isPlatformRoot(ctx.host)) {
          const lc = chooseLocale(ctx);
          ctx.locale = lc.locale;
          if (lc.setCookie) extraCookies.push(lc.setCookie);
          const isOps = ctx.path === '/ops' || ctx.path.startsWith('/ops/');
          const m = isOps ? (ctx.host === `app.${config.platformDomain}` ? ops.match(ctx.method, ctx.path) : null) : signup.match(ctx.method, ctx.path);
          if (m === 'method') reply = errorPage(ctx, 405, 'Method not allowed');
          else if (!m) reply = errorPage(ctx, 404, ctx.locale === 'en' ? 'This page doesn’t exist.' : 'Esta página não existe.');
          else { ctx.params = m.params; reply = await (m.handler as Handler)(ctx); }
        } else if (!ctx.tenant) {
          reply = htmlReply(html`<!doctype html><meta charset="utf-8"><title>${config.platformName}</title><p>${config.platformName}: no business is configured for ${ctx.host}.</p>`, 404);
        } else if (awaitingOwner(ctx.tenant) && !/^\/admin(?:\/|$)/.test(ctx.path)) {
          reply = htmlReply(html`<!doctype html><meta charset="utf-8"><title>${config.platformName}</title><p>${chooseLocale(ctx).locale === 'en' ? 'This site is not available yet.' : 'Este site ainda não está disponível.'}</p>`, 404, { 'cache-control': 'no-store' });
        } else if (moved) {
          reply = moved;
        } else {
          const lc = chooseLocale(ctx);
          ctx.locale = lc.locale;
          if (lc.setCookie) extraCookies.push(lc.setCookie);
          if (ctx.path.startsWith('/admin')) ctx.session = await loadSession(ctx);
          const m = site.match(ctx.method, ctx.path);
          if (m === 'method') reply = errorPage(ctx, 405, 'Method not allowed');
          else if (!m) reply = errorPage(ctx, 404, ctx.locale === 'en' ? 'This page doesn’t exist.' : 'Esta página não existe.');
          else { ctx.params = m.params; reply = await (m.handler as Handler)(ctx); }
        }
      }
    }
  } catch (err) {
    if (err instanceof HttpError) {
      reply = errorPage(ctx, err.status, err.expose ? err.message : 'Error');
    } else {
      log.error('request failed', { err, path: logPath(ctx.path), method: ctx.method, host: ctx.host });
      reply = errorPage(ctx, 500, ctx.locale === 'en' ? 'Please try again in a moment.' : 'Tente novamente dentro de momentos.');
    }
  }

  const headers: Record<string, string | string[]> = { ...securityHeaders(ctx, secure), ...(reply.headers ?? {}) };
  if (extraCookies.length) {
    const existing = headers['set-cookie'];
    headers['set-cookie'] = [...(Array.isArray(existing) ? existing : existing ? [existing] : []), ...extraCookies];
  }
  const body = reply.body === undefined ? undefined : typeof reply.body === 'string' || Buffer.isBuffer(reply.body) ? reply.body : reply.body.value;
  if (!res.headersSent) {
    res.writeHead(reply.status, headers);
    res.end(ctx.method === 'HEAD' ? undefined : body);
  }
  const ms = Math.round(performance.now() - started);
  if (!ctx.path.startsWith('/static/') && ctx.path !== '/healthz') {
    log.info('http', { method: ctx.method, path: logPath(ctx.path), status: reply.status, ms, host: ctx.host, tenant: ctx.tenant?.slug });
  }
}

// Authentication and resume links are bearer credentials.
export function logPath(path: string) {
  // Match the router, which skips empty path segments.
  return path.replace(/\/{2,}/g, '/').replace(/^(\/(?:admin\/(?:entrar|palavra-passe)|verificar|criar\/continuar|ops\/configurar|calendario))\/.+$/, '$1/[redacted]');
}

export function createAppServer() {
  const server = createServer({ requestTimeout: 30_000, headersTimeout: 15_000, keepAliveTimeout: 65_000 }, (req, res) => {
    handle(req, res).catch((err) => {
      log.error('unhandled', { err });
      if (!res.headersSent) res.writeHead(500).end('Internal error');
    });
  });
  return server;
}

import { drainAccessMail } from './lib/access-mail.ts';
import { isMain } from './lib/main.ts';
if (isMain(import.meta.url)) {
  const server = createAppServer();
  server.listen(config.port, () => log.info('listening', { port: config.port, env: config.env }));
  const stopJobs = config.inlineWorker ? startJobLoop() : () => {};
  const shutdown = (sig: string) => {
    log.info('shutting down', { sig });
    stopJobs();
    void stopAi();
    server.close(async () => { await drainAccessMail(); await closeDb(); process.exit(0); });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
