// Moving a booking to another time (redesign phase 7). The customer does it
// from their booking link while the cancellation window is still open; the
// owner can do it any time. The new time must be one the booking page would
// offer (same service, same rules), with the booking itself left out of the
// busy times so a move of half an hour works. The move is one UPDATE under
// the bookings exclusion constraint, so two people taking the same time at
// the same moment can't both win. The payment stays on the booking: nothing
// is refunded or charged again.
import { sql, isDeadlock, isExclusionViolation } from '../db.ts';
import { localDateStr } from '../lib/time.ts';
import { log } from '../lib/log.ts';
import { canCustomerCancel, getSlots, type BookingRow } from './bookings.ts';
import type { Tenant } from './tenants.ts';

export class RescheduleError extends Error {
  readonly code: 'not_found' | 'too_late' | 'not_movable' | 'same_time' | 'slot_unavailable';
  constructor(code: RescheduleError['code']) {
    super(code);
    this.code = code;
  }
}

export interface Moved { booking: BookingRow; from: Date }

/**
 * Moves a confirmed booking to `start`. `by: 'customer'` also requires the
 * cancellation window to be open (the same rule as cancelling online). The
 * same person keeps the booking when they are free at the new time; with
 * `anyStaff`, someone else who does the service may take it.
 */
export async function rescheduleBooking(tenant: Tenant, bookingId: string, start: Date, opts: { by: 'customer' | 'owner'; userId?: string | null; anyStaff?: boolean; now?: Date }): Promise<Moved> {
  const now = opts.now ?? new Date();
  const [b] = await sql<BookingRow[]>`select * from bookings where tenant_id = ${tenant.id} and id = ${bookingId}`;
  if (!b) throw new RescheduleError('not_found');
  // An unpaid hold is still at the checkout; a past or cancelled booking stays where it is.
  if (b.status !== 'confirmed') throw new RescheduleError('not_movable');
  if (opts.by === 'customer' && !canCustomerCancel(tenant, b, now)) throw new RescheduleError('too_late');
  if (b.starts_at.getTime() === start.getTime()) throw new RescheduleError('same_time');

  const result = await getSlots(tenant, b.service_id, localDateStr(start, tenant.timezone), opts.anyStaff ? null : b.staff_id, { now, excludeBookingId: b.id });
  const slot = result?.slots.find((s) => s.start.getTime() === start.getTime());
  if (!result || !slot) throw new RescheduleError('slot_unavailable');
  const service = result.service;
  // The same person first, if they can.
  const candidates = [...slot.staffIds].sort((x, y) => Number(y === b.staff_id) - Number(x === b.staff_id));
  const ends = new Date(start.getTime() + service.duration_min * 60_000);
  const blocked = new Date(ends.getTime() + service.buffer_min * 60_000);

  for (const staffId of candidates) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const [moved] = await sql<BookingRow[]>`
          update bookings set staff_id = ${staffId}, starts_at = ${start}, ends_at = ${ends}, blocked_until = ${blocked},
            reminder_sent_at = null, updated_at = now()
          where tenant_id = ${tenant.id} and id = ${b.id} and status = 'confirmed' and starts_at = ${b.starts_at}
          returning *`;
        // Changed meanwhile (cancelled, or moved by someone else): nothing to do.
        if (!moved) throw new RescheduleError('not_movable');
        await sql`insert into audit_log (tenant_id, user_id, action, details)
                  values (${tenant.id}, ${opts.userId ?? null}, 'booking.moved', ${sql.json({ booking: b.id, by: opts.by, from: b.starts_at.toISOString(), to: start.toISOString(), staff_from: b.staff_id, staff_to: staffId })})`;
        log.info('booking moved', { tenant: tenant.slug, ref: b.ref, by: opts.by });
        return { booking: moved, from: b.starts_at };
      } catch (err) {
        if (isExclusionViolation(err)) break; // taken at this very moment: try the next person
        if (isDeadlock(err)) continue;
        throw err;
      }
    }
  }
  throw new RescheduleError('slot_unavailable');
}
