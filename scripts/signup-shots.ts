// Visual QA of the sign-up (development only, like scripts/shots.ts). Walks
// /criar as a new owner would, on an iPhone (WebKit, touch) and on a computer
// (Chromium), with a screenshot of each page. It stops before publishing, so
// it only leaves an unpublished draft behind (drafts expire after 7 days).
//
//   node --disable-warning=ExperimentalWarning scripts/signup-shots.ts [--label phase5]
//
// Output: .playwright-mcp/shots/<label>/signup-*.png and a list of problems
// (horizontal overflow, a proposal not loading) on stdout; exits 1 on any.
import { withSignupInbox } from './signup-inbox.ts';
import { closeDb } from '../src/db.ts';
import { chromium, devices, webkit, type Browser, type Page } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

function args(): { label: string } {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  return { label: get('--label') ?? 'signup' };
}

const problems: string[] = [];

async function shot(page: Page, dir: string, name: string, full = false): Promise<void> {
  await page.waitForTimeout(300);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (wide > 1) problems.push(`${name}: page is ${wide}px wider than the screen`);
  await page.screenshot({ path: join(dir, `signup-${name}.png`), fullPage: full });
  console.log(`  signup-${name}.png`);
}

/** The three proposal frames loaded a real page (the business's name is in each). */
async function checkProposals(page: Page, name: string, who: string): Promise<void> {
  if (await page.locator('.creator').count()) {
    for (const link of await page.locator('.creator-picker .creator-options a').all()) {
      if (!await link.isVisible()) await page.click('.creator-more summary');
      await link.click();
      const text = await page.frameLocator('.creator-canvas iframe').locator('body').innerText();
      const playing = await page.frameLocator('.creator-canvas iframe').locator('main').evaluate(el =>
        el.getAnimations({ subtree: true }).filter(animation => animation instanceof CSSAnimation).length);
      assert.equal(playing, 0, 'every design should be immediately visible');
      if (!text.includes(name)) problems.push(`${who}: the preview is missing the business name`);
    }
    return;
  }
  // Off-screen proposals load when they come into view (loading="lazy"): swipe through, then back.
  await page.locator('.proposals').evaluate((el) => el.scrollBy({ left: el.scrollWidth, behavior: 'instant' }));
  await page.waitForTimeout(800);
  await page.locator('.proposals').evaluate((el) => el.scrollTo({ left: 0, behavior: 'instant' }));
  for (let i = 0; i < 3; i++) {
    const frame = page.frameLocator('.proposal iframe').nth(i);
    await frame.locator('body').waitFor({ timeout: 10_000 }).catch(() => problems.push(`${who}: proposal ${i + 1} did not load`));
    const text = await frame.locator('body').innerText().catch(() => '');
    if (!text.includes(name)) problems.push(`${who}: proposal ${i + 1} doesn’t show the business name`);
  }
}

async function flow(browser: Browser, base: string, dir: string, who: 'phone' | 'desktop', takeCode: () => string): Promise<void> {
  // WebKit doesn't resolve *.localhost, so the phone reaches the app through it as a proxy (the app reads the Host header).
  const origin = new URL(base);
  const proxy = { server: `http://127.0.0.1:${origin.port || 80}` };
  const context = await browser.newContext(who === 'phone' ? { ...devices['iPhone 13'], locale: 'pt-PT', proxy } : { viewport: { width: 1440, height: 900 }, locale: 'en-GB' });
  const page = await context.newPage();
  const name = who === 'phone' ? 'Unhas da Joana' : 'Barbearia Central';
  await page.goto(`${base}/criar/1?lang=${who === 'phone' ? 'pt' : 'en'}`);
  await shot(page, dir, `${who}-1-email`);
  await page.fill('input[name=email]', `${who}-${Date.now()}@signup.example`);
  await page.click('.wizard-form button[type=submit]');
  await page.waitForSelector('input[name=code]');
  await shot(page, dir, `${who}-1-code`);
  await page.fill('input[name=code]', takeCode());
  await Promise.all([page.waitForURL(/\/criar\/2$/), page.click('.wizard-form button[type=submit]')]);
  await shot(page, dir, `${who}-2-business`, true);
  await page.fill('input[name=name]', name);
  await page.check(`input[name=trade][value=${who === 'phone' ? 'unhas' : 'barbearia'}]`);
  await page.fill('input[name=city]', 'Braga');
  await page.fill('input[name=owner_name]', 'Joana Silva');
  await page.fill('input[name=phone]', '912 345 678');
  await Promise.all([page.waitForURL(/\/criar\/3$/), page.click('.sticky-actions button[type=submit]')]);
  await page.waitForLoadState('load');
  await checkProposals(page, name, who);
  await shot(page, dir, `${who}-3-proposals`);
  if (await page.locator('.creator').count()) {
    if (!await page.locator('.creator-more').evaluate(el => el.hasAttribute('open'))) await page.click('.creator-more summary');
    await page.click('.creator-more a >> nth=1');
    await page.locator('.creator-palettes a').last().click();
    if (who === 'desktop') {
      await page.click('.creator-device a:last-child');
      assert.equal(await page.frameLocator('.creator-canvas iframe').locator('body').evaluate(el => el.ownerDocument.defaultView!.innerWidth), 390);
    }
    const selected = new URL(page.url()).search;
    await page.click('.creator-stage header > a');
    await page.click('.preview-bar a');
    assert.equal(new URL(page.url()).search, selected);
    await page.click('.creator-photos');
    await page.click('.sticky-actions button');
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, '/criar/3' + selected);
    await shot(page, dir, `${who}-3-other-theme`);
    await page.click('.creator-stage button[type=submit]');
  } else {
  if (who === 'phone') {
    // Swipe to the second proposal.
    await page.locator('.proposals').evaluate((el) => el.scrollBy({ left: 300, behavior: 'instant' }));
    await shot(page, dir, `${who}-3-proposals-swiped`);
  }
  await page.click('.nudges a >> nth=3'); // «Mais escuro»
  await page.waitForLoadState('load');
  await shot(page, dir, `${who}-3-darker`);
  await Promise.all([page.waitForURL(/\/criar\/4$/), page.click('.proposal >> nth=0 >> button[type=submit]')]);
  }
  await shot(page, dir, `${who}-4-checklist`, true);
  await page.goto(`${base}/criar/servicos`);
  await page.click('.paste summary');
  await page.fill('textarea[name=list]', 'MÃOS\nGel 25€ 60min\nManicure simples - 12,50 €\nPÉS\nPedicure 1h30 30 euros');
  await page.click('button[name=action][value=paste]');
  await page.waitForLoadState('load');
  await shot(page, dir, `${who}-5-services-pasted`, true);
  const first = page.locator('.service-row').first();
  const second = page.locator('.service-row').nth(1);
  await first.locator('.service-remove').click();
  await second.locator('[name^=price_]').fill('oops');
  await page.click('.sticky-actions button');
  assert.equal(await first.locator('.grow').isVisible(), false);
  assert.equal(await second.locator('[name^=price_]').inputValue(), 'oops');
  assert.ok(await second.locator('.field-error').count());
  await first.locator('.service-remove').click();
  await second.locator('[name^=price_]').fill('');
  await page.click('.sticky-actions button');
  assert.ok(await second.locator('.field-error').isVisible());
  await second.locator('[name^=price_]').fill('15');
  await page.click('.service-add');
  const added = page.locator('.service-row.is-new:visible').last();
  await added.locator('[name^=name_]').fill('QA service');
  await added.locator('[name^=duration_]').fill('30');
  await added.locator('[name^=price_]').fill('20');
  await page.click('.sticky-actions button');
  await page.waitForURL(/\/criar\/4(?:\?|$)/);
  await page.goto(`${base}/criar/servicos`);
  assert.ok(await page.locator('.service-row .grow input').evaluateAll(xs => xs.some(x => (x as HTMLInputElement).value === 'QA service')));
  await page.goto(`${base}/criar/local`);
  await shot(page, dir, `${who}-6-place`, true);
  await page.locator('[name=place]').last().check();
  await page.fill('[name=postal_code]', 'bad');
  await page.click('.sticky-actions button');
  assert.equal(await page.locator('[name=postal_code]').inputValue(), 'bad');
  await page.fill('[name=postal_code]', '4700-001');
  await page.click('.sticky-actions button');
  await page.waitForURL(/\/criar\/4(?:\?|$)/);
  await page.goto(`${base}/criar/local`);
  assert.ok(await page.locator('[name=place]').last().isChecked());
  await page.goto(`${base}/criar/equipa`);
  await shot(page, dir, `${who}-7-team`);
  if (who === 'phone') {
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: viewport.height });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'opening hours fit at 320px');
    await page.setViewportSize(viewport);
  }
  await page.fill('[name=person_1]', 'Ana Silva');
  await page.check('[name=scope_0][value=some]');
  await page.locator('[name^=svc_0_]').first().check();
  await page.fill('[name=from_1]', '18:00');
  await page.fill('[name=to_1]', '09:00');
  await page.check('[name=open_1]');
  await page.click('.sticky-actions button');
  assert.ok(await page.locator('.hours-edit .field-error').isVisible());
  await page.fill('[name=from_1]', '09:00');
  await page.fill('[name=to_1]', '17:00');
  await page.click('.sticky-actions button');
  await page.waitForURL(/\/criar\/4(?:\?|$)/);
  await page.goto(`${base}/criar/equipa`);
  assert.ok(await page.locator('[name^=svc_0_]').first().isChecked());
  const removePerson = page.locator('.person-row > .removal-ui button').first();
  await removePerson.click();
  assert.ok(await page.locator('.person-row.is-removed').count());
  await removePerson.click();
  await page.goto(`${base}/criar/servicos`);
  await page.fill('[name=name_0]', 'Renamed service');
  await page.click('.sticky-actions button');
  await page.waitForURL(/\/criar\/4(?:\?|$)/);
  await page.goto(`${base}/criar/equipa`);
  const assigned = page.locator('[name^=svc_0_]:checked');
  assert.equal(await assigned.count(), 1);
  assert.equal(await assigned.inputValue(), 'Renamed service');
  assert.ok(await page.locator('[name=scope_1][value=all]').isChecked());
  await page.goto(`${base}/criar/fotos`);
  await shot(page, dir, `${who}-8-photos`);
  await page.setInputFiles('[name=cover]', 'public/img/home/casa-editorial-pt-wide.webp');
  await page.click('[name=again]');
  const photo = page.locator('.media-card');
  await photo.locator('.removal-btn').click();
  assert.ok(await photo.locator('.removal-status').isVisible());
  await photo.locator('.removal-btn').click();
  assert.ok(await photo.locator('img').isVisible());
  await photo.locator('.removal-btn').click();
  await page.click('[name=again]');
  assert.equal(await photo.count(), 0);
  await page.goto(`${base}/criar/publicar`);
  await shot(page, dir, `${who}-9-publish`, true);
  await page.locator('.slug-ok').waitFor();
  await page.fill('[name=slug]', 'sample-');
  await page.locator('.js-slug-status.field-error').waitFor();
  await page.fill('[name=slug]', '');
  assert.equal(await page.locator('.slug-ok,.js-slug-status.field-error').count(), 0);
  await context.close();
}

async function main(): Promise<void> {
  const { label } = args();
  const dir = join('.playwright-mcp', 'shots', label);
  await mkdir(dir, { recursive: true });
  const wk = await webkit.launch();
  try { await withSignupInbox((base, code) => flow(wk, base, dir, 'phone', code)); } finally { await wk.close(); }
  const ch = await chromium.launch();
  try { await withSignupInbox((base, code) => flow(ch, base, dir, 'desktop', code)); } finally { await ch.close(); }
  if (problems.length) { console.log('\nProblems:'); for (const p of problems) console.log(`  - ${p}`); process.exitCode = 1; }
  else console.log('\nNo problems found.');
}

try { await main(); } finally { await closeDb(); }
