// Runs against a real Postgres (DATABASE_URL, default reservo_test) and the
// real HTTP server. The Stripe API is replaced by a fake `fetch`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';

process.env.DATABASE_URL ??= 'postgres://postgres@127.0.0.1:5432/reservo_test';
process.env.LOG_LEVEL = 'error';
process.env.INLINE_WORKER = 'false';
// Uploaded images go to a throwaway folder; a small limit keeps the size test cheap.
process.env.MEDIA_DIR = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'reservo-media-'));
process.env.MEDIA_MAX_BYTES = String(100 * 1024);

const { sql, closeDb } = await import('../src/db.ts');
const { migrate } = await import('../scripts/migrate.ts');
const { seedDemo } = await import('../scripts/seed-demo.ts');
const { createAppServer } = await import('../src/server.ts');
const { createBooking, BookingError, manageTokenFor } = await import('../src/domain/bookings.ts');
const { tenantById, invalidateTenantCache } = await import('../src/domain/tenants.ts');
const { runJobs, jobHousekeeping } = await import('../src/domain/jobs.ts');
const { zonedToUtc, addDays, localDateStr } = await import('../src/lib/time.ts');
const { applyClient, parseClientSpec } = await import('../src/domain/provision.ts');
const { DEMO_FILE, seedDemoFile } = await import('../scripts/seed-demo.ts');
// Client files refer to their photos relative to their own folder.
const CLIENTS_DIR = (await import('node:path')).dirname(DEMO_FILE);
const { readFile } = await import('node:fs/promises');
const { request } = await import('node:http');
const { makePng, makeJpeg } = await import('./helpers/images.ts');

let base = '';
let server: ReturnType<typeof createAppServer>;
let tenantId = '';
const realFetch = globalThis.fetch;

// A weekday at least 3 days out where every demo therapist works (Thursday).
function nextThursday(): string {
  let d = addDays(localDateStr(new Date(), 'Europe/Lisbon'), 3);
  while (new Date(d + 'T12:00:00Z').getUTCDay() !== 4) d = addDays(d, 1);
  return d;
}

before(async () => {
  // Fresh schema for each run
  await sql.unsafe('drop schema public cascade; create schema public;');
  await migrate();
  tenantId = await seedDemo(['localhost']);
  server = createAppServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  globalThis.fetch = realFetch;
  await new Promise((r) => server.close(r));
  await closeDb();
});

async function ids() {
  const [svc] = await sql<{ id: string }[]>`select id from services where tenant_id = ${tenantId} and name_pt = 'Massagem de relaxamento'`;
  const [ines] = await sql<{ id: string }[]>`select id from staff where tenant_id = ${tenantId} and name = 'Inês Carvalho'`;
  return { serviceId: svc.id, ines: ines.id };
}

const customer = (phone: string) => ({ name: 'Teste', phone, email: null, locale: 'pt' as const, note: '', marketingConsent: false });

test('home and booking pages render with security headers', async () => {
  const r = await realFetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy') ?? '', /script-src 'self'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  const body = await r.text();
  assert.match(body, /Maré/);
  assert.equal((await realFetch(base + '/marcar')).status, 200);
  assert.equal((await realFetch(base + '/nope')).status, 404);
});

test('a therapist can never be double-booked, even with concurrent requests', async () => {
  const tenant = (await tenantById(tenantId))!;
  const { serviceId, ines } = await ids();
  const start = zonedToUtc(nextThursday(), 13 * 60, 'Europe/Lisbon'); // Inês works 12:00-20:00 on Thursdays
  const attempts = await Promise.allSettled(Array.from({ length: 8 }, (_, i) =>
    createBooking(tenant, { serviceId, staffId: ines, start, customer: customer(`+3519100000${10 + i}`), source: 'online', payment: 'studio' })));
  const ok = attempts.filter((a) => a.status === 'fulfilled');
  assert.equal(ok.length, 1, 'exactly one booking wins');
  for (const a of attempts) if (a.status === 'rejected') assert.ok(a.reason instanceof BookingError && a.reason.code === 'slot_unavailable');
});

test('"any therapist" spreads concurrent bookings across free therapists', async () => {
  const tenant = (await tenantById(tenantId))!;
  const { serviceId } = await ids();
  const start = zonedToUtc(nextThursday(), 15 * 60, 'Europe/Lisbon'); // all three work at 15:00 Thursday
  const attempts = await Promise.allSettled(Array.from({ length: 5 }, (_, i) =>
    createBooking(tenant, { serviceId, staffId: null, start, customer: customer(`+3519200000${10 + i}`), source: 'online', payment: 'studio' })));
  const ok = attempts.filter((a) => a.status === 'fulfilled') as PromiseFulfilledResult<Awaited<ReturnType<typeof createBooking>>>[];
  const failed = attempts.filter((a) => a.status === 'rejected').map((a) => String((a as PromiseRejectedResult).reason?.code ?? (a as PromiseRejectedResult).reason));
  assert.equal(ok.length, 3, `three therapists, three bookings (failures: ${failed.join(', ')})`);
  assert.equal(new Set(ok.map((o) => o.value.booking.staff_id)).size, 3);
});

test('online booking with the demo checkout: slot held, MB WAY decline, then paid by card', async () => {
  const { serviceId } = await ids();
  const date = nextThursday();
  const slots = await (await realFetch(`${base}/api/slots?service=${serviceId}&date=${date}`)).json() as { slots: { start: string; staff: string[] }[] };
  assert.ok(slots.slots.length > 0);
  const slot = slots.slots[0];
  // Confirmations and reminders go by email, so online bookings need one.
  const details = { service: serviceId, start: slot.start, name: 'Ana Silva', phone: '912 111 222', privacy: true, payment: 'online', locale: 'pt' };
  const noEmail = await realFetch(base + '/api/bookings', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(details),
  });
  assert.equal(noEmail.status, 422);
  assert.deepEqual(Object.keys(((await noEmail.json()) as { fields: Record<string, string> }).fields), ['email']);
  const res = await realFetch(base + '/api/bookings', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ ...details, email: 'ana@example.com' }),
  });
  assert.equal(res.status, 201);
  const created = await res.json() as { ref: string; status: string; next: string; paymentUrl: string };
  assert.equal(created.status, 'pending_payment');
  assert.match(created.paymentUrl, /^\/pay\/mock-checkout\/[0-9a-f-]{36}$/);

  // The slot is held for that therapist while the customer is on the checkout page.
  const after = await (await realFetch(`${base}/api/slots?service=${serviceId}&date=${date}`)).json() as { slots: { start: string; staff: string[] }[] };
  const same = after.slots.find((s) => s.start === slot.start);
  assert.equal(same ? same.staff.length : 0, slot.staff.length - 1);

  assert.equal((await call('GET', created.paymentUrl)).status, 200);
  const declined = await call('POST', created.paymentUrl, { form: { method: 'mbway', phone: '912 340 000' } });
  assert.equal(declined.status, 200, 'a declined MB WAY request stays on the checkout page');
  assert.match(declined.text, /recusou/);
  const paid = await call('POST', created.paymentUrl, { form: { method: 'card' } });
  assert.equal(paid.status, 303);
  assert.match(String(paid.headers.location), /result=success/);
  const [b] = await sql<{ status: string; paid_cents: number }[]>`select status, paid_cents from bookings where ref = ${created.ref}`;
  assert.deepEqual(b, { status: 'confirmed', paid_cents: 1650 });
  const [p] = await sql<{ method: string; status: string }[]>`select method, status from payments where booking_id = (select id from bookings where ref = ${created.ref})`;
  assert.deepEqual(p, { method: 'card', status: 'paid' });

  const token = new URL(created.next, base).searchParams.get('t')!;
  assert.equal((await realFetch(`${base}/reserva/${created.ref}?t=wrong`)).status, 404);
  assert.equal((await realFetch(`${base}/reserva/${created.ref}?t=${token}`)).status, 200);
  assert.equal((await realFetch(`${base}/reserva/${created.ref}/calendario.ics?t=${token}`)).headers.get('content-type'), 'text/calendar; charset=utf-8');
});

test('GDPR: customers inactive for 24 months are anonymised, notes on their bookings included', async () => {
  const { serviceId, ines } = await ids();
  const [old] = await sql<{ id: string }[]>`
    insert into customers (tenant_id, name, phone, email, notes, created_at)
    values (${tenantId}, 'Cliente Antiga', '+351919000001', 'antiga@example.com', 'alergia a óleos', now() - interval '30 months') returning id`;
  const [recent] = await sql<{ id: string }[]>`
    insert into customers (tenant_id, name, phone, created_at)
    values (${tenantId}, 'Cliente Recente', '+351919000002', now() - interval '30 months') returning id`;
  const booking = (customerId: string, ref: string, monthsAgo: number) => sql`
    insert into bookings (tenant_id, ref, customer_id, staff_id, service_id, starts_at, ends_at, blocked_until, status, price_cents, customer_note, manage_token_hash)
    values (${tenantId}, ${ref}, ${customerId}, ${ines}, ${serviceId}, now() - make_interval(months => ${monthsAgo}),
      now() - make_interval(months => ${monthsAgo}) + interval '1 hour', now() - make_interval(months => ${monthsAgo}) + interval '1 hour',
      'completed', 5000, 'grávida de 5 meses', 'x')`;
  await booking(old.id, 'GDPR01', 26);
  await booking(recent.id, 'GDPR02', 3);

  await jobHousekeeping();

  const [c] = await sql`select name, phone, email, notes, anonymized_at is not null as anon from customers where id = ${old.id}`;
  assert.deepEqual({ ...c }, { name: 'Cliente removido', phone: `anon-${old.id}`, email: null, notes: '', anon: true });
  const notes = await sql`select ref, customer_note from bookings where ref in ('GDPR01', 'GDPR02') order by ref`;
  assert.deepEqual(notes.map((r) => [r.ref, r.customer_note]), [['GDPR01', ''], ['GDPR02', 'grávida de 5 meses']], 'a customer who booked recently keeps everything');
  const [r] = await sql`select anonymized_at from customers where id = ${recent.id}`;
  assert.equal(r.anonymized_at, null);
});

test('cross-site POSTs are refused', async () => {
  const res = await realFetch(base + '/api/bookings', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}',
  });
  assert.equal(res.status, 403);
});

test('leaving the checkout ("back") releases the slot straight away', async () => {
  const tenant = (await tenantById(tenantId))!;
  const { serviceId, ines } = await ids();
  const start = zonedToUtc(addDays(nextThursday(), 7), 18 * 60, 'Europe/Lisbon');
  const created = await createBooking(tenant, { serviceId, staffId: ines, start, customer: customer('+351913333444'), source: 'online', payment: 'online' });
  const page = await call('GET', `/reserva/${created.booking.ref}/pagamento?t=${created.manageToken}&payment=${created.payment!.id}&result=cancel`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Pagamento cancelado/);
  assert.match(page.text, /href="\/marcar\?servico=/, 'offers to choose the same time again');
  const [b] = await sql<{ status: string; cancel_reason: string }[]>`select status, cancel_reason from bookings where id = ${created.booking.id}`;
  assert.deepEqual(b, { status: 'cancelled', cancel_reason: 'payment_cancelled' });
  // Free again for the next customer, same therapist and time.
  const again = await createBooking(tenant, { serviceId, staffId: ines, start, customer: customer('+351913333555'), source: 'online', payment: 'studio' });
  assert.equal(again.booking.status, 'confirmed');
});

test('Stripe: connecting the business, checkout on its own account, webhooks, cancel, refunds', async () => {
  const { config } = await import('../src/config.ts');
  const { signWebhook } = await import('../src/domain/payments/stripe.ts');
  const stripeCfg = config.stripe as { secretKey: string; webhookSecret: string };
  const saved = { ...stripeCfg };
  stripeCfg.secretKey = 'sk_test_fake';
  stripeCfg.webhookSecret = 'whsec_fake';

  // A small fake of the Stripe API: sessions and payment intents in memory.
  type S = { id: string; url: string; status: string; payment_status: string; amount_total: number; payment_intent: Record<string, unknown> | null };
  const sessions = new Map<string, S>();
  const calls: { method: string; path: string; account: string | null; key: string | null; params: URLSearchParams; json?: Record<string, any> }[] = [];
  // Refunds: 'ok' succeeds at once, 'pending' waits, 'refuse' is a Stripe 400, 'down' a network failure.
  type R = { id: string; amount: number; status: string; payment_intent: string | null; failure_reason: string | null; metadata: Record<string, string>; key?: string };
  const stripeRefunds: R[] = [];
  let refundMode: 'ok' | 'pending' | 'refuse' | 'down' = 'ok';
  let n = 0;
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.host !== 'api.stripe.com') return realFetch(input, init);
    const method = init?.method ?? 'GET';
    const v2 = url.pathname.startsWith('/v2/');
    const params = new URLSearchParams(method === 'POST' && !v2 ? String(init?.body ?? '') : url.search);
    const headers = init?.headers as Record<string, string>;
    const account = headers['stripe-account'] ?? null;
    calls.push({ method, path: url.pathname, account, key: headers['idempotency-key'] ?? null, params, json: v2 && init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.pathname === '/v1/refunds' && method === 'POST') {
      if (refundMode === 'down') throw new TypeError('fetch failed');
      if (refundMode === 'refuse') return json({ error: { message: 'Charge has already been refunded.', code: 'charge_already_refunded' } }, 400);
      const key = headers['idempotency-key'];
      const same = stripeRefunds.find((r) => r.key === key);
      if (same) return json(same);
      const r: R = { id: `re_${++n}`, amount: Number(params.get('amount')), status: refundMode === 'pending' ? 'pending' : 'succeeded', payment_intent: params.get('payment_intent'),
        failure_reason: null, metadata: { refund_id: params.get('metadata[refund_id]') ?? '', payment_id: params.get('metadata[payment_id]') ?? '' }, key };
      stripeRefunds.push(r);
      return json(r);
    }
    if (url.pathname === '/v1/refunds' && method === 'GET') return json({ data: stripeRefunds.filter((r) => r.payment_intent === url.searchParams.get('payment_intent')) });
    if (v2 && !headers['stripe-version']) return json({ error: { message: 'Stripe-Version required', code: 'invalid_request' } }, 400);
    const m = url.pathname.match(/^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/);
    if (url.pathname === '/v2/core/accounts' && method === 'POST') return json({ id: 'acct_fake1', object: 'v2.core.account' });
    if (url.pathname === '/v1/accounts/acct_fake1') return json({ id: 'acct_fake1', charges_enabled: true, details_submitted: true });
    if (url.pathname === '/v1/accounts/acct_fake1/capabilities/mb_way_payments' && method === 'POST') return json({ id: 'mb_way_payments', requested: true, status: 'pending' });
    if (url.pathname === '/v2/core/account_links') return json({ url: 'https://connect.stripe.com/setup/s/fake' });
    if (url.pathname === '/v1/checkout/sessions' && method === 'POST') {
      const id = `cs_test_${++n}`;
      sessions.set(id, { id, url: `https://checkout.stripe.com/c/pay/${id}`, status: 'open', payment_status: 'unpaid', amount_total: Number(params.get('line_items[0][price_data][unit_amount]')), payment_intent: null });
      return json(sessions.get(id));
    }
    if (m && sessions.has(m[1])) {
      const s = sessions.get(m[1])!;
      if (m[2]) {
        if (s.status !== 'open') return json({ error: { message: 'Session is not open', code: 'checkout_session_not_open' } }, 400);
        s.status = 'expired';
      }
      return json(s);
    }
    return json({ error: { message: 'not faked' } }, 404);
  }) as typeof fetch;
  const pay = (id: string, type: string) => Object.assign(sessions.get(id)!, { status: 'complete', payment_status: 'paid', payment_intent: { id: `pi_${id}`, status: 'succeeded', payment_method: { type } } });
  const event = (type: string, object: Record<string, unknown>, account: string | undefined = 'acct_fake1', secret = 'whsec_fake') => {
    const body = JSON.stringify({ id: `evt_${++n}`, type, account, data: { object } });
    return realFetch(`${base}/hooks/stripe`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(body, secret) }, body });
  };
  const bookingOf = async (id: string) => (await sql<{ status: string; cancel_reason: string | null; paid_cents: number; hold_expires_at: Date | null }[]>`
    select status, cancel_reason, paid_cents, hold_expires_at from bookings where id = ${id}`)[0];

  try {
    await sql`update tenants set payment_provider = 'none', status = 'active' where id = ${tenantId}`;
    invalidateTenantCache();

    // The owner connects Stripe: account created on the platform, sign-up hosted by Stripe.
    const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
    const go = await call('GET', '/admin/settings/stripe', { cookie });
    assert.equal(go.status, 303);
    assert.equal(go.headers.location, 'https://connect.stripe.com/setup/s/fake');
    const created = calls.find((c) => c.path === '/v2/core/accounts')!.json!;
    assert.equal(created.dashboard, 'full', 'the business gets its own full Stripe Dashboard');
    assert.equal(created.defaults.responsibilities.fees_collector, 'stripe', 'Stripe fees are the business’s, not ours');
    assert.equal(created.configuration.merchant.capabilities.card_payments.requested, true);
    const mbWay = () => calls.filter((c) => c.path === '/v1/accounts/acct_fake1/capabilities/mb_way_payments');
    assert.equal(mbWay().length, 1, 'MB WAY is requested as soon as the account exists');
    assert.equal(mbWay()[0].params.get('requested'), 'true');
    const back = await call('GET', '/admin/settings/stripe/return', { cookie });
    assert.equal(mbWay().length, 2, 'and again on return, which covers accounts connected before');
    assert.match(String(back.headers.location), /ok=stripe_ready/);
    let [t] = await sql<{ stripe_account_id: string; stripe_charges_enabled: boolean; payment_provider: string }[]>`
      select stripe_account_id, stripe_charges_enabled, payment_provider from tenants where id = ${tenantId}`;
    assert.deepEqual(t, { stripe_account_id: 'acct_fake1', stripe_charges_enabled: true, payment_provider: 'stripe' });
    // Stripe can switch charges off later (e.g. missing documents); the webhook keeps us in step.
    assert.equal((await event('account.updated', { id: 'acct_fake1', charges_enabled: false, details_submitted: true }, undefined)).status, 200);
    [t] = await sql`select stripe_account_id, stripe_charges_enabled, payment_provider from tenants where id = ${tenantId}`;
    assert.equal(t.stripe_charges_enabled, false);
    await event('account.updated', { id: 'acct_fake1', charges_enabled: true, details_submitted: true }, undefined);
    invalidateTenantCache();

    // Card: the checkout is created on the business's account; the webhook confirms the booking, once.
    const { serviceId, ines } = await ids();
    const day = addDays(nextThursday(), 14);
    const res = await realFetch(base + '/api/bookings', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ service: serviceId, staff: ines, start: zonedToUtc(day, 18 * 60, 'Europe/Lisbon').toISOString(), name: 'Rita Sousa', phone: '913 777 888', email: 'rita@example.com', privacy: true, payment: 'online', locale: 'pt' }),
    });
    assert.equal(res.status, 201);
    const card = await res.json() as { ref: string; paymentUrl: string };
    assert.match(card.paymentUrl, /^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_/);
    const create = calls.find((c) => c.path === '/v1/checkout/sessions')!;
    assert.equal(create.account, 'acct_fake1', 'a direct charge on the business’s own account');
    assert.equal(create.params.get('line_items[0][price_data][unit_amount]'), '1650');
    assert.equal(create.params.get('line_items[0][price_data][currency]'), 'eur');
    assert.match(create.params.get('success_url')!, /\/reserva\/[A-Z0-9]{6}\/pagamento\?t=.+&payment=.+&result=success$/);
    assert.match(create.params.get('cancel_url')!, /&result=cancel$/);
    const minutes = (Number(create.params.get('expires_at')) * 1000 - Date.now()) / 60_000;
    assert.ok(minutes > 30 && minutes < 33, `session closes before the hold ends (${minutes.toFixed(1)} min)`);
    assert.deepEqual([0, 1, 2, 3].map((i) => create.params.get(`excluded_payment_method_types[${i}]`)), ['multibanco', 'sepa_debit', 'customer_balance', 'pay_by_bank'],
      'methods that confirm days later are never offered, whatever the business switched on');
    const tenant = (await tenantById(tenantId))!;

    const cardId = (await sql<{ id: string }[]>`select id from bookings where ref = ${card.ref}`)[0].id;
    const cardSession = [...sessions.keys()][0];
    assert.equal((await event('checkout.session.completed', { id: cardSession }, 'acct_fake1', 'whsec_wrong')).status, 400, 'unsigned events are refused');
    pay(cardSession, 'card');
    assert.equal((await event('checkout.session.completed', { id: cardSession })).status, 200);
    assert.equal((await event('checkout.session.completed', { id: cardSession })).status, 200, 'Stripe retries: applied once');
    assert.deepEqual(await bookingOf(cardId), { status: 'confirmed', cancel_reason: null, paid_cents: 1650, hold_expires_at: null });
    const [cp] = await sql<{ method: string; stripe_payment_intent: string }[]>`select method, stripe_payment_intent from payments where booking_id = ${cardId}`;
    assert.deepEqual(cp, { method: 'card', stripe_payment_intent: `pi_${cardSession}` });

    // A full refund in the business's Stripe Dashboard shows up on the booking (read back from Stripe; retries change nothing).
    stripeRefunds.push({ id: 're_dashboard', amount: 1650, status: 'succeeded', payment_intent: `pi_${cardSession}`, failure_reason: null, metadata: {} });
    await event('charge.refunded', { id: 'ch_1', payment_intent: `pi_${cardSession}`, refunded: true, amount_refunded: 1650 });
    await event('charge.refunded', { id: 'ch_1', payment_intent: `pi_${cardSession}`, refunded: true, amount_refunded: 1650 });
    assert.equal((await bookingOf(cardId)).paid_cents, 0);
    assert.deepEqual((await sql`select status, refunded_cents from payments where booking_id = ${cardId}`)[0], { status: 'refunded', refunded_cents: 1650 });
    assert.deepEqual((await sql`select r.reason, r.status from refunds r join payments p on p.id = r.payment_id where p.booking_id = ${cardId}`).map((r) => `${r.reason} ${r.status}`), ['stripe_dashboard succeeded']);

    // "Back" on Stripe's page: the session is expired at Stripe and the slot freed.
    const leave = await createBooking(tenant, { serviceId, staffId: ines, start: zonedToUtc(day, 16 * 60, 'Europe/Lisbon'), customer: customer('+351913777001'), source: 'online', payment: 'online' });
    await call('GET', `/reserva/${leave.booking.ref}/pagamento?t=${leave.manageToken}&payment=${leave.payment!.id}&result=cancel`);
    assert.equal(sessions.get(leave.payment!.provider_request_id!)!.status, 'expired');
    assert.equal((await bookingOf(leave.booking.id)).cancel_reason, 'payment_cancelled');

    // "Back" after the customer had in fact paid (MB WAY approved in another tab): nothing is released.
    const raced = await createBooking(tenant, { serviceId, staffId: ines, start: zonedToUtc(day, 16 * 60, 'Europe/Lisbon'), customer: customer('+351913777002'), source: 'online', payment: 'online' });
    pay(raced.payment!.provider_request_id!, 'mb_way');
    await call('GET', `/reserva/${raced.booking.ref}/pagamento?t=${raced.manageToken}&payment=${raced.payment!.id}&result=cancel`);
    assert.equal((await bookingOf(raced.booking.id)).status, 'confirmed');
    assert.equal((await sql<{ method: string }[]>`select method from payments where booking_id = ${raced.booking.id}`)[0].method, 'mbway');

    // A checkout left open until the hold ends: the slot is freed and the session closed at Stripe.
    const unpaid = await createBooking(tenant, { serviceId, staffId: ines, start: zonedToUtc(day, 12 * 60, 'Europe/Lisbon'), customer: customer('+351913777004'), source: 'online', payment: 'online' });
    await sql`update bookings set hold_expires_at = now() - interval '1 minute' where id = ${unpaid.booking.id}`;
    await runJobs();
    assert.equal((await bookingOf(unpaid.booking.id)).cancel_reason, 'hold_expired');
    assert.equal(sessions.get(unpaid.payment!.provider_request_id!)!.status, 'expired');

    // A webhook that never arrives: the reconcile job asks Stripe.
    const missed = await createBooking(tenant, { serviceId, staffId: ines, start: zonedToUtc(addDays(day, 7), 12 * 60, 'Europe/Lisbon'), customer: customer('+351913777005'), source: 'online', payment: 'online' });
    pay(missed.payment!.provider_request_id!, 'card');
    await sql`update payments set created_at = now() - interval '5 minutes' where id = ${missed.payment!.id}`;
    await runJobs();
    assert.equal((await bookingOf(missed.booking.id)).status, 'confirmed');

    // --- Refunds -----------------------------------------------------------
    let made = 0;
    const paidBooking = async (phone: string) => {
      const i = made++; // Thursdays 1–3 weeks after `day`, 14:30 and 17:30 (inside Inês's hours and the 60-day limit)
      const c = await createBooking(tenant, { serviceId, staffId: ines, start: zonedToUtc(addDays(day, 7 * (1 + Math.floor(i / 2))), i % 2 ? 17 * 60 + 30 : 14 * 60 + 30, 'Europe/Lisbon'), customer: customer(phone), source: 'online', payment: 'online' });
      pay(c.payment!.provider_request_id!, 'card');
      await event('checkout.session.completed', { id: c.payment!.provider_request_id! });
      assert.equal((await bookingOf(c.booking.id)).status, 'confirmed');
      return c;
    };
    const refundRows = async (bookingId: string) => [...await sql<{ reason: string; status: string; amount_cents: number; failure_reason: string | null }[]>`
      select r.reason, r.status, r.amount_cents, r.failure_reason from refunds r join payments p on p.id = r.payment_id where p.booking_id = ${bookingId} order by r.created_at`];
    const customerCancel = (c: { booking: { ref: string }; manageToken: string }) =>
      realFetch(`${base}/reserva/${c.booking.ref}/cancelar?t=${c.manageToken}`, { method: 'POST', redirect: 'manual', headers: { origin: base } });
    const ownerPost = async (path: string, form: Record<string, string>) => call('POST', path, { cookie, form: { _csrf: await csrf('localhost', cookie), ...form } });

    // A customer cancelling in time is refunded automatically, on the business's account, once.
    const self = await paidBooking('+351913777101');
    const before = await call('GET', `/reserva/${self.booking.ref}?t=${self.manageToken}`);
    assert.ok(before.text.includes('devolvemos 16,50'), 'the confirm dialog says what comes back');
    assert.equal((await customerCancel(self)).status, 303);
    const sent = calls.filter((c) => c.path === '/v1/refunds' && c.method === 'POST').at(-1)!;
    assert.equal(sent.account, 'acct_fake1');
    assert.equal(sent.params.get('payment_intent'), `pi_${self.payment!.provider_request_id}`);
    assert.equal(sent.params.get('amount'), '1650');
    assert.match(sent.key!, /^refund-[0-9a-f-]{36}$/, 'an idempotency key, so a retry can never pay twice');
    assert.deepEqual(await refundRows(self.booking.id), [{ reason: 'customer_cancelled', status: 'succeeded', amount_cents: 1650, failure_reason: null }]);
    assert.equal((await bookingOf(self.booking.id)).paid_cents, 0);
    const after = await call('GET', `/reserva/${self.booking.ref}?t=${self.manageToken}&cancelado=1`);
    assert.match(after.text, /Devolução<\/dt><dd>16,50\s*€, feita a/);
    let sentTo: string[] = [];
    for (let i = 0; i < 40 && sentTo.length < 2; i++) { // messages go out in the background, customer first
      if (i) await new Promise((r) => setTimeout(r, 50));
      sentTo = (await sql`select template from notifications where booking_id = ${self.booking.id} and template in ('cancelled', 'owner_cancel') order by template`).map((r) => r.template);
    }
    assert.deepEqual(sentTo, ['cancelled', 'owner_cancel'], 'the customer and the owner are both told');
    await event('charge.refunded', { id: 'ch_2', payment_intent: `pi_${self.payment!.provider_request_id}`, refunded: true, amount_refunded: 1650 });
    assert.equal((await refundRows(self.booking.id)).length, 1, 'the webhook for our own refund adds nothing');
    assert.equal((await bookingOf(self.booking.id)).paid_cents, 0);

    // The owner cancels and keeps the payment (a late cancellation): nothing is refunded.
    const kept = await paidBooking('+351913777102');
    const detail = await call('GET', `/admin/bookings/${kept.booking.id}`, { cookie });
    assert.match(detail.text, /name="refund" value="yes" checked/);
    assert.equal((await ownerPost(`/admin/bookings/${kept.booking.id}/action`, { action: 'cancel', refund: 'no' })).headers.location, `/admin/bookings/${kept.booking.id}?ok=cancelled`);
    assert.deepEqual(await refundRows(kept.booking.id), []);
    assert.equal((await bookingOf(kept.booking.id)).paid_cents, 1650);

    // Partial refunds from the booking page, then the rest; never more than was paid.
    const part = await paidBooking('+351913777103');
    const paymentId = part.payment!.id;
    assert.equal((await ownerPost(`/admin/bookings/${part.booking.id}/refund`, { payment: paymentId, amount: '5,00' })).headers.location, `/admin/bookings/${part.booking.id}?ok=refunded`);
    assert.deepEqual((await sql`select status, refunded_cents from payments where id = ${paymentId}`)[0], { status: 'paid', refunded_cents: 500 });
    assert.equal((await bookingOf(part.booking.id)).paid_cents, 1150);
    assert.match(String((await ownerPost(`/admin/bookings/${part.booking.id}/refund`, { payment: paymentId, amount: '12,00' })).headers.location), /ok=refund_bad_amount$/);
    await ownerPost(`/admin/bookings/${part.booking.id}/refund`, { payment: paymentId, amount: '11,50' });
    assert.deepEqual((await sql`select status, refunded_cents from payments where id = ${paymentId}`)[0], { status: 'refunded', refunded_cents: 1650 });
    assert.equal((await bookingOf(part.booking.id)).paid_cents, 0);
    assert.equal((await bookingOf(part.booking.id)).status, 'confirmed', 'a refund alone doesn’t cancel the booking');

    // Stripe refuses: the cancellation stands, the refund is marked failed and the owner emailed once.
    refundMode = 'refuse';
    const refused = await paidBooking('+351913777104');
    assert.match(String((await ownerPost(`/admin/bookings/${refused.booking.id}/action`, { action: 'cancel', refund: 'yes' })).headers.location), /ok=cancelled_refund_failed$/);
    assert.equal((await bookingOf(refused.booking.id)).status, 'cancelled');
    assert.deepEqual(await refundRows(refused.booking.id), [{ reason: 'owner_cancelled', status: 'failed', amount_cents: 1650, failure_reason: 'charge_already_refunded' }]);
    assert.equal((await bookingOf(refused.booking.id)).paid_cents, 1650, 'nothing left the account');
    assert.match((await call('GET', `/admin/bookings/${refused.booking.id}`, { cookie })).text, /o pagamento já tinha sido devolvido na Stripe/);
    await runJobs();
    await runJobs();
    assert.equal((await sql`select count(*)::int as n from notifications where booking_id = ${refused.booking.id} and template = 'owner_refund_failed'`)[0].n, 1);

    // Stripe unreachable: the refund waits as 'requested' and the job sends it, with the same key.
    refundMode = 'down';
    const offline = await paidBooking('+351913777105');
    await customerCancel(offline);
    assert.deepEqual((await refundRows(offline.booking.id)).map((r) => r.status), ['requested']);
    refundMode = 'ok';
    await sql`update refunds set created_at = now() - interval '2 minutes', checked_at = now() - interval '2 minutes'
              where payment_id = ${offline.payment!.id}`;
    await runJobs();
    assert.deepEqual((await refundRows(offline.booking.id)).map((r) => r.status), ['succeeded']);
    assert.equal(stripeRefunds.filter((r) => r.payment_intent === `pi_${offline.payment!.provider_request_id}`).length, 1);
    assert.equal((await bookingOf(offline.booking.id)).paid_cents, 0);

    // A pending refund (MB WAY can take a while) completes when Stripe says so.
    refundMode = 'pending';
    const slow = await paidBooking('+351913777106');
    assert.match(String((await ownerPost(`/admin/bookings/${slow.booking.id}/refund`, { payment: slow.payment!.id, amount: '16,50' })).headers.location), /ok=refund_pending$/);
    assert.equal((await bookingOf(slow.booking.id)).paid_cents, 1650, 'held until Stripe confirms');
    stripeRefunds.at(-1)!.status = 'succeeded';
    await sql`update refunds set checked_at = now() - interval '11 minutes' where payment_id = ${slow.payment!.id}`;
    await runJobs();
    assert.deepEqual((await refundRows(slow.booking.id)).map((r) => r.status), ['succeeded']);
    assert.equal((await bookingOf(slow.booking.id)).paid_cents, 0);
    refundMode = 'ok';
  } finally {
    globalThis.fetch = realFetch;
    Object.assign(stripeCfg, saved);
    await sql`update tenants set payment_provider = 'mock', status = 'demo', stripe_account_id = null, stripe_charges_enabled = false where id = ${tenantId}`;
    invalidateTenantCache();
  }
});

test('expired holds are released and a late payment re-instates the booking if the slot is still free', async () => {
  const tenant = (await tenantById(tenantId))!;
  const { serviceId, ines } = await ids();
  const start = zonedToUtc(addDays(nextThursday(), 21), 18 * 60, 'Europe/Lisbon');
  const created = await createBooking(tenant, { serviceId, staffId: ines, start, customer: customer('+351914444555'), source: 'online', payment: 'online' });
  await sql`update bookings set hold_expires_at = now() - interval '1 minute' where id = ${created.booking.id}`;
  await runJobs();
  let [b] = await sql<{ status: string; cancel_reason: string }[]>`select status, cancel_reason from bookings where id = ${created.booking.id}`;
  assert.equal(b.status, 'cancelled');
  assert.equal(b.cancel_reason, 'hold_expired');

  const { settlePayment } = await import('../src/domain/events.ts');
  const [p] = await sql`select * from payments where booking_id = ${created.booking.id}`;
  await settlePayment(p as never, 'paid', 'late');
  [b] = await sql`select status, cancel_reason from bookings where id = ${created.booking.id}`;
  assert.equal(b.status, 'confirmed');
});

test('customers can cancel inside the window with their link; others cannot', async () => {
  const tenant = (await tenantById(tenantId))!;
  const { serviceId } = await ids();
  const start = zonedToUtc(nextThursday(), 11 * 60, 'Europe/Lisbon');
  const created = await createBooking(tenant, { serviceId, staffId: null, start, customer: customer('+351915555666'), source: 'online', payment: 'studio' });
  const token = manageTokenFor(created.booking.id);
  const noOrigin = await realFetch(`${base}/reserva/${created.booking.ref}/cancelar?t=${token}`, { method: 'POST', redirect: 'manual' });
  assert.equal(noOrigin.status, 403);
  const res = await realFetch(`${base}/reserva/${created.booking.ref}/cancelar?t=${token}`, { method: 'POST', redirect: 'manual', headers: { origin: base } });
  assert.equal(res.status, 303);
  const [b] = await sql<{ status: string }[]>`select status from bookings where id = ${created.booking.id}`;
  assert.equal(b.status, 'cancelled');
});

test('admin requires login, CSRF token, and keeps studios apart', async () => {
  const r = await realFetch(base + '/admin', { redirect: 'manual' });
  assert.equal(r.status, 303);
  assert.match(r.headers.get('location') ?? '', /\/admin\/login/);
  const login = await realFetch(base + '/admin/login', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
    body: 'email=demo%40reservo.pt&password=mare-demo-2026',
  });
  assert.equal(login.status, 303);
  const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  assert.match(cookie, /^rsid=/);
  assert.equal((await realFetch(base + '/admin', { headers: { cookie } })).status, 200);
  // POST without the CSRF token is refused
  const noCsrf = await realFetch(base + '/admin/time-off', { method: 'POST', headers: { cookie, origin: base, 'content-type': 'application/x-www-form-urlencoded' }, body: 'from_date=2026-12-24&to_date=2026-12-25' });
  assert.equal(noCsrf.status, 403);

  // A second studio's session can't see the first studio's dashboard.
  await sql`insert into tenants (slug, name) values ('outro', 'Outro')`;
  await sql`insert into tenant_domains (domain, tenant_id) select 'outro.localhost', id from tenants where slug = 'outro'`;
  const { request } = await import('node:http');
const { makePng, makeJpeg } = await import('./helpers/images.ts');
  const status = await new Promise<number>((resolve, reject) => {
    const u = new URL(base);
    request({ host: '127.0.0.1', port: u.port, path: '/admin', headers: { cookie, host: 'outro.localhost' } }, (res) => { res.resume(); resolve(res.statusCode!); }).on('error', reject).end();
  });
  assert.equal(status, 303);

  const wrong = await realFetch(base + '/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
    body: 'email=demo%40reservo.pt&password=nope',
  });
  assert.equal(wrong.status, 401);
});

// --- Several businesses, client files, site versions --------------------------

interface Res { status: number; headers: Record<string, string | string[] | undefined>; text: string }

/** HTTP call with an explicit Host header (fetch can't set one), as a browser on that host would. */
function call(method: string, path: string, opts: { host?: string; cookie?: string; form?: Record<string, string>; raw?: Buffer; headers?: Record<string, string> } = {}): Promise<Res> {
  const host = opts.host ?? 'localhost';
  const port = new URL(base).port;
  const body = opts.raw ?? (opts.form ? new URLSearchParams(opts.form).toString() : undefined);
  return new Promise((resolve, reject) => {
    const r = request({
      host: '127.0.0.1', port, path, method,
      headers: {
        host: `${host}:${port}`,
        ...(opts.cookie ? { cookie: opts.cookie } : {}),
        ...(body !== undefined ? { 'content-type': 'application/x-www-form-urlencoded', origin: `http://${host}:${port}` } : {}),
        ...(opts.headers ?? {}),
      },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, text }));
    });
    r.on('error', reject);
    r.end(body);
  });
}

async function login(host: string, email: string, password: string): Promise<string> {
  const r = await call('POST', '/admin/login', { host, form: { email, password } });
  assert.equal(r.status, 303, `login as ${email} on ${host}`);
  return String(r.headers['set-cookie']).split(';')[0];
}

async function csrf(host: string, cookie: string): Promise<string> {
  const r = await call('GET', '/admin/site', { host, cookie });
  const m = /name="_csrf" value="([^"]+)"/.exec(r.text);
  assert.ok(m, 'dashboard page has a CSRF token');
  return m[1];
}

const BARBER = {
  slug: 'corte-fino', name: 'Corte Fino', business_type: 'barber', status: 'trial',
  owner: { email: 'rui@cortefino.example', name: 'Rui Matos' },
  payments: { mode: 'none' },
  site: {
    content: { city: 'Porto' }, look: { ink: '#222222', paper: '#f4efe6' },
    pages: [{ slug: '', sections: [{ type: 'hero', variant: 'text', data: { headline_pt: 'Cortes clássicos no Bonfim.' } }, { type: 'services', variant: 'board' }] }],
  },
  services: [
    { name_pt: 'Corte de cabelo', name_en: 'Haircut', duration_min: 30, price_eur: 15 },
    { name_pt: 'Barba', name_en: 'Beard trim', duration_min: 20, price_eur: 10 },
  ],
  staff: [
    { name: 'Rui Matos', services: 'all', hours: { tue: ['09:00-19:00'], wed: ['09:00-19:00'], sat: ['09:00-14:00'] } },
    { name: 'Hugo Dias', services: ['Corte de cabelo'], hours: { thu: ['10:00-20:00'] } },
  ],
};
const BARBER_HOST = 'corte-fino.localhost';
let barberPassword = '';

test('client files: re-applying changes nothing, and a dry run only reports', async () => {
  const spec = parseClientSpec(JSON.parse(await readFile(DEMO_FILE, 'utf8')));
  const again = await applyClient(spec, { extraDomains: ['localhost'], baseDir: CLIENTS_DIR });
  assert.deepEqual(again.changes, [], 'Maré is already exactly as its file describes');

  // Edit the file as a person would: new price, and the last service removed everywhere.
  const raw = JSON.parse(await readFile(DEMO_FILE, 'utf8'));
  raw.services[0].price_eur = 59;
  raw.services = raw.services.filter((x: { name_pt: string }) => x.name_pt !== 'Massagem pré-natal');
  for (const p of raw.staff) p.services = p.services.filter((n: string) => n !== 'Massagem pré-natal');
  const plan = await applyClient(parseClientSpec(raw), { dryRun: true, baseDir: CLIENTS_DIR });
  assert.ok(plan.changes.includes('update service "Massagem de relaxamento": price_cents'), plan.changes.join('\n'));
  assert.ok(plan.changes.includes('deactivate service "Massagem pré-natal" (not in the file)'), plan.changes.join('\n'));
  const [svc] = await sql<{ price_cents: number }[]>`select price_cents from services where tenant_id = ${tenantId} and name_pt = 'Massagem de relaxamento'`;
  assert.equal(svc.price_cents, 5500, 'dry run saved nothing');
});

test('client files: photos next to the file are uploaded once, by content', async () => {
  const [{ n: before }] = await sql<{ n: number }[]>`select count(*)::int as n from media where tenant_id = ${tenantId}`;
  assert.ok(before >= 5, 'the demo seed uploaded Maré’s cover and gallery');
  const spec = parseClientSpec(JSON.parse(await readFile(DEMO_FILE, 'utf8')));
  const again = await applyClient(spec, { baseDir: CLIENTS_DIR });
  assert.ok(!again.changes.some((c) => c.startsWith('upload')), 'same bytes, no new upload');
  const [{ n: after }] = await sql<{ n: number }[]>`select count(*)::int as n from media where tenant_id = ${tenantId}`;
  assert.equal(after, before);
  const home = (await call('GET', '/')).text;
  assert.match(home, new RegExp(`<figure class="cover"><img class="ph-[0-9a-f]{12}" src="/media/t/${tenantId}/[0-9a-f]{32}\\.webp" srcset="[^"]+\\.w400\\.webp 400w`));
  assert.equal((home.match(/class="gallery-grid"/g) ?? []).length, 1);
  await assert.rejects(applyClient({ ...spec, site: { ...spec.site, images: { ...spec.site.images, paths: [...spec.site.images.paths, 'mare/missing.jpg'] } } }, { baseDir: CLIENTS_DIR }), /Image not found: mare\/missing\.jpg/);
});

test('client files: a second business gets its own site, wording and data', async () => {
  const r = await applyClient(parseClientSpec(BARBER));
  assert.ok(r.created);
  assert.ok(r.ownerPassword, 'a new owner gets a one-time password');
  barberPassword = r.ownerPassword!;

  const home = await call('GET', '/', { host: BARBER_HOST });
  assert.equal(home.status, 200);
  assert.match(home.text, /<title>Corte Fino \| Barbearia no Porto<\/title>/);
  assert.match(home.text, /Cortes clássicos no Bonfim/);
  assert.match(home.text, /Corte de cabelo/);
  assert.doesNotMatch(home.text, /Massagem de relaxamento|Maré/, 'nothing from the other business');
  const book = await call('GET', '/marcar', { host: BARBER_HOST });
  assert.match(book.text, /Marcar horário/);
  assert.match(book.text, /"book.step_staff":"Barbeiro"/);

  const mare = await call('GET', '/');
  assert.match(mare.text, /<title>Maré \| Massagem em Lisboa<\/title>/);
  assert.doesNotMatch(mare.text, /Corte de cabelo|Corte Fino/);

  // Removing someone from the file deactivates them; re-applying is then a no-op.
  const fewer = structuredClone(BARBER);
  fewer.staff.pop();
  const upd = await applyClient(parseClientSpec(fewer));
  assert.deepEqual(upd.changes, ['deactivate team member "Hugo Dias" (not in the file)']);
  assert.deepEqual((await applyClient(parseClientSpec(fewer))).changes, []);

  await assert.rejects(applyClient(parseClientSpec(BARBER), { extraDomains: ['localhost'] }), /already belongs to another business/);
});

test('site edits go to a draft: only the signed-in owner previews it, then publish and roll back', async () => {
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);
  const oldTagline = 'Uma hora só para si, a dois passos do rio.';
  // The hero's form as the editor shows it, with the headline changed.
  const form = formValues((await call('GET', '/admin/site/pages/home/sections/hero', { cookie })).text, '/sections/hero');
  assert.equal(form['f.headline_pt'], oldTagline, 'the editor shows the hero headline');
  assert.equal(form.variant, 'photo');
  form['f.headline_pt'] = 'Frase nova, ainda em rascunho';

  const save = await call('POST', '/admin/site/pages/home/sections/hero', { cookie, form });
  assert.equal(save.status, 303);
  assert.match(String(save.headers.location), /ok=draft/);

  // The public, a stranger asking for a preview, and another business's owner all see the published site.
  assert.match((await call('GET', '/')).text, new RegExp(oldTagline));
  assert.doesNotMatch((await call('GET', '/?preview=1')).text, /Frase nova/);
  const barberCookie = await login(BARBER_HOST, BARBER.owner.email, barberPassword);
  assert.doesNotMatch((await call('GET', '/?preview=1', { cookie: barberCookie })).text, /Frase nova/);

  const preview = await call('GET', '/?preview=1', { cookie });
  assert.match(preview.text, /Frase nova, ainda em rascunho/);
  assert.match(preview.text, /class="preview-bar"/);
  assert.match(preview.text, /<meta name="robots" content="noindex">/);
  assert.equal(preview.headers['cache-control'], 'private, no-store');
  assert.doesNotMatch(String((await call('GET', '/')).headers['cache-control']), /public/, 'pages are never cacheable by shared caches');

  const before = await sql<{ id: string; number: number }[]>`select id, number from site_versions where tenant_id = ${tenantId} and status = 'published'`;
  const pub = await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token } });
  assert.match(String(pub.headers.location), /ok=published/);
  assert.match((await call('GET', '/')).text, /Frase nova, ainda em rascunho/);

  // Another business can't restore (or even find) Maré's versions.
  const barberToken = await csrf(BARBER_HOST, barberCookie);
  const cross = await call('POST', `/admin/site/versions/${before[0].id}/restore`, { host: BARBER_HOST, cookie: barberCookie, form: { _csrf: barberToken } });
  assert.equal(cross.status, 404);

  const restore = await call('POST', `/admin/site/versions/${before[0].id}/restore`, { cookie, form: { _csrf: token } });
  assert.match(String(restore.headers.location), /ok=restored/);
  assert.match((await call('GET', '/')).text, new RegExp(oldTagline));
  const [latest] = await sql<{ note: string; status: string }[]>`select note, status from site_versions where tenant_id = ${tenantId} order by number desc limit 1`;
  assert.deepEqual(latest, { note: `Restored version ${before[0].number}`, status: 'published' });

  // Discarding a draft leaves the live site alone.
  await call('POST', '/admin/site?s=look', { cookie, form: { _csrf: token, ink: '#000000', paper: '#ffffff', accent: '#ff0000', soft: '#eeeeee' } });
  assert.equal((await call('POST', '/admin/site/discard', { cookie, form: { _csrf: token } })).status, 303);
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from site_versions where tenant_id = ${tenantId} and status = 'draft'`;
  assert.equal(n, 0);
  assert.doesNotMatch((await call('GET', '/')).text, /--accent:#ff0000/);
});

test('only the owner can change the website', async () => {
  const { hashPassword } = await import('../src/lib/crypto.ts');
  await sql`insert into users (tenant_id, email, name, password_hash, role) values (${tenantId}, 'staff@mare.example', 'Inês', ${await hashPassword('staff-pass-123')}, 'staff')`;
  const cookie = await login('localhost', 'staff@mare.example', 'staff-pass-123');
  assert.equal((await call('GET', '/admin/site', { cookie })).status, 403);
  // Staff can still preview a draft (they can sign in), but not publish it.
  const agenda = await call('GET', '/admin', { cookie });
  const token = /name="_csrf" value="([^"]+)"/.exec(agenda.text)![1];
  assert.equal((await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token } })).status, 403);
});

test('sections can be hidden and reordered', async () => {
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);
  // Hours and address to the top (one step at a time), the team hidden.
  for (let i = 0; i < 8; i++) assert.equal((await call('POST', '/admin/site/pages/home/sections/hours-location/move', { cookie, form: { _csrf: token, dir: 'up' } })).status, 303);
  assert.equal((await call('POST', '/admin/site/pages/home/sections/team/toggle', { cookie, form: { _csrf: token } })).status, 303);
  const editor = (await call('GET', '/admin/site/pages/home', { cookie })).text;
  assert.ok(editor.indexOf('/sections/hours-location"') < editor.indexOf('/sections/hero"'), 'the editor lists the new order');
  assert.match(editor, /<strong>Equipa<\/strong> <span class="badge">escondida<\/span>/);
  await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token } });
  const home = (await call('GET', '/')).text;
  assert.doesNotMatch(home, /id="equipa"/);
  assert.doesNotMatch(home, /href="\/#equipa"/);
  assert.ok(home.indexOf('id="visite"') < home.indexOf('id="tratamentos"'), 'visit section moved first');

  // Back to the template: the client file wins only when asked, because an owner published since.
  const spec = parseClientSpec(JSON.parse(await readFile(DEMO_FILE, 'utf8')));
  const kept = await applyClient(spec, { baseDir: CLIENTS_DIR });
  assert.ok(kept.warnings.some((w) => w.includes('--overwrite-site')), kept.warnings.join('\n'));
  await applyClient(spec, { overwriteSite: true, baseDir: CLIENTS_DIR });
  assert.match((await call('GET', '/')).text, /id="equipa"/);
});

test('themes: the barbershop and nail salon demos each get their own theme, pages and wording', async () => {
  const navalha = await seedDemoFile(DEMO_FILE.replace('mare.json', 'navalha.json'));
  const host = `${navalha.slug}.localhost`;
  const home = (await call('GET', '/', { host })).text;
  assert.match(home, /<body class="home dir-dark font-oswald">/);
  assert.match(home, /href="\/static\/css\/site\/dark\.css\?v=\d+"/);
  assert.match(home, /--accent:#7a5a12;--soft:#e3dfd5;--on-accent:#[0-9a-f]{6};--serif:"Oswald"/);
  assert.match(home, /<link rel="preload" href="\/static\/fonts\/oswald\.woff2" as="font" type="font\/woff2" crossorigin>/);
  assert.doesNotMatch(home, /newsreader\.woff/, 'no serif font download for this pairing');
  assert.match(home, /class="section sec-services v-board" id="tratamentos"/);
  assert.match(home, /Os barbeiros/);
  assert.match(home, /<h3 class="menu-category">Cabelo<\/h3>/);
  assert.match(home, /<details class="faq-item"><summary>Aceitam clientes sem marcação\?<\/summary>/);
  const en = (await call('GET', '/?lang=en', { host })).text;
  assert.match(en, /Your barbers/);
  assert.match(en, /<h3 class="menu-category">Hair<\/h3>/);
  await login(host, 'demo@navalha.example', 'navalha-demo-2026');

  const esmalte = await seedDemoFile(DEMO_FILE.replace('mare.json', 'esmalte.json'));
  const eh = `${esmalte.slug}.localhost`;
  const nails = (await call('GET', '/', { host: eh })).text;
  assert.match(nails, /<body class="home dir-soft font-jost">/);
  assert.match(nails, /<aside class="banner sec-banner v-bar" role="note"><p><a href="\/marcar">Novidade: verniz gel/, 'a top-bar announcement');
  assert.ok(nails.indexOf('sec-banner v-bar') < nails.indexOf('<header class="topbar">'), 'above the header');
  assert.match(nails, /<a href="\/historia">A nossa história<\/a>/, 'the extra page is in the navigation');
  assert.match(nails, /Técnica|A equipa/);
  const story = await call('GET', '/historia', { host: eh });
  assert.equal(story.status, 200);
  assert.match(story.text, /<title>A nossa história \| Esmalte<\/title>/);
  assert.match(story.text, /<h1 class="page-title">A nossa história<\/h1>/, 'a page without a hero still has a main heading');
  assert.match(story.text, /class="section sec-history v-alternating"/);
  assert.match(story.text, /<p class="timeline-label">2021<\/p>/);
  assert.match(story.text, /<a class="btn btn-quiet" href="\/marcar">Ver serviços e preços<\/a>/);
  assert.equal((await call('GET', '/historia?lang=en', { host: eh })).text.includes('<title>Our story | Esmalte</title>'), true);
  assert.equal((await call('GET', '/nao-existe', { host: eh })).status, 404);
  assert.equal((await call('GET', '/historia')).status, 404, 'another business’s page address is not served here');

  const mare = (await call('GET', '/')).text;
  assert.match(mare, /<body class="home dir-organic font-newsreader">/);
  assert.match(mare, /newsreader\.woff/);
  assert.match(mare, /Quem cuida de si/);
  assert.match((await call('GET', '/?lang=en')).text, /<h3 class="menu-category">Massages<\/h3>/);
});

test('the editor: unreadable colours are refused; look and lists go to the draft; everything is escaped', async () => {
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);
  const post = (tab: string, form: Record<string, string>) => call('POST', `/admin/site?s=${tab}`, { cookie, form: { _csrf: token, ...form } });

  const bad = await post('look', { theme: 'spa', font: 'serif', palette: 'custom', ink: '#1d3a35', paper: '#6f7a75', accent: '#7a4e63', soft: '#dfe7e1' });
  assert.equal(bad.status, 422);
  assert.match(bad.text, /Estas cores não se leem bem: texto sobre o fundo 2,8:1/);
  assert.match(bad.text, /value="custom" checked/, 'the rejected custom colours stay selected');

  assert.equal((await post('look', { theme: 'barbearia', font: 'sans', palette: 'oceano' })).status, 303);
  const section = (id: string, form: Record<string, string>) => call('POST', `/admin/site/pages/home/sections/${id}`, { cookie, form: { _csrf: token, visible: 'on', ...form } });
  // The demos carry no invented reviews; the owner adds the section (owner-entered reviews only).
  const { saveDraft } = await import('../src/domain/sites.ts');
  await saveDraft(tenantId, (cur) => ({ ...cur, site: { ...cur.site, pages: cur.site.pages.map((pg, i) => (i ? pg : { ...pg, sections: [...pg.sections, { id: 'reviews', type: 'reviews' as const, variant: 'cards', visible: true, data: {} }] })) } }), 'test');
  assert.equal((await section('reviews', { variant: 'cards', 'f.items.0.quote_pt': '<script>alert(1)</script>', 'f.items.0.name': 'Eva <i>' })).status, 303);
  const incomplete = await section('reviews', { variant: 'cards', 'f.items.0.name': 'Só o nome' });
  assert.equal(incomplete.status, 422, 'a review without its text is refused, not silently dropped');
  assert.match(incomplete.text, /Opiniões 1, opinião \(português\): falta preencher/);
  assert.match(incomplete.text, /name="f\.items\.0\.name" value="Só o nome"/, 'what was typed is kept');
  assert.equal((await section('faq', { variant: 'accordion', 'f.items.0.q_pt': 'Há estacionamento?', 'f.items.0.a_pt': 'Sim.\n\nA dois minutos.' })).status, 303);

  const preview = (await call('GET', '/?preview=1', { cookie })).text;
  assert.match(preview, /dir-dark font-figtree/);
  assert.match(preview, /--accent:#1d6585/);
  const live = (await call('GET', '/')).text;
  assert.match(live, /dir-organic/, 'the public site is unchanged until publishing');

  await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token } });
  const pub = (await call('GET', '/')).text;
  assert.match(pub, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(pub, /<script>alert/);
  assert.match(pub, /<figcaption>Eva &lt;i&gt;<\/figcaption>/);
  assert.match(pub, /<summary>Há estacionamento\?<\/summary><p>Sim\.<\/p><p>A dois minutos\.<\/p>/);

  // Back to the template for any later test.
  await applyClient(parseClientSpec(JSON.parse(await readFile(DEMO_FILE, 'utf8'))), { overwriteSite: true, baseDir: CLIENTS_DIR });
  assert.match((await call('GET', '/')).text, /dir-organic/);
});

/** A multipart/form-data body: text fields and files, in the given order. */
function multipart(parts: { name: string; value?: string; file?: { filename: string; data: Buffer; type: string } }[]): { body: Buffer; type: string } {
  const boundary = `----reservo${Math.random().toString(16).slice(2)}`;
  const chunks: Buffer[] = [];
  for (const p of parts) {
    const disposition = `Content-Disposition: form-data; name="${p.name}"${p.file ? `; filename="${p.file.filename}"\r\nContent-Type: ${p.file.type}` : ''}`;
    chunks.push(Buffer.from(`--${boundary}\r\n${disposition}\r\n\r\n`), p.file ? p.file.data : Buffer.from(p.value ?? ''), Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), type: `multipart/form-data; boundary=${boundary}` };
}

/** The values a form would submit (the one whose action ends with `action`): inputs (text, hidden, checked boxes and radios), selects and textareas. */
function formValues(page: string, action: string): Record<string, string> {
  const form = [...page.matchAll(/<form method="post" action="([^"]*)"[\s\S]*?<\/form>/g)].find((m) => m[1].endsWith(action))![0];
  const out: Record<string, string> = {};
  const unescape = (v: string) => v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  for (const m of form.matchAll(/<input([^>]*)>/g)) {
    const name = /name="([^"]+)"/.exec(m[1])?.[1];
    if (!name) continue;
    if (/type="(checkbox|radio)"/.test(m[1]) && !/ checked/.test(m[1])) continue;
    out[name] = unescape(/value="([^"]*)"/.exec(m[1])?.[1] ?? (/type="checkbox"/.test(m[1]) ? 'on' : ''));
  }
  for (const m of form.matchAll(/<textarea[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g)) out[m[1]] = unescape(m[2]);
  for (const m of form.matchAll(/<select name="([^"]+)">([\s\S]*?)<\/select>/g)) out[m[1]] = unescape(/<option value="([^"]*)" selected>/.exec(m[2])?.[1] ?? '');
  return out;
}

/** Uploads an image the way the dashboard script does: one file, token in a header, JSON back. */
async function upload(host: string, cookie: string, token: string, data: Buffer, type = 'image/png'): Promise<Res> {
  const m = multipart([{ name: 'file', file: { filename: 'sala de massagem.png', data, type } }]);
  return call('POST', '/admin/media/upload', { host, cookie, raw: m.body, headers: { 'content-type': m.type, accept: 'application/json', 'x-csrf-token': token, origin: `http://${host}:${new URL(base).port}` } });
}

test('photos: upload checks, processing, use on the site, isolation between businesses, deleting', async () => {
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);
  const count = async () => (await sql<{ n: number }[]>`select count(*)::int as n from media where tenant_id = ${tenantId}`)[0].n;

  // Refused: no token, wrong token, not an image, a fake JPEG, too big, not a form upload.
  const noToken = multipart([{ name: 'file', file: { filename: 'a.png', data: makePng(4, 4), type: 'image/png' } }]);
  assert.equal((await call('POST', '/admin/media/upload', { cookie, raw: noToken.body, headers: { 'content-type': noToken.type, origin: base } })).status, 403);
  assert.equal((await upload('localhost', cookie, 'nope', makePng(4, 4))).status, 403);
  const text = await upload('localhost', cookie, token, Buffer.from('<svg onload="alert(1)"/>'), 'image/svg+xml');
  assert.equal(text.status, 415);
  assert.match(JSON.parse(text.text).error, /não é uma imagem/);
  assert.equal((await upload('localhost', cookie, token, Buffer.from('not really a jpeg'), 'image/jpeg')).status, 415);
  assert.equal((await upload('localhost', cookie, token, Buffer.alloc(101 * 1024, 1))).status, 413);
  assert.equal((await call('POST', '/admin/media/upload', { cookie, raw: makePng(4, 4), headers: { 'content-type': 'image/png', 'x-csrf-token': token, origin: base } })).status, 400);
  // The token has to come before the files: a file that arrives first is never stored.
  const before = await count();
  const late = multipart([{ name: 'files', file: { filename: 'a.png', data: makePng(4, 4), type: 'image/png' } }, { name: '_csrf', value: token }]);
  assert.equal((await call('POST', '/admin/media/upload', { cookie, raw: late.body, headers: { 'content-type': late.type, origin: base } })).status, 403);
  assert.equal(await count(), before);
  // Staff can't upload.
  const staffCookie = await login('localhost', 'staff@mare.example', 'staff-pass-123');
  const staffToken = /name="_csrf" value="([^"]+)"/.exec((await call('GET', '/admin', { cookie: staffCookie })).text)![1];
  assert.equal((await upload('localhost', staffCookie, staffToken, makePng(4, 4))).status, 403);

  // Stored as WebP without metadata; a big phone photo gets smaller copies too.
  const up = await upload('localhost', cookie, token, makePng(8, 6, 'GPS 38.71,-9.13'));
  assert.equal(up.status, 201, up.text);
  const { file, url } = JSON.parse(up.text) as { file: string; url: string };
  assert.match(file, /^[0-9a-f-]{36}\.webp$/);
  assert.equal(url, `/media/t/${tenantId}/${file}`);
  const served = await call('GET', url);
  assert.equal(served.status, 200);
  assert.equal(served.headers['content-type'], 'image/webp');
  assert.doesNotMatch(served.text, /GPS/, 'metadata stripped before storing');
  const jpgUp = await upload('localhost', cookie, token, await makeJpeg(2000, 1125), 'image/jpeg');
  const jpg = JSON.parse(jpgUp.text) as { file: string; url: string; width: number };
  assert.equal(jpg.width, 1600);
  assert.equal(jpg.url, `/media/t/${tenantId}/${jpg.file.replace('.webp', '.w400.webp')}`, 'the dashboard shows the small copy');
  const small = await call('GET', jpg.url);
  assert.equal(small.status, 200);
  assert.doesNotMatch(small.text, /PhoneCo|made on a phone/);
  assert.match((await call('GET', '/admin/media', { cookie })).text, /sala de massagem/);

  // The plain form (no JavaScript): token first, several files at once.
  const form = multipart([{ name: '_csrf', value: token }, { name: 'files', file: { filename: 'a.png', data: makePng(5, 5), type: 'image/png' } }, { name: 'files', file: { filename: 'b.png', data: makePng(6, 5), type: 'image/png' } }]);
  const posted = await call('POST', '/admin/media/upload', { cookie, raw: form.body, headers: { 'content-type': form.type, origin: base } });
  assert.equal(posted.status, 303);
  assert.match(String(posted.headers.location), /ok=uploaded/);

  // A description for the cover, then logo and cover on the live site.
  const [jpgMedia] = await sql<{ id: string }[]>`select id from media where file = ${jpg.file}`;
  assert.equal((await call('POST', `/admin/media/${jpgMedia.id}`, { cookie, form: { _csrf: token, alt_pt: 'Sala com  luz <natural>', alt_en: 'Room' } })).status, 303);
  await call('POST', '/admin/site?s=look', { cookie, form: { _csrf: token, theme: 'spa', font: 'serif', palette: 'salvia', logo_file: file } });
  const heroForm = formValues((await call('GET', '/admin/site/pages/home/sections/hero', { cookie })).text, '/sections/hero');
  assert.equal((await call('POST', '/admin/site/pages/home/sections/hero', { cookie, form: { ...heroForm, 'f.photo': jpg.file } })).status, 303);
  await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token } });
  const home = await call('GET', '/');
  assert.match(home.text, new RegExp(`<a class="wordmark" href="/"><img src="/media/t/${tenantId}/${file}" alt="Maré">`));
  const m = /<figure class="cover"><img class="(ph-[0-9a-f-]{12})" src="([^"]+)" srcset="([^"]+)" sizes="100vw" width="1600" height="900" alt="([^"]*)" fetchpriority="high">/.exec(home.text);
  assert.ok(m, 'cover with srcset, size and description');
  assert.equal(m[2], `/media/t/${tenantId}/${jpg.file}`);
  assert.equal(m[3], ['400', '800'].map((w) => `/media/t/${tenantId}/${jpg.file.replace('.webp', `.w${w}.webp`)} ${w}w`).concat(`/media/t/${tenantId}/${jpg.file} 1600w`).join(', '));
  assert.equal(m[4], 'Sala com luz &lt;natural&gt;');
  assert.match(home.text, new RegExp(`<style nonce="[^"]+">[^<]*\\.${m[1]}\\{background-color:#[0-9a-f]{6}\\}`), 'its colour shows while it loads');
  assert.match(String(home.headers['content-security-policy']), /img-src 'self' data:;/, 'no more images from arbitrary https sites');

  // Another business can't show, pick or delete Maré's images.
  const barber = await login(BARBER_HOST, BARBER.owner.email, barberPassword);
  const barberToken = await csrf(BARBER_HOST, barber);
  await call('POST', '/admin/site?s=look', { host: BARBER_HOST, cookie: barber, form: { _csrf: barberToken, theme: 'barbearia', palette: 'carvao', logo_file: file } });
  await call('POST', '/admin/site/publish', { host: BARBER_HOST, cookie: barber, form: { _csrf: barberToken } });
  assert.doesNotMatch((await call('GET', '/', { host: BARBER_HOST })).text, new RegExp(file), 'a file name from another business is ignored');
  const [mareMedia] = await sql<{ id: string }[]>`select id from media where file = ${file}`;
  assert.equal((await call('POST', `/admin/media/${mareMedia.id}/delete`, { host: BARBER_HOST, cookie: barber, form: { _csrf: barberToken } })).status, 404);
  assert.equal((await call('POST', `/admin/media/${mareMedia.id}`, { host: BARBER_HOST, cookie: barber, form: { _csrf: barberToken, alt_pt: 'x' } })).status, 404);
  // Even a direct database write can't give another business's photo to a team member.
  const [hugo] = await sql<{ id: string; tenant_id: string }[]>`select id, tenant_id from staff where name = 'Rui Matos'`;
  await assert.rejects(sql`update staff set photo_file = ${file} where id = ${hugo.id}`, /staff_photo_media/);

  // In use: the owner is asked first; confirming removes it from the live site too, files included.
  const inUse = await call('POST', `/admin/media/${jpgMedia.id}/delete`, { cookie, form: { _csrf: token } });
  assert.equal(inUse.status, 409);
  assert.match(inUse.text, /está a ser usada \(no site publicado\)/);
  assert.match(inUse.text, /name="confirm" value="1"/);
  assert.equal((await call('GET', `/media/t/${tenantId}/${jpg.file}`)).status, 200, 'nothing deleted yet');
  const del = await call('POST', `/admin/media/${jpgMedia.id}/delete`, { cookie, form: { _csrf: token, confirm: '1' } });
  assert.equal(del.status, 303);
  assert.equal((await call('GET', `/media/t/${tenantId}/${jpg.file}`)).status, 404, 'the stored file is gone');
  assert.equal((await call('GET', jpg.url)).status, 404, 'and its copies');
  assert.doesNotMatch((await call('GET', '/')).text, /<figure class="cover">/, 'the live site no longer shows it');
  const [pub] = await sql<{ theme: Record<string, unknown>; site: { pages: { sections: { type: string; data: Record<string, unknown> }[] }[] } }[]>`
    select theme, site from site_versions where tenant_id = ${tenantId} and status = 'published'`;
  assert.equal(pub.site.pages[0].sections.find((x) => x.type === 'hero')!.data.photo, undefined, 'the hero no longer refers to it');
  assert.equal(pub.theme.logo_file, file, 'other photos untouched');
});

test('photos: team photos come from the library; the gallery shows chosen photos in order', async () => {
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);
  const a = JSON.parse((await upload('localhost', cookie, token, makePng(10, 10))).text) as { file: string };
  const b = JSON.parse((await upload('localhost', cookie, token, makePng(12, 10))).text) as { file: string };

  const [ines] = await sql<{ id: string }[]>`select id from staff where tenant_id = ${tenantId} and name = 'Inês Carvalho'`;
  const form = (await call('GET', `/admin/team/${ines.id}`, { cookie })).text;
  assert.match(form, new RegExp(`name="photo_file" value="${a.file}"`));

  const galleryPage = (await call('GET', '/admin/site/pages/home/sections/gallery', { cookie })).text;
  assert.match(galleryPage, new RegExp(`name="f\\.photos\\.show\\.${a.file.replace('.', '\\.')}"`), 'the gallery form lists the library');
  await call('POST', '/admin/site/pages/home/sections/gallery', { cookie, form: {
    _csrf: token, variant: 'grid', visible: 'on',
    [`f.photos.show.${a.file}`]: 'on', [`f.photos.order.${a.file}`]: '2', [`f.photos.alt_pt.${a.file}`]: 'Sala <grande>',
    [`f.photos.show.${b.file}`]: 'on', [`f.photos.order.${b.file}`]: '1', [`f.photos.alt_pt.${b.file}`]: 'Óleos',
    'f.photos.show.ffffffffffffffffffffffffffffffff.jpg': 'on',
  } });
  await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token } });
  const home = (await call('GET', '/')).text;
  const ia = home.indexOf(a.file), ib = home.indexOf(b.file);
  assert.ok(ib > 0 && ia > ib, 'gallery in the chosen order');
  assert.match(home, /alt="Sala &lt;grande&gt;"/);

  // Deleting a photo used as a team photo and in the gallery: after confirming, both let go of it.
  await sql`update staff set photo_file = ${a.file} where id = ${ines.id}`;
  const [am] = await sql<{ id: string }[]>`select id from media where file = ${a.file}`;
  const asked = await call('POST', `/admin/media/${am.id}/delete`, { cookie, form: { _csrf: token } });
  assert.equal(asked.status, 409);
  assert.match(asked.text, /na foto de Inês Carvalho/);
  assert.equal((await call('POST', `/admin/media/${am.id}/delete`, { cookie, form: { _csrf: token, confirm: '1' } })).status, 303);
  assert.equal((await sql<{ photo_file: string | null }[]>`select photo_file from staff where id = ${ines.id}`)[0].photo_file, null);
  const after = (await call('GET', '/')).text;
  assert.ok(!after.includes(a.file) && after.includes(b.file), 'gone from the gallery, the other photo stays');

  await applyClient(parseClientSpec(JSON.parse(await readFile(DEMO_FILE, 'utf8'))), { overwriteSite: true, baseDir: CLIENTS_DIR });
});

test('site editor: pages, sections, undo, the draft bar; owner only, CSRF on every change, each business only its own', async () => {
  await sql`delete from rate_limits`; // earlier tests signed in many times from the same address
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);
  const post = (path: string, form: Record<string, string> = {}) => call('POST', path, { cookie, form: { _csrf: token, ...form } });
  await post('/admin/site/discard');

  // A new page from the "our story" template: in the draft, previewable, not public until published.
  const added = await post('/admin/site/pages', { title_pt: 'A nossa história', title_en: 'Our story', template: 'historia' });
  assert.equal(added.status, 303);
  const pid = /\/admin\/site\/pages\/([a-z0-9-]+)\?ok=page_added/.exec(String(added.headers.location))![1];
  const pageEditor = (await call('GET', `/admin/site/pages/${pid}`, { cookie })).text;
  assert.match(pageEditor, /<strong>A nossa história<\/strong>|A nossa história/);
  assert.equal((pageEditor.match(/class="section-card /g) ?? []).length, 3, 'the template comes with its sections');
  assert.match(pageEditor, /1 alteração por publicar/, 'the draft bar counts changes');
  // Empty sections don't show (the template invents no facts); the page and its heading do.
  assert.match((await call('GET', '/a-nossa-historia?preview=1', { cookie })).text, /<h1 class="page-title">A nossa história<\/h1>/);
  assert.equal((await call('GET', '/a-nossa-historia')).status, 404, 'not public before publishing');
  // Addresses the app uses, or already taken, are refused with a plain explanation.
  const reserved = await post('/admin/site/pages', { title_pt: 'Marcar' });
  assert.equal(reserved.status, 422);
  assert.match(reserved.text, /Esse endereço é usado pelo próprio site/);
  assert.match((await post('/admin/site/pages', { title_pt: 'Outra', slug: 'a-nossa-historia' })).text, /Já há uma página com esse endereço/);

  // A button on the home page that leads to the new page follows it when its address changes.
  const ti = await post(`/admin/site/pages/home/sections`, { kind: 'text_image:image_left' });
  const tid = /sections\/([a-z0-9-]+)\?ok=section_added/.exec(String(ti.headers.location))![1];
  assert.equal((await post(`/admin/site/pages/home/sections/${tid}`, { variant: 'image_left', visible: 'on', 'f.title_pt': 'Conheça-nos', 'f.button_pt': 'Ler', 'f.link': 'page:a-nossa-historia' })).status, 303);
  assert.equal((await post(`/admin/site/pages/${pid}`, { title_pt: 'História', title_en: 'Story', slug: 'historia', show_in_nav: 'on' })).status, 303);
  const preview = (await call('GET', '/?preview=1', { cookie })).text;
  assert.match(preview, /<a class="btn btn-quiet" href="\/historia">Ler<\/a>/);
  assert.match(preview, /<a href="\/historia">História<\/a>/, 'in the menu');

  // A section's own rules, in the owner's words, with what they typed kept.
  const video = await post(`/admin/site/pages/${pid}/sections`, { kind: 'video:embed' });
  const vid = /sections\/([a-z0-9-]+)\?/.exec(String(video.headers.location))![1];
  const badVideo = await post(`/admin/site/pages/${pid}/sections/${vid}`, { variant: 'embed', visible: 'on', 'f.url': 'https://vimeo.com/1' });
  assert.equal(badVideo.status, 422);
  assert.match(badVideo.text, /Link do YouTube: tem de ser um link do YouTube/);
  assert.match(badVideo.text, /value="https:\/\/vimeo\.com\/1"/);

  // Undo, one step at a time, back to where it started.
  const edit = (text: string) => post(`/admin/site/pages/home/sections/${tid}`, { variant: 'image_left', visible: 'on', 'f.title_pt': text });
  await edit('Segunda versão');
  await edit('Terceira versão');
  const title = async () => /name="f\.title_pt" value="([^"]*)"/.exec((await call('GET', `/admin/site/pages/home/sections/${tid}`, { cookie })).text)![1];
  assert.equal(await title(), 'Terceira versão');
  assert.match(String((await post(`/admin/site/pages/home/sections/${tid}/undo`)).headers.location), /ok=undone/);
  assert.equal(await title(), 'Segunda versão');
  await post(`/admin/site/pages/home/sections/${tid}/undo`);
  assert.equal(await title(), 'Conheça-nos');
  await post(`/admin/site/pages/home/sections/${tid}/undo`);
  assert.equal(await title(), '', 'back to the blank section it was added as');
  assert.match(String((await post(`/admin/site/pages/home/sections/${tid}/undo`)).headers.location), /ok=nothing_to_undo/);

  // Reorder pages and sections; delete only after confirming; the home page stays.
  const second = await post('/admin/site/pages', { title_pt: 'Preços' });
  const pid2 = /pages\/([a-z0-9-]+)\?/.exec(String(second.headers.location))![1];
  await post(`/admin/site/pages/${pid2}/move`, { dir: 'up' });
  const list = (await call('GET', '/admin/site', { cookie })).text;
  assert.ok(list.indexOf(`/admin/site/pages/${pid2}"`) < list.indexOf(`/admin/site/pages/${pid}"`), 'moved before the story page');
  assert.ok(list.indexOf('/admin/site/pages/home"') < list.indexOf(`/admin/site/pages/${pid2}"`), 'the home page stays first');
  assert.equal((await post(`/admin/site/pages/home/move`, { dir: 'down' })).status, 303);
  assert.equal((await post(`/admin/site/pages/home/delete`, { confirm: '1' })).status, 404, 'the home page can’t be deleted');
  const unconfirmed = await post(`/admin/site/pages/${pid2}/delete`);
  assert.match(String(unconfirmed.headers.location), new RegExp(`/admin/site/pages/${pid2}/delete$`), 'asks first');
  assert.match((await call('GET', `/admin/site/pages/${pid2}/delete`, { cookie })).text, /Apagar a página “Preços”/);
  await post(`/admin/site/pages/${pid2}/delete`, { confirm: '1' });
  assert.equal((await call('GET', `/admin/site/pages/${pid2}`, { cookie })).status, 404);
  await post(`/admin/site/pages/${pid}/sections/${vid}/delete`, { confirm: '1' });

  // Another business can't see or change Maré's pages and sections (same ids, other site).
  const barber = await login(BARBER_HOST, BARBER.owner.email, barberPassword);
  const barberToken = await csrf(BARBER_HOST, barber);
  assert.equal((await call('GET', `/admin/site/pages/${pid}`, { host: BARBER_HOST, cookie: barber })).status, 404);
  assert.equal((await call('POST', `/admin/site/pages/home/sections/${tid}`, { host: BARBER_HOST, cookie: barber, form: { _csrf: barberToken, variant: 'image_left', 'f.title_pt': 'x' } })).status, 404);
  assert.equal((await call('POST', `/admin/site/pages/${pid}/delete`, { host: BARBER_HOST, cookie: barber, form: { _csrf: barberToken, confirm: '1' } })).status, 404);
  assert.match((await call('GET', `/admin/site/pages/${pid}`, { cookie })).text, /História/, 'still there for Maré');

  // Staff can't use the editor; and every change needs the form token.
  const staffCookie = await login('localhost', 'staff@mare.example', 'staff-pass-123');
  assert.equal((await call('GET', '/admin/site/pages/home', { cookie: staffCookie })).status, 403);
  for (const path of ['/admin/site/pages', `/admin/site/pages/${pid}`, `/admin/site/pages/${pid}/move`, `/admin/site/pages/${pid}/delete`, `/admin/site/pages/${pid}/sections`,
    `/admin/site/pages/home/sections/${tid}`, `/admin/site/pages/home/sections/${tid}/move`, `/admin/site/pages/home/sections/${tid}/toggle`,
    `/admin/site/pages/home/sections/${tid}/undo`, `/admin/site/pages/home/sections/${tid}/delete`, '/admin/site?s=look', '/admin/site?s=business', '/admin/site/publish']) {
    assert.equal((await call('POST', path, { cookie, form: { title_pt: 'x', confirm: '1' } })).status, 403, `${path} needs the form token`);
  }

  // Previewing another theme is for signed-in users only, and saves nothing.
  assert.match((await call('GET', '/?preview=1&theme=barbearia', { cookie })).text, /dir-dark/);
  assert.match((await call('GET', '/?preview=1&theme=barbearia')).text, /dir-organic/);

  // A draft left for more than a day is mentioned on the agenda.
  assert.doesNotMatch((await call('GET', '/admin', { cookie })).text, /flash-reminder/);
  await sql`update site_versions set started_at = now() - interval '2 days' where tenant_id = ${tenantId} and status = 'draft'`;
  assert.match((await call('GET', '/admin', { cookie })).text, /Tem alterações no site por publicar desde/);
  assert.doesNotMatch((await call('GET', '/admin', { cookie: staffCookie })).text, /flash-reminder/, 'only the owner is reminded');

  // Publishing makes the page public.
  await post('/admin/site/publish');
  assert.equal((await call('GET', '/historia')).status, 200);
  await applyClient(parseClientSpec(JSON.parse(await readFile(DEMO_FILE, 'utf8'))), { overwriteSite: true, baseDir: CLIENTS_DIR });
});

/** Non-void tags must open and close in order; returns the first problem, or null. */
function tagProblem(page: string): string | null {
  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'path']);
  const body = page.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!doctype[^>]*>/i, '');
  const stack: string[] = [];
  for (const m of body.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)[^>]*?(\/?)>/g)) {
    const [, close, name, selfClose] = m;
    const tag = name.toLowerCase();
    if (VOID.has(tag) || selfClose) continue;
    if (!close) { stack.push(tag); continue; }
    const top = stack.pop();
    if (top !== tag) return `</${tag}> closes <${top}>`;
  }
  return stack.length ? `unclosed <${stack.at(-1)}>` : null;
}

test('every section type and variant renders in every theme: no inline styles, balanced markup, skipped when invalid', async () => {
  const { SECTION_SPECS, SECTION_TYPES } = await import('../src/domain/sections.ts');
  const { publishFields, publishedVersion } = await import('../src/domain/sites.ts');
  const { DIRECTIONS, DIRECTION_INFO } = await import('../src/domain/design.ts');
  const [photo] = await sql<{ file: string }[]>`select file from media where tenant_id = ${tenantId} order by created_at limit 1`;
  const [ines] = await sql<{ id: string }[]>`select id from staff where tenant_id = ${tenantId} and name = 'Inês Carvalho'`;
  const data: Record<string, Record<string, unknown>> = {
    hero: { headline_pt: 'Título <em>escapado</em>', intro_pt: 'Introdução.', photo: photo.file, openings: true },
    services: { title_pt: 'Preços', note_pt: 'Nota.', categories: ['Massagens'] },
    team: { intro_pt: 'Quem somos.', staff: [ines.id] },
    about: { title_pt: 'Sobre', body_pt: 'Um.\n\nDois.', photo: photo.file, photo2: photo.file },
    history: { entries: [{ label: '2019', title_pt: 'Abertura', text_pt: 'Texto.', photo: photo.file }, { label: '2024', title_pt: 'Hoje' }] },
    gallery: { photos: [{ file: photo.file, alt_pt: 'Foto' }, { file: photo.file }, { file: photo.file }] },
    reviews: { items: [{ quote_pt: 'Muito bom.', name: 'Ana', date: 'março 2026' }] },
    faq: { items: [{ q_pt: 'Pergunta?', a_pt: 'Resposta.' }] },
    hours_location: { note_pt: 'Nota de horário.' },
    text_image: { title_pt: 'Texto e foto', body_pt: 'Corpo.', photo: photo.file, button_pt: 'Ver', link: 'page:todos' },
    banner: { text_pt: 'Aviso importante', link: 'https://example.pt/aviso' },
    cta: { title_pt: 'Marque já', text_pt: 'Hoje.' },
    video: { title_pt: 'Vídeo', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
  };
  const sections = SECTION_TYPES.flatMap((type) => SECTION_SPECS[type].variants.map((variant) => ({ type, variant, data: data[type] })));
  assert.ok(sections.length <= 30, `${sections.length} sections fit on one page`);
  const before = await publishedVersion(tenantId);

  for (const theme of DIRECTIONS) {
    await sql.begin((tx) => publishFields(tx, tenantId, {
      name: 'Maré', content: before!.content, theme: before!.theme,
      site: { schema: 2, design: { direction: theme, palette: DIRECTION_INFO[theme].palettes[0], font: DIRECTION_INFO[theme].fonts[0] }, pages: [{ id: 'home', slug: '', title_pt: 'Início', title_en: 'Home', show_in_nav: false, sections: [] }, { id: 'todos', slug: 'todos', title_pt: 'Todas', title_en: 'All', show_in_nav: true, sections: sections.map((x, i) => ({ id: `s${i}`, visible: true, ...x })) }] },
    } as never, 'test', `all sections, ${theme}`));
    invalidateTenantCache();
    const res = await call('GET', '/todos');
    assert.equal(res.status, 200, theme);
    const page = res.text;
    assert.match(page, new RegExp(`dir-${theme}`));
    assert.match(page, new RegExp(`/static/css/site/${theme}\\.css`));
    // The team section here shows one person, so every team variant renders as the solo «about me».
    for (const x of sections) assert.ok(page.includes(`sec-${x.type} v-${x.type === 'team' ? 'solo' : x.variant}`), `${theme}: ${x.type}/${x.variant} rendered`);
    assert.doesNotMatch(page, / style="/, `${theme}: no inline styles`);
    assert.doesNotMatch(page, /undefined|\[object Object\]|NaN/, theme);
    assert.equal(tagProblem(page), null, `${theme}: balanced markup`);
    assert.match(page, /Título &lt;em&gt;escapado&lt;\/em&gt;/, 'owner text is escaped');
    assert.match(page, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ"/);
    assert.match(String(res.headers['content-security-policy']), /frame-src https:\/\/www\.youtube-nocookie\.com;/);
    assert.match(page, /<a href="https:\/\/example\.pt\/aviso" rel="noopener" target="_blank">Aviso importante<\/a>/);
    assert.match(page, /<a class="btn btn-quiet" href="\/todos">Ver<\/a>/, 'links to a page of the site');
    assert.equal((page.match(/<li class="person[^"]*">/g) ?? []).length, 2, 'the team section shows only the chosen person (twice: two variants)');
  }

  // A section that fails its own rules (here, too much text) is skipped when the page is shown; the rest still renders.
  await sql`update tenants set site = jsonb_set(site, '{pages,1,sections,0,data,headline_pt}', to_jsonb(repeat('x', 500))) where id = ${tenantId}`;
  invalidateTenantCache();
  const skipped = await call('GET', '/todos');
  assert.equal(skipped.status, 200);
  assert.doesNotMatch(skipped.text, /sec-hero v-photo/, 'the invalid hero is skipped');
  assert.match(skipped.text, /sec-hero v-split/, 'the other sections are not');
  // Saving the same thing through the dashboard's rules is refused.
  const { saveDraft, SiteError } = await import('../src/domain/sites.ts');
  await assert.rejects(saveDraft(tenantId, (cur) => ({ ...cur, site: { ...cur.site, pages: [{ ...cur.site.pages[0], sections: [{ id: 'bad', type: 'cta', variant: 'centred', visible: true, data: { title_pt: 'x'.repeat(101) } }] }] } }), 'test'), SiteError);

  // Another business can't show a photo from this library, even with its file name in the site.
  const [barber] = await sql<{ id: string }[]>`select id from tenants where slug = 'corte-fino'`;
  await sql.begin((tx) => publishFields(tx, barber.id, {
    name: 'Corte Fino', content: {}, theme: {},
    site: { theme: 'barbearia', pages: [{ id: 'home', slug: '', title_pt: 'Início', title_en: '', show_in_nav: false, sections: [{ id: 'g', type: 'gallery', variant: 'grid', visible: true, data: { photos: [{ file: photo.file }] } }] }] },
  } as never, 'test', 'foreign photo'));
  invalidateTenantCache();
  assert.doesNotMatch((await call('GET', '/', { host: BARBER_HOST })).text, new RegExp(photo.file), 'a photo name from another business renders nothing');

  // A site still stored in the older shape (one page, texts in content) renders after this release.
  await sql`update tenants set site = ${sql.json({ template: 'classic', sections: [{ type: 'hero', enabled: true }, { type: 'services', enabled: true }, { type: 'visit', enabled: true }] })},
    content = content || ${sql.json({ tagline_pt: 'Texto guardado à moda antiga' })} where id = ${tenantId}`;
  invalidateTenantCache();
  const legacy = (await call('GET', '/')).text;
  assert.match(legacy, /<h1 class="hero-title">Texto guardado à moda antiga<\/h1>/);
  assert.match(legacy, /id="tratamentos"/);
  assert.match(legacy, /dir-organic/);

  await applyClient(parseClientSpec(JSON.parse(await readFile(DEMO_FILE, 'utf8'))), { overwriteSite: true, baseDir: CLIENTS_DIR });
  await applyClient(parseClientSpec(BARBER), { overwriteSite: true });
});

const APP = 'app.localhost';
/** A browser going through the sign-up wizard on the platform host, keeping its cookie. */
function wizard() {
  let cookie = '';
  const port = new URL(base).port;
  const keep = (r: Res) => { const c = String(r.headers['set-cookie'] ?? ''); if (c.startsWith('signup=')) cookie = c.split(';')[0]; return r; };
  return {
    get: async (path: string) => keep(await call('GET', path, { host: APP, cookie })),
    post: async (path: string, form: Record<string, string>) => keep(await call('POST', path, { host: APP, cookie, form })),
    /** Steps 3 and 4 are multipart (they can carry photos). */
    multi: async (path: string, form: Record<string, string>, files: { field: string; data: Buffer }[] = []) => {
      const m = multipart([...Object.entries(form).map(([name, value]) => ({ name, value })), ...files.map((f) => ({ name: f.field, file: { filename: 'foto.png', data: f.data, type: 'image/png' } }))]);
      return keep(await call('POST', path, { host: APP, cookie, raw: m.body, headers: { 'content-type': m.type, origin: `http://${APP}:${port}` } }));
    },
    get cookie() { return cookie; },
  };
}

const businessForm = (trade: string, name: string) => ({
  name, trade, city: 'Coimbra', owner_name: 'Ana Dona', phone: '912 000 777', whatsapp_same: 'on', website: '',
});

test('sign-up: email first, the business in five fields, three proposals, a checklist, then publish', async () => {
  await sql`delete from rate_limits`;
  assert.equal((await call('GET', '/criar', { host: APP })).headers.location, '/criar/1');
  assert.match((await call('GET', '/criar/1', { host: APP })).text, /Comece pelo seu email \| Marca-me/, 'the platform name comes from config');
  assert.equal((await call('GET', '/criar/3', { host: APP })).headers.location, '/criar/1', 'no skipping ahead without a draft');
  assert.equal((await call('GET', '/criar/servicos', { host: APP })).headers.location, '/criar/1');
  assert.equal((await call('GET', '/criar/nada', { host: APP })).status, 404);

  const expected: Record<string, { type: string; theme: string; services: number; open: number[] }> = {
    barbearia: { type: 'barber', theme: 'dark', services: 7, open: [2, 3, 4, 5, 6] },
    cabeleireiro: { type: 'salon', theme: 'soft', services: 7, open: [2, 3, 4, 5, 6] },
    unhas: { type: 'nails', theme: 'soft', services: 7, open: [1, 2, 3, 4, 5, 6] },
    massagem: { type: 'massage', theme: 'organic', services: 6, open: [1, 2, 3, 4, 5, 6] },
  };
  for (const [trade, want] of Object.entries(expected)) {
    const w = wizard();
    // Honeypot filled: nothing is created.
    assert.equal((await w.post('/criar/1', { email: 'bot@x.example', website: 'spam' })).status, 303);
    assert.equal(w.cookie, '', 'no draft for a bot');
    assert.equal((await w.post('/criar/1', { email: 'nope' })).status, 422);
    assert.equal((await w.post('/criar/1', { email: `${trade}@signup.example` })).headers.location, '/criar/2');
    assert.ok(w.cookie, 'the draft lives behind an HttpOnly cookie');
    assert.equal((await w.get('/criar')).headers.location, '/criar/2', 'a refresh, or coming back later, resumes');

    // The business: five fields. Missing ones are named.
    const bad = await w.post('/criar/2', { ...businessForm(trade, ''), city: '' });
    assert.equal(bad.status, 422);
    assert.match(bad.text, /Preencha este campo/);
    const name = `Teste ${trade}`;
    assert.equal((await w.post('/criar/2', businessForm(trade, name))).headers.location, '/criar/3');

    // Three proposals of their own site, framed by this page; the trade's direction first.
    const props = await w.get('/criar/3');
    const three = [...props.text.matchAll(/<iframe src="\/criar\/previa\?tema=([a-z]+)&amp;cores=([a-z]+)&amp;moldura=1"/g)].map((m) => [m[1], m[2]]);
    assert.equal(three.length, 3);
    assert.equal(new Set(three.map(([d]) => d)).size, 3, 'three different directions');
    assert.equal(three[0][0], want.theme, 'the trade’s own direction first');
    assert.match(String(props.headers['content-security-policy']), /frame-src 'self'/);
    const framed = await w.get(`/criar/previa?tema=${three[1][0]}&cores=${three[1][1]}&moldura=1`);
    assert.equal(framed.headers['x-frame-options'], 'SAMEORIGIN', 'only the proposals frame it');
    assert.match(framed.text, new RegExp(`dir-${three[1][0]}`));
    assert.match(framed.text, new RegExp(name), 'it is their own business');
    assert.doesNotMatch(framed.text, /preview-bar/);
    assert.equal((await w.get('/criar/previa')).headers['x-frame-options'], 'DENY');
    const nudged = await w.get('/criar/3?ajuste=calmo,calmo');
    assert.equal(nudged.status, 200);
    assert.match(nudged.text, /href="\/criar\/3\?ajuste=calmo,calmo,forte"/, 'nudges add up');
    assert.equal((await w.post('/criar/3', { theme: three[0][0], palette: three[0][1] })).headers.location, '/criar/4');

    // The checklist: prefilled pages to review, each saved back to it.
    const list = await w.get('/criar/4');
    assert.match(list.text, /Serviços e preços[\s\S]*Por rever/);
    const pasted = await w.post('/criar/servicos', { action: 'paste', list: 'Serviço A 25€ 60min\nServiço B 12,50 €' });
    assert.equal(pasted.status, 200);
    assert.match(pasted.text, /Lemos 2 serviços da sua lista/);
    const read = formValues(pasted.text, '/criar/servicos');
    assert.deepEqual([read.name_0, read.price_0, read.duration_0, read.name_1, read.price_1], ['Serviço A', '25', '60', 'Serviço B', '12,5']);
    assert.match((await w.post('/criar/servicos', { action: 'paste', list: 'Olá a todos' })).text, /Não encontrámos preços/);
    const services = formValues((await w.get('/criar/servicos')).text, '/criar/servicos');
    assert.notEqual(services.name_0, 'Serviço A', 'reading a list saves nothing');
    assert.ok(services.name_0 && services.duration_0, 'services prefilled from the trade');
    assert.equal((await w.post('/criar/servicos', services)).headers.location, '/criar/4?ok=servicos');
    const team = formValues((await w.get('/criar/equipa')).text, '/criar/equipa');
    assert.equal(team.person_0, 'Ana Dona', 'the owner is the first person');
    assert.equal((await w.multi('/criar/equipa', { ...team, person_1: 'Bruno' })).headers.location, '/criar/4?ok=equipa');
    const pics = formValues((await w.get('/criar/fotos')).text, '/criar/fotos');
    assert.equal((await w.multi('/criar/fotos', pics, [{ field: 'cover', data: makePng(40, 30) }])).headers.location, '/criar/4?ok=fotos');
    const mobile = trade === 'unhas', home = trade === 'massagem';
    const place: Record<string, string> = mobile ? { place: 'mobile', city: 'Coimbra' }
      : { place: home ? 'home' : 'studio', address: 'Rua Direita 1', postal_code: '3000-001', city: 'Coimbra' };
    assert.equal((await w.post('/criar/local', { ...place, postal_code: '30' })).status, 422, 'a postcode is checked');
    assert.equal((await w.post('/criar/local', place)).headers.location, '/criar/4?ok=local');
    assert.doesNotMatch((await w.get('/criar/4')).text, /Por rever/, 'everything reviewed');
    const preview = await w.get('/criar/previa');
    assert.match(preview.text, new RegExp(`dir-${want.theme}`));
    assert.match(preview.text, /<meta name="robots" content="noindex">/);

    const slug = `teste-${trade}`;
    const missingTerms = await w.post('/criar/publicar', { slug });
    assert.equal(missingTerms.status, 422);
    assert.match(missingTerms.text, /Aceite os termos/);
    const done = await w.post('/criar/publicar', { slug, terms: 'on', dpa: 'on' });
    assert.equal(done.status, 200);
    assert.match(done.text, /O seu site está online/);
    const loginUrl = /<a class="mc-btn mc-btn-lg" href="([^"]+\/admin\/entrar\/[^"]+)">/.exec(done.text)![1];
    assert.equal((await w.get('/criar')).headers.location, '/criar/1', 'the draft is gone after publishing');

    const [t] = await sql<{ id: string; business_type: string; status: string; created_via: string; email_verified_at: Date | null; terms_version: string; dpa_version: string; terms_accepted_at: Date; payment_mode: string; content: { address?: string; mobile?: boolean; address_private?: boolean; city?: string; email?: string }; site: { schema: number; design: { direction: string }; pages: { sections: { type: string; data: Record<string, unknown> }[] }[] } }[]>`
      select id, business_type, status, created_via, email_verified_at, terms_version, dpa_version, terms_accepted_at, payment_mode, content, site from tenants where slug = ${slug}`;
    assert.deepEqual([t.business_type, t.status, t.created_via, t.email_verified_at, t.payment_mode], [want.type, 'trial', 'self', null, 'none']);
    assert.ok(t.terms_version.startsWith('termos-') && t.dpa_version.startsWith('dpa-') && t.terms_accepted_at, 'the accepted documents are recorded');
    assert.equal(t.content.email, `${trade}@signup.example`, 'the email from the first step');
    assert.deepEqual([t.content.address ?? null, t.content.mobile ?? false, t.content.address_private ?? false, t.content.city],
      mobile ? [null, true, false, 'Coimbra'] : ['Rua Direita 1', false, home, 'Coimbra'], 'the address kept for bookings even when it stays off the site');
    assert.equal(t.site.schema, 2);
    assert.equal(t.site.design.direction, want.theme);
    assert.deepEqual(t.site.pages[0].sections.map((x) => x.type), ['hero', 'services', 'team', 'about', 'hours_location', 'cta']);
    const hero = t.site.pages[0].sections[0].data;
    assert.match(String(hero.headline_pt), /Coimbra/, 'starter text with their town');
    assert.ok(hero.photo, 'the cover uploaded during sign-up');
    const [{ n: svc }] = await sql<{ n: number }[]>`select count(*)::int as n from services where tenant_id = ${t.id} and active`;
    assert.equal(svc, want.services);
    const days = (await sql<{ weekday: number }[]>`select distinct weekday from working_hours where tenant_id = ${t.id} order by weekday`).map((r) => r.weekday);
    assert.deepEqual(days, want.open, 'the trade’s opening days');
    assert.equal((await sql`select 1 from staff where tenant_id = ${t.id}`).length, 2);
    const [m] = await sql<{ tenant_id: string; draft_id: string | null }[]>`select tenant_id, draft_id from media where file = ${hero.photo as string}`;
    assert.deepEqual(m, { tenant_id: t.id, draft_id: null }, 'the sign-up photo now belongs to the business');
    const site = await call('GET', '/', { host: `${slug}.localhost` });
    assert.equal(site.status, 200);
    assert.match(site.text, /<meta name="robots" content="noindex">/, 'not indexed until the email is confirmed');
    if (mobile) assert.match(site.text, /Atendemos ao domicílio em Coimbra\./, 'no address: the site says it visits customers');
    else if (home) {
      assert.doesNotMatch(site.text, /Rua Direita|3000-001|streetAddress/, 'a home address is never on the public site');
      assert.match(site.text, /A morada segue com a confirmação da marcação/);
    } else assert.match(site.text, /Rua Direita 1/);

    // The one-time sign-in link works once.
    const path = new URL(loginUrl).pathname;
    const signIn = await call('GET', path, { host: `${slug}.localhost` });
    assert.equal(signIn.status, 303);
    assert.equal(signIn.headers.location, '/admin?ok=welcome');
    const owner = String(signIn.headers['set-cookie']).split(';')[0];
    const agenda = (await call('GET', '/admin', { host: `${slug}.localhost`, cookie: owner })).text;
    assert.match(agenda, /Primeiros passos/);
    assert.match(agenda, /Confirmar o seu email/);
    assert.equal((await call('GET', path, { host: `${slug}.localhost` })).status, 404, 'used up');
    // The welcome email also signs in (7 days, once): a 'magic' link was made for the owner.
    const [magic] = await sql<{ n: number }[]>`select count(*)::int as n from login_tokens where tenant_id = ${t.id} and purpose = 'magic' and expires_at > now() + interval '6 days'`;
    assert.equal(magic.n, 1);
  }
});

test('sign-up: publishing with the trade’s default services untouched works for every trade (two presets can share a name)', async () => {
  await sql`delete from rate_limits`;
  for (const trade of ['massagem', 'unhas', 'barbearia', 'cabeleireiro']) {
    const w = wizard();
    await w.post('/criar/1', { email: `defaults-${trade}@signup.example` });
    await w.post('/criar/2', businessForm(trade, `Defaults ${trade}`));
    const props = await w.get('/criar/3');
    const [, theme, palette] = /<iframe src="\/criar\/previa\?tema=([a-z]+)&amp;cores=([a-z]+)/.exec(props.text)!;
    await w.post('/criar/3', { theme, palette });
    const done = await w.post('/criar/publicar', { slug: `defaults-${trade}`, terms: 'on', dpa: 'on' });
    assert.equal(done.status, 200, `${trade}: published with the defaults`);
    const names = (await sql<{ name_pt: string }[]>`select s.name_pt from services s join tenants t on t.id = s.tenant_id where t.slug = ${`defaults-${trade}`}`).map((r) => r.name_pt);
    assert.equal(new Set(names).size, names.length, 'every service has its own name');
  }
});

test('sign-up: the emailed link carries the draft into another browser (started inside Instagram, finished in Safari)', async () => {
  await sql`delete from rate_limits`;
  const inApp = wizard();
  await inApp.post('/criar/1', { email: 'instagram@signup.example' });
  assert.equal((await inApp.post('/criar/2', businessForm('unhas', 'Unhas da Joana'))).headers.location, '/criar/3');
  const token = inApp.cookie.split('=')[1];

  const safari = wizard();
  assert.equal((await safari.get('/criar')).headers.location, '/criar/1', 'another browser has nothing yet');
  const resumed = await safari.get(`/criar/continuar/${token}`);
  assert.equal(resumed.status, 303);
  assert.equal(resumed.headers.location, '/criar/3', 'straight back to where it was');
  assert.ok(safari.cookie, 'the draft now lives in this browser too');
  assert.match((await safari.get('/criar/3')).text, /Três propostas para Unhas da Joana, com os seus serviços/);
  assert.match(String(resumed.headers['set-cookie']), /HttpOnly/i);
  const unknown = await call('GET', `/criar/continuar/${'x'.repeat(43)}`, { host: APP });
  assert.equal(unknown.status, 404);
  assert.match(unknown.text, /Este link já não funciona/);

  // At most three resume emails a day to one address, however many drafts are started.
  const [{ hits }] = await sql<{ hits: number }[]>`select hits from rate_limits where key = 'resume:instagram@signup.example'`;
  assert.equal(hits, 1, 'one email so far, counted against the address');
});

test('sign-up: addresses, limits, email confirmation, sign-in links, assisted sign-ups, abandoned drafts and unconfirmed businesses', async () => {
  await sql`delete from rate_limits`;
  const { createDraft, publishDraft, createToken, jobSignupHousekeeping } = await import('../src/domain/signup.ts');
  const check = async (slug: string) => (JSON.parse((await call('GET', `/criar/endereco?slug=${encodeURIComponent(slug)}`, { host: APP })).text) as { reason: string }).reason;
  assert.equal(await check('casa-nova'), 'ok');
  assert.equal(await check('admin'), 'reserved');
  assert.equal(await check('www'), 'reserved');
  assert.equal(await check('mare'), 'taken');
  assert.equal(await check('teste-barbearia'), 'taken');
  assert.equal(await check('Má-Ideia'), 'invalid');

  // Email confirmation: once; it lets the site be indexed.
  const [t] = await sql<{ id: string; owner: string }[]>`select t.id, u.id as owner from tenants t join users u on u.tenant_id = t.id where t.slug = 'teste-unhas'`;
  const token = await createToken(t.id, t.owner, 'verify', 3600);
  assert.match((await call('GET', `/verificar/${token}`, { host: APP })).text, /Email confirmado/);
  assert.equal((await call('GET', `/verificar/${token}`, { host: APP })).status, 404);
  invalidateTenantCache();
  assert.doesNotMatch((await call('GET', '/', { host: 'teste-unhas.localhost' })).text, /name="robots"/);
  // An expired sign-in link doesn't work; a sign-in link from an email asks first, then signs in once.
  const expired = await createToken(t.id, t.owner, 'login', -1);
  assert.equal((await call('GET', `/admin/entrar/${expired}`, { host: 'teste-unhas.localhost' })).status, 404);
  const magic = await createToken(t.id, t.owner, 'magic', 600);
  const asked = await call('GET', `/admin/entrar/${magic}`, { host: 'teste-unhas.localhost' });
  assert.match(asked.text, /Entrar no painel/, 'an email scanner opening the link doesn’t use it');
  assert.equal((await call('POST', `/admin/entrar/${magic}`, { host: 'teste-unhas.localhost', form: {} })).status, 303);
  assert.equal((await call('POST', `/admin/entrar/${magic}`, { host: 'teste-unhas.localhost', form: {} })).status, 404);
  assert.equal((await call('GET', `/admin/entrar/${magic}`, { host: 'teste-massagem.localhost' })).status, 404, 'a link only works on its own business');
  // /entrar never says whether an address has a business.
  const magicCount = async () => (await sql<{ n: number }[]>`select count(*)::int as n from login_tokens where tenant_id = ${t.id} and purpose = 'magic' and used_at is null`)[0].n;
  const before = await magicCount();
  const known = await call('POST', '/entrar', { host: APP, form: { email: 'unhas@signup.example' } });
  const unknown = await call('POST', '/entrar', { host: APP, form: { email: 'ninguem@signup.example' } });
  assert.equal(known.text.replace(/nonce="[^"]+"/, ''), unknown.text.replace(/nonce="[^"]+"/, ''));
  assert.equal(await magicCount(), before + 1, 'a link was made for the real owner');

  // At most three businesses per email per day.
  const limited = async (slug: string) => {
    const { draft } = await createDraft('10.0.0.9');
    draft.data = {
      business: { name: slug, trade: 'barbearia', address: 'R', postal_code: '1', city: 'Porto', phone: '+351912000001', whatsapp: '', instagram: '', owner_name: 'Ana', owner_email: 'limite@signup.example', owner_phone: '+351912000002' },
      services: [{ name_pt: 'Corte', name_en: '', category: 'Cortes', category_en: 'Cuts', duration_min: 30, price_eur: 15, buffer_min: 5 }],
      team: { people: [{ name: 'Ana', photo: '', services: 'all' }], hours: { 2: [540, 1140] }, lunch: false },
      look: { theme: 'dark', palette: 'carvao', logo: '', cover: '', photos: [] }, slug,
    };
    return { draft, publish: () => publishDraft(draft) };
  };
  for (const n of [1, 2, 3]) await (await limited(`limite-${n}`)).publish();
  await assert.rejects((await limited('limite-4')).publish(), /limit/);

  // Assisted: no sign-in link; the owner is emailed a link to choose a password.
  const assisted = await limited('assistido');
  await sql`update signup_drafts set assisted_by = 'fundador' where id = ${assisted.draft.id}`;
  assisted.draft.assisted_by = 'fundador';
  const r = await assisted.publish();
  assert.equal(r.loginUrl, null);
  const [a] = await sql<{ id: string; created_via: string; owner: string; password_set: boolean }[]>`
    select t.id, t.created_via, u.id as owner, u.password_set from tenants t join users u on u.tenant_id = t.id where t.slug = 'assistido'`;
  assert.deepEqual([a.created_via, a.password_set], ['assisted', false]);
  assert.equal((await sql`select 1 from login_tokens where tenant_id = ${a.id} and purpose = 'set_password'`).length, 1);
  const choose = await createToken(a.id, a.owner, 'set_password', 600);
  assert.match((await call('GET', `/admin/palavra-passe/${choose}`, { host: 'assistido.localhost' })).text, /Escolher palavra-passe/);
  assert.equal((await call('POST', `/admin/palavra-passe/${choose}`, { host: 'assistido.localhost', form: { next: 'curta' } })).status, 422);
  const set = await call('POST', `/admin/palavra-passe/${choose}`, { host: 'assistido.localhost', form: { next: 'uma-palavra-passe-longa' } });
  assert.equal(set.status, 303);
  assert.equal((await login('assistido.localhost', 'limite@signup.example', 'uma-palavra-passe-longa')).length > 0, true);

  // Abandoned drafts go after 7 days, with their photos; unconfirmed businesses are reminded on day 10 and suspended on day 14.
  const old = await limited('abandonado');
  const { addMedia } = await import('../src/domain/media.ts');
  const photo = await addMedia(old.draft.tenant_id, makePng(20, 20), { draftId: old.draft.id });
  await sql`update signup_drafts set expires_at = now() - interval '1 hour' where id = ${old.draft.id}`;
  await sql`update tenants set created_at = now() - interval '11 days' where slug = 'limite-1'`;
  await sql`update tenants set created_at = now() - interval '15 days' where slug = 'limite-2'`;
  const swept = await jobSignupHousekeeping();
  assert.ok(swept.drafts >= 1 && swept.warned >= 1 && swept.suspended >= 1, JSON.stringify(swept));
  assert.equal((await sql`select 1 from media where file = ${photo.file}`).length, 0, 'the abandoned photo is deleted');
  assert.equal((await call('GET', `/media/t/${old.draft.tenant_id}/${photo.file}`)).status, 404, 'its file too');
  const states = await sql<{ slug: string; status: string; verify_warned_at: Date | null }[]>`select slug, status, verify_warned_at from tenants where slug in ('limite-1', 'limite-2') order by slug`;
  assert.deepEqual(states.map((x) => [x.slug, x.status, !!x.verify_warned_at]), [['limite-1', 'trial', true], ['limite-2', 'suspended', true]]);
  invalidateTenantCache();
  assert.equal((await call('GET', '/', { host: 'limite-2.localhost' })).status, 404, 'a suspended site is offline');
  // Confirming the email brings it back.
  const [l2] = await sql<{ id: string; owner: string }[]>`select t.id, u.id as owner from tenants t join users u on u.tenant_id = t.id where t.slug = 'limite-2'`;
  await call('GET', `/verificar/${await createToken(l2.id, l2.owner, 'verify', 600)}`, { host: APP });
  invalidateTenantCache();
  assert.equal((await call('GET', '/', { host: 'limite-2.localhost' })).status, 200);
});

test('platform home page: demos, prices, contact form saved for /ops', async () => {
  await sql`delete from rate_limits`;
  const { PLANS } = await import('../src/domain/plans.ts');
  const r = await call('GET', '/', { host: APP });
  assert.equal(r.status, 200);
  assert.match(String(r.headers['content-security-policy']), /script-src 'self'/);
  assert.match(r.text, /href="\/criar"/);
  for (const demo of ['Navalha', 'Esmalte', 'Maré']) assert.match(r.text, new RegExp(`<strong>${demo}</strong>`));
  assert.match(r.text, /barbearia no Porto/, 'Porto takes an article');
  for (const p of PLANS) assert.match(r.text, new RegExp(`${p.price_cents / 100}\\s€`));
  assert.doesNotMatch(r.text, /name="robots"/, 'the home page is indexed');
  assert.match((await call('GET', '/?lang=en', { host: 'www.localhost' })).text, /Create my site/);

  const bad = await call('POST', '/contacto', { host: APP, form: { name: '', contact: '12', message: 'Olá' } });
  assert.equal(bad.status, 422);
  assert.match(bad.text, /Diga-nos o seu nome/);
  assert.match(bad.text, /Olá<\/textarea>/, 'what was typed is kept');
  assert.equal((await call('POST', '/contacto', { host: APP, form: { name: 'Bot', contact: 'bot@x.pt', website: 'spam' } })).headers.location, '/?enviado=1#contacto');
  const ok = await call('POST', '/contacto', { host: APP, form: { name: 'Rui Tavares', business: 'Barbearia Central', contact: '912 111 222', message: 'Liguem depois das 19h.' } });
  assert.equal(ok.headers.location, '/?enviado=1#contacto');
  const rows = await sql<{ name: string; contact: string }[]>`select name, contact from contact_requests`;
  assert.deepEqual(rows.map((x) => x.name), ['Rui Tavares'], 'the honeypot saved nothing');
  assert.match((await call('GET', '/?enviado=1', { host: APP })).text, /Pedido enviado/);
  assert.equal((await call('POST', '/contacto', { host: APP, form: { name: 'X', contact: 'x@x.pt' }, headers: { origin: 'https://evil.example' } })).status, 403);
});

test('ops: founder setup and sign-in with a code, the business list, suspend/reactivate, trial, log in as owner, assisted sign-up', async () => {
  await sql`delete from rate_limits`;
  const { startFounderSetup } = await import('../src/domain/ops.ts');
  const { totpCode, totpStep } = await import('../src/lib/totp.ts');
  const { createToken, jobSignupHousekeeping } = await import('../src/domain/signup.ts');
  const { config } = await import('../src/config.ts');
  assert.equal((await call('GET', '/ops', { host: APP })).headers.location, '/ops/entrar');
  assert.equal((await call('GET', '/ops/entrar', { host: 'www.localhost' })).status, 404, '/ops only lives on app.');
  await assert.rejects(startFounderSetup('someone@else.example'), /FOUNDER_EMAILS/);

  // Setup link: shows the key; needs a 12+ character password and a code from it; works once.
  const setup = await startFounderSetup('OPS@localhost');
  const page = await call('GET', `/ops/configurar/${setup}`, { host: APP });
  assert.match(page.text, /otpauth:\/\/totp\//);
  assert.match(page.text, /name="robots" content="noindex/);
  const secret = /class="ops-key">([A-Z2-7 ]+)</.exec(page.text)![1].replace(/ /g, '');
  const password = 'fundador-palavra-passe-longa';
  assert.equal((await call('POST', `/ops/configurar/${setup}`, { host: APP, form: { password: 'curta', code: totpCode(secret, totpStep()) } })).status, 422);
  assert.equal((await call('POST', `/ops/configurar/${setup}`, { host: APP, form: { password, code: '000000' === totpCode(secret, totpStep()) ? '111111' : '000000' } })).status, 422);
  assert.equal((await call('POST', `/ops/configurar/${setup}`, { host: APP, form: { password, code: totpCode(secret, totpStep()) } })).headers.location, '/ops/entrar?ok=configured');
  assert.equal((await call('GET', `/ops/configurar/${setup}`, { host: APP })).status, 404);

  // Sign-in: email, password and a fresh code, all three; a code works once.
  const code = totpCode(secret, totpStep() + 1);
  assert.equal((await call('POST', '/ops/entrar', { host: APP, form: { email: 'ops@localhost', password: 'errada-errada-errada', code } })).status, 401);
  const signedIn = await call('POST', '/ops/entrar', { host: APP, form: { email: 'ops@localhost', password, code } });
  assert.equal(signedIn.status, 303);
  assert.match(String(signedIn.headers['set-cookie']), /SameSite=Strict/);
  assert.equal((await call('POST', '/ops/entrar', { host: APP, form: { email: 'ops@localhost', password, code } })).status, 401, 'the same code again is refused');
  const cookie = String(signedIn.headers['set-cookie']).split(';')[0];
  const home = await call('GET', '/ops', { host: APP, cookie });
  assert.equal(home.status, 200);
  for (const name of ['Maré', 'Navalha', 'assistido']) assert.match(home.text, new RegExp(name));
  const filtered = await call('GET', '/ops?q=assist', { host: APP, cookie });
  assert.match(filtered.text, /assistido/);
  assert.doesNotMatch(filtered.text, /Maré/);
  const token = /name="_csrf" value="([^"]+)"/.exec(home.text)![1];
  const ops = (path: string, form: Record<string, string> = {}) => call('POST', path, { host: APP, cookie, form: { _csrf: token, ...form } });

  const [b] = await sql<{ id: string; owner: string; trial_ends_at: Date }[]>`
    select t.id, u.id as owner, t.trial_ends_at from tenants t join users u on u.tenant_id = t.id and u.role = 'owner' where t.slug = 'limite-3'`;
  assert.equal((await call('POST', `/ops/negocios/${b.id}/suspender`, { host: APP, cookie, form: { confirm: 'on' } })).status, 403, 'needs the form token');
  assert.equal((await call('POST', `/ops/negocios/${b.id}/suspender`, { host: APP, form: { _csrf: token, confirm: 'on' } })).headers.location, '/ops/entrar', 'and a session');
  assert.match((await call('GET', `/ops/negocios/${b.id}`, { host: APP, cookie })).text, /Entrar como responsável/);

  // Trial: days are added to the end date.
  assert.equal((await ops(`/ops/negocios/${b.id}/prolongar`, { days: '10' })).headers.location, `/ops/negocios/${b.id}?ok=extended`);
  const [{ trial_ends_at }] = await sql<{ trial_ends_at: Date }[]>`select trial_ends_at from tenants where id = ${b.id}`;
  assert.equal(Math.round((trial_ends_at.getTime() - b.trial_ends_at.getTime()) / 86400_000), 10);
  assert.equal((await ops(`/ops/negocios/${b.id}/prolongar`, { days: '400' })).status, 422);

  // Suspend: needs the confirmation box; offline; confirming the email doesn't lift it; reactivating does.
  await ops(`/ops/negocios/${b.id}/suspender`);
  assert.equal((await tenantById(b.id))!.status, 'trial', 'nothing happens without the confirmation box');
  await ops(`/ops/negocios/${b.id}/suspender`, { confirm: 'on' });
  invalidateTenantCache();
  assert.equal((await call('GET', '/', { host: 'limite-3.localhost' })).status, 404);
  await call('GET', `/verificar/${await createToken(b.id, b.owner, 'verify', 600)}`, { host: APP });
  invalidateTenantCache();
  assert.equal((await call('GET', '/', { host: 'limite-3.localhost' })).status, 404, 'a founder’s suspension stays');
  await ops(`/ops/negocios/${b.id}/reativar`);
  invalidateTenantCache();
  assert.equal((await tenantById(b.id))!.status, 'trial');
  assert.equal((await call('GET', '/', { host: 'limite-3.localhost' })).status, 200);

  // An unconfirmed business reactivated by a founder gets two weeks before the daily job suspends it again.
  const [l1] = await sql<{ id: string }[]>`update tenants set created_at = now() - interval '20 days' where slug = 'limite-1' returning id`;
  await jobSignupHousekeeping();
  assert.equal((await tenantById(l1.id))!.status, 'suspended');
  await ops(`/ops/negocios/${l1.id}/reativar`);
  await jobSignupHousekeeping();
  assert.equal((await tenantById(l1.id))!.status, 'trial');

  // Log in as owner: a link that works once, an hour's session with a banner, logged; the password stays the owner's.
  const opened = await ops(`/ops/negocios/${b.id}/entrar-como`);
  const link = /href="https?:\/\/limite-3\.localhost[^"]*?(\/admin\/entrar\/[^"]+)"/.exec(opened.text);
  assert.ok(link, 'the page links to the business’s own sign-in');
  const asOwner = await call('GET', link[1], { host: 'limite-3.localhost' });
  assert.equal(asOwner.headers.location, '/admin');
  assert.equal((await call('GET', link[1], { host: 'limite-3.localhost' })).status, 404, 'the link works once');
  const ownerCookie = String(asOwner.headers['set-cookie']).split(';')[0];
  assert.match(String(asOwner.headers['set-cookie']), /Max-Age=3600/);
  const dash = await call('GET', '/admin', { host: 'limite-3.localhost', cookie: ownerCookie });
  assert.match(dash.text, /Está no painel como Ana, pela equipa Marca-me \(ops@localhost\)/);
  const [logged] = await sql<{ details: { founder: string } }[]>`select details from audit_log where tenant_id = ${b.id} and action = 'ops.impersonate'`;
  assert.equal(logged.details.founder, 'ops@localhost');
  const account = await call('GET', '/admin/account', { host: 'limite-3.localhost', cookie: ownerCookie });
  assert.doesNotMatch(account.text, /name="next"/, 'no password form');
  const ownerCsrf = /name="_csrf" value="([^"]+)"/.exec(account.text)![1];
  assert.equal((await call('POST', '/admin/account/password', { host: 'limite-3.localhost', cookie: ownerCookie, form: { _csrf: ownerCsrf, next: 'outra-palavra-passe' } })).status, 403);
  const detail = await call('GET', `/ops/negocios/${b.id}`, { host: APP, cookie });
  for (const what of ['Prolongou a experiência', 'Suspendeu', 'Reativou', 'Entrou como responsável']) assert.match(detail.text, new RegExp(what));
  const [assistido] = await sql<{ id: string }[]>`select id from tenants where slug = 'assistido'`;
  assert.match((await call('GET', `/ops/negocios/${assistido.id}`, { host: APP, cookie })).text, /Criou com o responsável/);
  assert.equal((await call('GET', `/ops/negocios/00000000-0000-4000-8000-000000000000`, { host: APP, cookie })).status, 404);

  // Removing a founder from FOUNDER_EMAILS ends their /ops session and the owner sessions they started.
  const emails = config.founderEmails as string[];
  emails.splice(0, emails.length);
  try {
    assert.equal((await call('GET', '/ops', { host: APP, cookie })).headers.location, '/ops/entrar');
    assert.match(String((await call('GET', '/admin', { host: 'limite-3.localhost', cookie: ownerCookie })).headers.location), /^\/admin\/login/);
  } finally {
    emails.push('ops@localhost');
  }

  // Contact requests from the home page, open ones first; marking one handled records who.
  const contacts = await call('GET', '/ops/contactos', { host: APP, cookie });
  assert.match(contacts.text, /Rui Tavares/);
  assert.match(contacts.text, /1 por tratar/);
  const [req] = await sql<{ id: string }[]>`select id from contact_requests where name = 'Rui Tavares'`;
  await ops(`/ops/contactos/${req.id}/tratado`);
  const [handled] = await sql<{ handled_by: string }[]>`select handled_by from contact_requests where id = ${req.id}`;
  assert.equal(handled.handled_by, 'ops@localhost');

  // Assisted sign-up: the wizard starts with a draft marked as the founder's.
  const started = await ops('/ops/criar');
  assert.equal(started.headers.location, '/criar/1');
  const signupCookie = String(started.headers['set-cookie']).split(';')[0];
  assert.match((await call('GET', '/criar/1', { host: APP, cookie: signupCookie })).text, /Criação assistida por ops@localhost/);

  assert.equal((await ops('/ops/sair')).headers.location, '/ops/entrar');
  assert.equal((await call('GET', '/ops', { host: APP, cookie })).headers.location, '/ops/entrar');
});

test('own domains: pending until checked, then primary; other hosts redirect, the dashboard stays', async () => {
  const { DomainError, addDomain, checkDomains, listDomains, removeDomain, setPrimary } = await import('../src/domain/domains.ts');
  const { config } = await import('../src/config.ts');
  const navalhaFile = DEMO_FILE.replace('mare.json', 'navalha.json');
  const navalha = await seedDemoFile(navalhaFile);
  // The real probe, reached with the domain as Host (the HTTPS part is what production adds).
  const viaServer = async (domain: string) => {
    const r = await call('GET', '/.well-known/reservo-domain', { host: domain });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    return JSON.parse(r.text) as { slug: string };
  };
  const own = async (id: string) => (await listDomains(id)).filter((d) => d.domain.endsWith('navalha.test'));

  assert.deepEqual(await addDomain(navalha.id, 'Navalha.Test'), ['navalha.test', 'www.navalha.test']);
  await assert.rejects(addDomain(tenantId, 'www.navalha.test'), DomainError, 'one domain, one business');
  await assert.rejects(addDomain(navalha.id, 'mare.localhost'), DomainError, 'platform addresses are not own domains');

  // Pending: served (that is how the check reaches it), but nothing points or redirects to it.
  assert.equal((await call('GET', '/', { host: 'navalha.test' })).status, 200);
  assert.equal((await call('GET', '/', { host: 'navalha.localhost' })).status, 200);
  await assert.rejects(setPrimary('navalha.test'), DomainError, 'a pending domain cannot be primary');
  assert.equal((await call('GET', '/.well-known/reservo-domain', { host: 'unknown.test' })).status, 404);

  // Answering for another business fails the check and changes nothing.
  assert.ok((await checkDomains(navalha.id, async () => ({ slug: 'mare' }))).every((c) => !c.ok));
  assert.ok((await own(navalha.id)).every((d) => d.status === 'pending'));

  const checks = await checkDomains(navalha.id, viaServer);
  assert.deepEqual(checks.map((c) => [c.domain, c.ok]), [['navalha.test', true], ['www.navalha.test', true]]);
  await setPrimary('navalha.test');
  assert.equal((await tenantById(navalha.id))!.primary_domain, 'navalha.test', 'links now use the own domain');

  const moved = await call('GET', '/marcar?x=1', { host: 'navalha.localhost' });
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.location, 'https://navalha.test/marcar?x=1');
  assert.equal((await call('GET', '/', { host: 'www.navalha.test' })).headers.location, 'https://navalha.test/');
  assert.equal((await call('GET', '/', { host: 'navalha.test' })).status, 200);
  assert.equal((await call('GET', '/admin/login', { host: 'navalha.localhost' })).status, 200, 'the dashboard stays on the platform address');
  assert.notEqual((await call('GET', '/?preview=1', { host: 'navalha.localhost' })).status, 301, 'previews stay too');
  assert.notEqual((await call('POST', '/admin/login', { host: 'navalha.localhost', form: { email: 'x@x.pt', password: 'x' } })).status, 301, 'only GETs move');
  assert.equal((await call('GET', '/')).status, 200, 'other businesses are unaffected');

  // A client-sent X-Forwarded-Host can't pick the business, even behind a proxy.
  const proxy = config as { trustProxyHops: number };
  const hops = proxy.trustProxyHops;
  proxy.trustProxyHops = 1;
  try {
    const r = await call('GET', '/', { headers: { 'x-forwarded-host': 'navalha.test' } });
    assert.equal(r.status, 200);
    assert.match(r.text, /Maré/);
  } finally {
    proxy.trustProxyHops = hops;
  }

  // Re-seeding a demo keeps its own domains and their status.
  const again = await seedDemoFile(navalhaFile);
  assert.deepEqual((await own(again.id)).map((d) => [d.domain, d.status, d.is_primary]), [['navalha.test', 'active', true], ['www.navalha.test', 'active', false]]);

  // Removing the primary hands it back to the platform address.
  await assert.rejects(removeDomain('navalha.localhost'), DomainError);
  await removeDomain('navalha.test');
  await removeDomain('www.navalha.test');
  assert.equal((await tenantById(again.id))!.primary_domain, 'navalha.localhost');
  assert.equal((await call('GET', '/', { host: 'navalha.localhost' })).status, 200);
});

test('platform domain move: old hosts redirect to the same name, no loop before the rename, then addresses move', async () => {
  const { movePlatformAddresses, DomainError } = await import('../src/domain/domains.ts');
  const { invalidateTenantCache, tenantBaseUrl } = await import('../src/domain/tenants.ts');
  const { config } = await import('../src/config.ts');
  const cfg = config as { oldPlatformDomains: string[] };
  const saved = cfg.oldPlatformDomains;
  const navalha = await seedDemoFile(DEMO_FILE.replace('mare.json', 'navalha.json'));
  // The state right after the switch: the stored platform address is still on the old domain.
  await sql`update tenant_domains set domain = 'navalha.old.test' where domain = 'navalha.localhost'`;
  invalidateTenantCache();
  cfg.oldPlatformDomains = ['old.test'];
  try {
    const page = await call('GET', '/marcar?x=1', { host: 'navalha.old.test' });
    assert.equal(page.status, 301);
    assert.equal(page.headers.location, 'http://navalha.localhost/marcar?x=1');
    assert.equal((await call('GET', '/', { host: 'old.test' })).headers.location, 'http://localhost/');
    const hook = await call('POST', '/hooks/stripe', { host: 'app.old.test', form: { a: '1' } });
    assert.equal(hook.status, 308, 'webhooks and forms keep their method');
    assert.equal(hook.headers.location, 'http://app.localhost/hooks/stripe');

    // Before the rename the old row is still primary: no redirect back to it, links use the new address.
    const t = (await tenantById(navalha.id))!;
    assert.equal(t.primary_domain, 'navalha.old.test');
    assert.equal((await call('GET', '/', { host: 'navalha.localhost' })).status, 200);
    assert.match(tenantBaseUrl(t), /^http:\/\/navalha\.localhost:\d+$/);
    await assert.rejects(movePlatformAddresses('localhost'), DomainError);

    assert.ok((await movePlatformAddresses('old.test')) >= 1);
    assert.equal((await tenantById(navalha.id))!.primary_domain, 'navalha.localhost');
    assert.equal(await movePlatformAddresses('old.test'), 0, 'running it again changes nothing');

    // Re-seeded in between (both rows exist): the old one goes, primary moves over.
    await sql`update tenant_domains set is_primary = false where tenant_id = ${navalha.id}`;
    await sql`insert into tenant_domains (domain, tenant_id, is_primary) values ('navalha.old.test', ${navalha.id}, true)`;
    assert.equal(await movePlatformAddresses('old.test'), 1);
    const rows = await sql<{ domain: string; is_primary: boolean }[]>`select domain, is_primary from tenant_domains where tenant_id = ${navalha.id} order by domain`;
    assert.deepEqual(rows.map((r) => [r.domain, r.is_primary]), [['navalha.localhost', true]]);
  } finally {
    cfg.oldPlatformDomains = saved;
    invalidateTenantCache();
  }
});

test('email through Brevo: platform emails come from EMAIL_FROM and reply to the contact address; no key, no send', async () => {
  const { config } = await import('../src/config.ts');
  const { emailAccount } = await import('../src/domain/notify.ts');
  const notify = config.notify as { emailProvider: string; brevoApiKey: string; emailFrom: string };
  const cfg = config as { contactEmail: string };
  const saved = { ...notify, contactEmail: cfg.contactEmail };
  const sent: { key: string; body: Record<string, any> }[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.host !== 'api.brevo.com') return realFetch(input, init);
    sent.push({ key: (init?.headers as Record<string, string>)['api-key'], body: JSON.parse(String(init?.body)) });
    return new Response('{"messageId":"m1"}', { status: 201, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    Object.assign(notify, { emailProvider: 'brevo', brevoApiKey: 'xkeysib-fake', emailFrom: 'reservas@example.pt' });
    cfg.contactEmail = 'ola@example.pt';
    await emailAccount({ id: tenantId }, 'dono@example.com', 'magic_link', 'Entrar', 'Link: https://x/admin/entrar/abc');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].key, 'xkeysib-fake');
    assert.deepEqual(sent[0].body.sender, { name: 'Marca-me', email: 'reservas@example.pt' });
    assert.deepEqual(sent[0].body.replyTo, { email: 'ola@example.pt', name: 'Marca-me' });
    assert.deepEqual(sent[0].body.to, [{ email: 'dono@example.com' }]);

    const before = sent.length;
    notify.brevoApiKey = '';
    await emailAccount({ id: tenantId }, 'dono@example.com', 'magic_link', 'Entrar', 'x');
    assert.equal(sent.length, before, 'nothing is sent without a key');
    const [last] = await sql<{ status: string; error: string }[]>`select status, error from notifications where tenant_id = ${tenantId} and template = 'magic_link' order by created_at desc limit 1`;
    assert.equal(last.status, 'failed');
    assert.match(last.error, /BREVO_API_KEY/);

    // A malformed key is refused before fetch, so its value never reaches the error or the logs.
    notify.brevoApiKey = 'xkeysib-secret-part\n  oops';
    await emailAccount({ id: tenantId }, 'dono@example.com', 'magic_link_bad_key', 'Entrar', 'x');
    assert.equal(sent.length, before, 'nothing is sent with a malformed key');
    const [bad] = await sql<{ status: string; error: string }[]>`select status, error from notifications where tenant_id = ${tenantId} and template = 'magic_link_bad_key'`;
    assert.equal(bad.status, 'failed');
    assert.match(bad.error, /malformed/);
    assert.doesNotMatch(bad.error, /secret-part/);
  } finally {
    Object.assign(notify, { emailProvider: saved.emailProvider, brevoApiKey: saved.brevoApiKey, emailFrom: saved.emailFrom });
    cfg.contactEmail = saved.contactEmail;
    globalThis.fetch = realFetch;
  }
});

test('a booking note needs consent for health details, recorded with the booking', async () => {
  const { serviceId } = await ids();
  const date = addDays(nextThursday(), 21);
  const slots = await (await realFetch(`${base}/api/slots?service=${serviceId}&date=${date}`)).json() as { slots: { start: string }[] };
  const details = { service: serviceId, start: slots.slots[0].start, name: 'Joana Reis', phone: '916 222 333', email: 'joana@example.com', privacy: true, payment: 'online', locale: 'pt', note: 'Grávida de 5 meses' };
  const post = (body: object) => realFetch(base + '/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) });
  const refused = await post(details);
  assert.equal(refused.status, 422);
  assert.deepEqual(Object.keys(((await refused.json()) as { fields: Record<string, string> }).fields), ['health']);
  const ok = await post({ ...details, health: true });
  assert.equal(ok.status, 201);
  const [b] = await sql`select customer_note, health_consent_at from bookings where ref = ${((await ok.json()) as { ref: string }).ref}`;
  assert.equal(b.customer_note, 'Grávida de 5 meses');
  assert.ok(b.health_consent_at instanceof Date);
  // No note, no consent asked or stored.
  const plain = await post({ ...details, start: slots.slots[1].start, note: '' });
  assert.equal(plain.status, 201);
  const [p] = await sql`select health_consent_at from bookings where ref = ${((await plain.json()) as { ref: string }).ref}`;
  assert.equal(p.health_consent_at, null);
});

test('data processing agreement: the standard clauses on /dpa; businesses accept the new version from the dashboard', async () => {
  const page = await call('GET', '/dpa', { host: 'app.localhost' });
  assert.equal(page.status, 200);
  for (const s of ['Cláusula 10', 'Anexo IV', 'Sendinblue SAS', '2021/915', '[a indicar]', 'dpa-2026-12-13']) assert.ok(page.text.includes(s), s);
  assert.doesNotMatch(page.text, /\{\{/, 'every placeholder is filled');
  assert.match(page.text, /<meta name="robots" content="noindex/, 'annex I names a person: not indexed');

  // A business that accepted older versions (or none) sees one notice for both; only the owner can accept.
  await sql`update tenants set terms_version = 'termos-rascunho-2026-11', dpa_version = 'dpa-rascunho-2026-11', dpa_accepted_at = null where slug = 'corte-fino'`;
  invalidateTenantCache();
  const cookie = await login(BARBER_HOST, BARBER.owner.email, barberPassword);
  const before = await call('GET', '/admin', { host: BARBER_HOST, cookie });
  assert.match(before.text, /Aceito os termos e o acordo/);
  const accept = await call('POST', '/admin/legal', { host: BARBER_HOST, cookie, form: { _csrf: await csrf(BARBER_HOST, cookie) } });
  assert.equal(accept.status, 303);
  const [t] = await sql`select terms_version, terms_accepted_at, dpa_version, dpa_accepted_at from tenants where slug = 'corte-fino'`;
  assert.equal(t.terms_version, 'termos-2026-12-13');
  assert.equal(t.dpa_version, 'dpa-2026-12-13');
  assert.ok(t.dpa_accepted_at instanceof Date && t.terms_accepted_at instanceof Date);
  const after = await call('GET', '/admin', { host: BARBER_HOST, cookie });
  assert.doesNotMatch(after.text, /Aceito o/);
  const audits = await sql`select action from audit_log where action in ('terms.accepted', 'dpa.accepted') and tenant_id = (select id from tenants where slug = 'corte-fino') order by action`;
  assert.deepEqual(audits.map((a) => a.action), ['dpa.accepted', 'terms.accepted']);

  // Only the terms outdated: accepting them leaves the agreement's acceptance date alone (old address still works).
  await sql`update tenants set terms_version = 'termos-rascunho-2026-11' where slug = 'corte-fino'`;
  invalidateTenantCache();
  const termsOnly = await call('GET', '/admin', { host: BARBER_HOST, cookie });
  assert.match(termsOnly.text, /Aceito os termos</);
  assert.match(termsOnly.text, /href="[^"]*\/termos"/);
  await call('POST', '/admin/dpa', { host: BARBER_HOST, cookie, form: { _csrf: await csrf(BARBER_HOST, cookie) } });
  const [t2] = await sql`select terms_version, dpa_accepted_at from tenants where slug = 'corte-fino'`;
  assert.equal(t2.terms_version, 'termos-2026-12-13');
  assert.equal(t2.dpa_accepted_at.getTime(), t.dpa_accepted_at.getTime());
});

test('terms of service: the final text on /termos, filled in and indexable', async () => {
  const page = await call('GET', '/termos', { host: 'app.localhost' });
  assert.equal(page.status, 200);
  for (const s of ['termos-2026-12-13', '1. Quem somos', '10.6', 'comarca de Lisboa', 'acresce à taxa legal', 'href="/dpa"', 'href="https://www.cnpd.pt"']) assert.ok(page.text.includes(s), s);
  assert.doesNotMatch(page.text, /\{\{|provisório|advogado/);
  assert.doesNotMatch(page.text, /<meta name="robots" content="noindex/);
});

test('refunds in demos: simulated payments refund at once; another business can never refund them', async () => {
  const tenant = (await tenantById(tenantId))!;
  const { serviceId, ines } = await ids();
  const { settlePayment } = await import('../src/domain/events.ts');
  const paid = async (phone: string, hour: number) => {
    const c = await createBooking(tenant, { serviceId, staffId: ines, start: zonedToUtc(addDays(nextThursday(), 35), hour * 60, 'Europe/Lisbon'), customer: customer(phone), source: 'online', payment: 'online' });
    const [p] = await sql`select * from payments where id = ${c.payment!.id}`;
    await settlePayment(p as never, 'paid', 'mock card');
    return c;
  };
  const a = await paid('+351915550001', 12);
  const cancel = await realFetch(`${base}/reserva/${a.booking.ref}/cancelar?t=${a.manageToken}`, { method: 'POST', redirect: 'manual', headers: { origin: base } });
  assert.equal(cancel.status, 303);
  const [r] = await sql`select r.status, r.reason, r.stripe_refund_id from refunds r where r.payment_id = ${a.payment!.id}`;
  assert.deepEqual(r, { status: 'succeeded', reason: 'customer_cancelled', stripe_refund_id: null });
  assert.equal((await sql`select paid_cents from bookings where id = ${a.booking.id}`)[0].paid_cents, 0);

  const b = await paid('+351915550002', 16);
  const barberCookie = await login(BARBER_HOST, BARBER.owner.email, barberPassword);
  const cross = await call('POST', `/admin/bookings/${b.booking.id}/refund`, { host: BARBER_HOST, cookie: barberCookie, form: { _csrf: await csrf(BARBER_HOST, barberCookie), payment: b.payment!.id, amount: '1,00' } });
  assert.equal(cross.status, 404);
  assert.equal((await sql`select count(*)::int as n from refunds where payment_id = ${b.payment!.id}`)[0].n, 0);
});

test('site editor: only the signed-in edit preview may be framed, by its own origin', async () => {
  const pub = await call('GET', '/');
  assert.equal(pub.headers['x-frame-options'], 'DENY');
  assert.match(String(pub.headers['content-security-policy']), /frame-ancestors 'none'/);
  assert.doesNotMatch(pub.text, /data-mc-section|editor-frame\.js/);

  const anon = await call('GET', '/?preview=1&edit=1');
  assert.equal(anon.headers['x-frame-options'], 'DENY', 'not signed in: the published site, not frameable');
  assert.doesNotMatch(anon.text, /data-mc-section/);

  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const edit = await call('GET', '/?preview=1&edit=1', { cookie });
  assert.equal(edit.headers['x-frame-options'], 'SAMEORIGIN');
  assert.match(String(edit.headers['content-security-policy']), /frame-ancestors 'self'/);
  assert.match(edit.text, /data-mc-section="[^"]+" data-mc-type="hero"/);
  assert.match(edit.text, /editor-frame\.js/);
  assert.match(String(edit.headers['cache-control']), /no-store/);

  const preview = await call('GET', '/?preview=1', { cookie });
  assert.equal(preview.headers['x-frame-options'], 'DENY', 'a plain preview is not frameable');
  assert.doesNotMatch(preview.text, /data-mc-section/);

  const editor = await call('GET', '/admin/site/editor', { cookie });
  assert.equal(editor.status, 200);
  assert.match(String(editor.headers['content-security-policy']), /frame-src 'self' https:\/\/www\.youtube-nocookie\.com/);
  assert.match(editor.text, /class="form ed-form mc-stack" data-for="/);

  // The editor's forms come back to the editor: a section moved and duplicated, then publish.
  const token = await csrf('localhost', cookie);
  const marked = (await call('GET', '/?preview=1&edit=1', { cookie })).text;
  const sid = marked.match(/data-mc-section="([a-z0-9-]+)" data-mc-type="services"/)![1];
  const dup = await call('POST', `/admin/site/pages/home/sections/${sid}/duplicate`, { cookie, form: { _csrf: token, return: 'editor' } });
  assert.equal(dup.status, 303);
  assert.match(String(dup.headers.location), /^\/admin\/site\/editor\?page=home&s=[a-z0-9-]+&ok=section_added$/);
  const bg = await call('POST', `/admin/site/pages/home/sections/${sid}`, { cookie, form: { _csrf: token, return: 'editor', variant: 'list', visible: 'on', background: 'ink' } });
  assert.equal(bg.status, 303);
  const draft = (await call('GET', '/?preview=1', { cookie })).text;
  assert.match(draft, /data-bg="ink"/, 'the chosen background band is on the section');
  const pubEd = await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token, return: 'editor' } });
  assert.match(String(pubEd.headers.location), /^\/admin\/site\/editor\?ok=published$/);
});

test('sharing and search: canonical, link preview, business data, robots and sitemap; unverified sites hidden', async () => {
  const home = await call('GET', '/');
  assert.match(home.text, /<link rel="canonical" href="http:\/\/[^"]+\/">/);
  assert.match(home.text, /<meta property="og:title" content="[^"]+">/);
  assert.match(home.text, /<meta property="og:locale" content="pt_PT">/);
  const ld = JSON.parse(home.text.match(/<script type="application\/ld\+json">(.+?)<\/script>/s)![1]);
  assert.equal(ld['@type'], 'HealthAndBeautyBusiness');
  assert.equal(ld.address.addressCountry, 'PT');
  assert.ok(Array.isArray(ld.openingHoursSpecification) && ld.openingHoursSpecification.length > 0, 'opening hours from the team’s shifts');
  assert.doesNotMatch(JSON.stringify(ld), /aggregateRating|review/i, 'no ratings or reviews invented in structured data');
  const booking = await call('GET', '/marcar');
  assert.match(booking.text, /<link rel="canonical" href="[^"]+\/marcar">/);
  assert.doesNotMatch(booking.text, /application\/ld\+json/, 'business data on the home page only');

  // Verified: pages offered to search engines; never the dashboard or bookings.
  await sql`update tenants set email_verified_at = coalesce(email_verified_at, now()) where id = ${tenantId}`;
  invalidateTenantCache();
  const robots = await call('GET', '/robots.txt');
  assert.match(robots.text, /Disallow: \/admin/);
  assert.match(robots.text, /Sitemap: http:\/\/[^\n]+\/sitemap\.xml/);
  const map = await call('GET', '/sitemap.xml');
  assert.match(String(map.headers['content-type']), /application\/xml/);
  assert.match(map.text, /<loc>http:\/\/[^<]+\/<\/loc>/);
  assert.match(map.text, /<loc>http:\/\/[^<]+\/marcar<\/loc>/);

  // Unverified: nothing to index.
  await sql`update tenants set email_verified_at = null where id = ${tenantId}`;
  invalidateTenantCache();
  assert.match((await call('GET', '/robots.txt')).text, /^User-agent: \*\nDisallow: \/\n$/);
  assert.doesNotMatch((await call('GET', '/sitemap.xml')).text, /<loc>/);
  assert.match((await call('GET', '/')).text, /<meta name="robots" content="noindex">/);
  await sql`update tenants set email_verified_at = now() where id = ${tenantId}`;
  invalidateTenantCache();

  // The draft preview never carries a canonical or preview card.
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  assert.doesNotMatch((await call('GET', '/?preview=1', { cookie })).text, /rel="canonical"|og:title/);
});

test('photo focal points: set by the owning business only, applied through the page style block', async () => {
  const { setFocalPoint } = await import('../src/domain/media.ts');
  const [m] = await sql<{ file: string; tenant_id: string }[]>`select file, tenant_id from media where tenant_id = ${tenantId} order by created_at limit 1`;
  assert.ok(m, 'the demo has library photos');
  const [other] = await sql<{ id: string }[]>`select id from tenants where id <> ${tenantId} limit 1`;
  assert.equal(await setFocalPoint(other.id, m.file, 10, 10), false, 'another business can’t touch it');
  assert.equal(await setFocalPoint(tenantId, m.file, 120, -5), true);
  const [saved] = await sql<{ focal_x: number; focal_y: number }[]>`select focal_x, focal_y from media where file = ${m.file}`;
  assert.deepEqual(saved, { focal_x: 100, focal_y: 0 }, 'clamped to the picture');
  await setFocalPoint(tenantId, m.file, 30, 70);
  invalidateTenantCache();
  const page = await call('GET', '/');
  const cls = `ph-${m.file.slice(0, 12)}`;
  if (page.text.includes(cls)) assert.match(page.text, new RegExp(`\\.${cls}\\{[^}]*object-position:30% 70%\\}`), 'in the nonce style block');
  assert.doesNotMatch(page.text, /style="[^"]*object-position/, 'never an inline style');

  // From the dashboard: the photo library and the site editor set it through one route.
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);
  assert.match((await call('GET', '/admin/media', { cookie })).text, /action="\/admin\/media\/focal"/);
  const lib = await call('POST', '/admin/media/focal', { cookie, form: { _csrf: token, file: m.file, x: '25', y: '75' } });
  assert.equal(lib.status, 303);
  assert.equal(lib.headers.location, '/admin/media?ok=saved');
  const [viaForm] = await sql<{ focal_x: number; focal_y: number }[]>`select focal_x, focal_y from media where file = ${m.file}`;
  assert.deepEqual(viaForm, { focal_x: 25, focal_y: 75 });
  const ed = await call('POST', '/admin/media/focal', { cookie, form: { _csrf: token, file: m.file, x: '40', y: '40', return: 'editor', page: 'home', s: 'hero' } });
  assert.equal(ed.headers.location, '/admin/site/editor?page=home&s=hero&ok=saved');
  const foreign = await call('POST', '/admin/media/focal', { cookie, form: { _csrf: token, file: 'a'.repeat(32) + '.webp', x: '1', y: '1' } });
  assert.equal(foreign.status, 404, 'a photo that isn’t this business’s');
  assert.equal((await call('POST', '/admin/media/focal', { cookie, form: { _csrf: token, file: m.file, x: 'left', y: '1' } })).status, 400);
  await call('POST', '/admin/media/focal', { form: { file: m.file, x: '1', y: '1' } });
  const [still] = await sql<{ focal_x: number; focal_y: number }[]>`select focal_x, focal_y from media where file = ${m.file}`;
  assert.deepEqual(still, { focal_x: 40, focal_y: 40 }, 'nothing changes without a signed-in owner');
  await setFocalPoint(tenantId, m.file, 50, 50);
});

test('schema 2 conversion: same page before and after, the old version kept in history, idempotent', async () => {
  const { convertToSchema2, publishedVersion } = await import('../src/domain/sites.ts');
  const before = (await publishedVersion(tenantId))!;
  // Store the published site in the schema-1 shape, as older versions did.
  const v2 = before.site as unknown as { design: { direction: string }; pages: unknown[] };
  const legacyName: Record<string, string> = { organic: 'spa', soft: 'salao', dark: 'barbearia' };
  const v1 = { theme: legacyName[v2.design.direction], pages: v2.pages };
  await sql`update site_versions set site = ${sql.json(v1 as never)} where id = ${before.id}`;
  await sql`update tenants set site = ${sql.json(v1 as never)} where id = ${tenantId}`;
  invalidateTenantCache();
  // The next free times depend on the clock (a slot can pass between two requests): left out of the comparison.
  const strip = (s: string) => s.replace(/nonce="[^"]+"/g, '').replace(/\?v=\d+/g, '').replace(/<aside class="openings"[\s\S]*?<\/aside>/, '');
  const pageBefore = strip((await call('GET', '/')).text);

  assert.deepEqual(await convertToSchema2(tenantId, 'test'), { published: true, draft: false });
  invalidateTenantCache();
  const after = (await publishedVersion(tenantId))!;
  assert.equal(after.number, before.number + 1, 'a new version');
  assert.equal((after.site as unknown as { schema: number }).schema, 2);
  const [kept] = await sql<{ site: { theme?: string } }[]>`select site from site_versions where id = ${before.id}`;
  assert.equal(kept.site.theme, v1.theme, 'the schema-1 version is kept as it was, in history');
  assert.equal(strip((await call('GET', '/')).text), pageBefore, 'the page is the same');
  assert.deepEqual(await convertToSchema2(tenantId, 'test'), { published: false, draft: false }, 'nothing to do the second time');
});

test('content rules: a solo pro without photos or English, and a 52-service menu, render without gaps', async () => {
  const { join } = await import('node:path');
  const clients = join(import.meta.dirname, '..', 'clients');
  for (const f of ['unhas-da-rita', 'estudio-bela']) {
    await applyClient(parseClientSpec(JSON.parse(await readFile(join(clients, 'fixtures', `${f}.json`), 'utf8'))), { baseDir: clients, extraDomains: [`${f}.localhost`] });
  }
  invalidateTenantCache();
  const rita = (await call('GET', '/', { host: 'unhas-da-rita.localhost' })).text;
  assert.match(rita, /class="section sec-team v-solo"/, 'one person: «about me»');
  assert.match(rita, /Sobre mim/);
  assert.doesNotMatch(rita, /person-mono/, 'no empty monogram box without a photo');
  assert.doesNotMatch(rita, /class="lang"/, 'no language switch when nothing is in English');
  assert.match(rita, /Contactos e horário/, 'no address: contacts and hours, not «how to get there»');
  assert.doesNotMatch(rita, /<figure|<img/, 'no photos: no image placeholders');
  assert.match(rita, /dir-minimal/);

  const bela = (await call('GET', '/', { host: 'estudio-bela.localhost' })).text;
  const jump = bela.match(/<nav class="menu-jump"[^>]*><ul>(.*?)<\/ul><\/nav>/s);
  assert.ok(jump, 'a long menu gets category links');
  assert.equal((jump![1].match(/<li>/g) ?? []).length, 6);
  for (const id of [...jump![1].matchAll(/href="#([^"]+)"/g)].map((m) => m[1])) assert.match(bela, new RegExp(`class="menu-group" id="${id}"`), `${id} exists`);
  assert.equal((bela.match(/class="menu-item"/g) ?? []).length, 52);
  assert.doesNotMatch(bela, / style="/);
});

test('link preview image: generated for a business without photos, its photo otherwise', async () => {
  const rita = await call('GET', '/', { host: 'unhas-da-rita.localhost' });
  assert.match(rita.text, /<meta property="og:image" content="http:\/\/unhas-da-rita\.localhost:\d+\/og\.png">/);
  const res = await realFetch(`${base}/og.png`, { headers: { host: 'unhas-da-rita.localhost' } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const { default: sharp } = await import('sharp');
  const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
  assert.deepEqual([meta.width, meta.height], [1200, 630]);
  const mare = await call('GET', '/');
  assert.match(mare.text, /<meta property="og:image" content="[^"]+\/media\/t\/[^"]+">/, 'a business with a cover photo shares the photo');
});

test('on the phone: private calendar links (shown once, revocable, per person, no contact details) and booking alerts by Web Push', async () => {
  const { createECDH, createHmac, createDecipheriv, randomBytes } = await import('node:crypto');
  const { notifyConfirmed } = await import('../src/domain/notify.ts');
  const { resetPushKeys } = await import('../src/domain/push.ts');
  resetPushKeys();
  await sql`delete from rate_limits`;
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);
  const page = await call('GET', '/admin/telemovel', { cookie });
  assert.equal(page.status, 200);
  assert.match(page.text, /Avisos de marcações/);
  assert.match(page.text, /<link rel="manifest" href="\/admin\/manifest\.webmanifest">/);

  // A booking to see in the calendar and to be alerted about.
  const { serviceId, ines } = await ids();
  const tenant = (await tenantById(tenantId))!;
  const day = nextThursday();
  const { booking: made } = await createBooking(tenant, { serviceId, staffId: ines, start: zonedToUtc(day, 17 * 60, 'Europe/Lisbon'), customer: { ...customer('+351914441122'), name: 'Clara Feed', email: 'clara@feed.example' }, source: 'online', payment: 'studio' });

  // Calendar: made once, shown once.
  const created = await call('POST', '/admin/telemovel/calendario', { cookie, form: { _csrf: token, staff_id: '' } });
  assert.equal(created.status, 200);
  const url = /<code>(http[^<]+\/calendario\/([A-Za-z0-9_-]+)\.ics)<\/code>/.exec(created.text)!;
  assert.match(created.text, /href="webcal:\/\//);
  assert.doesNotMatch((await call('GET', '/admin/telemovel', { cookie })).text, new RegExp(url[2]), 'the link isn’t shown again');
  const ics = await call('GET', `/calendario/${url[2]}.ics`);
  assert.equal(ics.status, 200);
  assert.match(String(ics.headers['content-type']), /text\/calendar/);
  assert.match(ics.text, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics.text, /SUMMARY:Massagem de relaxamento: Clara Feed/);
  assert.match(ics.text, new RegExp(`UID:${made.id}@`));
  assert.doesNotMatch(ics.text, /914441122|clara@feed\.example/, 'no phone numbers or emails leave in the feed');
  assert.ok(ics.text.split('\r\n').every((line) => Buffer.byteLength(line) <= 75), 'lines folded at 75 octets');
  assert.equal((await call('GET', `/calendario/${url[2]}.ics`, { host: 'esmalte.localhost' })).status, 404, 'a link only works on its own business');
  // One person's link has only that person's bookings.
  const [other] = await sql<{ id: string }[]>`select id from staff where tenant_id = ${tenantId} and id <> ${ines} limit 1`;
  const mine = /\/calendario\/([A-Za-z0-9_-]+)\.ics/.exec((await call('POST', '/admin/telemovel/calendario', { cookie, form: { _csrf: token, staff_id: other.id } })).text)![1];
  assert.doesNotMatch((await call('GET', `/calendario/${mine}.ics`)).text, /Clara Feed/);
  const [{ id: feedId }] = await sql<{ id: string }[]>`select id from calendar_feeds where tenant_id = ${tenantId} and staff_id is null and revoked_at is null`;
  assert.equal((await call('POST', `/admin/telemovel/calendario/${feedId}/apagar`, { cookie, form: { _csrf: token } })).headers.location, '/admin/telemovel?ok=feed_revoked');
  assert.equal((await call('GET', `/calendario/${url[2]}.ics`)).status, 404, 'revoked');

  // Push: a browser's subscription, only for real push services.
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const authSecret = randomBytes(16);
  const sub = { _csrf: token, endpoint: 'https://fcm.googleapis.com/fcm/send/test-device', p256dh: ua.getPublicKey().toString('base64url'), auth: authSecret.toString('base64url'), label: 'iPhone' };
  assert.equal((await call('POST', '/admin/push', { cookie, form: { ...sub, endpoint: 'https://169.254.169.254/latest/meta-data' } })).status, 422);
  assert.equal((await call('POST', '/admin/push', { cookie, form: { ...sub, auth: 'short' } })).status, 422);
  assert.equal((await call('POST', '/admin/push', { form: sub })).status !== 201, true, 'not without a session');
  assert.equal((await call('POST', '/admin/push', { cookie, form: sub })).status, 201);
  assert.match((await call('GET', '/admin/telemovel', { cookie })).text, /Aparelhos com avisos[\s\S]*iPhone/);

  // A new booking reaches the phone: captured at the push service and decrypted as the browser would.
  const sent: { url: string; headers: Record<string, string>; body: Buffer }[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    if (u.startsWith('https://fcm.googleapis.com/')) {
      sent.push({ url: u, headers: init!.headers as Record<string, string>, body: Buffer.from(init!.body as Uint8Array) });
      return new Response(null, { status: 201 });
    }
    return realFetch(input, init);
  }) as typeof fetch;
  try {
    await notifyConfirmed(tenantId, made.id);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sent.length, 1);
  assert.equal(sent[0].headers['content-encoding'], 'aes128gcm');
  assert.match(sent[0].headers.authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
  const hmac = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest();
  const body = sent[0].body;
  const salt = body.subarray(0, 16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const ikm = hmac(hmac(authSecret, ua.computeSecret(asPublic)), Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const decipher = createDecipheriv('aes-128-gcm', hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16), hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12));
  decipher.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([decipher.update(ct.subarray(0, ct.length - 16)), decipher.final()]);
  assert.equal(plain[plain.length - 1], 2, 'the last-record delimiter');
  const msg = JSON.parse(plain.subarray(0, plain.length - 1).toString());
  assert.match(msg.title, /Clara Feed|marcação/i);
  assert.match(msg.body, /Clara Feed, Massagem de relaxamento/);
  assert.equal(msg.url, `/admin/bookings/${made.id}`);

  // A browser that unsubscribed (410) is forgotten.
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => (String(input).startsWith('https://fcm.googleapis.com/') ? new Response(null, { status: 410 }) : realFetch(input, init))) as typeof fetch;
  try {
    assert.equal((await call('POST', '/admin/push/teste', { cookie, form: { _csrf: token } })).headers.location, '/admin/telemovel?ok=push_test_failed');
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal((await sql`select 1 from push_subscriptions where tenant_id = ${tenantId}`).length, 0);

  // The installable dashboard: manifest, service worker, icon.
  const man = JSON.parse((await call('GET', '/admin/manifest.webmanifest')).text);
  assert.deepEqual([man.start_url, man.scope, man.display], ['/admin', '/admin', 'standalone']);
  const sw = await call('GET', '/admin/sw.js');
  assert.equal(sw.headers['service-worker-allowed'], '/admin');
  assert.match(sw.text, /showNotification/);
  const icon = await realFetch(`${base}/admin/icon/192`);
  assert.equal(icon.headers.get('content-type'), 'image/png');
  const { default: sharp } = await import('sharp');
  assert.equal((await sharp(Buffer.from(await icon.arrayBuffer())).metadata()).width, 192);
});

test('sharing kit: the link, a bio line, a WhatsApp message, a story image, a QR poster and the QR code, for signed-in users only', async () => {
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const page = await call('GET', '/admin/partilhar', { cookie });
  assert.equal(page.status, 200);
  assert.match(page.text, /https:\/\/wa\.me\/\?text=Ol%C3%A1!/);
  assert.match(page.text, /Marcações online: mare\.[a-z0-9.:-]+/);
  const { default: sharp } = await import('sharp');
  for (const [file, w, h] of [['historia', 1080, 1920], ['cartaz', 1240, 1754], ['qr', 1000, 1000]] as const) {
    const r = await realFetch(`${base}/admin/partilhar/${file}.png?download=1`, { headers: { cookie } });
    assert.equal(r.status, 200, file);
    assert.equal(r.headers.get('content-type'), 'image/png');
    assert.match(String(r.headers.get('content-disposition')), new RegExp(`filename="mare-${file}\\.png"`));
    const meta = await sharp(Buffer.from(await r.arrayBuffer())).metadata();
    assert.deepEqual([meta.width, meta.height], [w, h], file);
  }
  assert.equal((await call('GET', '/admin/partilhar/historia.png')).status, 303, 'not without a session');
  assert.equal((await call('GET', '/admin/partilhar/outra.png', { cookie })).status, 404);
});

test('rescheduling: customers move a booking inside the window (payment kept, messages sent); not outside it; one winner per slot; own business only', async () => {
  const { rescheduleBooking, RescheduleError } = await import('../src/domain/reschedule.ts');
  const tenant = (await tenantById(tenantId))!;
  const { serviceId, ines } = await ids();
  // A Thursday with a full afternoon (holidays such as 24 December have short hours in the demo).
  const { getSlots } = await import('../src/domain/bookings.ts');
  let day = addDays(nextThursday(), 7);
  while (!(await getSlots(tenant, serviceId, day, ines))!.slots.some((sl) => sl.start.getTime() === zonedToUtc(day, 18 * 60 + 30, 'Europe/Lisbon').getTime())) day = addDays(day, 7);
  const at = (min: number) => zonedToUtc(day, min, 'Europe/Lisbon');
  const book = async (min: number, phone: string) => (await createBooking(tenant, { serviceId, staffId: ines, start: at(min), customer: customer(phone), source: 'online', payment: 'studio' })).booking;

  // Inside the window: the picker offers times, the move keeps the payment and the person.
  const b = await book(13 * 60, '+351916660001');
  await sql`update bookings set paid_cents = 2000, reminder_sent_at = now() where id = ${b.id}`;
  const [{ n: paymentsBefore }] = await sql<{ n: number }[]>`select count(*)::int as n from payments where booking_id = ${b.id}`;
  const token = manageTokenFor(b.id);
  const picker = await call('GET', `/reserva/${b.ref}/alterar?t=${token}&dia=${day}`);
  assert.equal(picker.status, 200);
  assert.match(picker.text, /Escolha o novo dia e hora/);
  // A time inside the booking's own current slot is offered (the booking itself doesn't block it).
  const offered = [...picker.text.matchAll(/hora=([^&"]+)/g)].map((m) => decodeURIComponent(m[1]));
  const half = offered.find((iso) => new Date(iso) > b.starts_at && new Date(iso) < b.ends_at)!;
  assert.ok(half, `a time overlapping the booking itself is offered: ${offered.slice(0, 8).join(' ')}`);
  const confirm = await call('GET', `/reserva/${b.ref}/alterar?t=${token}&dia=${day}&hora=${encodeURIComponent(half)}`);
  assert.match(confirm.text, /Mudar de .* para .*\?/);
  assert.match(confirm.text, /O que já pagou \(20\s€\) fica nesta marcação/);
  const moved = await call('POST', `/reserva/${b.ref}/alterar?t=${token}`, { form: { start: half } });
  assert.equal(moved.status, 303);
  assert.equal(moved.headers.location, `/reserva/${b.ref}?t=${token}&alterado=1`);
  const [after] = await sql<{ starts_at: Date; staff_id: string; status: string; paid_cents: number; reminder_sent_at: Date | null }[]>`select starts_at, staff_id, status, paid_cents, reminder_sent_at from bookings where id = ${b.id}`;
  assert.deepEqual([after.starts_at.toISOString(), after.staff_id, after.status, after.paid_cents, after.reminder_sent_at], [half, ines, 'confirmed', 2000, null]);
  const [{ n: paymentsAfter }] = await sql<{ n: number }[]>`select count(*)::int as n from payments where booking_id = ${b.id}`;
  assert.equal(paymentsAfter, paymentsBefore, 'no new payment');
  assert.equal((await sql`select 1 from refunds r join payments p on p.id = r.payment_id where p.booking_id = ${b.id}`).length, 0, 'nothing refunded');
  assert.match((await call("GET", `/reserva/${b.ref}?t=${token}&alterado=1`)).text, /Marcação alterada/);
  const sent = await sql<{ template: string }[]>`select template from notifications where booking_id = ${b.id} and template in ('moved', 'owner_moved')`;
  assert.ok(sent.some((r) => r.template === 'moved') && sent.some((r) => r.template === 'owner_moved'), 'the customer and the owner are told');
  const [audit] = await sql<{ details: { from: string; to: string; by: string } }[]>`select details from audit_log where action = 'booking.moved' and details->>'booking' = ${b.id}`;
  assert.deepEqual([audit.details.by, audit.details.to], ['customer', half]);

  // A time that isn't offered (outside hours) is refused, nothing changes.
  const night = await call('POST', `/reserva/${b.ref}/alterar?t=${token}`, { form: { start: at(23 * 60).toISOString() } });
  assert.equal(night.status, 409);
  assert.match(night.text, /Esse horário acabou de ser ocupado/);
  assert.equal((await sql<{ starts_at: Date }[]>`select starts_at from bookings where id = ${b.id}`)[0].starts_at.toISOString(), half);

  // Outside the window (less than 24 h before): only the business can move it.
  const soon = (await createBooking(tenant, { serviceId, staffId: ines, start: new Date(Date.now() + 5 * 3600_000 - (Date.now() % (15 * 60_000))), customer: customer('+351916660002'), source: 'admin', payment: 'studio', ignoreRules: true })).booking;
  const late = await call('GET', `/reserva/${soon.ref}/alterar?t=${manageTokenFor(soon.id)}`);
  assert.equal(late.status, 409);
  assert.match(late.text, /Já não é possível alterar online/);
  assert.doesNotMatch((await call('GET', `/reserva/${soon.ref}?t=${manageTokenFor(soon.id)}`)).text, /Alterar dia ou hora/);
  await assert.rejects(rescheduleBooking(tenant, soon.id, at(15 * 60), { by: 'customer' }), (e: unknown) => e instanceof RescheduleError && e.code === 'too_late');

  // Two customers going for the same free time at the same moment: one wins.
  const target = at(18 * 60 + 30);
  const free = (await getSlots(tenant, serviceId, day, ines))!.slots.map((sl) => sl.start).filter((d) => d.getTime() + 75 * 60_000 <= target.getTime());
  const x = (await createBooking(tenant, { serviceId, staffId: ines, start: free.at(-1)!, customer: customer('+351916660003'), source: 'online', payment: 'studio' })).booking;
  const free2 = (await getSlots(tenant, serviceId, day, ines))!.slots.map((sl) => sl.start).filter((d) => d.getTime() + 75 * 60_000 <= target.getTime());
  const y = (await createBooking(tenant, { serviceId, staffId: ines, start: free2.at(-1)!, customer: customer('+351916660004'), source: 'online', payment: 'studio' })).booking;
  const results = await Promise.allSettled([x, y].map((bk) => rescheduleBooking(tenant, bk.id, target, { by: 'customer' })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, `exactly one move: ${results.map((r) => r.status === 'rejected' ? String(r.reason) : 'ok').join(', ')}`);
  const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.ok(lost.reason instanceof RescheduleError && lost.reason.code === 'slot_unavailable');

  // Another business: the link and the function both refuse.
  assert.equal((await call('GET', `/reserva/${b.ref}/alterar?t=${token}`, { host: 'esmalte.localhost' })).status, 404);
  const esmalte = (await sql<{ id: string }[]>`select id from tenants where slug = 'esmalte'`)[0];
  if (esmalte) await assert.rejects(rescheduleBooking((await tenantById(esmalte.id))!, b.id, target, { by: 'owner' }), (e: unknown) => e instanceof RescheduleError && e.code === 'not_found');
  assert.equal((await call('GET', `/reserva/${b.ref}/alterar?t=wrong-token`)).status, 404);
});
