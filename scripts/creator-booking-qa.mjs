// Disposable synthetic tenants only. Worker and email delivery must be disabled.
// OUT=/tmp/evidence node scripts/creator-booking-qa.mjs slug-one slug-two
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const port = process.env.PORT || '3423';
assert(/^\d+$/.test(port) && Number(port) > 0 && Number(port) <= 65535);
const teamHome = process.env.QA_TEAM_HOME === '1';
const queue = process.argv.slice(2);
assert(process.env.OUT && queue.length && queue.every((s) => /^[a-z0-9][a-z0-9-]*$/.test(s)));
// A single client may only create 8 bookings each 10 minutes. Use both local interfaces.
const browser = await chromium.launch();
const v4 = new Set(queue.slice(8));
async function run(slug) {
  const dir = join(process.env.OUT, slug);
  await mkdir(dir, { recursive: true });
  const base = 'http://' + slug + '.localhost:' + port;
  const p = await browser.newPage({
    ...(v4.has(slug) ? { proxy: { server: 'http://127.0.0.1:' + port, bypass: '<-loopback>' } } : {}),
    locale: 'pt-PT',
    reducedMotion: 'reduce',
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  p.setDefaultTimeout(5500);
  const errors = [],
    result = { slug, errors, stages: [] };
  const shot = async (label, fullPage = false) => {
    await p.evaluate(() => document.fonts.ready);
    if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
      errors.push(label + ' overflows');
    await p.screenshot({ path: join(dir, 'booking-' + label + '.jpg'), fullPage, quality: 80 });
    result.stages.push(label);
  };
  p.on('pageerror', (e) => errors.push(e.name));
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname.split('/')[1]);
  });
  await p.route('**/*', (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== base) return route.abort();
    if (url.pathname === '/api/bookings' && req.postDataJSON().payment !== 'none') return route.abort();
    return route.continue();
  });
  const click = (s) => p.locator(s).first().click();
  try {
    await p.goto(base + '/');
    if (teamHome) assert(!(await p.content()).includes('Rua Fictícia QA 472'));
    await click('a[href="/marcar"]:visible');
    await p.waitForSelector('#booking-data', { state: 'attached' });
    const data = JSON.parse(await p.textContent('#booking-data'));
    assert.equal(data.online, false);
    if (teamHome) {
      assert(!(await p.content()).includes('Rua Fictícia QA 472'));
      assert.equal(data.staff.length, 2);
    }
    result.services = data.services.length;
    result.staff = data.staff.length;
    result.cancelHours = data.cancelHours;
    result.paymentMode = data.paymentMode;
    await shot('services');
    const categories = p.locator('.book-jump a');
    if (await categories.count()) {
      result.reducedMotionScroll = await p.evaluate(
        () => getComputedStyle(document.documentElement).scrollBehavior,
      );
      if (result.reducedMotionScroll === 'smooth') errors.push('Category jumps ignore reduced motion');
      await categories.last().click();
      await p.waitForFunction(() => {
        const title = document.getElementById(location.hash.slice(1));
        if (!title) return false;
        const r = title.getBoundingClientRect();
        return document.elementFromPoint(r.left + 4, r.top + 3) === title;
      });
      await shot('category');
    }
    const chosen = data.services.find((s) => s.staff.length > 1) || data.services[0];
    await click('#service-' + chosen.id);
    const person = teamHome ? data.staff.find(s => s.name === 'Inês Pereira') : null;
    if (teamHome) assert(person && chosen.staff.includes(person.id) && chosen.staff.length > 1);
    if (chosen.staff.length > 1) {
      await shot('team');
      await click(person ? '#staff-' + person.id : 'button[id^="staff-"]:not(#staff-any)');
    }
    await p.waitForSelector('.slots .slot');
    const later = p.locator('.day[data-open=true]');
    await later.nth(2).waitFor();
    const day = await later.last().getAttribute('id');
    const slots = p.waitForResponse((r) => r.url().includes('/api/slots?') && r.url().includes(day.slice(4)));
    await later.last().click();
    await slots;
    await p.waitForSelector('.slots .slot');
    await shot('availability');
    await click('.slots .slot');
    await p.fill('#f-name', 'Cliente Fictício');
    await p.fill('#f-phone', '910000000');
    await p.fill('#f-email', 'cliente@booking.example');
    await p.check('#f-privacy');
    await shot('details', true);
    await click('#book-confirm');
    const confirmed = '.ticket[data-status="confirmed"]';
    await p.waitForSelector(confirmed);
    const facts = () => p.innerText('.ticket-facts');
    const before = await facts();
    assert(before.includes(chosen.name));
    if (person) {
      assert(before.includes(person.name));
      assert((await p.innerText('body')).includes('Rua Fictícia QA 472'));
    }
    await shot('confirmed', true);
    await p.reload();
    assert.equal(await facts(), before);
    await click('.ticket a[href*="/alterar?"]');
    await p.locator('.move-days a').last().click();
    await shot('reschedule', true);
    await p.locator('.move-times a').last().click();
    await click('form.ticket-actions button');
    await p.waitForSelector(confirmed);
    await p.waitForURL(/alterado=1/);
    assert.notEqual(await facts(), before);
    if (person) assert((await facts()).includes(person.name));
    await shot('moved', true);
    p.once('dialog', (d) => d.dismiss());
    await click('.cancel-form button');
    await p.reload();
    await p.waitForSelector(confirmed);
    p.once('dialog', (d) => d.accept());
    await click('.cancel-form button');
    await p.waitForSelector('.ticket[data-status="cancelled"]');
    await shot('cancelled', true);
    await p.reload();
    await p.waitForSelector('.ticket[data-status="cancelled"]');
    await click('.ticket a[href="/marcar"]');
    await p.waitForSelector('#booking-app button');
    assert.deepEqual(errors, []);
    result.ok = true;
  } catch (e) {
    result.ok = false;
    result.failure = e.message.split('\n')[0].replace(/\?.*/, '');
    console.log(
      slug,
      e.stack
        .split('\n')
        .filter((l) => l.includes('creator-booking-qa.mjs'))
        .slice(0, 1),
    );
    await shot('failure', true).catch(() => {});
    process.exitCode = 1;
  } finally {
    await writeFile(join(dir, 'booking.json'), JSON.stringify(result, null, 2));
    console.log(slug, result.ok, result.services, result.staff, result.failure || '', errors);
    await p.close();
  }
}
try {
  await Promise.all(
    [1, 2].map(async () => {
      while (queue.length) await run(queue.shift());
    }),
  );
} finally {
  await browser.close();
}
