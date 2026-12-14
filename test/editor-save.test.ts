import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

test('editor queues saves across sections and keeps later unsaved text', async (t) => {
  const browser = await chromium.launch().catch(() => null);
  if (!browser) return t.skip('Chromium unavailable');
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const posts: string[][] = [];
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const tokens = (n: number) => `<input type="hidden" name="draft" value="d${n}"><input type="hidden" name="rev" value="${n}">`;
  const forms = ['a', 'b'].map(id => `<section class="ed-section" data-for="${id}">
    <form class="ed-form" data-for="${id}" action="/save/${id}">${tokens(0)}
    <div class="ed-design"><summary><small></small></summary></div>
    <input name="f.title_pt"><button type="submit">Save</button></form></section>`).join('');
  await page.route('http://editor.test/**', async route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ contentType: 'text/html', body: req.url().endsWith('/preview') ? '<p>Preview</p>' :
      `<body data-tab="sections"><div class="ed-status"></div><button data-save-section></button><button data-open="publish"></button>
      <aside class="ed-panel">${forms}</aside><iframe class="ed-frame" src="/preview"></iframe></body>` });
    const data = new URLSearchParams(req.postData()!);
    const n = posts.push(['draft', 'rev', 'f.title_pt'].map(key => data.get(key)!));
    if (n === 1) await delayed;
    await route.fulfill({ contentType: 'text/html', body: tokens(n) });
  });
  await page.goto('http://editor.test/');
  await page.addScriptTag({ path: 'public/js/editor.js' });
  const a = page.locator('form[data-for=a]');
  const b = page.locator('form[data-for=b]');
  await a.locator('[name="f.title_pt"]').fill('first');
  await a.locator('button').click();
  await a.locator('[name="f.title_pt"]').fill('second');
  await a.locator('button').click();
  await b.locator('[name="f.title_pt"]').fill('third');
  await b.locator('button').click();
  await b.locator('[name="f.title_pt"]').fill('still typing');
  release();
  await page.waitForFunction(() => document.querySelector<HTMLInputElement>('[name=rev]')?.value === '3');
  assert.deepEqual(posts, [['d0', '0', 'first'], ['d1', '1', 'second'], ['d2', '2', 'third']]);
  assert.equal(await b.locator('[name="f.title_pt"]').inputValue(), 'still typing');
  assert.ok(await page.locator('[data-open=publish]').isDisabled());
});
