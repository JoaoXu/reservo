// Keyboard, focus and day-strip checks for the booking flow (development only;
// Playwright is a devDependency). It runs public/js/booking.js and base.css on
// a synthetic page with made-up answers: no server, database, payment or
// delivery is involved, and any request it does not know is refused.
//
//   node scripts/booking-flow-qa.ts
import { chromium, type Page } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tb, type MsgKey } from '../src/lib/i18n.ts';

const pub = join(import.meta.dirname, '..', 'public');
const js = await readFile(join(pub, 'js/booking.js'), 'utf8');
const css = await readFile(join(pub, 'css/site/base.css'), 'utf8');

const TODAY = '2026-12-16', LATER = '2026-12-22', TYPED = '2026-12-23';
const day = (n: number) => new Date(Date.UTC(2026, 11, 16 + n)).toISOString().slice(0, 10);
const keys = [...new Set([...js.matchAll(/'((?:book|field|hero|services)\.[a-z_.]+)'/g)].map((m) => m[1]))] as MsgKey[];
const text = Object.fromEntries(keys.map((k) => [k, tb('pt', 'massage', k, { hours: 24 })]));
const service = (id: string, name: string, staff: string[]) => ({ id, name, description: 'Descrição', category: 'Massagens', duration: 60, price: 6000, priceLabel: '60 €', due: 1500, dueLabel: '15 €', staff });
const data = {
  locale: 'pt', tz: 'Europe/Lisbon', today: TODAY, lastDay: day(60), paymentMode: 'deposit', online: true, payAtStudio: true,
  services: [service('s1', 'Relaxamento', ['a', 'b']), service('s2', 'Terapêutica', ['a', 'b']), service('s3', 'Pedras quentes', ['a'])],
  staff: [{ id: 'a', name: 'Ana', title: '' }, { id: 'b', name: 'Bia', title: '' }], preset: {}, text,
};
const page$ = `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>QA</title><style>${css}</style></head>
<body class="booking"><main><section class="book"><h1>Marcar</h1><div id="booking-app" class="book-app" aria-live="polite"></div>
<script type="application/json" id="booking-data">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script></section></main><script src="/booking.js"></script></body></html>`;

interface Api { delay: number; failSlots: boolean; posts: Record<string, unknown>[]; reply: { status: number; json: unknown } | null }

async function open(page: Page): Promise<Api> {
  const api: Api = { delay: 0, failSlots: false, posts: [], reply: null };
  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/marcar') return route.fulfill({ contentType: 'text/html', body: page$ });
    if (u.pathname === '/booking.js') return route.fulfill({ contentType: 'text/javascript', body: js });
    if (u.pathname === '/api/bookings') {
      api.posts.push(route.request().postDataJSON());
      return api.reply ? route.fulfill(api.reply) : route.abort();
    }
    if (u.pathname !== '/api/days' && u.pathname !== '/api/slots') return route.abort();
    const fail = u.pathname === '/api/slots' && api.failSlots;
    if (api.delay) await new Promise((r) => setTimeout(r, api.delay));
    if (fail) return route.abort();
    if (u.pathname === '/api/slots') {
      const d = u.searchParams.get('date')!;
      return route.fulfill({ json: { date: d, slots: ['10:00', '15:00'].map((label) => ({ start: `${d}T${label}:00.000Z`, label, staff: ['a'] })) } });
    }
    const from = u.searchParams.get('from')!;
    return route.fulfill({ json: u.searchParams.get('next') ? { from, next: from } : { from, days: Array.from({ length: 14 }, (_, i) => day(i)) } });
  });
  await page.goto('http://booking-qa.invalid/marcar');
  return api;
}

const focusId = (page: Page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName || '');
const step = (page: Page, n: number) => page.waitForSelector(`.step[data-step="${n}"][data-state="open"]`);
const loaded = (page: Page) => page.waitForSelector('.slots .slot');
const settle = (page: Page) => page.waitForTimeout(150);
const pressedInView = (page: Page) => page.evaluate(() => {
  const s = document.querySelector('.days')!.getBoundingClientRect(), d = document.querySelector('.day[aria-pressed="true"]')!.getBoundingClientRect();
  return d.left >= s.left - 1 && d.right <= s.right + 1;
});

async function run(page: Page): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = await open(page);

  // Service: every choice is reachable before choosing one; then the next step has focus.
  assert.equal(await focusId(page), 'BODY', 'loading the page moves no focus');
  await page.locator('#service-s1').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  assert.equal(await focusId(page), 'service-s2');
  await step(page, 0);
  await page.keyboard.press('Enter');
  await step(page, 1);
  assert.equal(await focusId(page), 'step-title-1');
  assert.equal(await page.getByRole('button', { name: `${text['book.change']}: ${text['book.step_service']}` }).count(), 1);
  await page.locator('#staff-b').focus();
  await page.keyboard.press('Enter');
  await step(page, 2); await loaded(page); await settle(page);
  assert.equal(await focusId(page), 'step-title-2');

  // Day strip: the chosen day and focus survive slow answers; the page does not scroll.
  api.delay = 250;
  await page.locator(`#day-${LATER}`).focus();
  const y = await page.evaluate(() => scrollY);
  await page.keyboard.press('Enter');
  assert.ok(await pressedInView(page), 'chosen day in view while loading');
  await loaded(page); await page.waitForTimeout(400);
  assert.ok(await pressedInView(page), 'chosen day in view after loading');
  assert.equal(await page.locator('.day[aria-pressed="true"]').getAttribute('id'), `day-${LATER}`);
  assert.equal(await focusId(page), `day-${LATER}`);
  assert.equal(await page.evaluate(() => scrollY), y, 'the page itself does not scroll');
  assert.match(await page.locator('#booking-status').innerText(), /2 horários livres/);

  // Date field: a picked date applies at once and keeps focus. A typed one waits for Enter.
  await page.locator('#date-field').fill(day(8));
  await loaded(page);
  assert.equal(await focusId(page), 'date-field');
  await page.locator('#date-field').press('ArrowUp');
  const typed = await page.locator('#date-field').inputValue();
  assert.notEqual(typed, day(8));
  assert.equal(await page.locator('.day[aria-pressed="true"]').getAttribute('id'), `day-${day(8)}`, 'typing does not redraw');
  await page.keyboard.press('Enter');
  await settle(page);
  // The first segment is the day or the month, depending on the browser's language: either applies or is refused.
  const applied = await page.locator('#date-field').inputValue();
  assert.equal(applied, typed >= TODAY && typed <= data.lastDay ? typed : day(8));
  assert.equal(await focusId(page), 'date-field');

  // Failed times: an alert, and focus is kept somewhere useful when trying again.
  api.delay = 0; api.failSlots = true;
  await page.locator('#date-field').fill(TYPED);
  await page.waitForSelector('.slots-failed');
  api.failSlots = false;
  await page.locator('#slots-retry').focus();
  await page.keyboard.press('Enter');
  await loaded(page);
  assert.equal(await focusId(page), `day-${TYPED}`);
  await page.locator('.slot').first().focus();
  await page.keyboard.press('Enter');
  await step(page, 3);
  assert.equal(await focusId(page), 'step-title-3');

  // Details: the first invalid field has focus and its error; correcting it clears the error.
  const go = () => page.locator('#book-continue').click();
  await go();
  assert.equal(await focusId(page), 'f-name');
  assert.equal(await page.locator('#f-name').getAttribute('aria-describedby'), 'h-name');
  await page.locator('#f-name').fill('Cliente Teste');
  assert.equal(await page.locator('#f-name').getAttribute('aria-invalid'), null);
  assert.equal(await page.locator('#h-name').count(), 0);
  await page.locator('#f-phone').fill('910000000');
  assert.equal(await page.locator('#h-phone').innerText(), text['book.phone_hint'], 'the hint comes back');
  await page.locator('#f-email').fill('cliente@example.com');
  await go();
  assert.equal(await focusId(page), 'f-privacy');
  await page.locator('#f-privacy').check();
  assert.equal(await page.locator('#h-privacy').count(), 0);
  assert.equal(await page.getByRole('link', { name: /Política de privacidade/ }).count(), 1);
  await page.locator('#f-note').fill('Uma nota');
  await go();
  assert.equal(await focusId(page), 'f-health');
  await page.locator('#f-note').fill('');
  assert.equal(await page.locator('#h-health').count(), 0, 'no stale consent error');
  await go();
  await step(page, 4);
  assert.equal(await focusId(page), 'step-title-4');

  // Payment: arrows move between the choices and keep focus; a failed request says so.
  assert.equal(await page.getByRole('radiogroup', { name: text['book.step_pay'] }).count(), 1);
  await page.locator('#pay-online').focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await focusId(page), 'pay-studio');
  assert.ok(await page.locator('#pay-studio').isChecked());
  await page.locator('#book-confirm').click();
  await page.waitForSelector('#form-error');
  assert.equal(await focusId(page), 'form-error');
  // Refused by the server: back to the details, on the field it named.
  api.reply = { status: 422, json: { error: 'fields', fields: { phone: text['field.invalid'] } } };
  await page.locator('#book-confirm').click();
  await step(page, 3);
  assert.equal(await focusId(page), 'f-phone');
  await go(); await step(page, 4);
  // Taken meanwhile: back to the times, with the reason in focus.
  api.reply = { status: 409, json: { error: 'slot_unavailable', message: text['book.err.slot_unavailable'] } };
  await page.locator('#book-confirm').click();
  await step(page, 2); await loaded(page);
  assert.equal(await focusId(page), 'form-error');
  assert.equal(api.posts.length, 3);
  assert.equal(api.posts[2].payment, 'studio');
  assert.equal(api.posts[2].service, 's2');
  assert.equal(api.posts[2].staff, 'b');

  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
  assert.deepEqual(errors, []);
}

const browser = await chromium.launch();
let failed = 0;
for (const [width, height] of [[390, 844], [1440, 900]]) {
  const page = await browser.newPage({ viewport: { width, height }, locale: 'pt-PT', reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  try { await run(page); console.log(`ok   ${width}px`); } catch (err) { failed++; console.error(`FAIL ${width}px`, err); }
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
