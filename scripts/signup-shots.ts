// Visual QA of the sign-up (development only, like scripts/shots.ts). Walks
// /criar as a new owner would, on an iPhone (WebKit, touch) and on a computer
// (Chromium), with a screenshot of each page. It stops before publishing, so
// it only leaves an unpublished draft behind (drafts expire after 7 days).
//
//   node --disable-warning=ExperimentalWarning scripts/signup-shots.ts [--label phase5] [--base http://app.localhost:3000]
//
// Output: .playwright-mcp/shots/<label>/signup-*.png and a list of problems
// (horizontal overflow, a proposal not loading) on stdout; exits 1 on any.
import { chromium, devices, webkit, type Browser, type Page } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

function args(): { label: string; base: string } {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  return { label: get('--label') ?? 'signup', base: get('--base') ?? 'http://app.localhost:3000' };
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

async function flow(browser: Browser, base: string, dir: string, who: 'phone' | 'desktop'): Promise<void> {
  // WebKit doesn't resolve *.localhost, so the phone reaches the app through it as a proxy (the app reads the Host header).
  const origin = new URL(base);
  const proxy = { server: `http://127.0.0.1:${origin.port || 80}` };
  const context = await browser.newContext(who === 'phone' ? { ...devices['iPhone 13'], locale: 'pt-PT', proxy } : { viewport: { width: 1440, height: 900 }, locale: 'pt-PT' });
  const page = await context.newPage();
  const name = who === 'phone' ? 'Unhas da Joana' : 'Barbearia Central';
  await page.goto(`${base}/criar`);
  await shot(page, dir, `${who}-1-email`);
  await page.fill('input[name=email]', `${who}-${Date.now()}@signup.example`);
  await Promise.all([page.waitForURL(/\/criar\/2$/), page.click('button[type=submit]')]);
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
  if (who === 'phone') {
    // Swipe to the second proposal.
    await page.locator('.proposals').evaluate((el) => el.scrollBy({ left: 300, behavior: 'instant' }));
    await shot(page, dir, `${who}-3-proposals-swiped`);
  }
  await page.click('.nudges a >> nth=3'); // «Mais escuro»
  await page.waitForLoadState('load');
  await shot(page, dir, `${who}-3-darker`);
  await Promise.all([page.waitForURL(/\/criar\/4$/), page.click('.proposal >> nth=0 >> button[type=submit]')]);
  await shot(page, dir, `${who}-4-checklist`, true);
  await page.goto(`${base}/criar/servicos`);
  await page.click('.paste summary');
  await page.fill('textarea[name=list]', 'MÃOS\nGel 25€ 60min\nManicure simples - 12,50 €\nPÉS\nPedicure 1h30 30 euros');
  await page.click('button[name=action][value=paste]');
  await page.waitForLoadState('load');
  await shot(page, dir, `${who}-5-services-pasted`, true);
  await page.goto(`${base}/criar/local`);
  await shot(page, dir, `${who}-6-place`, true);
  await page.goto(`${base}/criar/equipa`);
  await shot(page, dir, `${who}-7-team`);
  await page.goto(`${base}/criar/fotos`);
  await shot(page, dir, `${who}-8-photos`);
  await page.goto(`${base}/criar/publicar`);
  await shot(page, dir, `${who}-9-publish`, true);
  await context.close();
}

async function main(): Promise<void> {
  const { label, base } = args();
  const dir = join('.playwright-mcp', 'shots', label);
  await mkdir(dir, { recursive: true });
  const wk = await webkit.launch();
  try { await flow(wk, base, dir, 'phone'); } finally { await wk.close(); }
  const ch = await chromium.launch();
  try { await flow(ch, base, dir, 'desktop'); } finally { await ch.close(); }
  if (problems.length) { console.log('\nProblems:'); for (const p of problems) console.log(`  - ${p}`); process.exitCode = 1; }
  else console.log('\nNo problems found.');
}

await main();
