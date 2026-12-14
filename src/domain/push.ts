// Booking alerts on the owner's phone (Web Push). A signed-in user turns them
// on per browser (the dashboard installed on the iPhone home screen, Android,
// a computer); new and cancelled bookings are then pushed to every browser of
// the business. Best effort, beside the email: a failure is logged, never
// blocks the booking.
import { sql } from '../db.ts';
import { config } from '../config.ts';
import { log } from '../lib/log.ts';
import { decryptJson, encryptJson } from '../lib/crypto.ts';
import { allowedEndpoint, generateVapidKeys, sendPush, type VapidKeys } from '../lib/webpush.ts';

export interface PushMessage { title: string; body: string; url: string; tag?: string }
export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }

/** Browsers per user; old ones go first. */
const MAX_PER_USER = 10;
/** Sends that fail in a row before a browser is forgotten. */
const MAX_FAILURES = 8;

let cached: VapidKeys | null = null;

/** The platform's VAPID key pair: made once, kept encrypted in platform_keys. */
export async function vapidKeys(): Promise<VapidKeys> {
  if (cached) return cached;
  const [row] = await sql<{ secret: Buffer }[]>`select secret from platform_keys where name = 'vapid'`;
  if (row) return (cached = decryptJson<VapidKeys>(row.secret)!);
  await sql`insert into platform_keys (name, secret) values ('vapid', ${encryptJson(generateVapidKeys())}) on conflict (name) do nothing`;
  const [made] = await sql<{ secret: Buffer }[]>`select secret from platform_keys where name = 'vapid'`;
  return (cached = decryptJson<VapidKeys>(made.secret)!);
}

const B64U = /^[A-Za-z0-9_-]+$/;

/** Keeps a browser's subscription for this user. False if it isn't a real push service or the keys are malformed. */
export async function subscribe(tenantId: string, userId: string, sub: Subscription, label: string): Promise<boolean> {
  const { endpoint } = sub;
  const p256dh = String(sub.keys?.p256dh ?? ''), auth = String(sub.keys?.auth ?? '');
  if (!allowedEndpoint(String(endpoint)) || !B64U.test(p256dh) || p256dh.length !== 87 || !B64U.test(auth) || auth.length !== 22) return false;
  await sql.begin(async (tx) => {
    // The same browser for another user or business: it now belongs here.
    await tx`delete from push_subscriptions where endpoint = ${endpoint}`;
    await tx`insert into push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth, label) values (${tenantId}, ${userId}, ${endpoint}, ${p256dh}, ${auth}, ${label.slice(0, 80)})`;
    await tx`delete from push_subscriptions where tenant_id = ${tenantId} and user_id = ${userId} and id not in (
      select id from push_subscriptions where tenant_id = ${tenantId} and user_id = ${userId} order by created_at desc limit ${MAX_PER_USER})`;
  });
  return true;
}

export async function unsubscribe(tenantId: string, userId: string, endpoint: string): Promise<void> {
  await sql`delete from push_subscriptions where tenant_id = ${tenantId} and user_id = ${userId} and endpoint = ${endpoint}`;
}

export async function subscriptionsOf(tenantId: string, userId: string): Promise<{ id: string; label: string; created_at: Date; last_sent_at: Date | null }[]> {
  return sql`select id, label, created_at, last_sent_at from push_subscriptions where tenant_id = ${tenantId} and user_id = ${userId} order by created_at`;
}

export async function removeSubscription(tenantId: string, userId: string, id: string): Promise<boolean> {
  const r = await sql`delete from push_subscriptions where tenant_id = ${tenantId} and user_id = ${userId} and id = ${id}`;
  return r.count > 0;
}

/** Sends to every browser of the business (or of one user). Returns how many got it. */
export async function pushToBusiness(tenantId: string, msg: PushMessage, opts: { userId?: string; fetchImpl?: typeof fetch } = {}): Promise<number> {
  const { fetchImpl } = opts;
  const subs = await sql<{ id: string; endpoint: string; p256dh: string; auth: string }[]>`
    select id, endpoint, p256dh, auth from push_subscriptions where tenant_id = ${tenantId} ${opts.userId ? sql`and user_id = ${opts.userId}` : sql``}`;
  if (!subs.length) return 0;
  const keys = await vapidKeys();
  const subject = config.contactEmail ? `mailto:${config.contactEmail}` : `https://${config.platformDomain}`;
  const results = await Promise.all(subs.map(async (s) => [s.id, await sendPush(s, msg, keys, subject, fetchImpl)] as const));
  const sent = results.filter(([, r]) => r === 'sent').map(([id]) => id);
  const gone = results.filter(([, r]) => r === 'gone').map(([id]) => id);
  const failed = results.filter(([, r]) => r === 'failed').map(([id]) => id);
  if (sent.length) await sql`update push_subscriptions set last_sent_at = now(), failures = 0 where id in ${sql(sent)}`;
  if (gone.length) await sql`delete from push_subscriptions where id in ${sql(gone)}`;
  if (failed.length) {
    await sql`update push_subscriptions set failures = failures + 1 where id in ${sql(failed)}`;
    await sql`delete from push_subscriptions where id in ${sql(failed)} and failures >= ${MAX_FAILURES}`;
    log.warn('push failed', { tenant: tenantId, failed: failed.length });
  }
  return sent.length;
}

/** For tests: forget the cached keys (the test database is wiped between runs). */
export function resetPushKeys(): void {
  cached = null;
}
