// The salon's own invoicing, tracked by reference only. Documents are issued in
// the salon's invoicing software; the owner notes here which document covers
// each payment and each refund. This module reads payments, refunds and
// bookings and never writes to them. (The platform's own invoices to salons are
// something else: see fiscal.ts.)
import { sql } from '../db.ts';

export type SourceKind = 'payment' | 'refund';
export type ItemFilter = 'pending' | 'recorded' | { bookingId: string };

const PAGE_SIZE = 20;
const MAX_REFERENCE = 60;

export interface InvoiceEvent {
  source_id: string;
  revision: number;
  action: 'recorded' | 'corrected' | 'reopened';
  document_ref: string | null;
  actor_name: string;
  created_at: Date;
}

export interface InvoiceItem {
  kind: SourceKind;
  id: string;
  booking_id: string;
  provider: string;
  method: string;
  /** Gross: a payment keeps its full amount whatever was refunded later. */
  amount_cents: number;
  /** The payment's own amount (for a refund, the payment it came from). */
  payment_cents: number;
  happened_at: Date;
  /** Paid, or refund completed. A completed refund can still fail later at Stripe. */
  eligible: boolean;
  /** Refunded before refunds had their own rows, so there is no refund item for it. */
  untracked_refund_cents: number;
  /** Refunds only: the document recorded for the payment. */
  payment_document: string | null;
  /** 0 when nothing was ever recorded. */
  revision: number;
  document_ref: string | null;
  ref: string;
  booking_status: string;
  starts_at: Date;
  price_cents: number;
  amount_due_cents: number;
  service_name_pt: string;
  service_name_en: string;
  history: InvoiceEvent[];
}

export interface UnpaidBooking {
  id: string; ref: string; starts_at: Date; price_cents: number;
  /** Everything received, before refunds. */
  received_cents: number;
  refunded_cents: number;
  /** Price minus what was received; always above zero here. */
  unpaid_cents: number;
  service_name_pt: string; service_name_en: string;
}

export interface Paged<T> { rows: T[]; page: number; pages: number }

function pageOf(total: number, wanted: number): { page: number; pages: number; offset: number } {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, wanted), pages);
  return { page, pages, offset: (page - 1) * PAGE_SIZE };
}

/** Every payment and refund of the business with its latest recorded state. */
const sourcesSql = (tenantId: string) => sql`(
  select 'payment' as kind, p.id, p.booking_id, p.provider, p.method, p.amount_cents, p.amount_cents as payment_cents,
    coalesce(p.paid_at, p.created_at) as happened_at, p.status in ('paid', 'refunded') as eligible,
    greatest(0, p.refunded_cents - coalesce((select sum(r.amount_cents) from refunds r
      where r.tenant_id = p.tenant_id and r.payment_id = p.id and r.status = 'succeeded'), 0))::int as untracked_refund_cents,
    null::text as payment_document, coalesce(e.revision, 0) as revision, e.document_ref, e.created_at as recorded_at
  from payments p
  left join lateral (select revision, document_ref, created_at from salon_invoice_events
    where tenant_id = p.tenant_id and source_id = p.id order by revision desc limit 1) e on true
  where p.tenant_id = ${tenantId}
  union all
  select 'refund', r.id, p.booking_id, p.provider, p.method, r.amount_cents, p.amount_cents,
    r.created_at, r.status = 'succeeded', 0,
    pe.document_ref, coalesce(e.revision, 0), e.document_ref, e.created_at
  from refunds r
  join payments p on p.tenant_id = r.tenant_id and p.id = r.payment_id
  left join lateral (select revision, document_ref, created_at from salon_invoice_events
    where tenant_id = r.tenant_id and source_id = r.id order by revision desc limit 1) e on true
  left join lateral (select document_ref from salon_invoice_events
    where tenant_id = p.tenant_id and source_id = p.id order by revision desc limit 1) pe on true
  where r.tenant_id = ${tenantId})`;

const pendingSql = () => sql`(i.eligible and i.document_ref is null)`;
// A recorded refund that later failed stays listed, so its document gets reviewed.
const recordedSql = () => sql`(i.document_ref is not null)`;
// bookings.paid_cents is net of refunds. Money given back was still received, so
// it is added back: a refund alone never makes a booking look unpaid.
const refundedSql = () => sql`(select coalesce(sum(p.refunded_cents), 0)::int from payments p where p.tenant_id = b.tenant_id and p.booking_id = b.id)`;
const unpaidSql = (tenantId: string) => sql`(b.tenant_id = ${tenantId} and b.status = 'completed' and b.price_cents > b.paid_cents + ${refundedSql()})`;

function filterSql(filter: ItemFilter) {
  if (filter === 'pending') return pendingSql();
  if (filter === 'recorded') return recordedSql();
  return sql`(i.booking_id = ${filter.bookingId} and (i.eligible or i.revision > 0))`;
}

export async function invoiceCounts(tenantId: string): Promise<{ pending: number; recorded: number; unpaid: number }> {
  const [row] = await sql<{ pending: number; recorded: number; unpaid: number }[]>`
    select (count(*) filter (where ${pendingSql()}))::int as pending,
      (count(*) filter (where ${recordedSql()}))::int as recorded,
      (select count(*)::int from bookings b where ${unpaidSql(tenantId)}) as unpaid
    from ${sourcesSql(tenantId)} i`;
  return row;
}

/** One page of payments and refunds, each with its full history (newest first). */
export async function invoiceItems(tenantId: string, filter: ItemFilter, wantedPage: number): Promise<Paged<InvoiceItem>> {
  const [{ total }] = await sql<{ total: number }[]>`
    select count(*)::int as total from ${sourcesSql(tenantId)} i where ${filterSql(filter)}`;
  const { page, pages, offset } = pageOf(total, wantedPage);
  // The review queue starts with what has waited longest; the recorded list with the latest change.
  const order = filter === 'recorded' ? sql`i.recorded_at desc, i.id` : sql`i.happened_at, i.kind, i.id`;
  const items = await sql<Omit<InvoiceItem, 'history'>[]>`
    select i.kind, i.id, i.booking_id, i.provider, i.method, i.amount_cents, i.payment_cents, i.happened_at, i.eligible,
      i.untracked_refund_cents, i.payment_document, i.revision, i.document_ref,
      b.ref, b.status as booking_status, b.starts_at, b.price_cents, b.amount_due_cents,
      sv.name_pt as service_name_pt, sv.name_en as service_name_en
    from ${sourcesSql(tenantId)} i
    join bookings b on b.tenant_id = ${tenantId} and b.id = i.booking_id
    join services sv on sv.tenant_id = b.tenant_id and sv.id = b.service_id
    where ${filterSql(filter)}
    order by ${order} limit ${PAGE_SIZE} offset ${offset}`;
  const events: InvoiceEvent[] = items.length ?await sql<InvoiceEvent[]>`
    select source_id, revision, action, document_ref, actor_name, created_at from salon_invoice_events
    where tenant_id = ${tenantId} and source_id in ${sql(items.map((i) => i.id))} order by revision desc` : [];
  return { rows: items.map((i) => ({ ...i, history: events.filter((e) => e.source_id === i.id) })), page, pages };
}

/** Completed bookings with money still missing here: a reminder, never a task. */
export async function unpaidBookings(tenantId: string, wantedPage: number, bookingId?: string): Promise<Paged<UnpaidBooking>> {
  const only = () => (bookingId ? sql`and b.id = ${bookingId}` : sql``);
  const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from bookings b where ${unpaidSql(tenantId)} ${only()}`;
  const { page, pages, offset } = pageOf(total, wantedPage);
  const rows = await sql<UnpaidBooking[]>`
    select b.id, b.ref, b.starts_at, b.price_cents, ${refundedSql()} as refunded_cents,
      b.paid_cents + ${refundedSql()} as received_cents,
      greatest(0, b.price_cents - b.paid_cents - ${refundedSql()}) as unpaid_cents,
      sv.name_pt as service_name_pt, sv.name_en as service_name_en
    from bookings b join services sv on sv.tenant_id = b.tenant_id and sv.id = b.service_id
    where ${unpaidSql(tenantId)} ${only()}
    order by b.starts_at desc, b.id limit ${PAGE_SIZE} offset ${offset}`;
  return { rows, page, pages };
}

export type ReferenceError = 'required' | 'too_long' | 'invalid' | 'personal_number' | 'credit_note';

/**
 * A document number as printed by Portuguese software: "FR 2026/123",
 * "FS 2026A/45", "FR ATSIRE01FR/12" (Portal das Finanças), "FT M/7", or a plain
 * number from a paper book. Only its shape is checked, never that it exists.
 */
export function parseReference(kind: SourceKind, input: unknown): { value: string } | { error: ReferenceError } {
  const value = String(input ?? '').normalize('NFC').replace(/[‐-―]/g, '-').replace(/\s+/g, ' ').trim();
  if (!value) return { error: 'required' };
  if (value.length > MAX_REFERENCE) return { error: 'too_long' };
  if (!/^[\p{L}\d][\p{L}\d ./()#&_-]*$/u.test(value) || !/\d/.test(value)) return { error: 'invalid' };
  // Nine digits alone are a NIF or a phone number typed in the wrong place.
  if (/^\d{9}$/.test(value.replace(/[ .-]/g, ''))) return { error: 'personal_number' };
  // A credit note never documents money received. A refund may point to other
  // types: the original document, when it was annulled instead.
  if (kind === 'payment' && /^NC(?!\p{L})/iu.test(value)) return { error: 'credit_note' };
  return { value };
}

export type SaveResult = 'saved' | 'unchanged' | 'stale' | 'ineligible' | 'not_found';

/**
 * Records or corrects a reference, or reopens the item (`reference: null`).
 * `revision` is the one the owner was looking at: a form made from an older
 * state changes nothing. Sending the same form twice stores one event, because
 * the second finds the item already as asked. With `bookingId`, the payment or
 * refund must belong to that booking, or it counts as not found.
 */
export async function saveReference(
  tenantId: string, source: { kind: SourceKind; id: string; bookingId?: string },
  change: { reference: string | null; revision: number }, actor: { id: string; name: string },
): Promise<SaveResult> {
  const { kind, id } = source;
  const ofBooking = source.bookingId ? sql`and p.booking_id = ${source.bookingId}` : sql``;
  return sql.begin(async (tx): Promise<SaveResult> => {
    await tx`select pg_advisory_xact_lock(hashtext(${'salon-invoice:' + id}))`;
    // The share lock keeps a refund from changing state until this is stored.
    const [row] = kind === 'payment'
      ? await tx<{ eligible: boolean }[]>`
          select p.status in ('paid', 'refunded') as eligible from payments p
          where p.tenant_id = ${tenantId} and p.id = ${id} ${ofBooking} for share of p`
      : await tx<{ eligible: boolean }[]>`
          select r.status = 'succeeded' as eligible from refunds r
          join payments p on p.tenant_id = r.tenant_id and p.id = r.payment_id
          where r.tenant_id = ${tenantId} and r.id = ${id} ${ofBooking} for share of r`;
    if (!row) return 'not_found';
    const [latest] = await tx<{ revision: number; document_ref: string | null }[]>`
      select revision, document_ref from salon_invoice_events
      where tenant_id = ${tenantId} and source_id = ${id} order by revision desc limit 1`;
    const current = latest?.document_ref ?? null;
    const revision = latest?.revision ?? 0;
    if (current === change.reference) return 'unchanged';
    if (revision !== change.revision) return 'stale';
    // Reopening stays possible: that is how a reference leaves a refund that failed.
    if (change.reference !== null && !row.eligible) return 'ineligible';
    const action = change.reference === null ? 'reopened' : current === null ? 'recorded' : 'corrected';
    await tx`
      insert into salon_invoice_events (tenant_id, payment_id, refund_id, revision, action, document_ref, actor_id, actor_name)
      values (${tenantId}, ${kind === 'payment' ? id : null}, ${kind === 'refund' ? id : null}, ${revision + 1}, ${action}, ${change.reference}, ${actor.id}, ${actor.name})`;
    return 'saved';
  });
}
