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

test('style saves keep unsaved copy and reject a stale redirect with valid-looking tokens', async (t) => {
  const browser = await chromium.launch().catch(() => null);
  if (!browser) return t.skip('Chromium unavailable');
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(4000);
  const tokens = (rev: number) => `<input type="hidden" name="draft" value="d"><input type="hidden" name="rev" value="${rev}">`;
  const posted: string[] = [];
  await page.route('http://editor.test/**', async route => {
    const req = route.request(), url = new URL(req.url());
    if (req.method() === 'POST') {
      posted.push(new URLSearchParams(req.postData()!).get('rev')!);
      // Simulate the final 200 response after the native handler redirects.
    }
    const result = url.searchParams.get('ok');
    return route.fulfill({contentType:'text/html',body: result ? tokens(result === 'look' ? 1 : 2) : url.pathname === '/preview' ? 'Preview' :
      `<body data-tab="sections" data-stale="Stale draft" data-reload="Reload">
      <div class="ed-status"></div><button data-save-section></button><button data-open="publish"></button>
      <aside class="ed-panel"><button class="ed-grip"></button>
      <button role="tab" data-tab="sections">Sections</button><button role="tab" data-tab="style">Style</button>
      <div class="ed-pane" data-pane="sections"><section class="ed-section" data-for="hero">
        <form class="ed-form" data-for="hero">${tokens(0)}<div class="ed-design"><summary><small></small></summary></div>
        <input name="f.title_pt"></form></section></div>
      <div class="ed-pane" data-pane="style"><form class="th-form" action="/editor?ok=look">${tokens(0)}
        <div class="ed-error" hidden><ul class="ed-problems"></ul></div><button type="submit">Save</button>
      </form></div></aside><iframe class="ed-frame" src="/preview"></iframe></body>` });
  });
  await page.goto('http://editor.test/');
  await page.addScriptTag({path:'public/js/editor.js'});
  await page.fill('[name="f.title_pt"]','Still editing');
  await page.click('[role=tab][data-tab=style]');
  assert.equal(await page.getAttribute('.ed-grip','aria-expanded'),'true');
  await page.click('.th-form button');
  await page.waitForSelector('.th-form [name=rev][value="1"]',{state:'attached'});
  assert.equal(await page.inputValue('[name="f.title_pt"]'),'Still editing');
  assert.ok(await page.isVisible('[role=tab][data-unsaved]'));
  assert.ok(await page.isDisabled('[data-open=publish]'));
  await page.locator('.th-form').evaluate(form => form.setAttribute('action','/editor?ok=stale'));
  await page.click('.th-form button');
  await page.waitForSelector('.ed-error a');
  assert.match(await page.innerText('.ed-error'),/Stale draft/);
  assert.equal(await page.inputValue('.th-form [name=rev]'),'1');
  assert.deepEqual(posted,['0','1']);
});
