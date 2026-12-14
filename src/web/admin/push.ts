// Booking alerts in the dashboard (Web Push): the section on «No telemóvel»,
// turning alerts on or off for this browser, a test alert, and what makes the
// dashboard installable (the manifest, the service worker, the home-screen
// icon). The service worker lives at /admin/sw.js so it controls /admin only.
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { html, type SafeHtml } from '../../lib/html.ts';
import { HttpError, jsonReply, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import { isUuid } from '../../lib/validate.ts';
import { pushToBusiness, removeSubscription, subscribe, subscriptionsOf, vapidKeys } from '../../domain/push.ts';
import { csrfField, tr } from './layout.ts';

const dateFmt = (d: Date, l: string, tz: string) => new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : 'pt-PT', { day: 'numeric', month: 'short', timeZone: tz }).format(d);

export async function pushSection(ctx: Ctx): Promise<SafeHtml> {
  const l = ctx.locale;
  const t = ctx.tenant!;
  const [subs, keys] = await Promise.all([subscriptionsOf(t.id, ctx.session!.userId), vapidKeys()]);
  return html`<section class="panel phone-section" aria-labelledby="push-title">
    <h2 id="push-title">${tr(l, 'Avisos de marcações', 'Booking alerts')}</h2>
    <p class="muted">${tr(l, 'Um aviso no telemóvel quando entra uma marcação nova ou um cliente cancela, como uma mensagem. O email continua a chegar.', 'An alert on your phone when a new booking comes in or a customer cancels, like a message. The email still arrives.')}</p>
    <div class="push-setup" data-key="${keys.publicKey}" data-csrf="${ctx.session!.csrf}"
      data-msg-denied="${tr(l, 'Os avisos estão bloqueados neste navegador. Autorize-os nas definições do navegador e tente de novo.', 'Alerts are blocked in this browser. Allow them in the browser settings and try again.')}"
      data-msg-failed="${tr(l, 'Não foi possível ligar os avisos. Tente de novo.', 'Couldn’t turn alerts on. Try again.')}">
      <button type="button" class="btn js-push-on" hidden>${tr(l, 'Ligar avisos neste aparelho', 'Turn alerts on for this device')}</button>
      <div class="push-ios" hidden>
        <p><strong>${tr(l, 'No iPhone, os avisos precisam do painel no ecrã principal:', 'On iPhone, alerts need the dashboard on the home screen:')}</strong></p>
        <ol>
          <li>${tr(l, 'No Safari, toque em Partilhar (o quadrado com a seta).', 'In Safari, tap Share (the square with the arrow).')}</li>
          <li>${tr(l, 'Escolha «Adicionar ao ecrã principal».', 'Choose “Add to Home Screen”.')}</li>
          <li>${tr(l, 'Abra o painel a partir do novo ícone e volte a esta página.', 'Open the dashboard from the new icon and come back to this page.')}</li>
        </ol>
      </div>
      <p class="push-unsupported muted" hidden>${tr(l, 'Este navegador não recebe avisos. Use o Safari no iPhone (iOS 16.4 ou mais recente), o Chrome no Android ou um navegador de computador.', 'This browser can’t get alerts. Use Safari on iPhone (iOS 16.4 or later), Chrome on Android or a computer browser.')}</p>
      <p class="push-status" role="status" aria-live="polite"></p>
    </div>
    ${subs.length ? html`<h3>${tr(l, 'Aparelhos com avisos', 'Devices with alerts')}</h3>
    <ul class="feed-list">${subs.map((s) => html`<li>
      <span><strong>${s.label || tr(l, 'Navegador', 'Browser')}</strong>
        <small class="muted">${tr(l, `Ligado a ${dateFmt(s.created_at, l, t.timezone)}`, `On since ${dateFmt(s.created_at, l, t.timezone)}`)}${s.last_sent_at ? tr(l, `, último aviso a ${dateFmt(s.last_sent_at, l, t.timezone)}`, `, last alert on ${dateFmt(s.last_sent_at, l, t.timezone)}`) : ''}</small></span>
      <form method="post" action="/admin/push/${s.id}/apagar">${csrfField(ctx)}<button class="linklike danger" type="submit">${tr(l, 'Desligar', 'Turn off')}</button></form>
    </li>`)}</ul>
    <form method="post" action="/admin/push/teste">${csrfField(ctx)}<button class="btn btn-quiet" type="submit">${tr(l, 'Enviar um aviso de teste', 'Send a test alert')}</button></form>` : ''}
  </section>`;
}

/** POST /admin/push: this browser's subscription (form-encoded by phone.js). */
export async function pushSubscribe(ctx: Ctx): Promise<Reply> {
  const body = await readBody(ctx);
  const ok = await subscribe(ctx.tenant!.id, ctx.session!.userId, { endpoint: String(body.endpoint ?? ''), keys: { p256dh: String(body.p256dh ?? ''), auth: String(body.auth ?? '') } }, String(body.label ?? ''));
  if (!ok) return jsonReply({ ok: false }, 422);
  return jsonReply({ ok: true }, 201);
}

/** POST /admin/push/:id/apagar */
export async function pushRemove(ctx: Ctx): Promise<Reply> {
  if (!isUuid(ctx.params.id) || !(await removeSubscription(ctx.tenant!.id, ctx.session!.userId, ctx.params.id))) throw new HttpError(404, 'Not found');
  return redirect('/admin/telemovel?ok=push_off');
}

/** POST /admin/push/teste: an alert to this user's own devices. */
export async function pushTest(ctx: Ctx): Promise<Reply> {
  const l = ctx.locale;
  const n = await pushToBusiness(ctx.tenant!.id, { title: tr(l, 'Aviso de teste', 'Test alert'), body: tr(l, 'Os avisos de marcações estão a funcionar neste aparelho.', 'Booking alerts are working on this device.'), url: '/admin/telemovel', tag: 'test' }, { userId: ctx.session!.userId });
  return redirect(`/admin/telemovel?ok=${n ? 'push_test' : 'push_test_failed'}`);
}

const SW = readFileSync(new URL('../../../public/js/sw.js', import.meta.url), 'utf8');

/** GET /admin/sw.js: the service worker, scoped to the dashboard. */
export function serviceWorker(): Reply {
  return { status: 200, headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/admin' }, body: SW };
}

/** GET /admin/manifest.webmanifest: the dashboard as an app («Adicionar ao ecrã principal»). */
export function manifest(ctx: Ctx): Reply {
  const t = ctx.tenant!;
  const body = JSON.stringify({
    name: `${t.name}: ${tr(ctx.locale, 'painel', 'dashboard')}`, short_name: t.name.slice(0, 24), lang: ctx.locale === 'en' ? 'en' : 'pt-PT',
    start_url: '/admin', scope: '/admin', display: 'standalone', background_color: '#fbfbfa', theme_color: t.theme.ink ?? '#15171a',
    icons: [{ src: '/admin/icon/192', sizes: '192x192', type: 'image/png' }, { src: '/admin/icon/512', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
  });
  return { status: 200, headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'private, max-age=3600' }, body };
}

const icons = new Map<string, Buffer>();

/** GET /admin/icon/:size: the home-screen icon, the mark on the business's own colour. */
export async function appIcon(ctx: Ctx): Promise<Reply> {
  const size = Number(ctx.params.size);
  if (![180, 192, 512].includes(size)) throw new HttpError(404, 'Not found');
  const t = ctx.tenant!;
  const ink = /^#[0-9a-f]{6}$/i.test(t.theme.ink ?? '') ? t.theme.ink! : '#15171a';
  const paper = /^#[0-9a-f]{6}$/i.test(t.theme.paper ?? '') ? t.theme.paper! : '#fbfbfa';
  const key = `${size}:${ink}:${paper}`;
  let png = icons.get(key);
  if (!png) {
    // The mark (viewBox 12×18) centred in the maskable safe zone.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48"><rect width="48" height="48" fill="${ink}"/>`
      + `<g transform="translate(17 11) scale(1.45)"><path d="M1.7 11.4 3.7 15.9 10.3 2.1" fill="none" stroke="${paper}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
    png = await sharp(Buffer.from(svg)).png().toBuffer();
    if (icons.size > 200) icons.clear();
    icons.set(key, png);
  }
  return { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' }, body: png };
}
