import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

test('signup AI: delayed status after cancellation cannot restore the old job', async (t) => {
  const browser = await chromium.launch().catch(() => null);
  if (!browser) return t.skip('Chromium is unavailable');
  t.after(() => browser.close());
  const page = await browser.newPage();
  const running = { id: 'first', status: 'running', message: 'Working' };
  const requestIds: string[] = [];
  let releasePoll!: () => void;
  const poll = new Promise<void>(resolve => { releasePoll = resolve; });
  await page.route('http://signup.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html', body: `
        <section data-ai-signup data-cancel="Cancel">
          <form action="/criar/ia/gerar"><button type="submit">Generate</button></form>
          <p class="ai-signup-status"></p><ol class="ai-signup-result"></ol>
        </section>` });
    }
    if (path.endsWith('/gerar')) {
      const fields = new URLSearchParams(route.request().postData() ?? '');
      requestIds.push(fields.get('request_id')!);
      if (requestIds.length === 1) return route.fulfill({ status: 502, body: 'Bad gateway' });
    }
    if (path.endsWith('/cancelar')) {
      return route.fulfill({ json: { ...running, status: 'cancelled', message: 'Cancelled' } });
    }
    if (path.endsWith('/first')) await poll;
    return route.fulfill({ json: running });
  });
  await page.goto('http://signup.test/');
  await page.addScriptTag({ path: 'public/js/signup-ai.js' });
  const generate = page.getByText('Generate', { exact: true });
  const pending = page.waitForRequest('**/criar/ia/first');
  await generate.click();
  await generate.click();
  await pending;
  assert.ok(requestIds[0]);
  assert.deepEqual(requestIds, [requestIds[0], requestIds[0]]);
  await page.getByText('Cancel', { exact: true }).click();
  await page.getByText('Cancelled', { exact: true }).waitFor();
  const finished = page.waitForEvent('requestfinished', r => r.url().endsWith('/first'));
  releasePoll();
  await finished;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.locator('.ai-signup-status').innerText(), 'Cancelled');
  assert.ok(await generate.isEnabled());
});
