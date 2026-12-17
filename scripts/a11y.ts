// Accessibility audit (development only): runs axe-core (WCAG 2.0, 2.1 and 2.2,
// levels A and AA) on every kind of screen: business sites in each direction
// and (with SITE_FAMILIES_ENABLED on in the app) each design family, booking,
// the customer's booking and its move, the sign-up, the editor, the dashboard
// and the platform home. Prints each violation with its impact and where.
//
// A screen only counts once it is the one that was meant: an error response, a
// redirect (to the login, say), another business or missing content is a
// failure, never an audit of whatever page came back. Exits 1 on any of those
// and on any serious or critical violation.
//
// Needs the app running locally with the demo businesses, freshly seeded (the
// sample bookings are for the next two days):
//   npm run seed:demo -- localhost --with-bookings --fixtures
//   DATABASE_URL=postgres://…/reservo node --disable-warning=ExperimentalWarning scripts/a11y.ts [--base http://localhost:3000]
import { chromium, type BrowserContext, type BrowserContextOptions, type Page, type Response } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { withSignupInbox } from './signup-inbox.ts';
import { config } from '../src/config.ts';
import { sql } from '../src/db.ts';
import { manageTokenFor } from '../src/domain/bookings.ts';
import { DIRECTIONS } from '../src/domain/design.ts';
import { FAMILIES } from '../src/domain/families.ts';
import { DEMO_STYLES } from './demo-styles.ts';
import { DEMO } from './seed-demo.ts';

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/;
const base = new URL(process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'http://localhost:3000');
// It signs in, leaves a sign-up draft and reads bookings: local demo data only.
if (!LOCAL.test(base.hostname) || !LOCAL.test(new URL(config.databaseUrl).hostname)) throw new Error('The audit only runs against a local app and a local database.');
/** A business's address, or the platform's (app), on the app being audited. */
const host = (name: string) => `${base.protocol}//${name}.localhost${base.port ? `:${base.port}` : ''}`;
const app = host('app'), mare = host(DEMO.slug);
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const SEED = 'npm run seed:demo -- localhost --with-bookings --fixtures';

interface Result { page: string; failed: boolean }
const results: Result[] = [];

function fail(name: string, reason: string): void {
  results.push({ page: name, failed: true });
  console.log(`FAIL ${name}\n      ${reason}`);
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err)).split('\n')[0];

// --- The right page ---------------------------------------------------------
/** The last document each page loaded, to know the status behind what is on screen (after a form too). */
const documents = new WeakMap<Page, Response>();

async function open(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('response', (r) => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) documents.set(page, r); });
  return page;
}

interface Screen {
  url: string;
  /** Something only this screen has. */
  has: string;
  /** Text the page's title must include (the business's name). */
  title?: string;
  /** Anything else to wait for or check; throws when the screen is wrong. */
  ready?: (page: Page) => Promise<unknown>;
}

/** Why the page on screen isn't `want`, or null when it is. Paths only: queries hold booking tokens. */
async function wrongPage(page: Page, want: Screen): Promise<string | null> {
  await page.waitForLoadState('load');
  const at = new URL(page.url()), meant = new URL(want.url);
  const status = documents.get(page)?.status() ?? 0;
  if (status < 200 || status >= 400) return `HTTP ${status || 'status unknown'} at ${at.host}${at.pathname}`;
  if (at.origin + at.pathname !== meant.origin + meant.pathname) return `landed on ${at.host}${at.pathname} instead of ${meant.host}${meant.pathname}`;
  try { await page.locator(want.has).first().waitFor({ state: 'attached', timeout: 10_000 }); } catch { return `${at.host}${at.pathname} has no ${want.has}`; }
  if (want.title && !(await page.title()).includes(want.title)) return `${at.host}${at.pathname} is not ${want.title}’s page`;
  try { await want.ready?.(page); } catch (err) { return message(err); }
  return null;
}

/** Audits the page on screen, once it is the one expected. */
async function audit(page: Page, name: string, want: Screen): Promise<void> {
  const wrong = await wrongPage(page, want);
  if (wrong) return fail(name, wrong);
  await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; impact: string; help: string; nodes: { target: string[] }[] }[] }> } }).axe;
    return axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
  });
  const lines = r.violations.map((v) => `${v.impact.padEnd(8)} ${v.id}: ${v.help} (${v.nodes.length}× e.g. ${v.nodes[0]?.target.join(' ')})`);
  const failed = r.violations.some((v) => v.impact === 'serious' || v.impact === 'critical');
  results.push({ page: name, failed });
  console.log(`${failed ? 'FAIL' : 'ok  '} ${name}${lines.length ? `\n      ${lines.join('\n      ')}` : ''}`);
}

async function visit(page: Page, name: string, want: Screen): Promise<void> {
  try { await page.goto(want.url); } catch (err) { return fail(name, message(err)); }
  await audit(page, name, want);
}

/** Presses a form's button and waits for the page it leads to. */
async function submit(page: Page, button: string, path: string): Promise<void> {
  try {
    await Promise.all([page.waitForURL((u) => u.pathname === path), page.click(button)]);
  } catch {
    throw new Error(`the form did not lead to ${path}: HTTP ${documents.get(page)?.status()} at ${new URL(page.url()).pathname}`);
  }
}

/** One area of the product: if it can't go on, that is a failure and the next area is still audited. */
async function part(name: string, run: () => Promise<void>): Promise<void> {
  try { await run(); } catch (err) { fail(`${name} (stopped early)`, message(err)); }
}

// --- The demo businesses ------------------------------------------------------
/** What a demo's client file says its site is: its name and design. */
function fixture(slug: string): { name: string; look: string } {
  const dir = join(import.meta.dirname, '..', 'clients');
  const file = [join(dir, `${slug}.json`), join(dir, 'fixtures', `${slug}.json`)].find((f) => existsSync(f));
  if (!file) throw new Error(`no client file for ${slug}`);
  const c = JSON.parse(readFileSync(file, 'utf8')) as { name: string; site: { family?: string; direction?: string } };
  return { name: c.name, look: c.site.family ? `fam-${c.site.family}` : `dir-${c.site.direction}` };
}

/** Each one must exist as a demo, so no real business in the local database is ever opened. */
async function requireDemos(slugs: string[]): Promise<void> {
  const rows = await sql<{ slug: string }[]>`select slug from tenants where status = 'demo' and slug in ${sql(slugs)}`;
  const missing = slugs.filter((s) => !rows.some((r) => r.slug === s));
  if (missing.length) throw new Error(`Missing demo businesses: ${missing.join(', ')}. Run: ${SEED}`);
}

const LEGACY_SITES = ['esmalte', 'navalha', 'unhas-da-rita', 'estudio-bela', 'atelier-cabelo'];
/** Published on a design family (schema 3). Casa Lume is also shown in every family. */
const FAMILY_SITES = ['casa-lume', 'ferro', 'estudio-onze'];

const browser = await chromium.launch();
/** Reduced motion: the audit reads the finished page, not a half-faded entrance. */
const context = (width: number, height: number, more: BrowserContextOptions = {}) =>
  browser.newContext({ viewport: { width, height }, locale: 'pt-PT', timezoneId: 'Europe/Lisbon', reducedMotion: 'reduce', bypassCSP: true, ...more });

try {
  await requireDemos([DEMO.slug, ...LEGACY_SITES]);
  const p = await open(await context(390, 844));

  // The platform's home says whether the running app has the design families on.
  await visit(p, 'platform home', { url: `${app}/`, has: 'body.home #precos' });
  const families = (await p.locator('body.home-families').count()) > 0;
  console.log(`     design families are ${families ? 'on' : 'off'} in the app`);
  if (process.env.SITE_FAMILIES_ENABLED && config.siteFamiliesEnabled !== families) fail('SITE_FAMILIES_ENABLED', `it is ${process.env.SITE_FAMILIES_ENABLED} here but the app has the families ${families ? 'on' : 'off'}`);
  if (families) await requireDemos(FAMILY_SITES);

  const home = fixture(DEMO.slug);
  await part('sites', async () => {
    if (families) await visit(p, 'site mare', { url: mare + '/', has: 'body.home.fam-sereno', title: home.name });
    for (const dir of DIRECTIONS) await visit(p, `site (${dir})`, { url: `${mare}/?_dir=${dir}`, has: `body.home.dir-${dir}`, title: home.name });
    for (const slug of [...LEGACY_SITES, ...(families ? FAMILY_SITES : [])]) {
      const f = fixture(slug);
      const style = families && DEMO_STYLES.find(s => s.slug === slug);
      await visit(p, `site ${slug}`, { url: `${host(slug)}/`, has: `body.home.${style ? "fam-" + style.family : f.look}`, title: f.name });
    }
    if (families) {
      const lume = fixture('casa-lume');
      for (const family of FAMILIES) await visit(p, `site (family ${family})`, { url: `${host('casa-lume')}/?_fam=${family}`, has: `body.home.fam-${family}`, title: lume.name });
    }
  });

  // The booking page is drawn by its script: wait for the first step.
  await part('booking', async () => {
    await visit(p, 'booking', { url: `${mare}/marcar`, has: 'body.booking #booking-app > *', title: home.name });
    if (families) await visit(p, 'booking (family)', { url: `${host('casa-lume')}/marcar`, has: 'body.booking.fam #booking-app > *', title: fixture('casa-lume').name });
  });

  const [b] = await sql<{ id: string; ref: string; customer_id: string; service_id: string; staff_id: string; day: string }[]>`
    select b.id, b.ref, b.customer_id, b.service_id, b.staff_id, to_char(b.starts_at at time zone t.timezone, 'YYYY-MM-DD') as day
    from bookings b join tenants t on t.id = b.tenant_id
    where t.slug = ${DEMO.slug} and t.status = 'demo' and b.status = 'confirmed' and b.starts_at > now() + interval '30 hours'
    order by b.starts_at, b.ref limit 1`;
  if (!b) fail('screens about a booking', `no confirmed booking more than 30 hours ahead. Run: ${SEED}`);
  else {
    await part('customer booking', async () => {
      const token = manageTokenFor(b.id);
      await visit(p, 'customer booking page', { url: `${mare}/reserva/${b.ref}?t=${token}`, has: '.ticket[data-status="confirmed"]', title: home.name });
      await visit(p, 'customer move', { url: `${mare}/reserva/${b.ref}/alterar?t=${token}`, has: '.ticket.move', title: home.name });
    });
  }

  // The sign-up, as far as the page to publish (an unpublished draft is left behind; drafts expire after 7 days).
  await part('sign-up', () => withSignupInbox(async (app, takeCode) => {
    const name = 'Unhas da Joana';
    const step = (path: string) => `${app}/criar/${path}`;
    const next = '.sticky-actions button[type=submit]';
    await visit(p, 'sign-up: email', { url: step('1'), has: '.wizard-form input[name=email]' });
    await p.fill('.wizard-form input[name=email]', `a11y-${Date.now()}@signup.example`);
    await p.click(next);
    await audit(p, 'sign-up: verify email', { url: step('1'), has: 'input[name=code]' });
    await p.fill('input[name=code]', takeCode());
    await submit(p, next, '/criar/2');
    await audit(p, 'sign-up: business', { url: step('2'), has: '.wizard-form input[name=trade]' });
    await p.fill('input[name=name]', name); await p.check('input[name=trade][value=unhas]');
    await p.fill('input[name=city]', 'Braga'); await p.fill('input[name=owner_name]', 'Joana'); await p.fill('input[name=phone]', '912345678');
    await submit(p, next, '/criar/3');
    // With the families on, one large preview (.creator); without them, three proposals.
    await audit(p, 'sign-up: proposals', {
      url: step('3'), has: '.creator-stage, .proposal',
      ready: async (page) => {
        const text = await page.frameLocator('.creator-canvas iframe, .proposal:first-child iframe').locator('body').textContent();
        if (!text?.includes(name)) throw new Error('the preview of the new site doesn’t show the business’s name');
      },
    });
    const creator = (await p.locator('.creator-stage').count()) > 0;
    await submit(p, creator ? '.creator-stage button[type=submit]' : '.proposal >> nth=0 >> button[type=submit]', '/criar/4');
    await audit(p, 'sign-up: checklist', { url: step('4'), has: '.signup-checklist' });
    for (const s of ['servicos', 'equipa', 'fotos', 'local', 'publicar']) await visit(p, `sign-up: ${s}`, { url: step(s), has: `.wizard-form[action^="/criar/${s}"]` });
  }));
  await visit(p, 'sign in', { url: `${app}/entrar`, has: 'form[action="/entrar"]' });

  // The owner: dashboard pages on a phone, the editor on both.
  await part('dashboard', async () => {
    const phone = await context(390, 844);
    const owner = await open(phone);
    const login: Screen = { url: `${mare}/admin/login`, has: '.login input[name=password]' };
    await visit(owner, 'dashboard login', login);
    await owner.fill('input[name=email]', DEMO.email);
    await owner.fill('input[name=password]', DEMO.password);
    await submit(owner, '.login button[type=submit]', '/admin');

    const screens: [string, string][] = [
      ['/admin', '.desk-week'], ['/admin/bookings', '.booking-tabs'], ['/admin/bookings/new', '.js-new-booking'],
      ['/admin/customers', '.cl-search'], ['/admin/services', '.adm-head'], ['/admin/services/new', 'form[action="/admin/services/new"]'],
      ['/admin/team', 'h1'], ['/admin/team/new', 'form[action="/admin/team/new"]'], ['/admin/time-off', 'form[action="/admin/time-off"]'],
      ['/admin/media', 'h1'], ['/admin/site', '.page-list'], ['/admin/site?s=history', 'h1'],
      ['/admin/faturacao', '.inv-note'], ['/admin/billing', '.bill-now'],['/admin/settings', 'form[action^="/admin/settings"]'],
      ['/admin/mais', '.more-list'], ['/admin/telemovel', 'h1'], ['/admin/partilhar', 'h1'], ['/admin/account', 'form[action="/admin/account/password"]'],
    ];
    for (const [path, has] of screens) await visit(owner, `dashboard ${path}`, { url: `${mare}${path}`, has: `body.signed-in #main ${has}` });
    if (b) {
      const about: [string, string, string][] = [
        ['a day with bookings', `/admin?date=${b.day}`, '.day-list .day-who'],
        ['a day by person', `/admin?date=${b.day}&view=grid`, '.desk-grid .agenda-item'],
        ['a booking', `/admin/bookings/${b.id}`, '.detail-grid'],
        ['a booking’s invoicing', `/admin/faturacao?booking=${b.id}`, '.inv-note'],
        ['a client', `/admin/customers?client=${b.customer_id}`, '.cl-item[open]'],
        ['a service', `/admin/services/${b.service_id}`, `form[action="/admin/services/${b.service_id}"]`],
        ['a team member', `/admin/team/${b.staff_id}`, `form[action="/admin/team/${b.staff_id}"]`],
      ];
      for (const [name, path, has] of about) await visit(owner, `dashboard: ${name}`, { url: `${mare}${path}`, has: `body.signed-in #main ${has}` });
    }

    // The same session on a computer: sign-ins are rate limited.
    const desk = await open(await context(1440, 900, { storageState: await phone.storageState() }));
    const editor = (query: string, has: string): Screen => ({
      url: `${mare}/admin/site/editor${query}`, has,
      ready: (page) => page.frameLocator('.ed-frame').locator('[data-mc-section]').first().waitFor(),
    });
    const pane = (tab: string) => `body.ed .ed-pane[data-pane="${tab}"]:not([hidden])`;
    await visit(desk, 'editor', editor('?s=hero', pane('sections')));
    await visit(desk, 'editor: style', editor('?tab=style', `${pane('style')}${families ? ' .ed-themes' : ''}`));
    await visit(desk, 'editor: business', editor('?tab=business', pane('business')));
    await visit(owner, 'editor (phone)', editor('', pane('sections')));
    await visit(desk, 'dashboard agenda (computer)', { url: `${mare}/admin`, has: 'body.signed-in #main .desk-week' });
  });
} finally {
  await browser.close();
  await sql.end();
}
const failing = results.filter((r) => r.failed);
console.log(`\n${results.length} screens, ${failing.length} failed (serious or critical issues, or not the screen expected).`);
if (failing.length) process.exitCode = 1;
