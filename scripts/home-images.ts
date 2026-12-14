// Development: takes the pictures on the platform home page from the real
// product, so the page shows what owners and customers actually get (no
// illustrations). Needs the app running with the demo data and the dev
// database (for a booking's link). Writes public/img/home/*.webp.
//
//   DATABASE_URL=postgres://…/reservo node --disable-warning=ExperimentalWarning scripts/home-images.ts [--base http://localhost:3000]
import { chromium, type Page } from 'playwright';
import sharp from 'sharp';
import { join } from 'node:path';
import { sql } from '../src/db.ts';
import { manageTokenFor } from '../src/domain/bookings.ts';

const base = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'http://localhost:3000';
const OUT = join(import.meta.dirname, '..', 'public', 'img', 'home');
const OWNER = { email: 'demo@reservo.pt', password: 'mare-demo-2026' };

async function save(page: Page, name: string, width: number): Promise<void> {
  await page.waitForTimeout(500);
  const png = await page.screenshot({ type: 'png' });
  await sharp(png).resize({ width }).webp({ quality: 82 }).toFile(join(OUT, `${name}.webp`));
  console.log(`  ${name}.webp`);
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('load');
  // Only the images in the first screen: lazy ones further down never load, and aren't in the picture.
  await page.evaluate(() => Promise.race([
    Promise.all(Array.from(document.images).filter((i) => i.loading !== 'lazy').map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))),
    new Promise((r) => setTimeout(r, 4000)),
  ]));
}

const browser = await chromium.launch();
setTimeout(() => { console.error('timed out'); process.exit(1); }, 180_000).unref();
async function familyPreviews(): Promise<void> {
  const url = new URL(base);
  url.hostname = 'casa-lume.localhost';
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  for (const family of ['editorial', 'noir', 'aura']) {
    for (const lang of ['pt', 'en']) {
      url.search = new URLSearchParams({ _fam: family, lang }).toString();
      for (const [device, width, height] of [['wide', 1200, 750], ['phone', 390, 580]] as const) {
        await page.setViewportSize({ width, height });
        await page.goto(url.href);
        await page.locator(`.fam-${family} h1`).first().waitFor();
        await settle(page);
        await page.evaluate(() => document.fonts.ready);
        await save(page, `casa-${family}-${lang}-${device}`, width);
      }
    }
  }
  await page.close();
}

async function existingProductImages(): Promise<void> {
  const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, locale: 'pt-PT', hasTouch: true, isMobile: true });
  const p = await phone.newPage();
  // The same business in three directions: what the sign-up proposes (dev-only ?_dir= override).
  for (const dir of ['organic', 'editorial', 'minimal']) {
    await p.goto(`${base}/?_dir=${dir}&lang=pt`);
    await settle(p);
    await save(p, `proposal-${dir}`, 390);
  }
  // The customer's booking page, and moving a booking.
  await p.goto(`${base}/marcar?lang=pt`);
  await settle(p);
  await save(p, 'booking', 390);
  const [b] = await sql<{ id: string; ref: string }[]>`
    select b.id, b.ref from bookings b join tenants t on t.id = b.tenant_id
    where t.slug = 'mare' and b.status = 'confirmed' and b.starts_at > now() + interval '30 hours' order by b.starts_at limit 1`;
  if (b) {
    await p.goto(`${base}/reserva/${b.ref}/alterar?t=${manageTokenFor(b.id)}&lang=pt`);
    await settle(p);
    await save(p, 'reschedule', 390);
  }
  // The owner's phone: the agenda as a day list, on the next day with bookings.
  await p.goto(`${base}/admin/login`);
  await p.fill('input[name=email]', OWNER.email);
  await p.fill('input[name=password]', OWNER.password);
  await Promise.all([p.waitForURL(/\/admin(?!\/login)/), p.click('button[type=submit]')]);
  const [day] = await sql<{ d: string }[]>`
    select to_char(b.starts_at at time zone 'Europe/Lisbon', 'YYYY-MM-DD') as d from bookings b join tenants t on t.id = b.tenant_id
    where t.slug = 'mare' and b.status = 'confirmed' and b.starts_at > now() group by 1 order by count(*) desc, 1 limit 1`;
  await p.goto(`${base}/admin?date=${day?.d ?? ''}`);
  await p.locator('.day-list').scrollIntoViewIfNeeded();
  await p.evaluate(() => window.scrollTo(0, (document.querySelector('.adm-head') as HTMLElement).offsetTop - 12));
  await save(p, 'agenda', 390);

  // The editor on a computer.
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'pt-PT' });
  const d = await desk.newPage();
  await d.goto(`${base}/admin/login`);
  await d.fill('input[name=email]', OWNER.email);
  await d.fill('input[name=password]', OWNER.password);
  await Promise.all([d.waitForURL(/\/admin(?!\/login)/), d.click('button[type=submit]')]);
  await d.goto(`${base}/admin/site/editor?s=hero`);
  await d.frameLocator('.ed-frame').locator('[data-mc-section]').first().waitFor();
  await d.waitForTimeout(800);
  await save(d, 'editor', 1280);
}

try {
  if (process.argv.includes('--families')) await familyPreviews();
  else await existingProductImages();
} finally {
  await browser.close();
  await sql.end();
}
