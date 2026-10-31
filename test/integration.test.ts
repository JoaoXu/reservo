// Runs against a real Postgres (DATABASE_URL, default reservo_test) and the
// real HTTP server. The ifthenpay API is replaced by a fake `fetch`.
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
const { tenantById, sealPaymentKeys, invalidateTenantCache } = await import('../src/domain/tenants.ts');
const { runJobs } = await import('../src/domain/jobs.ts');
const { zonedToUtc, addDays, localDateStr } = await import('../src/lib/time.ts');
const { hmacSha256Hex } = await import('../src/lib/crypto.ts');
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

test('online booking through the API with a simulated MB WAY payment', async () => {
  const { serviceId } = await ids();
  const date = nextThursday();
  const slots = await (await realFetch(`${base}/api/slots?service=${serviceId}&date=${date}`)).json() as { slots: { start: string; methods: string[] }[] };
  assert.ok(slots.slots.length > 0);
  const slot = slots.slots.find((s) => s.methods.includes('mbway'))!;
  const res = await realFetch(base + '/api/bookings', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ service: serviceId, start: slot.start, name: 'Ana Silva', phone: '912 111 222', privacy: true, payment: 'mbway', locale: 'pt' }),
  });
  assert.equal(res.status, 201);
  const created = await res.json() as { ref: string; status: string; next: string };
  assert.equal(created.status, 'pending_payment');

  // The slot is held for that therapist while the customer approves the payment.
  const before = (slots.slots as unknown as { start: string; staff: string[] }[]).find((s) => s.start === slot.start)!.staff.length;
  const after = await (await realFetch(`${base}/api/slots?service=${serviceId}&date=${date}`)).json() as { slots: { start: string; staff: string[] }[] };
  const same = after.slots.find((s) => s.start === slot.start);
  assert.equal(same ? same.staff.length : 0, before - 1);

  // The mock gateway approves after a few seconds; polling picks it up.
  const token = new URL(created.next, base).searchParams.get('t')!;
  await sql`update payments set created_at = now() - interval '10 seconds' where booking_id = (select id from bookings where ref = ${created.ref})`;
  const st = await (await realFetch(`${base}/api/reserva/${created.ref}/estado?t=${token}`)).json() as { booking: string };
  assert.equal(st.booking, 'confirmed');

  // Wrong token: not found
  assert.equal((await realFetch(`${base}/reserva/${created.ref}?t=wrong`)).status, 404);
  assert.equal((await realFetch(`${base}/reserva/${created.ref}?t=${token}`)).status, 200);
  assert.equal((await realFetch(`${base}/reserva/${created.ref}/calendario.ics?t=${token}`)).headers.get('content-type'), 'text/calendar; charset=utf-8');
});

test('cross-site POSTs are refused', async () => {
  const res = await realFetch(base + '/api/bookings', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}',
  });
  assert.equal(res.status, 403);
});

test('ifthenpay: MB WAY request, callback with anti-phishing key, amount check, idempotency', async () => {
  const keys = { mbwayKey: 'ABC-123456', mbKey: 'MBK-1', antiPhishingKey: 'secret-key-123' };
  await sql`update tenants set payment_provider = 'ifthenpay', status = 'active', payment_secrets = ${sealPaymentKeys(keys)} where id = ${tenantId}`;
  invalidateTenantCache();
  const sent: { url: string; body: Record<string, string> }[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith('https://api.ifthenpay.com')) return realFetch(input, init);
    sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : {} });
    if (url.endsWith('/spg/payment/mbway')) {
      const b = JSON.parse(String(init!.body));
      return new Response(JSON.stringify({ Amount: b.amount, Message: 'Pending', OrderId: b.orderId, RequestId: 'REQ123', Status: '000' }), { status: 200 });
    }
    if (url.includes('/spg/payment/mbway/status')) return new Response(JSON.stringify({ Status: '123', Message: 'Pending' }), { status: 200 });
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const tenant = (await tenantById(tenantId))!;
    const { serviceId, ines } = await ids();
    const start = zonedToUtc(addDays(nextThursday(), 7), 18 * 60, 'Europe/Lisbon');
    const created = await createBooking(tenant, { serviceId, staffId: ines, start, customer: customer('+351913333444'), source: 'online', payment: 'mbway' });
    assert.equal(created.booking.status, 'pending_payment');
    const req = sent.find((s) => s.url.endsWith('/spg/payment/mbway'))!;
    assert.equal(req.body.mbWayKey, 'ABC-123456');
    assert.equal(req.body.mobileNumber, '913333444');
    assert.equal(req.body.amount, '16.50'); // 30% of €55
    assert.ok(req.body.orderId.length <= 15);
    const orderId = req.body.orderId;

    const hook = (q: string) => realFetch(`${base}/hooks/ifthenpay/${tenantId}?${q}`);
    assert.equal((await hook(`key=wrong&orderId=${orderId}&amount=16.50&requestId=REQ123`)).status, 403);
    // Wrong amount: acknowledged but ignored
    assert.equal((await hook(`key=secret-key-123&orderId=${orderId}&amount=1.00&requestId=REQ123`)).status, 200);
    let [b] = await sql<{ status: string; paid_cents: number }[]>`select status, paid_cents from bookings where id = ${created.booking.id}`;
    assert.equal(b.status, 'pending_payment');
    // Correct callback, delivered twice (ifthenpay retries): applied once
    assert.equal((await hook(`key=secret-key-123&orderId=${orderId}&amount=16.50&requestId=REQ123&payment_datetime=21-10-2026 10:00:00`)).status, 200);
    assert.equal((await hook(`key=secret-key-123&orderId=${orderId}&amount=16.50&requestId=REQ123&payment_datetime=21-10-2026 10:00:00`)).status, 200);
    [b] = await sql<{ status: string; paid_cents: number }[]>`select status, paid_cents from bookings where id = ${created.booking.id}`;
    assert.equal(b.status, 'confirmed');
    assert.equal(b.paid_cents, 1650);

    // Signed MB WAY notification for a declined request on another booking
    const start2 = zonedToUtc(addDays(nextThursday(), 7), 16 * 60, 'Europe/Lisbon');
    const c2 = await createBooking(tenant, { serviceId, staffId: ines, start: start2, customer: customer('+351913333555'), source: 'online', payment: 'mbway' });
    const [p2] = await sql<{ order_id: string }[]>`select order_id from payments where booking_id = ${c2.booking.id}`;
    const body = JSON.stringify({ RequestId: 'REQ123', Status: '020', Message: 'Declined by user' });
    const bad = await realFetch(`${base}/hooks/ifthenpay/${tenantId}/mbway-notification`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ifthenpay-signature': 'nope' }, body });
    assert.equal(bad.status, 403);
    // Both payments share REQ123 in this fake; the handler picks one, so sign for whichever it finds
    const [found] = await sql<{ order_id: string; amount_cents: number }[]>`select order_id, amount_cents from payments where tenant_id = ${tenantId} and provider_request_id = 'REQ123' and method = 'mbway'`;
    const sig = hmacSha256Hex('ABC-123456', `${found.order_id}${(found.amount_cents / 100).toFixed(2)}REQ123`);
    const good = await realFetch(`${base}/hooks/ifthenpay/${tenantId}/mbway-notification`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ifthenpay-signature': sig }, body });
    assert.equal(good.status, 200);
    void p2;
  } finally {
    globalThis.fetch = realFetch;
    await sql`update tenants set payment_provider = 'mock', status = 'demo' where id = ${tenantId}`;
    invalidateTenantCache();
  }
});

test('expired holds are released and a late payment re-instates the booking if the slot is still free', async () => {
  const tenant = (await tenantById(tenantId))!;
  const { serviceId, ines } = await ids();
  const start = zonedToUtc(addDays(nextThursday(), 14), 18 * 60, 'Europe/Lisbon');
  const created = await createBooking(tenant, { serviceId, staffId: ines, start, customer: customer('+351914444555'), source: 'online', payment: 'mbway' });
  await sql`update bookings set hold_expires_at = now() - interval '1 minute' where id = ${created.booking.id}`;
  await sql`update payments set created_at = now() - interval '30 minutes' where booking_id = ${created.booking.id}`;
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
  site: { content: { tagline_pt: 'Cortes clássicos no Bonfim.', city: 'Porto' }, theme: { ink: '#222222', paper: '#f4efe6' } },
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
  assert.match(home, new RegExp(`<figure class="cover"><img src="/media/t/${tenantId}/[0-9a-f]{32}\\.jpg"`));
  assert.equal((home.match(/class="gallery-grid"/g) ?? []).length, 1);
  await assert.rejects(applyClient({ ...spec, site: { ...spec.site, images: { ...spec.site.images, cover: 'mare/missing.jpg' } } }, { baseDir: CLIENTS_DIR }), /Image not found: mare\/missing\.jpg/);
});

test('client files: a second business gets its own site, wording and data', async () => {
  const r = await applyClient(parseClientSpec(BARBER));
  assert.ok(r.created);
  assert.ok(r.ownerPassword, 'a new owner gets a one-time password');
  barberPassword = r.ownerPassword!;

  const home = await call('GET', '/', { host: BARBER_HOST });
  assert.equal(home.status, 200);
  assert.match(home.text, /<title>Corte Fino \| Barbearia em Porto<\/title>/);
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
  const tenant = (await tenantById(tenantId))!;
  const oldTagline = tenant.content.tagline_pt!;
  const form: Record<string, string> = { _csrf: token, name: tenant.name };
  for (const [k, v] of Object.entries(tenant.content)) form[k] = String(v ?? '');
  form.tagline_pt = 'Frase nova, ainda em rascunho';

  const save = await call('POST', '/admin/site?s=texts', { cookie, form });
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
  await call('POST', '/admin/site?s=sections', { cookie, form: {
    _csrf: token, show_hero: 'on', show_about: 'on', show_visit: 'on', // team hidden
    order_hero: '2', order_services: '3', order_about: '4', order_team: '5', order_visit: '1',
  } });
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

test('templates: the barbershop demo uses Studio, Maré keeps Classic, each with its own wording', async () => {
  const navalha = await seedDemoFile(DEMO_FILE.replace('mare.json', 'navalha.json'));
  const host = `${navalha.slug}.localhost`;
  const home = (await call('GET', '/', { host })).text;
  assert.match(home, /<body class="home tpl-studio font-sans">/);
  assert.match(home, /--accent:#7a5a12;--soft:#e3dfd5;--serif:var\(--sans\)/);
  assert.doesNotMatch(home, /newsreader\.woff/, 'no serif font download for the sans pairing');
  assert.match(home, /Os barbeiros/);
  assert.match(home, /<h3 class="menu-category">Cabelo<\/h3>/);
  assert.match(home, /<details class="faq-item"><summary>Aceitam clientes sem marcação\?<\/summary>/);
  const en = (await call('GET', '/?lang=en', { host })).text;
  assert.match(en, /Your barbers/);
  assert.match(en, /<h3 class="menu-category">Hair<\/h3>/);
  await login(host, 'demo@navalha.example', 'navalha-demo-2026');

  const mare = (await call('GET', '/')).text;
  assert.match(mare, /<body class="home tpl-classic font-serif">/);
  assert.match(mare, /newsreader\.woff/);
  assert.match(mare, /Quem cuida de si/);
  assert.match((await call('GET', '/?lang=en')).text, /<h3 class="menu-category">Massages<\/h3>/);
});

test('the editor: unreadable colours are refused; look and lists go to the draft; everything is escaped', async () => {
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);
  const post = (tab: string, form: Record<string, string>) => call('POST', `/admin/site?s=${tab}`, { cookie, form: { _csrf: token, ...form } });

  const bad = await post('look', { template: 'classic', font: 'serif', palette: 'custom', ink: '#1d3a35', paper: '#6f7a75', accent: '#7a4e63', soft: '#dfe7e1' });
  assert.equal(bad.status, 422);
  assert.match(bad.text, /Estas cores não se leem bem: texto sobre o fundo 2,8:1/);
  assert.match(bad.text, /value="custom" checked/, 'the rejected custom colours stay selected');

  assert.equal((await post('look', { template: 'studio', font: 'sans', palette: 'oceano' })).status, 303);
  assert.equal((await post('testimonials', { quote_pt_0: '<script>alert(1)</script>', author_0: 'Eva <i>' })).status, 303);
  assert.equal((await post('faq', { q_pt_0: 'Há estacionamento?', a_pt_0: 'Sim.\n\nA dois minutos.' })).status, 303);

  const preview = (await call('GET', '/?preview=1', { cookie })).text;
  assert.match(preview, /tpl-studio font-sans/);
  assert.match(preview, /--accent:#1d6585/);
  const live = (await call('GET', '/')).text;
  assert.match(live, /tpl-classic/, 'the public site is unchanged until publishing');

  await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token } });
  const pub = (await call('GET', '/')).text;
  assert.match(pub, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(pub, /<script>alert/);
  assert.match(pub, /<figcaption>Eva &lt;i&gt;<\/figcaption>/);
  assert.match(pub, /<summary>Há estacionamento\?<\/summary><p>Sim\.<\/p><p>A dois minutos\.<\/p>/);

  // Back to the template for any later test.
  await applyClient(parseClientSpec(JSON.parse(await readFile(DEMO_FILE, 'utf8'))), { overwriteSite: true, baseDir: CLIENTS_DIR });
  assert.match((await call('GET', '/')).text, /tpl-classic/);
});

/** Uploads an image the way the dashboard script does. */
async function upload(host: string, cookie: string, token: string, data: Buffer, type = 'image/png'): Promise<Res> {
  return call('POST', '/admin/media/upload', { host, cookie, raw: data, headers: { 'content-type': type, 'x-csrf-token': token, origin: `http://${host}:${new URL(base).port}`, 'x-file-name': 'sala%20de%20massagem.png' } });
}

test('photos: upload checks, use on the site, isolation between businesses, deleting', async () => {
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);

  // Refused: no token, wrong token, not an image, a fake JPEG, too big.
  assert.equal((await call('POST', '/admin/media/upload', { cookie, raw: makePng(4, 4), headers: { 'content-type': 'image/png', origin: base } })).status, 403);
  assert.equal((await upload('localhost', cookie, 'nope', makePng(4, 4))).status, 403);
  const text = await upload('localhost', cookie, token, Buffer.from('<svg onload="alert(1)"/>'), 'image/svg+xml');
  assert.equal(text.status, 415);
  assert.match(JSON.parse(text.text).error, /não é uma imagem/);
  assert.equal((await upload('localhost', cookie, token, Buffer.from('not really a jpeg'), 'image/jpeg')).status, 415);
  assert.equal((await upload('localhost', cookie, token, Buffer.alloc(101 * 1024, 1))).status, 413);
  // Staff can't upload.
  const staffCookie = await login('localhost', 'staff@mare.example', 'staff-pass-123');
  const staffToken = /name="_csrf" value="([^"]+)"/.exec((await call('GET', '/admin', { cookie: staffCookie })).text)![1];
  assert.equal((await upload('localhost', staffCookie, staffToken, makePng(4, 4))).status, 403);

  const up = await upload('localhost', cookie, token, makePng(8, 6, 'GPS 38.71,-9.13'));
  assert.equal(up.status, 201, up.text);
  const { file, url } = JSON.parse(up.text) as { file: string; url: string };
  assert.equal(url, `/media/t/${tenantId}/${file}`);
  const served = await call('GET', url);
  assert.equal(served.status, 200);
  assert.equal(served.headers['content-type'], 'image/png');
  assert.doesNotMatch(served.text, /GPS/, 'metadata stripped before storing');
  const jpg = JSON.parse((await upload('localhost', cookie, token, makeJpeg(1600, 900), 'image/jpeg')).text) as { file: string };
  assert.match((await call('GET', '/admin/media', { cookie })).text, /sala de massagem/);

  // Logo and cover on the live site.
  await call('POST', '/admin/site?s=look', { cookie, form: { _csrf: token, template: 'classic', font: 'serif', palette: 'salvia', logo_file: file, cover_file: jpg.file } });
  await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token } });
  const home = await call('GET', '/');
  assert.match(home.text, new RegExp(`<a class="wordmark" href="/"><img src="/media/t/${tenantId}/${file}" alt="Maré">`));
  assert.match(home.text, new RegExp(`<figure class="cover"><img src="/media/t/${tenantId}/${jpg.file}"`));
  assert.match(String(home.headers['content-security-policy']), /img-src 'self' data:;/, 'no more images from arbitrary https sites');

  // Another business can't show, pick or delete Maré's images.
  const barber = await login(BARBER_HOST, BARBER.owner.email, barberPassword);
  const barberToken = await csrf(BARBER_HOST, barber);
  await call('POST', '/admin/site?s=look', { host: BARBER_HOST, cookie: barber, form: { _csrf: barberToken, template: 'studio', palette: 'carvao', logo_file: file } });
  await call('POST', '/admin/site/publish', { host: BARBER_HOST, cookie: barber, form: { _csrf: barberToken } });
  assert.doesNotMatch((await call('GET', '/', { host: BARBER_HOST })).text, new RegExp(file), 'a file name from another business is ignored');
  const [mareMedia] = await sql<{ id: string }[]>`select id from media where file = ${file}`;
  assert.equal((await call('POST', `/admin/media/${mareMedia.id}/delete`, { host: BARBER_HOST, cookie: barber, form: { _csrf: barberToken } })).status, 404);
  // Even a direct database write can't give another business's photo to a team member.
  const [hugo] = await sql<{ id: string; tenant_id: string }[]>`select id, tenant_id from staff where name = 'Rui Matos'`;
  await assert.rejects(sql`update staff set photo_file = ${file} where id = ${hugo.id}`, /staff_photo_media/);

  // In use: refused with an explanation. Once replaced, it can go, file included.
  const inUse = await call('POST', `/admin/media/${mareMedia.id}/delete`, { cookie, form: { _csrf: token } });
  assert.equal(inUse.status, 409);
  assert.match(inUse.text, /está a ser usada \(no site publicado\)/);
  await call('POST', '/admin/site?s=look', { cookie, form: { _csrf: token, template: 'classic', font: 'serif', palette: 'salvia', logo_file: '', cover_file: jpg.file } });
  await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token } });
  const del = await call('POST', `/admin/media/${mareMedia.id}/delete`, { cookie, form: { _csrf: token } });
  assert.equal(del.status, 303);
  assert.equal((await call('GET', url)).status, 404, 'the stored file is gone');
});

test('photos: team photos come from the library; the gallery shows chosen photos in order', async () => {
  const cookie = await login('localhost', 'demo@reservo.pt', 'mare-demo-2026');
  const token = await csrf('localhost', cookie);
  const a = JSON.parse((await upload('localhost', cookie, token, makePng(10, 10))).text) as { file: string };
  const b = JSON.parse((await upload('localhost', cookie, token, makePng(12, 10))).text) as { file: string };

  const [ines] = await sql<{ id: string }[]>`select id from staff where tenant_id = ${tenantId} and name = 'Inês Carvalho'`;
  const form = (await call('GET', `/admin/team/${ines.id}`, { cookie })).text;
  assert.match(form, new RegExp(`name="photo_file" value="${a.file}"`));

  await call('POST', '/admin/site?s=gallery', { cookie, form: {
    _csrf: token, [`show_${a.file}`]: 'on', [`order_${a.file}`]: '2', [`alt_pt_${a.file}`]: 'Sala <grande>',
    [`show_${b.file}`]: 'on', [`order_${b.file}`]: '1', [`alt_pt_${b.file}`]: 'Óleos',
    show_ffffffffffffffffffffffffffffffff_jpg: 'on',
  } });
  await call('POST', '/admin/site/publish', { cookie, form: { _csrf: token } });
  const home = (await call('GET', '/')).text;
  const ia = home.indexOf(a.file), ib = home.indexOf(b.file);
  assert.ok(ib > 0 && ia > ib, 'gallery in the chosen order');
  assert.match(home, /alt="Sala &lt;grande&gt;"/);

  await applyClient(parseClientSpec(JSON.parse(await readFile(DEMO_FILE, 'utf8'))), { overwriteSite: true, baseDir: CLIENTS_DIR });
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
