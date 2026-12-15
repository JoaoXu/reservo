import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

test('owner availability clears stale times, ignores late failures and offers retry', async (t) => {
  const browser = await chromium.launch().catch(() => null);
  if (!browser) return t.skip('Chromium unavailable');
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  await page.route('http://desk.test/**', async route => {
    if (!route.request().url().includes('/api/slots')) return route.fulfill({ contentType: 'text/html', body: `
      <form class="js-new-booking"><input name="staff"><input name="service" value="s">
      <input class="js-slot-input" name="date" type="date" value="2027-01-02">
      <input name="time" type="time"><div class="slot-suggest" data-error="Unavailable" data-retry="Retry" data-loading="Loading"></div></form>` });
    const n = ++calls;
    if (n === 2) await delayed;
    if (n === 2 || n === 4) return route.fulfill({ status: 503 });
    return route.fulfill({ json: { slots: [{ time: n === 1 ? '10:00' : '14:30' }] } });
  });
  await page.goto('http://desk.test/');
  await page.addScriptTag({ path: 'public/js/admin-booking.js' });
  await page.getByText('10:00').click();
  assert.equal(await page.inputValue('[name=time]'), '10:00');
  const pending = page.waitForRequest(/01-03/);
  await page.fill('[name=date]', '2027-01-03');
  await pending;
  assert.equal(await page.inputValue('[name=time]'), '');
  assert.equal(await page.locator('button').count(), 0);
  await page.fill('[name=date]', '2027-01-04');
  await page.getByText('14:30').waitFor();
  const late = page.waitForResponse(/01-03/);
  release();
  await late;
  await page.getByText('14:30').click();
  await page.fill('[name=date]', '2027-01-05');
  await page.getByText('Retry').click();
  await page.getByText('14:30').click();
  assert.equal(await page.inputValue('[name=time]'), '14:30');
});
