// Refunds of online payments. The platform makes them on the business's own
// Stripe account (direct charges: the money comes out of the business's Stripe
// balance and goes back to the customer's card or MB WAY):
//   - automatically when a customer cancels inside the cancellation window;
//   - when the owner cancels a booking and chooses to refund;
//   - from the booking page in the dashboard (full or partial).
// Refunds the business makes in its own Stripe Dashboard are picked up from the
// charge.refunded webhook. Every path ends in applyRefundTotals, which keeps
// payments.refunded_cents and bookings.paid_cents in step and is idempotent.
//
// A refund is recorded ('requested') before Stripe is called, with the row's id
// as Stripe's idempotency key: if the call fails half-way (timeout, crash), the
// refunds job finishes it and it can never be paid out twice.
import { sql } from '../../db.ts';
import { log } from '../../lib/log.ts';
import type { Tenant } from '../tenants.ts';
import type { PaymentRow } from './index.ts';
import { StripeError, createRefund, listRefunds, type StripeRefund } from './stripe.ts';

export type RefundReason = 'customer_cancelled' | 'owner_cancelled' | 'owner' | 'stripe_dashboard';
export type RefundStatus = 'requested' | 'pending' | 'succeeded' | 'failed' | 'canceled';

export interface RefundRow {
  id: string;
  tenant_id: string;
  payment_id: string;
  stripe_refund_id: string | null;
  amount_cents: number;
  status: RefundStatus;
  reason: RefundReason;
  failure_reason: string | null;
  requested_by: string | null;
  checked_at: Date | null;
  owner_notified_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export class RefundError extends Error {
  readonly code: 'not_found' | 'not_refundable' | 'bad_amount';
  constructor(code: RefundError['code']) { super(code); this.code = code; }
}

/** Refunds that count against what can still be refunded (not failed or cancelled). */
const LIVE: RefundStatus[] = ['requested', 'pending', 'succeeded'];

/** Whether the platform can refund this payment at all (online, paid). */
export function refundsOnline(p: Pick<PaymentRow, 'provider' | 'status'>): boolean {
  return (p.provider === 'stripe' || p.provider === 'mock') && (p.status === 'paid' || p.status === 'refunded');
}

/** What can still be refunded on a payment, in cents. */
export function refundableCents(p: PaymentRow, refunds: Pick<RefundRow, 'payment_id' | 'status' | 'amount_cents'>[]): number {
  if (!refundsOnline(p)) return 0;
  const used = refunds.filter((r) => r.payment_id === p.id && LIVE.includes(r.status)).reduce((s, r) => s + r.amount_cents, 0);
  return Math.max(0, p.amount_cents - used);
}

export async function refundsForBooking(bookingId: string): Promise<RefundRow[]> {
  return sql<RefundRow[]>`
    select r.* from refunds r join payments p on p.id = r.payment_id
    where p.booking_id = ${bookingId} order by r.created_at`;
}

/** Stripe's refund states, ours: requires_action (Stripe asked the customer for details) is still on its way. */
function statusFrom(s: StripeRefund): RefundStatus {
  return s.status === 'requires_action' ? 'pending' : s.status;
}

/**
 * Refunds `amountCents` of a payment (default: all that is left). Returns the
 * refund as it stands after asking Stripe, or null if nothing was left to
 * refund. Stripe refusing it is not an exception: the row ends 'failed' with
 * the reason, and the owner is emailed by the refunds job.
 */
export async function requestRefund(
  t: Tenant, paymentId: string, reason: Exclude<RefundReason, 'stripe_dashboard'>,
  opts: { amountCents?: number; userId?: string | null } = {},
): Promise<RefundRow | null> {
  const row = await sql.begin(async (tx) => {
    const [p] = await tx<PaymentRow[]>`select * from payments where tenant_id = ${t.id} and id = ${paymentId} for update`;
    if (!p) throw new RefundError('not_found');
    if (!refundsOnline(p)) throw new RefundError('not_refundable');
    const refunds = await tx<RefundRow[]>`select * from refunds where payment_id = ${p.id}`;
    const left = refundableCents(p, refunds);
    if (opts.amountCents === undefined && left === 0) return null;
    const amount = opts.amountCents ?? left;
    if (!Number.isInteger(amount) || amount <= 0 || amount > left) throw new RefundError('bad_amount');
    const [r] = await tx<RefundRow[]>`
      insert into refunds (tenant_id, payment_id, amount_cents, status, reason, requested_by)
      values (${t.id}, ${p.id}, ${amount}, 'requested', ${reason}, ${opts.userId ?? null}) returning *`;
    await tx`insert into audit_log (tenant_id, user_id, action, details)
             values (${t.id}, ${opts.userId ?? null}, 'refund.requested', ${tx.json({ refund: r.id, payment: p.id, booking: p.booking_id, amount, reason })})`;
    return r;
  });
  return row ? sendRefund(t, row) : null;
}

/** Sends a recorded refund to Stripe (or settles it at once for the demo's mock payments). */
export async function sendRefund(t: Tenant, r: RefundRow): Promise<RefundRow> {
  const [p] = await sql<PaymentRow[]>`select * from payments where id = ${r.payment_id}`;
  if (p.provider === 'mock') return settle(r.id, { status: 'succeeded' });
  if (!t.stripe_account_id) return settle(r.id, { status: 'failed', failure_reason: 'no_stripe_account' });
  if (!p.stripe_payment_intent) return settle(r.id, { status: 'failed', failure_reason: 'no_payment_intent' });
  try {
    const s = await createRefund(t.stripe_account_id, { paymentIntent: p.stripe_payment_intent, amountCents: r.amount_cents, refundId: r.id, paymentId: p.id });
    return settle(r.id, { stripe_refund_id: s.id, status: statusFrom(s), failure_reason: s.status === 'requires_action' ? 'requires_action' : (s.failure_reason ?? null) });
  } catch (err) {
    // Stripe said no (already refunded, disputed, balance too low…): final.
    // Anything else (network, 5xx, rate limit, a concurrent retry): the job tries again.
    if (err instanceof StripeError && err.status >= 400 && err.status < 500 && err.status !== 409 && err.status !== 429) {
      log.warn('stripe refused a refund', { tenant: t.slug, refund: r.id, code: err.code });
      return settle(r.id, { status: 'failed', failure_reason: err.code || 'refused' });
    }
    log.warn('refund not sent yet, will retry', { tenant: t.slug, refund: r.id, err });
    const [same] = await sql<RefundRow[]>`update refunds set checked_at = now(), updated_at = now() where id = ${r.id} returning *`;
    return same;
  }
}

async function settle(refundId: string, s: { status: RefundStatus; stripe_refund_id?: string; failure_reason?: string | null }): Promise<RefundRow> {
  const [r] = await sql<RefundRow[]>`
    update refunds set status = ${s.status}, stripe_refund_id = coalesce(${s.stripe_refund_id ?? null}, stripe_refund_id),
      failure_reason = ${s.failure_reason ?? null}, checked_at = now(), updated_at = now()
    where id = ${refundId} returning *`;
  await applyRefundTotals(r.payment_id);
  return r;
}

/**
 * Brings a payment and its booking in line with its succeeded refunds. Safe to
 * call any number of times: it moves only the difference since last time.
 */
export async function applyRefundTotals(paymentId: string): Promise<number> {
  return sql.begin(async (tx) => {
    const [p] = await tx<PaymentRow[]>`select * from payments where id = ${paymentId} for update`;
    const [{ total }] = await tx<{ total: number }[]>`
      select coalesce(sum(amount_cents), 0)::int as total from refunds where payment_id = ${paymentId} and status = 'succeeded'`;
    const refunded = Math.min(total, p.amount_cents);
    const delta = refunded - p.refunded_cents;
    if (delta === 0) return 0;
    await tx`update payments set refunded_cents = ${refunded},
               status = case when status in ('paid', 'refunded') then (case when ${refunded} >= amount_cents then 'refunded' else 'paid' end) else status end,
               status_detail = case when ${refunded} >= amount_cents then 'refunded' else status_detail end
             where id = ${p.id}`;
    await tx`update bookings set paid_cents = greatest(0, paid_cents - ${delta}), updated_at = now() where id = ${p.booking_id}`;
    await tx`insert into audit_log (tenant_id, action, details)
             values (${p.tenant_id}, 'payment.refunded', ${tx.json({ payment: p.id, booking: p.booking_id, amount: delta, refunded_total: refunded })})`;
    return delta;
  });
}

/**
 * Reads every refund of a Stripe payment back from Stripe: ours (matched by id
 * or by the refund_id we put in metadata) and ones made in the business's own
 * Dashboard (recorded as 'stripe_dashboard').
 */
export async function syncRefunds(t: Tenant, p: PaymentRow): Promise<void> {
  if (p.provider !== 'stripe' || !p.stripe_payment_intent || !t.stripe_account_id) return;
  const list = await listRefunds(t.stripe_account_id, p.stripe_payment_intent);
  for (const s of list) {
    const ours = s.metadata?.refund_id && /^[0-9a-f-]{36}$/.test(s.metadata.refund_id) ? s.metadata.refund_id : null;
    const failure = s.status === 'requires_action' ? 'requires_action' : (s.failure_reason ?? null);
    const updated = await sql`
      update refunds set stripe_refund_id = ${s.id}, status = ${statusFrom(s)}, failure_reason = ${failure}, checked_at = now(), updated_at = now()
      where payment_id = ${p.id} and (stripe_refund_id = ${s.id} or (${ours}::uuid is not null and id = ${ours}::uuid))`;
    if (!updated.count) {
      await sql`
        insert into refunds (tenant_id, payment_id, stripe_refund_id, amount_cents, status, reason, failure_reason, checked_at)
        values (${p.tenant_id}, ${p.id}, ${s.id}, ${s.amount}, ${statusFrom(s)}, 'stripe_dashboard', ${failure}, now())
        on conflict (stripe_refund_id) where stripe_refund_id is not null do nothing`;
    }
  }
  await sql`update refunds set checked_at = now() where payment_id = ${p.id} and status = 'pending'`;
  await applyRefundTotals(p.id);
}

/**
 * Refunds everything still refundable on a booking's online payments (a
 * cancellation). Returns the amount asked for, in cents.
 */
export async function refundBooking(t: Tenant, bookingId: string, reason: 'customer_cancelled' | 'owner_cancelled', userId: string | null = null): Promise<number> {
  const payments = await sql<PaymentRow[]>`
    select * from payments where tenant_id = ${t.id} and booking_id = ${bookingId} and provider in ('stripe', 'mock') and status = 'paid'`;
  let asked = 0;
  for (const p of payments) {
    const r = await requestRefund(t, p.id, reason, { userId });
    if (r && r.status !== 'failed' && r.status !== 'canceled') asked += r.amount_cents;
  }
  return asked;
}
