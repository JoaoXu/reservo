// The Stripe webhook, the mock checkout used in demos, health checks and the
// cron endpoint.
import { sweep as sweepAi } from '../ai/jobs.ts';
import { ASSET_VERSION } from './layout.ts';
import { sql } from '../db.ts';
import { config } from '../config.ts';
import { log } from '../lib/log.ts';
import { safeEqual } from '../lib/crypto.ts';
import { html } from '../lib/html.ts';
import { isUuid } from '../lib/validate.ts';
import { formatMoney } from '../lib/time.ts';
import { HttpError, checkSameOrigin, htmlReply, jsonReply, readBody, readRaw, redirect, textReply, type Ctx, type Reply } from '../http/core.ts';
import { applyCheckoutState, handleStripeEvent } from '../domain/events.ts';
import { mockPaymentsAllowed } from '../domain/tenants.ts';
import { manageTokenFor } from '../domain/bookings.ts';
import { runJobs } from '../domain/jobs.ts';
import type { PaymentRow } from '../domain/payments/index.ts';
import { fiscalEvent } from '../domain/fiscal.ts';
import { verifyWebhook, type StripeEvent } from '../domain/payments/stripe.ts';

// Platform account only. The Connect signing secret is never accepted here.
export async function fiscalWebhook(ctx: Ctx): Promise<Reply> {
  const key = config.fiscal.webhookSecret;
  if (!key || key === config.stripe.webhookSecret) return textReply('not configured',404);
  const raw = (await readRaw(ctx, 512 * 1024)).toString('utf8');
  let event: StripeEvent;
  try { event = verifyWebhook(raw, String(ctx.req.headers['stripe-signature'] ?? ''), key); }
  catch { return textReply('invalid signature',400); }
  await fiscalEvent(event);
  return textReply('ok');
}

/**
 * Stripe Connect webhook: events from every connected business, one endpoint
 * on the platform host (Dashboard › Developers › Webhooks, "events on
 * connected accounts"). Answers non-2xx only when a retry could help.
 */
export async function stripeWebhook(ctx: Ctx): Promise<Reply> {
  if (!config.stripe.webhookSecret) return textReply('not configured', 404);
  const raw = (await readRaw(ctx, 512 * 1024)).toString('utf8');
  let event: StripeEvent;
  try {
    event = verifyWebhook(raw, String(ctx.req.headers['stripe-signature'] ?? ''), config.stripe.webhookSecret);
  } catch (err) {
    log.warn('stripe webhook with bad signature', { ip: ctx.ip, reason: (err as Error).message });
    return textReply('bad signature', 400);
  }
  const result = await handleStripeEvent(event);
  log.info('stripe event', { type: event.type, event: event.id, account: event.account, result });
  return textReply('ok');
}

// --- Mock checkout (demo and development only) -------------------------------
// Stands in for Stripe's checkout page so the demos work without a Stripe
// account. It feeds the same states into applyCheckoutState as Stripe does.
async function mockContext(ctx: Ctx): Promise<{ payment: PaymentRow; back: string }> {
  const id = ctx.params.paymentId;
  const t = ctx.tenant;
  if (!isUuid(id) || !t || !mockPaymentsAllowed(t)) throw new HttpError(404, 'Not found');
  const [payment] = await sql<PaymentRow[]>`select * from payments where id = ${id} and tenant_id = ${t.id} and provider = 'mock'`;
  if (!payment) throw new HttpError(404, 'Not found');
  const [b] = await sql<{ id: string; ref: string }[]>`select id, ref from bookings where id = ${payment.booking_id}`;
  const back = `/reserva/${b.ref}/pagamento?t=${manageTokenFor(b.id)}&payment=${payment.id}`;
  return { payment, back };
}

/**
 * The demo's stand-in for the payment provider's page: a neutral, honest
 * checkout in the platform's style (not the studio's), clearly marked as a
 * demonstration where no money moves.
 */
function mockPage(ctx: Ctx, payment: PaymentRow, back: string, error = ''): Reply {
  const en = ctx.locale === 'en';
  const amount = formatMoney(payment.amount_cents, ctx.locale);
  const name = ctx.tenant?.name ?? '';
  const page = html`<!doctype html><html lang="${en ? 'en' : 'pt-PT'}" class="mc"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${en ? 'Test checkout' : 'Pagamento de teste'} | ${name}</title>
<link rel="preload" href="/static/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/platform.css?v=${ASSET_VERSION}">
<style nonce="${ctx.nonce}">
  .mock { min-height: 100dvh; display: grid; place-items: start center; padding: clamp(16px, 6vh, 72px) 16px; background: var(--mc-surface); }
  .mock-card { width: min(440px, 100%); background: #fff; border: 1px solid var(--mc-line); border-radius: var(--mc-r-panel); padding: var(--mc-s-6); display: grid; gap: var(--mc-s-6); }
  .mock-amount { font-size: var(--mc-t-38); font-weight: 600; letter-spacing: -0.02em; line-height: 1; margin-top: var(--mc-s-2); }
  .mock-methods { display: grid; grid-template-columns: 1fr 1fr; gap: var(--mc-s-3); }
  .mock-methods .mc-choice { padding: var(--mc-s-4); min-height: 64px; align-content: center; }
  .mock-card-number { font-variant-numeric: tabular-nums; letter-spacing: 0.04em; }
  .mock-note { display: flex; gap: var(--mc-s-2); align-items: flex-start; }
</style>
</head>
<body><main class="mock">
<div class="mock-card">
  <header class="mc-stack">
    <a class="mc-hint" href="${back}&result=cancel">← ${en ? 'Back to the booking' : 'Voltar à marcação'}</a>
    <div><p class="mc-muted">${name}</p><p class="mock-amount">${amount}</p></div>
  </header>
  ${error ? html`<div class="mc-notice mc-notice-danger" role="alert">${error}</div>` : ''}
  <form method="post" action="/pay/mock-checkout/${payment.id}" class="mc-stack">
    <fieldset class="mc-stack">
      <legend class="mc-label">${en ? 'Pay with' : 'Pagar com'}</legend>
      <div class="mock-methods">
        <label class="mc-choice"><input type="radio" name="method" value="mbway" checked><span class="mc-choice-label">MB WAY</span></label>
        <label class="mc-choice"><input type="radio" name="method" value="card"><span class="mc-choice-label">${en ? 'Card' : 'Cartão'}</span></label>
      </div>
    </fieldset>
    <label class="mc-field"><span class="mc-label">${en ? 'MB WAY number' : 'Número MB WAY'}</span><input class="mc-input" name="phone" inputmode="tel" autocomplete="tel" value="912 345 678"><span class="mc-hint">${en ? 'A number ending in 0000 is declined, to try a failed payment.' : 'Um número terminado em 0000 é recusado, para experimentar um pagamento falhado.'}</span></label>
    <p class="mc-hint">${en ? 'Test card' : 'Cartão de teste'}: <span class="mock-card-number">4242 4242 4242 4242</span></p>
    <button class="mc-btn mc-btn-lg mc-btn-block" type="submit">${en ? 'Pay' : 'Pagar'} ${amount}</button>
  </form>
  <p class="mock-note mc-hint">${en ? 'Demonstration: this page stands in for the secure payment page. No money moves.' : 'Demonstração: esta página substitui a página de pagamento segura. Não há dinheiro envolvido.'}</p>
</div>
</main></body></html>`;
  return htmlReply(page);
}

export async function mockCheckoutPage(ctx: Ctx): Promise<Reply> {
  const { payment, back } = await mockContext(ctx);
  if (payment.status !== 'pending') return redirect(back);
  return mockPage(ctx, payment, back);
}

export async function mockCheckoutSubmit(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const { payment, back } = await mockContext(ctx);
  if (payment.status !== 'pending') return redirect(back);
  const body = await readBody(ctx);
  const t = ctx.tenant!;
  if (body.method === 'card') {
    await applyCheckoutState(t, payment, { state: 'paid', method: 'card', intent: null });
  } else {
    // Like Stripe: a declined MB WAY request keeps the customer on the checkout page.
    if (String(body.phone ?? '').replace(/\D/g, '').endsWith('0000')) {
      return mockPage(ctx, payment, back, ctx.locale === 'en' ? 'MB WAY declined the payment. Try again or choose another method.' : 'O MB WAY recusou o pagamento. Tente de novo ou escolha outro método.');
    }
    await applyCheckoutState(t, payment, { state: 'paid', method: 'mb_way', intent: null });
  }
  return redirect(`${back}&result=success`);
}

// --- Ops --------------------------------------------------------------------
export function healthz(): Reply {
  return textReply('ok', 200, { 'cache-control': 'no-store' });
}

export async function readyz(): Promise<Reply> {
  try {
    await sql`select 1`;
    return textReply('ready', 200, { 'cache-control': 'no-store' });
  } catch {
    return textReply('database unavailable', 503, { 'cache-control': 'no-store' });
  }
}

/**
 * Which business this host serves, for `tenant:domain check`. Reached over
 * HTTPS on the domain itself, it proves DNS, certificate and mapping at once.
 * Reads the table directly: the tenant cache could still hold "no business".
 */
export async function domainProbe(ctx: Ctx): Promise<Reply> {
  const [row] = await sql<{ slug: string }[]>`
    select t.slug from tenant_domains d join tenants t on t.id = d.tenant_id
    where d.domain = ${ctx.host} and t.status <> 'suspended'`;
  return row ? jsonReply({ slug: row.slug }, 200, { 'cache-control': 'no-store' }) : jsonReply({ error: 'unknown host' }, 404, { 'cache-control': 'no-store' });
}

/** For EventBridge: POST with "Authorization: Bearer <CRON_SECRET>". */
export async function cron(ctx: Ctx): Promise<Reply> {
  const auth = String(ctx.req.headers.authorization ?? '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token || !safeEqual(token, config.cronSecret)) return textReply('forbidden', 403);
  const result = await runJobs();
  // AI jobs run in the web process; this only picks up queued or abandoned ones without waiting for them.
  await sweepAi().catch(() => null);
  return jsonReply(result);
}
