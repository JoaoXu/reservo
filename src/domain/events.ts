// What happens after state changes: messages to customers and owners, and
// turning a checkout's state into booking changes. Kept apart from the core
// logic so a slow email API never holds a database transaction open.
import { sql } from '../db.ts';
import { log } from '../lib/log.ts';
import { notifyCancelled, notifyConfirmed, notifyLatePayment } from './notify.ts';
import { applyPaymentOutcome, closeCheckout, stripeState, type OutcomeResult, type PaymentRow } from './payments/index.ts';
import { refundBooking, syncRefunds } from './payments/refunds.ts';
import { methodFromStripe, type CheckoutState, type StripeEvent } from './payments/stripe.ts';
import { cancelBooking, releaseUnpaid } from './bookings.ts';
import { invalidateTenantCache, tenantById, type Tenant } from './tenants.ts';
import type { CreatedBooking } from './bookings.ts';

function background(label: string, p: Promise<unknown>): void {
  p.catch((err) => log.error(`${label} failed`, { err }));
}

export function afterBookingCreated(tenantId: string, created: CreatedBooking): void {
  const b = created.booking;
  if (b.status === 'confirmed') background('notify confirmed', notifyConfirmed(tenantId, b.id));
}

export async function afterPaymentOutcome(tenantId: string, r: OutcomeResult, amountCents: number): Promise<void> {
  if (r.bookingConfirmed) background('notify confirmed', notifyConfirmed(tenantId, r.bookingId));
  if (r.lateConflict) background('notify late payment', notifyLatePayment(tenantId, r.bookingId, amountCents));
}

/** Applies an outcome and triggers its messages. */
export async function settlePayment(p: PaymentRow, outcome: 'paid' | 'failed' | 'expired', detail: string): Promise<OutcomeResult> {
  const r = await applyPaymentOutcome(p.id, outcome, detail);
  if (r.changed) await afterPaymentOutcome(p.tenant_id, r, p.amount_cents);
  return r;
}

export function afterBookingCancelled(tenantId: string, bookingId: string, by: 'customer' | 'owner'): void {
  background('notify cancelled', notifyCancelled(tenantId, bookingId, by));
}

/**
 * Cancels a booking, refunds its online payments when asked, then tells the
 * customer (and the owner, if the customer cancelled), with the refund in the
 * message. A customer can only cancel inside the cancellation window, so a
 * customer cancellation is always refunded. Returns false if the booking
 * wasn't active any more.
 */
export async function cancelAndRefund(t: Tenant, bookingId: string, by: 'customer' | 'owner', opts: { refund: boolean; userId?: string | null }): Promise<boolean> {
  if (!(await cancelBooking(t.id, bookingId, by, opts.userId ?? null))) return false;
  if (opts.refund) {
    try {
      await refundBooking(t, bookingId, by === 'customer' ? 'customer_cancelled' : 'owner_cancelled', opts.userId ?? null);
    } catch (err) {
      // The cancellation stands; a refund that couldn't even be recorded shows on the booking for the owner.
      log.error('refund after cancellation failed', { tenant: t.slug, booking: bookingId, err });
    }
  }
  afterBookingCancelled(t.id, bookingId, by);
  return true;
}

/**
 * Applies what the checkout says (from Stripe, or from the demo's mock
 * checkout) to the payment and its booking. Idempotent: webhooks, polling
 * and the customer's return can all report the same state.
 */
export async function applyCheckoutState(t: Tenant, p: PaymentRow, s: CheckoutState): Promise<void> {
  switch (s.state) {
    case 'paid': {
      const method = methodFromStripe(s.method);
      await sql`update payments set method = case when method = 'online' then ${method} else method end,
                  stripe_payment_intent = coalesce(${s.intent}, stripe_payment_intent) where id = ${p.id}`;
      const r = await settlePayment(p, 'paid', `${p.provider} ${s.method}`);
      if (r.changed) log.info('payment confirmed', { tenant: t.slug, payment: p.id, method, confirmed: r.bookingConfirmed, late: r.lateConflict });
      return;
    }
    case 'failed':
      await settlePayment(p, 'failed', `${p.provider} ${s.reason}`);
      await releaseUnpaid(p.booking_id, 'payment_failed');
      return;
    case 'expired':
      await settlePayment(p, 'expired', `${p.provider} checkout expired`);
      await releaseUnpaid(p.booking_id, 'hold_expired');
      return;
    case 'open':
    case 'waiting':
      return;
  }
}

/** Asks Stripe where a payment stands and applies it. */
export async function refreshPayment(t: Tenant, p: PaymentRow): Promise<CheckoutState['state'] | 'final'> {
  if (p.status === 'paid' || p.status === 'refunded') return 'final';
  if (p.provider !== 'stripe' || !p.provider_request_id || !t.stripe_account_id) return 'final';
  const s = await stripeState(t, p);
  await applyCheckoutState(t, p, s);
  return s.state;
}

/**
 * The customer left the checkout page ("back" on Stripe's page). Closes the
 * checkout and releases the slot, unless the checkout had in fact been
 * completed (then its real state is applied instead). Returns whether the
 * slot was released.
 */
export async function abandonCheckout(t: Tenant, p: PaymentRow): Promise<boolean> {
  if (p.status !== 'pending') return false;
  if (!(await closeCheckout(t, p))) {
    await refreshPayment(t, p);
    return false;
  }
  await settlePayment(p, 'expired', 'customer left the checkout');
  return releaseUnpaid(p.booking_id, 'payment_cancelled');
}

/**
 * A verified webhook event. Checkout events only say "something changed":
 * the current state is read back from Stripe, so events arriving late, twice
 * or out of order all end the same way.
 */
export async function handleStripeEvent(e: StripeEvent): Promise<string> {
  const o = e.data.object;
  if (e.type === 'account.updated') {
    await sql`update tenants set stripe_charges_enabled = ${o.charges_enabled === true}, stripe_details_submitted = ${o.details_submitted === true},
                updated_at = now() where stripe_account_id = ${o.id}`;
    invalidateTenantCache();
    return 'account';
  }
  if (!e.account) return 'ignored';
  const [row] = await sql<{ id: string }[]>`select id from tenants where stripe_account_id = ${e.account}`;
  const t = row ? await tenantById(row.id) : null;
  if (!t) return 'unknown account';
  if (e.type.startsWith('checkout.session.')) {
    const [p] = await sql<PaymentRow[]>`select * from payments where tenant_id = ${t.id} and provider = 'stripe' and provider_request_id = ${o.id}`;
    if (!p) return 'unknown session';
    return `checkout ${await refreshPayment(t, p)}`;
  }
  // Refund events (charge.refunded is subscribed; charge.refund.updated and
  // refund.* work too if added to the endpoint). Like checkouts, the refunds
  // are read back from Stripe rather than taken from the event.
  if (e.type === 'charge.refunded' || e.type === 'charge.refund.updated' || e.type.startsWith('refund.')) {
    const intent = typeof o.payment_intent === 'string' ? o.payment_intent : '';
    if (!intent) return 'no payment intent';
    const [p] = await sql<PaymentRow[]>`select * from payments where tenant_id = ${t.id} and provider = 'stripe' and stripe_payment_intent = ${intent}`;
    if (!p) return 'unknown payment';
    await syncRefunds(t, p);
    return 'refunds synced';
  }
  return 'ignored';
}
