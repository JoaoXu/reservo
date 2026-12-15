import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { chromium } from 'playwright';

type Job = { id: string; status: string; message: string; proposals?: { n: number; name: string }[] };
const job = (status: string, message: string, name?: string): Job =>
  ({ id: 'j1', status, message, ...(name ? { proposals: [{ n: 0, name }] } : {}) });

function gate() {
  let release!: () => void;
  const opened = new Promise<void>(resolve => { release = resolve; });
  return { opened, release };
}

const tokens = (n: number) => `<input type="hidden" name="draft" value="d${n}"><input type="hidden" name="rev" value="${n}">`;
const HTML = `<!doctype html><html lang="en"><body data-tab="style"><div class="ed-status">Draft</div>
  <button data-save-section></button><button data-open="publish">Publish</button>
  <button role="tab" data-tab="style">Style</button><button role="tab" data-tab="business">Business</button>
  <aside class="ed-panel">
    <div class="ed-pane" data-pane="style"><section class="ed-ai" data-ai="generate" data-view="View" data-use="Use" data-discard="Discard" data-cancel="Cancel" data-failed="Failed">
      <form action="/admin/site/ai/generate"><input type="hidden" name="_csrf" value="c"><button type="submit">Generate</button></form>
      <p class="ed-ai-status" hidden></p><div class="ed-ai-result" hidden></div></section></div>
    <div class="ed-pane ed-pane-form" data-pane="business" hidden>
      <form action="/save">${tokens(0)}<input name="name"><button type="submit">Save</button></form></div>
  </aside><iframe class="ed-frame" src="/preview"></iframe></body></html>`;

// `answer` gives the job returned by each AI request; it may wait on a gate.
async function open(t: TestContext, answer: (path: string) => Promise<Job> | Job) {
  const browser = await chromium.launch().catch(() => null);
  if (!browser) { t.skip('Chromium unavailable'); return null; }
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const calls: string[] = [];
  await page.route('http://editor.test/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/admin/site/ai/')) {
      calls.push(path);
      return route.fulfill({ json: await answer(path) });
    }
    await route.fulfill({ contentType: 'text/html', body: path === '/preview' ? '<p>Preview</p>' : path === '/save' ? tokens(1) : HTML });
  });
  await page.goto('http://editor.test/');
  for (const file of ['editor', 'editor-ai']) await page.addScriptTag({ path: `public/js/${file}.js` });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  return {
    page, calls, button,
    status: page.locator('.ed-ai-status'),
    results: page.locator('[data-proposal]'),
    tab: (name: string) => page.getByRole('tab', { name }).click(),
    src: () => page.locator('.ed-frame').getAttribute('src'),
    // Lets a held answer go, then gives the page time to handle it.
    async settle(held: { release: () => void }, path: string) {
      const response = page.waitForResponse(r => new URL(r.url()).pathname === path);
      held.release();
      await (await response).finished();
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 50)));
    },
  };
}

const GENERATE = '/admin/site/ai/generate', POLL = '/admin/site/ai/jobs/j1', CANCEL = `${POLL}/cancel`;

test('unsaved changes block AI generation, preview and apply', async (t) => {
  const held = gate();
  const e = await open(t, async () => { await held.opened; return job('done', 'Ready', 'Calm'); });
  if (!e) return;
  const name = e.page.locator('[name=name]');
  await e.tab('Business');
  await name.fill('first');
  await e.tab('Style');
  await e.button('Generate').click();
  assert.equal(await e.status.textContent(), 'Save your changes before using AI.');
  assert.deepEqual(e.calls, []);

  await e.tab('Business');
  await e.button('Save').click();
  await e.page.waitForFunction(() => !document.body.hasAttribute('data-editor-dirty'));
  await e.tab('Style');
  await e.button('Generate').click();
  await e.tab('Business');
  await name.fill('typed while generating');
  await e.tab('Style');
  await e.settle(held, GENERATE);
  const refused = 'You have unsaved changes. Save them, then ask the AI again.';
  assert.equal(await e.results.count(), 1);
  assert.equal(await e.status.textContent(), refused);
  await e.button('View').click();
  await e.button('Use').click();
  assert.equal(await e.status.textContent(), refused);
  assert.equal(await e.src(), '/preview');
  assert.deepEqual(e.calls, [GENERATE]);
});

test('a save during generation discards the late result', async (t) => {
  const held = gate();
  const e = await open(t, async () => { await held.opened; return job('done', 'Ready', 'Calm'); });
  if (!e) return;
  await e.button('Generate').click();
  await e.tab('Business');
  await e.page.locator('[name=name]').fill('new');
  await e.button('Save').click();
  await e.page.waitForFunction(() => !document.body.hasAttribute('data-editor-dirty'));
  await e.tab('Style');
  await e.settle(held, GENERATE);
  assert.equal(await e.status.textContent(), 'Draft updated. Ask again for a new preview.');
  assert.equal(await e.results.count(), 0);
  assert.equal(await e.src(), '/preview');
  assert.ok(await e.button('Generate').isEnabled());
});

test('a result that arrives on another tab waits, and leaving the tab ends its preview', async (t) => {
  const held = gate();
  const e = await open(t, async () => { await held.opened; return job('done', 'Ready', 'Calm'); });
  if (!e) return;
  await e.button('Generate').click();
  await e.tab('Business');
  await e.settle(held, GENERATE);
  assert.equal(await e.results.count(), 1);
  assert.equal(await e.src(), '/preview');
  assert.ok(await e.button('Publish').isEnabled());

  await e.tab('Style');
  await e.button('View').click();
  assert.equal(await e.src(), '/preview?ai=j1&n=0');
  assert.equal(await e.results.getAttribute('aria-pressed'), 'true');
  assert.ok(await e.button('Publish').isDisabled());

  await e.tab('Business');
  assert.equal(await e.src(), '/preview');
  assert.equal(await e.results.getAttribute('aria-pressed'), 'false');
  assert.ok(await e.button('Publish').isEnabled());
});

for (const lateFirst of [true, false]) {
  test(`a poll answered ${lateFirst ? 'before' : 'after'} the cancel reply is ignored`, async (t) => {
    const poll = gate(), cancel = gate();
    const e = await open(t, async (path) => {
      if (path === POLL) { await poll.opened; return job('done', 'Late', 'Late'); }
      // Late first: the job had finished before the cancel reached the server.
      if (path === CANCEL) { await cancel.opened; return lateFirst ? job('done', 'Finished', 'Finished') : job('cancelled', 'Cancelled'); }
      return job('running', 'Working');
    });
    if (!e) return;
    const polled = e.page.waitForRequest(r => new URL(r.url()).pathname === POLL);
    await e.button('Generate').click();
    await polled;
    await e.button('Cancel').click();
    if (lateFirst) {
      await e.settle(poll, POLL);
      assert.equal(await e.results.count(), 0);
      assert.equal(await e.status.textContent(), 'Working');
      await e.settle(cancel, CANCEL);
    } else {
      await e.settle(cancel, CANCEL);
      await e.settle(poll, POLL);
    }
    // A job that finished first is offered, but never opened by itself.
    assert.equal(await e.status.textContent(), lateFirst ? 'Finished' : 'Cancelled');
    assert.equal(await e.results.count(), lateFirst ? 1 : 0);
    assert.equal(await e.src(), '/preview');
    assert.ok(await e.button('Generate').isEnabled());
    assert.deepEqual(e.calls, [GENERATE, POLL, CANCEL]);
  });
}

test('a temporary poll failure retries the same job without a new generation', async (t) => {
  const e = await open(t, async path => path === GENERATE ? job('running','Working') : job('done','Ready','Muse'));
  if (!e) return;
  await e.page.route('**' + POLL, route => route.abort(), {times:1});
  await e.button('Generate').click();
  await e.page.getByText('Reconnecting…').waitFor();
  await e.button('View').waitFor();
  assert.equal(await e.status.textContent(), 'Ready');
  assert.deepEqual(e.calls, [GENERATE, POLL]);
});
