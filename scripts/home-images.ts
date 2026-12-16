// --tour captures the demo dashboard and customer booking steps in both languages.
// Use --showcase after seeding with SITE_FAMILIES_ENABLED=true for the three live previews and editor views.
// Development: takes the pictures on the platform home page from the real
// product, so the page shows what owners and customers actually get (no
// illustrations). Writes public/img/home/*.webp: by default the product's
// screens (Maré), with --families the three designs of the first screen
// (Casa Lume).
//
// These pictures are public, so only the fictional demos are ever captured: a
// local app and database, businesses exactly as their client files describe
// them, and only the customers scripts/seed-demo.ts invents. Anything else
// stops the run. Files are written together at the end, so a run that stops
// changes none of them.
//
// Needs the app running locally with the demos freshly seeded (the sample
// bookings are for the next two days, and the pictures show those dates):
//   npm run seed:demo -- localhost --with-bookings --fixtures
//   DATABASE_URL=postgres://…/reservo node --disable-warning=ExperimentalWarning scripts/home-images.ts [--families] [--base http://localhost:3000]
import { chromium, type BrowserContext, type BrowserContextOptions, type Page } from 'playwright';
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../src/config.ts';
import { sql } from '../src/db.ts';
import { manageTokenFor } from '../src/domain/bookings.ts';
import { parseClientSpec } from '../src/domain/provision.ts';
import { draftVersion, publishedVersion } from '../src/domain/sites.ts';
import { DEMO, DEMO_FILE } from './seed-demo.ts';

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/;
const base = new URL(process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'http://localhost:3000');
if (config.isProd || !LOCAL.test(base.hostname) || !LOCAL.test(new URL(config.databaseUrl).hostname)) throw new Error('Pictures are only taken from a local app and a local database.');
const OUT = join(import.meta.dirname, '..', 'public', 'img', 'home');
const LUME_FILE = join(import.meta.dirname, '..', 'clients', 'fixtures', 'casa-lume.json');
const SEED = 'npm run seed:demo -- localhost --with-bookings --fixtures';

/** The customers seed-demo.ts books for. Keep the same: anyone else in the agenda may be a real person. */
const PEOPLE = new Map([
  ['Sofia Martins', '+351912000101'], ['Emma Clarke', '+447700900456'], ['João Pereira', '+351913000202'], ['Lukas Becker', '+491512345678'],
  ['Beatriz Costa', '+351914000303'], ['Marta Ribeiro', '+351915000404'], ['Chloé Dubois', '+33612345678'], ['Tiago Almeida', '+351916000505'],
]);

// --- Only the demos ---------------------------------------------------------
interface Demo { id: string; name: string; origin: string }

const reseed = (why: string) => new Error(`${why} No picture was changed. Recreate the demos (this deletes their local data) and try again: ${SEED}`);

/** The demo in `file`, as long as the database holds it just as the file describes it. */
async function demo(file: string): Promise<Demo> {
  const spec = parseClientSpec(JSON.parse(await readFile(file, 'utf8')));
  const [t] = await sql<{ id: string; name: string }[]>`select id, name from tenants where slug = ${spec.slug} and status = 'demo'`;
  if (spec.status !== 'demo' || !t || t.name !== spec.name) throw reseed(`${spec.name} isn’t set up as a demo.`);
  const [published, draft, services, staff] = await Promise.all([
    publishedVersion(t.id), draftVersion(t.id),
    sql<{ name: string }[]>`select name_pt as name from services where tenant_id = ${t.id} and active`,
    sql<{ name: string }[]>`select name from staff where tenant_id = ${t.id} and active`,
  ]);
  if (!published || !['tenant:apply', 'demo:style'].includes(published.created_by ?? '') || draft) throw reseed(`${spec.name}’s site was edited in the dashboard.`);
  const same = (rows: { name: string }[], names: string[]) => rows.map((r) => r.name).sort().join('\n') === [...names].sort().join('\n');
  if (!same(services, spec.services.map((s) => s.name_pt)) || !same(staff, spec.staff.map((s) => s.name))) throw reseed(`${spec.name}’s services or team aren’t the ones in its client file.`);
  return { id: t.id, name: t.name, origin: `${base.protocol}//${spec.slug}.localhost${base.port ? `:${base.port}` : ''}` };
}

/** The app must serve the business that was checked: its photos' addresses hold its id. */
async function checkServed(page: Page, d: Demo): Promise<void> {
  if (!(await page.content()).includes(`/t/${d.id}/`)) throw new Error(`The app doesn’t show the ${d.name} in this database. Check DATABASE_URL, or wait 30 seconds if you just seeded it. No picture was changed.`);
}

/** Maré's coming days, without those where anyone but the invented customers has a booking. */
async function sampleBookings(d: Demo): Promise<{ booking: { id: string; ref: string }; day: string }> {
  const rows = await sql<{ id: string; ref: string; day: string; name: string; phone: string; movable: boolean }[]>`
    select b.id, b.ref, to_char(b.starts_at at time zone 'Europe/Lisbon', 'YYYY-MM-DD') as day, c.name, c.phone,
      (b.status = 'confirmed' and b.starts_at > now() + interval '30 hours') as movable
    from bookings b join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
    where b.tenant_id = ${d.id} and b.status <> 'cancelled'
      and b.starts_at >= (date_trunc('day', now() at time zone 'Europe/Lisbon') + interval '1 day') at time zone 'Europe/Lisbon'
    order by b.starts_at, b.ref`;
  const days = new Map<string, number>();
  for (const r of rows) days.set(r.day, (days.get(r.day) ?? 0) + 1);
  for (const r of rows) if (PEOPLE.get(r.name) !== r.phone) days.delete(r.day);
  // The busiest day, the earliest of equals.
  const day = [...days].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  const booking = rows.find((r) => r.movable && days.has(r.day));
  if (!day || !booking) throw reseed(`${d.name} has no coming day with only the sample bookings.`);
  return { booking, day };
}

// --- Pictures -----------------------------------------------------------------
const pictures = new Map<string, Buffer>();

async function save(page: Page, name: string, width: number): Promise<void> {
  await page.waitForTimeout(500);
  const png = await page.screenshot({ type: 'png', animations: 'disabled' });
  pictures.set(name, await sharp(png).resize({ width }).webp({ quality: 82 }).toBuffer());
  console.log(`  ${name}`);
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('load');
  // Only the images in the first screen: lazy ones further down never load, and aren't in the picture.
  const broken = await page.evaluate(async () => {
    const images = Array.from(document.images).filter((i) => i.loading !== 'lazy');
    await Promise.race([
      Promise.all(images.map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
    await document.fonts.ready;
    // Closed panels may hold images that aren't there yet: only those on show count.
    return images.filter((i) => i.getAttribute('src') && i.getClientRects().length && (!i.complete || !i.naturalWidth)).length;
  });
  if (broken) throw new Error(`${new URL(page.url()).pathname}: ${broken} image(s) did not load`);
}

/** Opens an address and waits for `has`; an error page or a redirect (to the login, say) is never captured. */
async function go(page: Page, address: string, has: string): Promise<void> {
  const res = await page.goto(address);
  const at = new URL(page.url()), meant = new URL(address);
  if (!res || res.status() >= 400 || at.origin + at.pathname !== meant.origin + meant.pathname) throw new Error(`${meant.host}${meant.pathname}: HTTP ${res?.status()} at ${at.host}${at.pathname}`);
  await page.locator(has).first().waitFor();
  await settle(page);
}

const browser = await chromium.launch();
setTimeout(() => { console.error('timed out'); process.exit(1); }, 180_000).unref();

/** The same conditions every time, and nothing loaded from outside this computer. */
async function context(options: BrowserContextOptions): Promise<BrowserContext> {
  const c = await browser.newContext({ locale: 'pt-PT', timezoneId: 'Europe/Lisbon', colorScheme: 'light', reducedMotion: 'reduce', ...options });
  await c.route('**/*', (route) => (LOCAL.test(new URL(route.request().url()).hostname) ? route.continue() : route.abort()));
  return c;
}

/** Only render the seeded, local studio. Never submit the payment form. */
async function productTour(): Promise<void> {
  const mare = await demo(DEMO_FILE);
  const { day } = await sampleBookings(mare);
  const c = await context({ deviceScaleFactor: 2 });
  const owner = await c.newPage();
  await go(owner, mare.origin + '/admin/login', '.login input[name=password]');
  await owner.fill('input[name=email]', DEMO.email);
  await owner.fill('input[name=password]', DEMO.password);
  await owner.click('.login button[type=submit]');
  await owner.waitForURL(u => u.pathname === '/admin');
  const setLanguage = async (lang: string) => {
    await go(owner, mare.origin + '/admin/account', 'select[name=locale]');
    if (await owner.inputValue('select[name=locale]') === lang) return;
    await owner.selectOption('select[name=locale]', lang);
    await owner.click('form[action="/admin/account/language"] button');
    await owner.waitForSelector('html[lang^=' + lang + ']');
  };
  await go(owner, mare.origin + '/admin/account', 'select[name=locale]');
  const original = await owner.inputValue('select[name=locale]');
  try {
    for (const lang of ['pt', 'en']) {
      await setLanguage(lang);
      for (const [device,width,height] of [['wide',1200,800],['phone',390,742]] as const) {
        await owner.setViewportSize({ width, height });
        for (const view of ['list','grid']) {
          await go(owner, mare.origin + '/admin?date=' + day + '&view=' + view, view === 'grid' ? '.agenda-item' : '.day-who');
          const names = await owner.locator('.agenda-who,.day-who').allTextContents();
          if (!names.length || names.some(n => !PEOPLE.has(n.trim()))) throw reseed('Unexpected names on schedule.');
          await owner.locator('.adm-demo').evaluateAll(els => els.forEach(el => el.remove()));
          await save(owner, 'tour-' + view + '-' + lang + '-' + device, device === 'wide' ? 1800 : 780);
        }
      }
      const p = await (await context({ deviceScaleFactor: 2, viewport: { width:390, height:742 } })).newPage();
      await go(p, mare.origin + '/marcar?lang=' + lang, 'button[id^=service-]');
      await p.locator('.demo-strip').evaluateAll(els => els.forEach(el => el.remove()));
      await p.locator('button[id^=service-]').first().click();
      await p.locator('#staff-any').click();
      await p.locator('.slot').first().waitFor();
      await p.locator('#step-title-2').evaluate(el => window.scrollBy(0,el.getBoundingClientRect().top-32));
      await save(p, 'tour-time-' + lang, 780);
      await p.locator('.slot').first().click();
      await p.fill('#f-name','Sofia Martins');
      await p.fill('#f-phone','912000101');
      await p.fill('#f-email','sofia@example.test');
      await p.check('#f-privacy');
      await p.click('#book-continue');
      await p.locator('#pay-online').waitFor();
      await p.setViewportSize({ width:390, height:780 });
      await p.locator('#step-title-4').evaluate(el => window.scrollBy(0,el.getBoundingClientRect().top-30));
      await save(p, 'tour-payment-' + lang, 780);
    }
  } finally { await setLanguage(original); }
}

async function familyPreviews(): Promise<void> {
  const lume = await demo(LUME_FILE);
  const page = await (await context({})).newPage();
  for (const family of ['editorial', 'noir', 'aura']) {
    for (const lang of ['pt', 'en']) {
      for (const [device, width, height] of [['wide', 1200, 750], ['phone', 390, 580]] as const) {
        await page.setViewportSize({ width, height });
        await go(page, `${lume.origin}/?${new URLSearchParams({ _fam: family, lang })}`, `.fam-${family} h1`);
        await checkServed(page, lume);
        await save(page, `casa-${family}-${lang}-${device}`, width);
      }
    }
  }
}

/** Run after styling the local fixtures. Capture only the site itself. The
 * surrounding marketing page has its own fictional-business disclosure. */
async function showcase(): Promise<void> {
  const c = await context({ deviceScaleFactor: 2 });
  const page = await c.newPage();
  for (const slug of ['esmalte','mare','navalha']) {
    const business = await demo(join(import.meta.dirname, '..', 'clients', slug + '.json'));
    for (const [device, width, height] of [['wide',1280,968], ['phone',390,800]] as const) {
      await page.setViewportSize({ width, height });
      await go(page, business.origin + '/?lang=pt', 'body.fam h1');
      await checkServed(page, business);
      await page.locator('.demo-strip').evaluate(el => el.remove());
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].filter(el=> el.loading !== 'lazy').map(el=>el.decode()));
      });
      await save(page, slug + '-' + device, device === 'phone' ? 780 : 1920);
    }
  }
  const mare = await demo(DEMO_FILE);
  await go(page, mare.origin + '/admin/login', '.login input[name=password]');
  await page.fill('input[name=email]', DEMO.email);
  await page.fill('input[name=password]', DEMO.password);
  await page.click('.login button[type=submit]');
  await page.waitForURL(u => u.pathname === '/admin');
  for (const [device, width, height] of [['wide',1280,800], ['phone',390,794]] as const) {
    await page.setViewportSize({ width, height });
    await go(page, mare.origin + '/admin/site/editor', '.ed-frame');
    const frame = page.frameLocator('.ed-frame');
    await frame.locator('[data-mc-section]').first().waitFor();
    await frame.locator('body').evaluate(() => document.fonts.ready.then(() => undefined));
    if (device === 'wide') await frame.locator('h1').first().click();
    await save(page, 'edit-' + device, width * 2);
    await page.locator('[role="tab"][data-tab="style"]').click();
    await save(page, 'style-' + device, width * 2);
  }
  await c.close();
}

async function existingProductImages(): Promise<void> {
  const mare = await demo(DEMO_FILE);
  const { booking, day } = await sampleBookings(mare);
  const phone = await context({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const p = await phone.newPage();
  // The same business in three directions: what the sign-up proposes (dev-only ?_dir= override).
  for (const dir of ['organic', 'editorial', 'minimal']) {
    await go(p, `${mare.origin}/?_dir=${dir}&lang=pt`, `body.home.dir-${dir} h1`);
    await checkServed(p, mare);
    await save(p, `proposal-${dir}`, 390);
  }
  // The customer's booking page, and moving a booking.
  await go(p, `${mare.origin}/marcar?lang=pt`, '#booking-app > *');
  await save(p, 'booking', 390);
  await go(p, `${mare.origin}/reserva/${booking.ref}/alterar?t=${manageTokenFor(booking.id)}&lang=pt`, '.ticket.move .move-times a');
  await save(p, 'reschedule', 390);

  // The owner's phone: the week, then the day's bookings as a list.
  await go(p, `${mare.origin}/admin/login`, '.login input[name=password]');
  await p.fill('input[name=email]', DEMO.email);
  await p.fill('input[name=password]', DEMO.password);
  await p.click('.login button[type=submit]');
  await p.waitForURL((u) => u.pathname === '/admin', { timeout: 15_000 }).catch(() => { throw new Error('the demo owner couldn’t sign in (wrong password, or too many sign-ins in 15 minutes)'); });
  await go(p, `${mare.origin}/admin?date=${day}`, `html[lang="pt-PT"] .week-days a[aria-current="date"][href="/admin?date=${day}"]`);
  const names = await p.locator('.day-list .day-who').allTextContents();
  if (!names.length || names.some((n) => !PEOPLE.has(n.trim()))) throw reseed('The agenda shows something other than the sample bookings.');
  // From the page's heading: the demo notice above it stays out of the picture.
  await p.locator('.adm-head').evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 12, behavior: 'instant' }));
  await save(p, 'agenda', 390);

  // The editor on a computer, in the same session.
  const desk = await context({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, storageState: await phone.storageState() });
  const d = await desk.newPage();
  await go(d, `${mare.origin}/admin/site/editor?s=hero`, 'html[lang="pt-PT"] .ed-frame');
  const frame = d.frameLocator('.ed-frame');
  await frame.locator('[data-mc-section]').first().waitFor();
  await frame.locator('body').evaluate(() => document.fonts.ready.then(() => undefined));
  await d.waitForTimeout(800);
  await save(d, 'editor', 1280);
}

try {
  if (process.argv.includes('--tour')) await productTour();
  else if (process.argv.includes('--showcase')) await showcase();
  else if (process.argv.includes('--families')) await familyPreviews();
  else await existingProductImages();
  for (const [name, webp] of pictures) await writeFile(join(OUT, `${name}.webp`), webp);
  console.log(`${pictures.size} pictures written to public/img/home.`);
} finally {
  await browser.close();
  await sql.end();
}
