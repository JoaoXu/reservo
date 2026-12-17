import { jobTermsNotices } from './terms-notice.ts';
// Background jobs. Each job takes a Postgres advisory lock, so any number of
// app replicas (or a scheduler hitting /internal/cron) can run them safely:
// only one instance works at a time, the others skip.
import { jobFiscal } from './fiscal.ts';
import { billingEnabled, jobBilling } from './billing.ts';
import { jobSignupHousekeeping } from './signup.ts';
import { sql } from '../db.ts';
import { config } from '../config.ts';
import { log } from '../lib/log.ts';
import { releaseExpiredHolds } from './bookings.ts';
import { notifyRefundFailed, notifyReminder } from './notify.ts';
import { sendRefund, syncRefunds, type RefundRow } from './payments/refunds.ts';
import { refreshPayment } from './events.ts';
import { tenantById } from './tenants.ts';
import type { PaymentRow } from './payments/index.ts';

const LOCK_BASE = 77200000;

async function withLock(id: number, fn: () => Promise<unknown>): Promise<boolean> {
  return sql.begin(async (tx) => {
    const [{ ok }] = await tx<{ ok: boolean }[]>`select pg_try_advisory_xact_lock(${LOCK_BASE + id}) as ok`;
    if (!ok) return false;
    await fn();
    return true;
  });
}

export async function jobReleaseHolds(): Promise<number> {
  const ids = await releaseExpiredHolds();
  if (ids.length) log.info('released expired holds', { count: ids.length });
  return ids.length;
}

/**
 * The advisory lock in runJobs serializes passes. Never mark a whole batch
 * sent upfront. An interrupted worker leaves later bookings available.
 * Retry explicit provider rejections at most three failed deliveries across passes, 15 minutes apart.
 * A move resets the reminder and starts a fresh window.
 */
export async function jobReminders(): Promise<number> {
  const due = await sql<{ id: string; tenant_id: string; starts_at: Date }[]>`
    select b.id, b.tenant_id, b.starts_at from bookings b
    where b.status = 'confirmed' and b.reminder_sent_at is null
      and b.starts_at between now() + interval '2 hours' and now() + interval '26 hours'
      and b.created_at < now() - interval '1 hour'
      and not exists (
        select 1 from notifications n
        where n.tenant_id = b.tenant_id and n.booking_id = b.id and n.template = 'reminder'
          and n.created_at >= b.updated_at
        having bool_and(n.status = 'skipped') or bool_or(n.status in ('accepted','unconfirmed'))
          or count(*) filter (where n.status = 'failed') >= 3
          or bool_or(n.status = 'failed' and (n.created_at > now() - interval '15 minutes'
            or n.error is null or n.error !~ '^HTTP (429|5[0-9]{2})$')))
    order by b.starts_at limit 200`;
  let sent = 0;
  for (const b of due) {
    try {
      if (await notifyReminder(b.tenant_id, b.id, b.starts_at) !== 'accepted') continue;
      await sql`update bookings set reminder_sent_at = now()
        where id = ${b.id} and status = 'confirmed' and starts_at = ${b.starts_at}`;
      sent++;
    } catch (err) { log.warn('reminder failed', { booking: b.id, err }); }
  }
  return sent;
}

/**
 * Catches Stripe payments whose webhook never arrived, checking each open
 * checkout every few minutes.
 */
export async function jobReconcilePayments(): Promise<number> {
  const pending = await sql<PaymentRow[]>`
    select * from payments
    where provider = 'stripe' and status = 'pending' and provider_request_id is not null
      and created_at < now() - interval '2 minutes'
      and (last_checked_at is null
        or last_checked_at < now() - interval '3 minutes')
    order by last_checked_at nulls first limit 50`;
  let changed = 0;
  for (const p of pending) {
    try {
      const t = await tenantById(p.tenant_id);
      if (!t) continue;
      const s = await refreshPayment(t, p);
      if (s !== 'open' && s !== 'waiting') changed++;
    } catch (err) {
      log.warn('payment reconcile failed', { payment: p.id, err });
    }
  }
  return changed;
}

/**
 * Refunds that need another look:
 *   - 'requested' ones Stripe never answered (timeout, crash): first read the
 *     payment's refunds back from Stripe (the request may have gone through),
 *     then send it again with the same idempotency key; after 23 hours (Stripe
 *     keeps keys for 24) it fails rather than risk paying twice;
 *   - 'pending' ones, until Stripe says they succeeded or failed;
 *   - failed ones the platform asked for: the owner is emailed, once.
 */
export async function jobRefunds(): Promise<number> {
  let done = 0;
  const open = await sql<(RefundRow & { booking_id: string; provider: string })[]>`
    select r.*, p.booking_id, p.provider from refunds r join payments p on p.id = r.payment_id
    where (r.status = 'requested' and r.created_at < now() - interval '30 seconds' and (r.checked_at is null or r.checked_at < now() - interval '1 minute'))
       or (r.status = 'pending' and (r.checked_at is null or r.checked_at < now() - interval '10 minutes'))
    order by r.checked_at nulls first limit 50`;
  for (const r of open) {
    try {
      const t = await tenantById(r.tenant_id);
      if (!t) continue;
      const [p] = await sql<PaymentRow[]>`select * from payments where id = ${r.payment_id}`;
      if (r.provider === 'stripe') await syncRefunds(t, p);
      const [now] = await sql<RefundRow[]>`select * from refunds where id = ${r.id}`;
      if (now.status === 'requested') {
        if (now.created_at.getTime() < Date.now() - 23 * 3_600_000) {
          await sql`update refunds set status = 'failed', failure_reason = 'stripe_unreachable', updated_at = now() where id = ${r.id} and status = 'requested'`;
        } else {
          await sendRefund(t, now);
        }
      }
      done++;
    } catch (err) {
      log.warn('refund check failed', { refund: r.id, err });
      await sql`update refunds set checked_at = now() where id = ${r.id}`;
    }
  }
  // Claim before sending, so two passes never email twice.
  const failed = await sql<{ tenant_id: string; booking_id: string; amount_cents: number; failure_reason: string | null }[]>`
    update refunds r set owner_notified_at = now() from payments p
    where p.id = r.payment_id and r.status = 'failed' and r.owner_notified_at is null and r.reason <> 'stripe_dashboard'
    returning r.tenant_id, p.booking_id, r.amount_cents, r.failure_reason`;
  for (const f of failed) {
    try { await notifyRefundFailed(f.tenant_id, f.booking_id, f.amount_cents, f.failure_reason); } catch (err) { log.warn('refund failure email failed', { err }); }
  }
  return done + failed.length;
}

/** GDPR housekeeping: anonymise long-inactive customers, drop old sessions. */
export async function jobHousekeeping(): Promise<void> {
  await sql`delete from sessions where expires_at < now()`;
  await sql`delete from login_tokens where expires_at < now() - interval '1 day'`;
  await sql`delete from contact_requests where handled_at < now() - interval '12 months'`;
  await sql`delete from founder_sessions where expires_at < now()`;
  const signups = await jobSignupHousekeeping();
  if (signups.drafts || signups.warned || signups.suspended) log.info('signup housekeeping', signups);
  await sql`delete from rate_limits where window_start < now() - interval '1 day'`;
  // Same as erasing a customer by hand: their notes on bookings go too.
  const anon = await sql.begin(async (tx) => {
    const rows = await tx`
      update customers c set name = 'Cliente removido', phone = 'anon-' || c.id, email = null, notes = '',
        marketing_consent = false, anonymized_at = now()
      where c.anonymized_at is null
        and c.created_at < now() - make_interval(months => ${config.retentionMonths})
        and not exists (
          select 1 from bookings b where b.customer_id = c.id
          and b.starts_at > now() - make_interval(months => ${config.retentionMonths}))
      returning c.id`;
    if (rows.length) await tx`update bookings set customer_note = '' where customer_id in ${tx(rows.map((r) => r.id as string))} and customer_note <> ''`;
    return rows;
  });
  if (anon.length) log.info('anonymised inactive customers', { count: anon.length });
}

let lastHousekeeping = 0;

/** One pass of every job. Called every minute by the worker or by /internal/cron. */
export async function runJobs(): Promise<Record<string, number | boolean>> {
  const out: Record<string, number | boolean> = {};
  out.holds = await withLock(1, async () => { out.released = await jobReleaseHolds(); });
  out.reconcile = await withLock(2, async () => { out.settled = await jobReconcilePayments(); });
  out.reminders = await withLock(3, async () => { out.reminded = await jobReminders(); });
  out.refunds = await withLock(5, async () => { out.refunded = await jobRefunds(); });
  if (billingEnabled()) out.billing = await withLock(6, jobBilling);
  if (config.fiscal.mode !== 'off') out.fiscal = await withLock(7, jobFiscal);
  if (Date.now() - lastHousekeeping > 3_600_000) {
    lastHousekeeping = Date.now();
    out.housekeeping = await withLock(4, jobHousekeeping);
  }
  // A public proposal permits checking delivery, never bulk sending.
  if (config.noticeDate) out.termsNotices = await withLock(8,()=>jobTermsNotices(undefined,[]));
  return out;
}

export function startJobLoop(intervalMs = 60_000): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const tick = async () => {
    try { await runJobs(); } catch (err) { log.error('job pass failed', { err }); }
    if (!stopped) timer = setTimeout(tick, intervalMs);
  };
  timer = setTimeout(tick, 2_000);
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}
