// Accessibility audit (development only): runs axe-core (WCAG 2.0, 2.1 and 2.2,
// levels A and AA) on every kind of screen: business sites in each direction,
// booking, the customer's booking and its move, the sign-up, the editor, the
// dashboard and the platform home. Prints each violation with its impact and
// where; exits 1 on any serious or critical one.
//
//   DATABASE_URL=postgres://…/reservo node --disable-warning=ExperimentalWarning scripts/a11y.ts [--base http://localhost:3000]
import { chromium, type BrowserContext, type Page } from 'playwright';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { sql } from '../src/db.ts';
import { manageTokenFor } from '../src/domain/bookings.ts';

const base = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'http://localhost:3000';
const port = new URL(base).port || '80';
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const OWNER = { email: 'demo@reservo.pt', password: 'mare-demo-2026' };

interface Result { page: string; serious: number; lines: string[] }
const results: Result[] = [];

async function audit(page: Page, name: string): Promise<void> {
  await page.waitForLoadState('load');
  await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; impact: string; help: string; nodes: { target: string[] }[] }[] }> } }).axe;
    return axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
  });
  const lines = r.violations.map((v) => `${v.impact.padEnd(8)} ${v.id}: ${v.help} (${v.nodes.length}× e.g. ${v.nodes[0]?.target.join(' ')})`);
  const serious = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').length;
  results.push({ page: name, serious, lines });
  console.log(`${serious ? 'FAIL' : 'ok  '} ${name}${lines.length ? `\n      ${lines.join('\n      ')}` : ''}`);
}

async function signIn(ctx: BrowserContext): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(`${base}/admin/login`);
  await p.fill('input[name=email]', OWNER.email);
  await p.fill('input[name=password]', OWNER.password);
  await Promise.all([p.waitForURL(/\/admin(?!\/login)/), p.click('button[type=submit]')]);
  return p;
}

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-PT', bypassCSP: true });
  const p = await ctx.newPage();
  for (const dir of ['organic', 'soft', 'dark', 'editorial', 'minimal']) { await p.goto(`${base}/?_dir=${dir}`); await audit(p, `site (${dir})`); }
  for (const host of ['esmalte', 'navalha', 'unhas-da-rita', 'estudio-bela', 'atelier-cabelo']) { await p.goto(`http://${host}.localhost:${port}/`); await audit(p, `site ${host}`); }
  await p.goto(`${base}/marcar`); await audit(p, 'booking');
  const [b] = await sql<{ id: string; ref: string }[]>`select b.id, b.ref from bookings b join tenants t on t.id = b.tenant_id where t.slug = 'mare' and b.status = 'confirmed' and b.starts_at > now() + interval '30 hours' order by b.starts_at limit 1`;
  if (b) {
    await p.goto(`${base}/reserva/${b.ref}?t=${manageTokenFor(b.id)}`); await audit(p, 'customer booking page');
    await p.goto(`${base}/reserva/${b.ref}/alterar?t=${manageTokenFor(b.id)}`); await audit(p, 'customer move');
  }
  // The platform: home and the sign-up.
  const app = `http://app.localhost:${port}`;
  await p.goto(`${app}/`); await audit(p, 'platform home');
  await p.goto(`${app}/criar/1`); await audit(p, 'sign-up: email');
  await p.fill('input[name=email]', `a11y-${Date.now()}@signup.example`);
  await Promise.all([p.waitForURL(/\/criar\/2$/), p.click('button[type=submit]')]);
  await audit(p, 'sign-up: business');
  await p.fill('input[name=name]', 'Unhas da Joana'); await p.check('input[name=trade][value=unhas]');
  await p.fill('input[name=city]', 'Braga'); await p.fill('input[name=owner_name]', 'Joana'); await p.fill('input[name=phone]', '912345678');
  await Promise.all([p.waitForURL(/\/criar\/3$/), p.click('.sticky-actions button[type=submit]')]);
  await audit(p, 'sign-up: proposals');
  await Promise.all([p.waitForURL(/\/criar\/4$/), p.click('.proposal >> nth=0 >> button[type=submit]')]);
  await audit(p, 'sign-up: checklist');
  for (const step of ['servicos', 'equipa', 'fotos', 'local', 'publicar']) { await p.goto(`${app}/criar/${step}`); await audit(p, `sign-up: ${step}`); }
  await p.goto(`${app}/entrar`); await audit(p, 'sign in');

  // The owner: dashboard pages and the editor.
  const owner = await signIn(await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-PT', bypassCSP: true }));
  for (const path of ['/admin', '/admin/bookings', '/admin/bookings/new', '/admin/services', '/admin/team', '/admin/media', '/admin/customers', '/admin/settings', '/admin/mais', '/admin/telemovel', '/admin/partilhar', '/admin/account']) {
    await owner.goto(`${base}${path}`); await audit(owner, `dashboard ${path}`);
  }
  const desk = await signIn(await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-PT', bypassCSP: true }));
  await desk.goto(`${base}/admin/site/editor?s=hero`); await audit(desk, 'editor');
  await desk.goto(`${base}/admin`); await audit(desk, 'dashboard agenda (computer)');
} finally {
  await browser.close();
  await sql.end();
}
const failing = results.filter((r) => r.serious);
console.log(`\n${results.length} screens, ${failing.length} with serious or critical issues.`);
if (failing.length) process.exitCode = 1;
