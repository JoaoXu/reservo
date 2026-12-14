// Visual QA (development only; Playwright is a devDependency and is not in
// the production image). Captures every target at phone, tablet and desktop
// widths, checks every target at nine widths for horizontal overflow, and
// writes a contact sheet to review.
//
//   npm run shots -- --label phase1               all targets, against http://localhost:3000
//   npm run shots -- --label phase1 --only mare   targets whose name contains "mare"
//   npm run shots -- --base http://localhost:3100 another port
//
// Needs a running app with the demo data (npm run seed:demo -- localhost --with-bookings).
// Output: .playwright-mcp/shots/<label>/ (index.html, report.json, one JPEG per target and width).
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

interface Target {
  name: string;
  /** Path on the host, e.g. "/marcar". */
  path: string;
  /** Host name the app routes on (sub-domains of localhost resolve to 127.0.0.1). */
  host: string;
  /** Sign in to the dashboard first. */
  login?: { email: string; password: string };
  /** Only the first screen (agenda-like pages are very long and repetitive). */
  viewportOnly?: boolean;
}

const DEMO_OWNER = { email: 'demo@reservo.pt', password: 'mare-demo-2026' };

/** What every phase reviews. Add targets as screens are built. */
const TARGETS: Target[] = [
  { name: 'home', host: 'localhost', path: '/' },
  { name: 'mare-booking', host: 'localhost', path: '/marcar' },
  { name: 'mare-policy', host: 'localhost', path: '/cancelamentos' },
  { name: 'esmalte', host: 'esmalte.localhost', path: '/' },
  { name: 'navalha', host: 'navalha.localhost', path: '/' },
  { name: 'fx-rita', host: 'unhas-da-rita.localhost', path: '/' },
  { name: 'fx-bela', host: 'estudio-bela.localhost', path: '/' },
  { name: 'fx-atelier', host: 'atelier-cabelo.localhost', path: '/' },
  { name: 'fx-bela-booking', host: 'estudio-bela.localhost', path: '/marcar' },
  { name: 'fam-editorial', host: 'casa-lume.localhost', path: '/' },
  { name: 'fam-noir', host: 'ferro.localhost', path: '/' },
  { name: 'fam-future', host: 'estudio-onze.localhost', path: '/' },
  { name: 'signup-1', host: 'app.localhost', path: '/criar/1' },
  { name: 'platform-home', host: 'app.localhost', path: '/' },
  { name: 'terms', host: 'app.localhost', path: '/termos' },
  { name: 'design-system', host: 'app.localhost', path: '/_design' },
  { name: 'admin-agenda', host: 'localhost', path: '/admin', login: DEMO_OWNER, viewportOnly: true },
  { name: 'admin-bookings', host: 'localhost', path: '/admin/bookings', login: DEMO_OWNER },
  { name: 'admin-services', host: 'localhost', path: '/admin/services', login: DEMO_OWNER },
  { name: 'admin-team', host: 'localhost', path: '/admin/team', login: DEMO_OWNER },
  { name: 'admin-customers', host: 'localhost', path: '/admin/customers', login: DEMO_OWNER },
  { name: 'admin-site', host: 'localhost', path: '/admin/site', login: DEMO_OWNER },
  { name: 'admin-page-home', host: 'localhost', path: '/admin/site/pages/home', login: DEMO_OWNER },
  { name: 'admin-media', host: 'localhost', path: '/admin/media', login: DEMO_OWNER },
  { name: 'admin-settings', host: 'localhost', path: '/admin/settings', login: DEMO_OWNER },
  { name: 'admin-booking-new', host: 'localhost', path: '/admin/bookings/new', login: DEMO_OWNER },
  { name: 'admin-more', host: 'localhost', path: '/admin/mais', login: DEMO_OWNER },
  { name: 'admin-phone', host: 'localhost', path: '/admin/telemovel', login: DEMO_OWNER },
  { name: 'admin-share', host: 'localhost', path: '/admin/partilhar', login: DEMO_OWNER },
];

const SHOT_WIDTHS = [390, 768, 1440];
const CHECK_WIDTHS = [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920];

function args(): { label: string; only: string; base: string; matrix: boolean } {
  const a = process.argv.slice(2);
  const get = (k: string, d: string) => { const i = a.indexOf(`--${k}`); return i >= 0 && a[i + 1] ? a[i + 1] : d; };
  return { label: get('label', 'latest'), only: get('only', ''), base: get('base', 'http://localhost:3000'), matrix: a.includes('--matrix') };
}

/** --matrix: every demo business in every design direction (development-only ?_dir= override). */
const DIRECTIONS = ['organic', 'soft', 'dark', 'editorial', 'minimal'];
const MATRIX: Target[] = [['mare', 'localhost'], ['navalha', 'navalha.localhost'], ['esmalte', 'esmalte.localhost'], ['rita', 'unhas-da-rita.localhost'], ['bela', 'estudio-bela.localhost'], ['atelier', 'atelier-cabelo.localhost']].flatMap(([name, host]) =>
  [...DIRECTIONS.map((d) => ({ name: `${name}-${d}`, host, path: `/?_dir=${d}` })), { name: `${name}-${'booking'}-minimal`, host, path: '/marcar?_dir=minimal' }]);

function urlFor(base: string, t: Target): string {
  const u = new URL(base);
  return `${u.protocol}//${t.host}${u.port ? `:${u.port}` : ''}${t.path}`;
}

/** Loads lazy images and waits for the page to settle, so screenshots are complete. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (const img of Array.from(document.images)) img.loading = 'eager';
    // Walk down the page so every lazy image starts loading, then wait for all of them.
    for (let y = 0; y < document.body.scrollHeight; y += Math.round(innerHeight * 0.8)) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); }
    scrollTo(0, 0);
    await Promise.all(Array.from(document.images).map((img) => img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 4000); })));
    await document.fonts.ready;
  });
  await page.waitForLoadState('networkidle').catch(() => {});
}

/** Elements that stick out past the right edge of the viewport (the page itself, or anything not in a scroll box). */
async function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > vw + 1) out.push(`page is ${document.documentElement.scrollWidth}px wide in ${vw}px`);
    const inScroller = (el: Element): boolean => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true;
      }
      return false;
    };
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.right <= vw + 1 || inScroller(el)) continue;
      const id = el.id ? `#${el.id}` : '';
      const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
      out.push(`${el.tagName.toLowerCase()}${id}${cls} right edge ${Math.round(r.right)}px`);
      if (out.length > 8) break;
    }
    return out;
  });
}

async function signIn(context: BrowserContext, base: string, t: Target): Promise<void> {
  const page = await context.newPage();
  await page.goto(urlFor(base, { ...t, path: '/admin/login' }));
  await page.fill('input[name=email]', t.login!.email);
  await page.fill('input[name=password]', t.login!.password);
  await Promise.all([page.waitForURL(/\/admin(?!\/login)/), page.click('button[type=submit]')]);
  await page.close();
}

async function main(): Promise<void> {
  const { label, only, base, matrix } = args();
  const dir = join('.playwright-mcp', 'shots', label);
  await mkdir(dir, { recursive: true });
  const browser: Browser = await chromium.launch();
  const report: { target: string; url: string; final: string; status: number | null; overflow: Record<number, string[]>; shots: string[] }[] = [];
  const contexts = new Map<string, BrowserContext>();

  for (const t of (matrix ? MATRIX : TARGETS).filter((x) => !only || x.name.includes(only))) {
    const key = t.login ? `${t.host}|login` : t.host;
    let context = contexts.get(key);
    if (!context) {
      context = await browser.newContext({ locale: 'pt-PT', timezoneId: 'Europe/Lisbon', deviceScaleFactor: 1 });
      if (t.login) await signIn(context, base, t);
      contexts.set(key, context);
    }
    const page = await context.newPage();
    const entry = { target: t.name, url: urlFor(base, t), final: '', status: null as number | null, overflow: {} as Record<number, string[]>, shots: [] as string[] };
    for (const width of CHECK_WIDTHS) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      const res = await page.goto(entry.url, { waitUntil: 'domcontentloaded' });
      entry.status ??= res?.status() ?? null;
      entry.final = page.url();
      await settle(page);
      const problems = await overflow(page);
      if (problems.length) entry.overflow[width] = problems;
      if (SHOT_WIDTHS.includes(width)) {
        const file = `${t.name}-${width}.jpg`;
        await page.screenshot({ path: join(dir, file), fullPage: !t.viewportOnly, type: 'jpeg', quality: 80 });
        entry.shots.push(file);
      }
    }
    await page.close();
    report.push(entry);
    const flag = Object.keys(entry.overflow).length ? `overflow at ${Object.keys(entry.overflow).join(', ')}px` : 'no overflow';
    console.log(`${t.name.padEnd(18)} ${String(entry.status).padEnd(4)} ${flag}`);
  }
  await browser.close();

  await writeFile(join(dir, 'report.json'), JSON.stringify(report, null, 2));
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const sheet = `<!doctype html><meta charset="utf-8"><title>Shots: ${esc(label)}</title>
<style>body{font:14px system-ui;margin:24px;background:#f4f4f2;color:#15171a}h2{margin:32px 0 8px}.row{display:flex;gap:16px;align-items:flex-start;overflow-x:auto}
figure{margin:0}img{display:block;border:1px solid #ddd;background:#fff}figcaption{margin-top:4px;color:#555}.bad{color:#a3241b}</style>
<h1>Shots: ${esc(label)}</h1>
${report.map((r) => `<h2>${esc(r.target)} <small>${r.status} ${esc(r.final)}</small></h2>
${Object.entries(r.overflow).map(([w, p]) => `<p class="bad">${w}px: ${esc(p.join('; '))}</p>`).join('')}
<div class="row">${r.shots.map((s) => `<figure><a href="${s}"><img src="${s}" width="${s.includes('-1440') ? 480 : s.includes('-768') ? 300 : 200}" loading="lazy"></a><figcaption>${esc(s)}</figcaption></figure>`).join('')}</div>`).join('\n')}`;
  await writeFile(join(dir, 'index.html'), sheet);
  console.log(`\nContact sheet: ${join(dir, 'index.html')}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
