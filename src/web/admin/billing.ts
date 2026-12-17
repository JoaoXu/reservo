import { bookingsPaused } from '../../domain/booking-access.ts';
import { config } from '../../config.ts';
import { validNif } from '../../domain/fiscal.ts';
import { html } from '../../lib/html.ts';
import { HttpError, htmlReply, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import { billingEnabled, openPortal, planDetails, refreshBilling, startCheckout } from '../../domain/billing.ts';
import { tenantById } from '../../domain/tenants.ts';
import { adminPage, tr } from './layout.ts';
import { billingView } from './billing-view.ts';

function owner(ctx: Ctx) {
  if (ctx.session!.impersonatedBy) throw new HttpError(403, tr(ctx.locale, 'Apenas para o titular.', 'Owner only.'));
  return ctx.session!;
}

export async function billingPage(ctx: Ctx) {
  owner(ctx);
  const id = ctx.tenant!.id;
  let synced = false;
  if (billingEnabled() && ctx.tenant!.status !== 'demo') {
    try { await refreshBilling(id); synced = true; } catch { /* show the last known state */ }
  }
  const t = await tenantById(id);
  if (!t || t.status === 'suspended') throw new HttpError(403, 'Unavailable');
  ctx.bookingsPaused = await bookingsPaused(id);
  const body = billingView(ctx, {
    ...await planDetails(t), enabled: billingEnabled() && !!t.email_verified_at,
    synced, error: ctx.query.has('error'),
  });
  return htmlReply(adminPage(ctx, { title: tr(ctx.locale, 'Plano', 'Plan'), body }));
}

async function hosted(ctx: Ctx, host: string, create: () => Promise<string | null>): Promise<Reply> {
  owner(ctx);
  if (!billingEnabled() || ctx.tenant!.status === 'demo') throw new HttpError(403, 'Unavailable');
  try {
    const target = await create();
    if (target && new URL(target).origin === 'https://' + host) {
      // A cross-origin 303 after POST violates form-action 'self'. Finish
      // the form locally and navigate from a fresh, uncached document.
      const label = tr(ctx.locale, 'Continuar para a Stripe', 'Continue to Stripe');
      return htmlReply(html`<!doctype html><html lang="${ctx.locale}"><head>
        <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="referrer" content="no-referrer"><meta name="robots" content="noindex">
        <meta http-equiv="refresh" content="0;url=${target}">
        <title>${label}</title></head><body>
        <p><a href="${target}" rel="noreferrer">${label}</a></p></body></html>`);
    }
  } catch { /* Provider details and hosted links must stay private. */ }
  return redirect('/admin/billing?error=1');
}

export async function checkout(ctx: Ctx) {
  owner(ctx);
  if (config.checkoutPaused) throw new HttpError(403,tr(ctx.locale,'Novas subscrições em pausa.','New subscriptions are paused.'));
  const form = await readBody(ctx);
  if (billingEnabled() && config.billingVatMode === 'pt_article_53' && !validNif(String(form.nif ?? '').trim())) {
    return redirect('/admin/billing?error=nif#bill-nif');
  }
  return hosted(ctx, 'checkout.stripe.com', () => startCheckout(ctx.tenant!.id, ctx.session!.userId, ctx.session!.email, form));
}

export function portal(ctx: Ctx) {
  return hosted(ctx, 'billing.stripe.com', () => openPortal(ctx.tenant!));
}
