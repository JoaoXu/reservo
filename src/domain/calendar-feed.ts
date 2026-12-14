// Private calendar links (redesign phase 6): the owner subscribes to the
// business's agenda, or one person's, from the iPhone or Google calendar, and
// new bookings appear there by themselves. A link is a secret token; only its
// hash is stored, so it is shown once, when it is made, and can be revoked.
//
// What a calendar app syncs leaves our systems (to Apple's or Google's
// servers, chosen by the business), so each event carries only what the diary
// needs: the service, the customer's name, who does it and the booking code.
// No phone numbers, emails or notes.
import { sql } from '../db.ts';
import { config } from '../config.ts';
import { randomToken, sha256 } from '../lib/crypto.ts';

export interface CalendarFeed { id: string; staff_id: string | null; staff_name: string | null; created_at: Date; last_used_at: Date | null }

/** How far back and ahead a feed reaches. */
const PAST_DAYS = 60, AHEAD_DAYS = 365;
/** A business has a few links (one per phone or person), not hundreds. */
export const MAX_FEEDS = 20;

export class FeedError extends Error {}

/** Makes a link for the whole business (staffId null) or one person. Returns the token: show it now, it isn't kept. */
export async function createFeed(tenantId: string, staffId: string | null, userId: string | null): Promise<string> {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from calendar_feeds where tenant_id = ${tenantId} and revoked_at is null`;
  if (n >= MAX_FEEDS) throw new FeedError('too many calendar links');
  if (staffId) {
    const [s] = await sql`select 1 from staff where tenant_id = ${tenantId} and id = ${staffId}`;
    if (!s) throw new FeedError('unknown person');
  }
  const token = randomToken(24);
  await sql`insert into calendar_feeds (tenant_id, staff_id, token_hash, created_by) values (${tenantId}, ${staffId}, ${sha256(token)}, ${userId})`;
  return token;
}

export async function listFeeds(tenantId: string): Promise<CalendarFeed[]> {
  return sql<CalendarFeed[]>`
    select f.id, f.staff_id, s.name as staff_name, f.created_at, f.last_used_at
    from calendar_feeds f left join staff s on s.tenant_id = f.tenant_id and s.id = f.staff_id
    where f.tenant_id = ${tenantId} and f.revoked_at is null order by f.created_at`;
}

/** Stops a link working. Only this business's links. */
export async function revokeFeed(tenantId: string, id: string): Promise<boolean> {
  const r = await sql`update calendar_feeds set revoked_at = now() where tenant_id = ${tenantId} and id = ${id} and revoked_at is null`;
  return r.count > 0;
}

interface FeedRow { id: string; ref: string; starts_at: Date; ends_at: Date; status: string; service: string; staff: string; customer: string }

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s: string) => s.replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\r?\n/g, '\\n');
/** Lines over 75 octets are folded (RFC 5545 3.1); calendar apps are strict about it. */
function fold(line: string): string {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let start = 0;
  while (start < bytes.length) {
    let end = Math.min(bytes.length, start + (parts.length ? 74 : 75));
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--; // never split a UTF-8 character
    parts.push(bytes.subarray(start, end).toString('utf8'));
    start = end;
  }
  return parts.join('\r\n ');
}

/**
 * The calendar for a link, or null if it is unknown or revoked. Bookings from
 * 60 days ago to a year ahead that still take the time (not cancelled, not an
 * unpaid hold).
 */
export async function feedCalendar(tenantId: string, token: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [feed] = await sql<{ id: string; staff_id: string | null; tenant_name: string }[]>`
    update calendar_feeds f set last_used_at = now()
    from tenants t
    where f.token_hash = ${sha256(token)} and f.tenant_id = ${tenantId} and f.revoked_at is null and t.id = f.tenant_id
    returning f.id, f.staff_id, t.name as tenant_name`;
  if (!feed) return null;
  const rows = await sql<FeedRow[]>`
    select b.id, b.ref, b.starts_at, b.ends_at, b.status, sv.name_pt as service, st.name as staff, c.name as customer
    from bookings b
    join services sv on sv.tenant_id = b.tenant_id and sv.id = b.service_id
    join staff st on st.tenant_id = b.tenant_id and st.id = b.staff_id
    join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
    where b.tenant_id = ${tenantId} and b.status in ('confirmed', 'completed', 'no_show')
      and b.starts_at > now() - make_interval(days => ${PAST_DAYS}) and b.starts_at < now() + make_interval(days => ${AHEAD_DAYS})
      ${feed.staff_id ? sql`and b.staff_id = ${feed.staff_id}` : sql``}
    order by b.starts_at limit 5000`;
  const now = stamp(new Date());
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${config.platformName}//PT`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(feed.tenant_name)}`, 'X-PUBLISHED-TTL:PT15M', 'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
    ...rows.flatMap((b) => [
      'BEGIN:VEVENT',
      `UID:${b.id}@${config.platformDomain}`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(b.starts_at)}`,
      `DTEND:${stamp(b.ends_at)}`,
      `SUMMARY:${esc(`${b.service}: ${b.customer}`)}`,
      `DESCRIPTION:${esc(`${b.staff}. ${b.ref}`)}`,
      ...(b.status === 'no_show' ? ['STATUS:CANCELLED'] : ['STATUS:CONFIRMED']),
      'END:VEVENT',
    ]),
    'END:VCALENDAR', '',
  ];
  return lines.map(fold).join('\r\n');
}
