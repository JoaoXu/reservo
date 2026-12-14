// Visual QA of the site editor (development only, like scripts/shots.ts).
// Walks the editor as an owner would, on an iPhone (WebKit, touch) and on a
// computer (Chromium), and saves a screenshot of each state. Nothing is
// saved or published: it opens panels, taps sections and closes dialogs.
//
//   node --disable-warning=ExperimentalWarning scripts/editor-shots.ts [--label phase4] [--base http://localhost:3000]
//
// Needs a running app with the demo data. Output: .playwright-mcp/shots/<label>/editor-*.png
// and a list of problems (horizontal overflow, missing states) on stdout; exits 1 on any.
import { chromium, devices, webkit, type Browser, type Page } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const OWNER = { email: 'demo@reservo.pt', password: 'mare-demo-2026' };

function args(): { label: string; base: string } {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  return { label: get('--label') ?? 'editor', base: get('--base') ?? 'http://localhost:3000' };
}

const problems: string[] = [];

async function signIn(page: Page, base: string): Promise<void> {
  await page.goto(`${base}/admin/login`);
  await page.fill('input[name=email]', OWNER.email);
  await page.fill('input[name=password]', OWNER.password);
  await Promise.all([page.waitForURL(/\/admin(?!\/login)/), page.click('button[type=submit]')]);
}

async function openEditor(page: Page, base: string): Promise<void> {
  await page.goto(`${base}/admin/site/editor`);
  await page.frameLocator('.ed-frame').locator('[data-mc-section]').first().waitFor();
  await page.waitForTimeout(400);
}

async function overflow(page: Page, what: string): Promise<void> {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (wide > 1) problems.push(`${what}: page is ${wide}px wider than the screen`);
}

async function shot(page: Page, dir: string, name: string): Promise<void> {
  await page.waitForTimeout(450); // sheet and toast transitions
  await overflow(page, name);
  // The editor itself never scrolls (only its panel and the preview inside the frame do).
  if (page.url().includes('/admin/site/editor')) {
    const moved = await page.evaluate(() => window.scrollY + document.body.scrollTop + (document.querySelector('.ed-body')?.scrollTop ?? 0));
    if (moved) problems.push(`${name}: the editor page itself scrolled by ${moved}px`);
  }
  await page.screenshot({ path: join(dir, `editor-${name}.png`) });
  console.log(`  editor-${name}.png`);
}

// Exercise inline editing without persisting changes to the demo site.
async function inlineEdit(page: Page, dir: string, device: 'phone' | 'desktop'): Promise<void> {
  const frame = page.frameLocator('.ed-frame');
  const title = frame.locator('[data-mc-type="hero"] :is([data-mc-field="headline"], .hero-title)').first();
  const before = await title.innerText();
  if (device === 'phone') await title.tap();
  else await title.click();
  const editor = frame.locator('.mc-inline');
  const input = page.locator('.ed-section:visible [name="f.headline_pt"]');
  await editor.waitFor({ timeout: 3500 });
  const value = await input.inputValue({ timeout: 3500 });
  await editor.fill('Uma pausa junto ao rio');
  if (await input.inputValue() !== 'Uma pausa junto ao rio') problems.push(device + ': inline text not mirrored');
  await page.locator('[data-save-section]').waitFor();
  await shot(page, dir, device + '-inline');
  await editor.press('Escape');
  if (await input.inputValue() !== value || await title.innerText() !== before || await page.isVisible('[data-save-section]')) {
    problems.push(device + ': Escape did not restore the original state');
  }
}

async function phone(browser: Browser, base: string, dir: string): Promise<void> {
  const context = await browser.newContext({ ...devices['iPhone 13'], locale: 'pt-PT' });
  const page = await context.newPage();
  page.on('pageerror', (err) => problems.push(err.message));
  await signIn(page, base);
  await openEditor(page, base);
  if (await page.getAttribute('body', 'data-sheet') !== 'peek') problems.push('phone: the sheet does not start as a tab bar');
  await shot(page, dir, 'phone-peek');
  await inlineEdit(page, dir, 'phone');

  const frame = page.frameLocator('.ed-frame');
  const chips = await frame.locator('.mc-chip').count();
  if (!chips) problems.push('phone: no «Editar» chips on the sections');
  await frame.locator('[data-mc-type="services"] > .mc-chip').tap();
  await page.waitForSelector('body[data-sheet="open"]');
  if (await page.getAttribute('body', 'data-selected') === '') problems.push('phone: tapping a chip selected nothing');
  await shot(page, dir, 'phone-section');

  await page.locator('.ed-section:not([hidden]) .ed-back-outline').tap();
  await shot(page, dir, 'phone-outline');
  await page.locator('[role="tab"][data-tab="style"]').tap();
  await shot(page, dir, 'phone-style');
  await page.locator('.ed-grip').tap();
  if (await page.getAttribute('body', 'data-sheet') !== 'peek') problems.push('phone: the grip does not lower the sheet');
  await shot(page, dir, 'phone-lowered');
  await context.close();
}

async function desktop(browser: Browser, base: string, dir: string): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-PT' });
  const page = await context.newPage();
  page.on('pageerror', (err) => problems.push(err.message));
  await signIn(page, base);
  await openEditor(page, base);
  await shot(page, dir, 'desktop-outline');
  await inlineEdit(page, dir, 'desktop');
  await page.locator('.ed-section:visible .ed-design summary').click();
  await shot(page, dir, 'desktop-section-design');
  await page.frameLocator('.ed-frame').locator('[data-mc-type="about"]').click();
  await page.waitForSelector('.ed-section:not([hidden])');
  await shot(page, dir, 'desktop-about');
  await page.locator('.ed-section:not([hidden]) .ed-back-outline').click();
  await page.locator('.ed-list button[data-select]:not(.ed-insert)').first().click();
  const focal = page.locator('.ed-section:not([hidden]) .ed-focal').first();
  if (await focal.count()) { await focal.scrollIntoViewIfNeeded(); await shot(page, dir, 'desktop-hero-framing'); }
  else problems.push('desktop: the hero photo has no framing control');
  await page.locator('.ed-section:not([hidden]) .ed-back-outline').click();
  await page.locator('.ed-outline > [data-select="__add"]').click();
  await shot(page, dir, 'desktop-add');
  await page.locator('[role="tab"][data-tab="style"]').click();
  await shot(page, dir, 'desktop-style');
  await page.locator('[role="tab"][data-tab="business"]').click();
  await shot(page, dir, 'desktop-business');
  await page.locator('[data-device="phone"]').click();
  await shot(page, dir, 'desktop-phone-preview');
  if (await page.isEnabled('[data-open="publish"]')) {
    await page.click('[data-open="publish"]');
    await shot(page, dir, 'desktop-publish');
    await page.click('#publish [data-close]');
  }
  // The photo library's framing control, opened on the first photo.
  await page.goto(`${base}/admin/media`);
  await page.locator('.media-focal summary').first().click();
  await page.locator('.media-focal').first().scrollIntoViewIfNeeded();
  await shot(page, dir, 'media-framing');
  // Tablet width: the panel stays beside the preview, the top bar loses only the extras.
  await openEditor(page, base);
  await page.setViewportSize({ width: 820, height: 1180 });
  await shot(page, dir, 'tablet');
  await context.close();
}

async function main(): Promise<void> {
  const { label, base } = args();
  const dir = join('.playwright-mcp', 'shots', label);
  await mkdir(dir, { recursive: true });
  const wk = await webkit.launch();
  try { await phone(wk, base, dir); } finally { await wk.close(); }
  const ch = await chromium.launch();
  try { await desktop(ch, base, dir); } finally { await ch.close(); }
  if (problems.length) { console.log('\nProblems:'); for (const p of problems) console.log(`  - ${p}`); process.exitCode = 1; }
  else console.log('\nNo problems found.');
}

await main();
