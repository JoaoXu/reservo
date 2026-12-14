// Customer checks for the design families (development only; Playwright is a
// devDependency). For each site it loads the home page on a phone and a
// computer, in Portuguese and English, and checks what a customer needs:
//   - no horizontal scrolling, nothing wider than the screen;
//   - the business's name on the first screen, and its town somewhere on the page;
//   - exactly one booking action on the first phone screen, and never more than one at a time while scrolling;
//   - a visible way to change language;
//   - services show a price and a duration, and choosing one opens booking with it already chosen;
//   - going back returns to the site.
// It also saves first-screen and full-page screenshots.
//
//   node scripts/theme-qa.ts --label fam2 [--only ferro] [--base http://localhost:3000]
// Output: .playwright-mcp/shots/<label>/qa.json and JPEGs.
import { chromium, type Page } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

interface Site { name: string; host: string; query?: string; town: string; business: string; /** An older design: only the booking checks apply. */ legacy?: boolean }

const FAMILIES = ['studio', 'editorial', 'noir', 'aura', 'linha', 'future', 'sereno', 'tipo'];
/** One real site per family, then one business (Casa Lume) shown in every family. */
const SITES: Site[] = [
  { name: 'editorial', host: 'casa-lume.localhost', town: 'Lisboa', business: 'Casa Lume' },
  { name: 'noir', host: 'ferro.localhost', town: 'Porto', business: 'Ferro Barbearia' },
  { name: 'future', host: 'estudio-onze.localhost', town: 'Braga', business: 'Estúdio Onze' },
  ...FAMILIES.map((f) => ({ name: `same-${f}`, host: 'casa-lume.localhost', query: `_fam=${f}`, town: 'Lisboa', business: 'Casa Lume' })),
  // An older design (rendered by the frozen code): booking must behave the same.
  { name: 'legacy-navalha', host: 'navalha.localhost', town: 'Porto', business: 'Navalha', legacy: true },
  // Hard content: no photos at all, and a 52-service menu.
  ...FAMILIES.map((f) => ({ name: `bare-${f}`, host: 'unhas-da-rita.localhost', query: `_fam=${f}`, town: 'Braga', business: 'Unhas da Rita' })),
  ...FAMILIES.map((f) => ({ name: `big-${f}`, host: 'estudio-bela.localhost', query: `_fam=${f}`, town: 'Coimbra', business: 'Estúdio Bela Coimbra' })),
];

function arg(k: string, d: string): string {
  const a = process.argv.slice(2); const i = a.indexOf(`--${k}`);
  return i >= 0 && a[i + 1] ? a[i + 1] : d;
}
const label = arg('label', 'theme-qa'), only = arg('only', ''), base = new URL(arg('base', 'http://localhost:3000'));
const out = join(import.meta.dirname, '..', '.playwright-mcp', 'shots', label);
const url = (s: Site, path = '/', lang = '') => {
  const q = [s.query, lang && `lang=${lang}`].filter(Boolean).join('&');
  return `${base.protocol}//${s.host}${base.port ? `:${base.port}` : ''}${path}${q ? `?${q}` : ''}`;
};

/** Booking links a customer can see right now: in the viewport, not hidden, not covered by an open menu. */
async function bookingActions(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const seen: string[] = [];
    for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="/marcar"], a[href^="/marcar?lang"]')) {
      const r = a.getBoundingClientRect(), st = getComputedStyle(a);
      if (r.width < 8 || r.height < 8 || st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) continue;
      // Counted once at least half of it is on screen.
      const shown = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (shown < r.height / 2 || r.right <= 0 || r.left >= innerWidth) continue;
      seen.push(a.className || a.textContent || 'a');
    }
    return seen;
  });
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (const img of document.querySelectorAll<HTMLImageElement>('img')) { img.loading = 'eager'; img.decoding = 'sync'; }
    await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 4000); }))));
    await Promise.all([...document.images].map((i) => i.decode().catch(() => null)));
    await document.fonts.ready;
  });
  await page.waitForTimeout(1300); // the hero's entrance
}

const browser = await chromium.launch();
await mkdir(out, { recursive: true });
const report: Record<string, unknown>[] = [];
let failed = 0;
for (const s of SITES.filter((x) => !only || x.name.includes(only))) {
  const problems: string[] = [];
  for (const [w, h, kind] of [[390, 844, 'phone'], [1440, 900, 'desktop']] as const) {
    for (const lang of kind === 'phone' ? ['pt', 'en'] : ['pt']) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: kind === 'phone' ? 2 : 1, isMobile: kind === 'phone', hasTouch: kind === 'phone', locale: lang === 'en' ? 'en-GB' : 'pt-PT' });
      const page = await ctx.newPage();
      const res = await page.goto(url(s, '/', lang), { waitUntil: 'load' });
      if (res?.status() !== 200) problems.push(`${kind} ${lang}: HTTP ${res?.status()}`);
      await settle(page);
      const tag = `${kind} ${lang}`;
      // Width
      const wide = await page.evaluate(() => {
        const over: string[] = [];
        if (document.documentElement.scrollWidth > innerWidth + 1) over.push(`page is ${document.documentElement.scrollWidth}px wide`);
        for (const el of document.querySelectorAll<HTMLElement>('main *, header *, footer *')) {
          const r = el.getBoundingClientRect();
          if (r.width && r.right > innerWidth + 1 && !el.closest('.nr-film, [data-scroll], details:not([open])')) { over.push(`${el.tagName.toLowerCase()}.${el.className} in .${el.parentElement?.parentElement?.className} reaches ${Math.round(r.right)}px`); if (over.length > 1) break; }
        }
        return over;
      });
      for (const o of wide) problems.push(`${tag}: ${o}`);
      // First screen: name, one booking action, language
      const first = await page.evaluate((name) => {
        const inView = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
        const texts = [...document.querySelectorAll('header a, h1')].filter(inView).map((e) => (e.textContent ?? '').trim() + ' ' + ((e.querySelector('img') as HTMLImageElement | null)?.alt ?? ''));
        const lang = [...document.querySelectorAll<HTMLAnchorElement>('a[hreflang]')].filter((a) => inView(a) && getComputedStyle(a).visibility !== 'hidden' && a.getClientRects().length > 0);
        return { name: texts.some((x) => x.includes(name)), lang: lang.length, hasLang: !!document.querySelector('a[hreflang]') };
      }, s.business);
      if (!first.name) problems.push(`${tag}: the business name is not on the first screen`);
      if (kind === 'phone' && first.hasLang && !first.lang) problems.push(`${tag}: no visible language switch on the first screen`);
      if (!(await page.content()).includes(s.town)) problems.push(`${tag}: the town (${s.town}) is nowhere on the page`);
      const acts = await bookingActions(page);
      if (kind === 'phone' && !s.legacy && acts.length !== 1) problems.push(`${tag}: ${acts.length} booking actions on the first screen (${acts.join(' | ')})`);
      if (lang === 'pt') await page.screenshot({ path: join(out, `${s.name}-${w}-first.jpg`), type: 'jpeg', quality: 82 });
      if (lang === 'en' && kind === 'phone') await page.screenshot({ path: join(out, `${s.name}-${w}-first-en.jpg`), type: 'jpeg', quality: 82 });

      if (kind === 'phone' && !s.legacy) {
        // Scrolling: never two booking actions at once (the fixed button gives way to the page's own).
        const total = await page.evaluate(() => document.documentElement.scrollHeight);
        let worst = 0, none = 0, steps = 0;
        for (let y = 0; y < total - h; y += 420) {
          await page.evaluate((yy) => scrollTo(0, yy), y);
          await page.waitForTimeout(380);
          const n = (await bookingActions(page)).length;
          worst = Math.max(worst, n); if (n === 0) none++; steps++;
        }
        if (worst > 1) problems.push(`${tag}: up to ${worst} booking actions on screen at once while scrolling`);
        if (none > 1) problems.push(`${tag}: no booking action on screen at ${none} of ${steps} scroll positions`);
        await page.evaluate(() => scrollTo(0, 0));
      }
      if (lang === 'pt') {
        await settle(page);
        await page.screenshot({ path: join(out, `${s.name}-${w}.jpg`), type: 'jpeg', quality: 78, fullPage: true });
      }

      // A service: price and duration on the site, then booking opens with it chosen; back returns.
      if (kind === 'phone' && lang === 'pt') {
        const link = page.locator('main a[href^="/marcar?servico="]:not([href*="data="])').first();
        if (!(await link.count())) problems.push(`${tag}: no service links into booking`);
        else {
          // What the customer reads beside the link: its row (a table row or list item).
          const row = link.locator('xpath=ancestor::*[self::tr or self::li][1]');
          const text = ((await (await row.count() ? row : link).innerText()) ?? '').replace(/\s+/g, ' ');
          const label = (await link.getAttribute('aria-label')) ?? '';
          if (!s.legacy && !/€/.test(text)) problems.push(`${tag}: a service shows no price (${text})`);
          if (!s.legacy && !/\bmin\b|\bh\b/.test(text)) problems.push(`${tag}: a service shows no duration (${text})`);
          const before = page.url();
          await link.scrollIntoViewIfNeeded();
          await Promise.all([page.waitForURL(/\/marcar\?servico=/), link.click()]);
          await page.waitForLoadState('load');
          const body = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
          const name = label.split(': ').slice(1).join(': ') || text;
          if (name && !body.includes(name)) problems.push(`${tag}: booking does not show the chosen service (${name})`);
          if (await page.locator('main a[href^="/marcar?servico="]').count() > 3) problems.push(`${tag}: booking asks to choose the service again`);
          // No date was chosen: booking opens on the first day with free times, never on an empty day.
          await page.waitForSelector('.slots button, .slots-empty:not(:has(.spinner))', { timeout: 15000 }).catch(() => problems.push(`${tag}: booking never showed times`));
          await page.waitForTimeout(400);
          const opened = await page.evaluate(() => ({
            times: document.querySelectorAll('.slots button').length,
            day: document.querySelector('.day[aria-pressed="true"]')?.getAttribute('aria-label') ?? '',
            note: document.querySelector('.slots-note')?.textContent ?? '',
            empty: document.querySelector('.slots-empty')?.textContent ?? '',
          }));
          if (!opened.times && !/próximas semanas|coming weeks/.test(opened.empty)) problems.push(`${tag}: booking opened on a day without times (${opened.day}: ${opened.empty})`);
          await page.screenshot({ path: join(out, `${s.name}-${w}-booking.jpg`), type: 'jpeg', quality: 80, fullPage: true });
          // A day with no times (an explicit link to it) keeps that date and offers the first free day.
          const bookingUrl = new URL(page.url());
          const serviceId = bookingUrl.searchParams.get('servico')!;
          const origin = bookingUrl.origin;
          let empty = '';
          for (let i = 0; i < 10 && !empty; i++) {
            const d = new Date(Date.now() + i * 86400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
            const n = await page.evaluate(async (u) => ((await (await fetch(u)).json()) as { slots: unknown[] }).slots.length, `/api/slots?service=${serviceId}&date=${d}`);
            if (!n) empty = d;
          }
          if (empty) {
            await page.goto(`${origin}/marcar?servico=${serviceId}&data=${empty}${s.query ? `&${s.query}` : ''}`, { waitUntil: 'load' });
            await page.waitForSelector('.slots-next', { timeout: 15000 }).catch(() => problems.push(`${tag}: an empty day (${empty}) offers no way to the first free day`));
            const kept = await page.evaluate(() => (document.querySelector('.day-more input') as HTMLInputElement | null)?.value ?? '');
            if (kept !== empty) problems.push(`${tag}: an explicit date (${empty}) was replaced by ${kept}`);
            await page.screenshot({ path: join(out, `${s.name}-${w}-booking-empty.jpg`), type: 'jpeg', quality: 80 });
            if (await page.locator('.slots-next').count()) {
              await page.locator('.slots-next').click();
              await page.waitForSelector('.slots button', { timeout: 15000 }).catch(() => problems.push(`${tag}: the first-free-day shortcut led to no times`));
              if (name && !(await page.locator('main').innerText()).replace(/\s+/g, ' ').includes(name)) problems.push(`${tag}: the shortcut lost the chosen service`);
            }
            await page.goBack({ waitUntil: 'load' });
          }
          await page.goBack({ waitUntil: 'load' });
          if (page.url() !== before) problems.push(`${tag}: back from booking lands on ${page.url()}`);
        }
      }
      await ctx.close();
    }
  }
  report.push({ site: s.name, url: url(s), problems });
  if (problems.length) failed++;
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${s.name.padEnd(16)} ${url(s)}${problems.map((p) => `\n       - ${p}`).join('')}`);
}
await writeFile(join(out, 'qa.json'), JSON.stringify(report, null, 2));
await browser.close();
console.log(`\n${failed ? `${failed} site(s) with problems` : 'All checks passed'}. Screenshots: ${out}`);
process.exit(failed ? 1 : 0);
