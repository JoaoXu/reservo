// Online payments: Stripe Checkout on the business's own Stripe account, or
// the mock checkout in demos. The customer chooses MB WAY, card or Multibanco
// on the checkout page itself. Every path that learns a payment's outcome
// (webhook, the customer coming back, status polling, the reconcile job, the
// owner marking it paid) goes through applyPaymentOutcome, which is
// idempotent.
import { sql } from '../../db.ts';
import { log } from '../../lib/log.ts';
import { shortCode } from '../../lib/crypto.ts';
import { mockPaymentsAllowed, type Tenant } from '../tenants.ts';
import {
  StripeError, cancelPaymentIntent, createCheckoutSession, expireCheckoutSession, readCheckout, retrieveCheckoutSession, stripeConfigured,
} from './stripe.ts';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'expired' | 'refunded';

export interface PaymentRow {
  id: string;
  tenant_id: string;
  booking_id: string;
  provider: 'mock' | 'stripe' | 'manual';
  method: 'online' | 'mbway' | 'multibanco' | 'card' | 'cash' | 'card_terminal' | 'transfer';
  order_id: string;
  amount_cents: number;
  status: PaymentStatus;
  provider_request_id: string | null; // Stripe Checkout Session id
  checkout_url: string | null;
  stripe_payment_intent: string | null;
  mb_entity: string | null;
  mb_reference: string | null;
  voucher_url: string | null;
  phone: string | null;
  expires_at: Date | null;
  paid_at: Date | null;
  last_checked_at: Date | null;
  status_detail: string | null;
  created_at: Date;
}

// The slot is held while the customer is on the checkout page. Stripe wants
// a session to live at least 30 minutes; the session closes a little before
// the hold ends, so nobody can pay for a slot that was already released.
export const CHECKOUT_HOLD_MIN = 35;
const SESSION_BEFORE_HOLD_END_MIN = 3;
// A Multibanco reference is only offered when the customer has time to pay
// it and the studio still has time to react before the appointment.
const MULTIBANCO_MIN_SAFETY_HOURS = 3;

/** Whether this business can take payments online right now. */
export function onlinePaymentsOn(t: Tenant): boolean {
  if (t.payment_mode === 'none') return false;
  if (t.payment_provider === 'mock') return mockPaymentsAllowed(t);
  return t.payment_provider === 'stripe' && !!t.stripe_account_id && t.stripe_charges_enabled && stripeConfigured();
}

export function multibancoAllowed(t: Tenant, startsAt: Date, now = new Date()): boolean {
  return (startsAt.getTime() - now.getTime()) / 3_600_000 >= t.multibanco_hold_hours + MULTIBANCO_MIN_SAFETY_HOURS;
}

export function amountDue(t: Tenant, priceCents: number): number {
  if (t.payment_mode === 'none' || priceCents === 0) return 0;
  if (t.payment_mode === 'full') return priceCents;
  const dep = Math.round((priceCents * t.deposit_percent) / 100);
  return Math.min(priceCents, Math.max(100, dep)); // at least €1
}

export function newOrderId(): string {
  return 'R' + shortCode(11);
}

export class PaymentStartError extends Error {
  readonly code: string;
  constructor(message: string, code: string) { super(message); this.code = code; }
}

export interface StartPaymentInput {
  tenant: Tenant;
  bookingId: string;
  amountCents: number;
  email: string | null;
  locale: 'pt' | 'en';
  holdUntil: Date;
  startsAt: Date;
  title: string; // shown on the checkout page
  description: string;
  returnUrl: string; // the booking's payment page; result and payment id are appended
}

/** Creates the payment row and the checkout page the customer is sent to. */
export async function startPayment(p: StartPaymentInput): Promise<PaymentRow & { payment_url: string }> {
  const t = p.tenant;
  if (!onlinePaymentsOn(t)) throw new PaymentStartError('Online payments are off', 'not_configured');
  const provider = t.payment_provider === 'mock' ? 'mock' : 'stripe';
  const [row] = await sql<PaymentRow[]>`
    insert into payments (tenant_id, booking_id, provider, method, order_id, amount_cents, expires_at)
    values (${t.id}, ${p.bookingId}, ${provider}, 'online', ${newOrderId()}, ${p.amountCents}, ${p.holdUntil})
    returning *`;
  const back = `${p.returnUrl}&payment=${row.id}`;
  try {
    let sessionId: string, url: string;
    if (provider === 'mock') {
      sessionId = 'MOCK' + shortCode(10);
      url = `/pay/mock-checkout/${row.id}`;
    } else {
      const s = await createCheckoutSession({
        account: t.stripe_account_id!, paymentId: row.id, amountCents: p.amountCents, name: p.title, description: p.description,
        email: p.email, locale: p.locale, successUrl: `${back}&result=success`, cancelUrl: `${back}&result=cancel`,
        expiresAt: new Date(p.holdUntil.getTime() - SESSION_BEFORE_HOLD_END_MIN * 60_000), allowMultibanco: multibancoAllowed(t, p.startsAt),
      });
      if (!s.url) throw new Error('Checkout session without a URL');
      sessionId = s.id;
      url = s.url;
    }
    const [updated] = await sql<PaymentRow[]>`
      update payments set provider_request_id = ${sessionId}, checkout_url = ${url} where id = ${row.id} returning *`;
    return { ...updated, payment_url: url };
  } catch (err) {
    await sql`update payments set status = 'failed', status_detail = ${String((err as Error).message).slice(0, 200)} where id = ${row.id}`;
    log.warn('payment start failed', { tenant: t.slug, err });
    throw new PaymentStartError('Payment provider unavailable', 'gateway_error');
  }
}

/** Fresh state of a Stripe payment, straight from Stripe. */
export async function stripeState(t: Tenant, p: PaymentRow) {
  const s = await retrieveCheckoutSession(t.stripe_account_id!, p.provider_request_id!);
  await sql`update payments set last_checked_at = now() where id = ${p.id}`;
  return readCheckout(s);
}

/**
 * Closes a checkout the customer walked away from, so it can't be paid any
 * more. Returns false if it was already completed on Stripe's side (paid, or
 * a Multibanco reference issued): then the slot must not be released.
 */
export async function closeCheckout(t: Tenant, p: PaymentRow): Promise<boolean> {
  if (p.provider === 'mock') return true;
  if (p.provider !== 'stripe' || !p.provider_request_id || !t.stripe_account_id) return true;
  try {
    await expireCheckoutSession(t.stripe_account_id, p.provider_request_id);
    return true;
  } catch (err) {
    if (err instanceof StripeError && err.status === 400) {
      const s = await stripeState(t, p);
      return s.state === 'expired';
    }
    throw err;
  }
}

/**
 * After bookings were released (hold ran out, owner cancelled): close their
 * open checkouts and cancel unpaid Multibanco references, so nobody pays for
 * a slot that is gone. Best effort: a payment that still arrives goes through
 * the late-payment path in applyPaymentOutcome.
 */
export async function abandonCheckouts(bookingIds: string[]): Promise<void> {
  if (!bookingIds.length) return;
  const rows = await sql<(PaymentRow & { account: string | null })[]>`
    select p.*, t.stripe_account_id as account from payments p join tenants t on t.id = p.tenant_id
    where p.booking_id in ${sql(bookingIds)} and p.provider = 'stripe' and p.paid_at is null
      and p.status in ('pending', 'expired') and p.provider_request_id is not null`;
  for (const p of rows) {
    if (!p.account) continue;
    try {
      if (p.stripe_payment_intent) {
        await cancelPaymentIntent(p.account, p.stripe_payment_intent);
        continue;
      }
      try {
        await expireCheckoutSession(p.account, p.provider_request_id!);
      } catch (err) {
        if (!(err instanceof StripeError && err.status === 400)) throw err;
        const s = readCheckout(await retrieveCheckoutSession(p.account, p.provider_request_id!));
        if (s.state === 'voucher') await cancelPaymentIntent(p.account, s.intent);
      }
    } catch (err) {
      log.warn('could not close stripe checkout', { payment: p.id, err });
    }
  }
}

/**
 * A Multibanco reference was issued: keep the slot for the studio's
 * Multibanco window (never past the reference's own expiry). Returns the
 * updated row the first time, null if this reference was already recorded.
 */
export async function holdForVoucher(t: Tenant, p: PaymentRow, v: { intent: string; entity: string; reference: string; expiresAt: Date; url: string }): Promise<PaymentRow | null> {
  const until = new Date(Math.min(Date.now() + t.multibanco_hold_hours * 3_600_000, v.expiresAt.getTime()));
  return sql.begin(async (tx) => {
    const [row] = await tx<PaymentRow[]>`
      update payments set method = 'multibanco', mb_entity = ${v.entity}, mb_reference = ${v.reference}, voucher_url = ${v.url || null},
        stripe_payment_intent = ${v.intent}, expires_at = ${until}
      where id = ${p.id} and status = 'pending' and mb_reference is distinct from ${v.reference}
      returning *`;
    if (!row) return null;
    await tx`update bookings set hold_expires_at = greatest(hold_expires_at, ${until}), updated_at = now()
             where id = ${p.booking_id} and status = 'pending_payment'`;
    return row;
  });
}

export interface OutcomeResult {
  changed: boolean;
  bookingConfirmed: boolean;
  lateConflict: boolean; // paid after the slot was given to someone else
  bookingId: string;
}

/**
 * Applies a payment outcome exactly once. Safe to call concurrently from a
 * webhook and a status poll for the same payment.
 */
export async function applyPaymentOutcome(paymentId: string, outcome: 'paid' | 'failed' | 'expired', detail = ''): Promise<OutcomeResult> {
  return sql.begin(async (tx) => {
    const [p] = await tx<PaymentRow[]>`select * from payments where id = ${paymentId} for update`;
    if (!p) throw new Error('payment not found');
    const result: OutcomeResult = { changed: false, bookingConfirmed: false, lateConflict: false, bookingId: p.booking_id };
    if (p.status === 'paid' || p.status === 'refunded') return result; // final
    if (outcome !== 'paid') {
      if (p.status !== 'pending') return result;
      await tx`update payments set status = ${outcome}, status_detail = ${detail.slice(0, 200)}, last_checked_at = now() where id = ${p.id}`;
      result.changed = true;
      return result;
    }

    await tx`update payments set status = 'paid', paid_at = now(), status_detail = ${detail.slice(0, 200)} where id = ${p.id}`;
    result.changed = true;
    const [b] = await tx<{ id: string; status: string; cancel_reason: string | null }[]>`
      select id, status, cancel_reason from bookings where id = ${p.booking_id} for update`;
    if (b.status === 'pending_payment') {
      await tx`update bookings set status = 'confirmed', paid_cents = paid_cents + ${p.amount_cents},
                 hold_expires_at = null, updated_at = now() where id = ${b.id}`;
      result.bookingConfirmed = true;
    } else if (b.status === 'cancelled' && b.cancel_reason === 'hold_expired') {
      // Paid late (e.g. Multibanco after the hold ran out). Re-instate the
      // booking if the slot is still free; otherwise flag it for the owner.
      try {
        await tx.savepoint(async (sp) => {
          await sp`update bookings set status = 'confirmed', paid_cents = paid_cents + ${p.amount_cents},
                     hold_expires_at = null, cancelled_at = null, cancel_reason = null, updated_at = now()
                   where id = ${b.id}`;
        });
        result.bookingConfirmed = true;
      } catch (err) {
        if ((err as { code?: string }).code !== '23P01') throw err;
        await tx`update bookings set paid_cents = paid_cents + ${p.amount_cents}, cancel_reason = 'paid_after_slot_taken', updated_at = now() where id = ${b.id}`;
        result.lateConflict = true;
      }
    } else {
      await tx`update bookings set paid_cents = paid_cents + ${p.amount_cents}, updated_at = now() where id = ${b.id}`;
    }
    await tx`insert into audit_log (tenant_id, action, details) values (${p.tenant_id}, 'payment.paid', ${tx.json({ payment: p.id, booking: p.booking_id, method: p.method, amount: p.amount_cents, detail })})`;
    return result;
  });
}

/** A full refund made in the business's Stripe Dashboard. */
export async function markRefunded(tenantId: string, intent: string, amountRefunded: number): Promise<boolean> {
  return sql.begin(async (tx) => {
    const [p] = await tx<PaymentRow[]>`
      select * from payments where tenant_id = ${tenantId} and stripe_payment_intent = ${intent} and status = 'paid' for update`;
    if (!p || amountRefunded < p.amount_cents) return false;
    await tx`update payments set status = 'refunded', status_detail = 'refunded in Stripe' where id = ${p.id}`;
    await tx`update bookings set paid_cents = greatest(0, paid_cents - ${p.amount_cents}), updated_at = now() where id = ${p.booking_id}`;
    await tx`insert into audit_log (tenant_id, action, details) values (${tenantId}, 'payment.refunded', ${tx.json({ payment: p.id, booking: p.booking_id, amount: p.amount_cents })})`;
    return true;
  });
}
