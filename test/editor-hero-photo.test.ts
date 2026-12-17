// A photo added to a words-only hero shows on the site: the layout follows the
// photo, once, with a message and an undo, and never against a later choice.
// Runs against a real Postgres (it wipes reservo_test) and the real server; the
// visual editor's part runs in Chromium and is skipped where it isn't installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { request, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import type { SiteConfig } from '../src/domain/tenants.ts';

process.env.DATABASE_URL ??= 'postgres://postgres@127.0.0.1:5432/reservo_test';
process.env.LOG_LEVEL = 'error';
process.env.INLINE_WORKER = 'false';
process.env.MEDIA_DIR = mkdtempSync(join(tmpdir(), 'reservo-media-'));

const { sql, closeDb } = await import('../src/db.ts');
const { config } = await import('../src/config.ts');
const { migrate } = await import('../scripts/migrate.ts');
const { DEMO, seedDemo } = await import('../scripts/seed-demo.ts');
const { createAppServer } = await import('../src/server.ts');
const { FAMILIES } = await import('../src/domain/families.ts');
const { addMedia } = await import('../src/domain/media.ts');
const { blankSection } = await import('../src/domain/sections.ts');
const { heroPhotoVariant, layoutForPhoto, switchFamily } = await import('../src/domain/site-edit.ts');
const { checkSite, publishDraft, publishedVersion, saveDraft, siteOf, workingFields } = await import('../src/domain/sites.ts');
const { makePng } = await import('./helpers/images.ts');

const HERO = '/admin/site/pages/home/sections/hero';
let server: ReturnType<typeof createAppServer>;
let port = 0;
let tenantId = '';
let cookie = '';
let csrf = '';
let photoA = '';
let photoB = '';

interface Res { status: number; headers: IncomingHttpHeaders; text: string }
function send(method: string, path: string, form?: Record<string, string>, lang = 'pt'): Promise<Res> {
  return new Promise((resolve, reject) => {
    const r = request({
      host: '127.0.0.1', port, path, method,
      headers: {
        host: `localhost:${port}`, cookie: `${cookie}; lang=${lang}`,
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded', origin: `http://localhost:${port}` } : {}),
      },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8').on('data', (c) => { text += c; }).on('end', () => resolve({ status: res.statusCode!, headers: res.headers, text }));
    });
    r.on('error', reject);
    r.end(form ? new URLSearchParams(form).toString() : undefined);
  });
}

/** A form of the site editor, sent as if from a freshly loaded page. */
async function post(path: string, form: Record<string, string> = {}, lang = 'pt'): Promise<Res> {
  const { token } = await workingFields(tenantId);
  return send('POST', path, { _csrf: csrf, draft: token.draftId, rev: String(token.rev), ...form }, lang);
}
const heroForm = (more: Record<string, string>) => ({ visible: 'on', 'f.openings': 'on', 'f.headline_pt': 'Olá', ...more });

const heroOf = (site: SiteConfig) => site.pages[0].sections.find((s) => s.type === 'hero')!;
const draftHero = async () => heroOf((await workingFields(tenantId)).fields.site);
const liveHero = async () => heroOf(siteOf((await publishedVersion(tenantId))!));

/** Whether the public home page draws this photo (the sharing image in its head doesn't count). */
const shownLive = async (file: string) => new RegExp(`<img [^>]*src="[^"]*${file}"`).test((await send('GET', '/')).text);

/** An earlier design whose hero is words only, without a photo. */
function wordsOnly(direction = 'organic'): SiteConfig {
  const r = checkSite({
    schema: 2, design: { direction },
    pages: [{ id: 'home', slug: '', sections: [{ ...blankSection('hero', 'text'), id: 'hero' }, { ...blankSection('services'), id: 'services' }] }],
  });
  assert.deepEqual(r.problems, []);
  return r.site;
}

/** Publishes this site, so every test starts from a known state with no draft. */
async function start(site: SiteConfig): Promise<void> {
  await saveDraft(tenantId, (cur) => ({ ...cur, site }), 'test');
  await publishDraft(tenantId, null);
}

before(async () => {
  assert.match(new URL(config.databaseUrl).pathname, /test/, 'this file wipes its database');
  await sql.unsafe('drop schema public cascade; create schema public;');
  await migrate();
  tenantId = await seedDemo(['localhost']);
  photoA = (await addMedia(tenantId, makePng(40, 30), { name: 'a' })).file;
  photoB = (await addMedia(tenantId, makePng(44, 30), { name: 'b' })).file;
  server = createAppServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
  const login = await send('POST', '/admin/login', { email: DEMO.email, password: DEMO.password });
  assert.equal(login.status, 303);
  cookie = String(login.headers['set-cookie']).split(';')[0];
  csrf = /name="_csrf" value="([^"]+)"/.exec((await send('GET', '/admin/site')).text)![1];
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await closeDb();
});

test('the layout follows a new hero photo only, in every theme and earlier design', () => {
  const sites: [string, SiteConfig, string][] = [
    ...FAMILIES.map((f): [string, SiteConfig, string] => [f, switchFamily(wordsOnly(), f), 'photo']),
    ...['organic', 'minimal', 'dark', 'editorial'].map((d): [string, SiteConfig, string] => [d, wordsOnly(d), 'photo']),
    ['soft', wordsOnly('soft'), 'split'],
  ];
  for (const [name, site, shows] of sites) {
    const hero = heroOf(site);
    const words = hero.variant;
    assert.equal(heroPhotoVariant(site), shows, name);
    const saved = { ...hero, data: { photo: 'a' } };
    assert.equal(layoutForPhoto(site, hero, { variant: words, data: { photo: 'a' } }), shows, `${name}: added`);
    assert.equal(layoutForPhoto(site, saved, { variant: words, data: { photo: 'b' } }), shows, `${name}: changed`);
    assert.equal(layoutForPhoto(site, saved, { variant: words, data: { photo: 'a', headline_pt: 'x' } }), words, `${name}: another edit`);
    assert.equal(layoutForPhoto(site, saved, { variant: words, data: {} }), words, `${name}: photo removed`);
    assert.equal(layoutForPhoto(site, { ...saved, variant: shows }, { variant: words, data: { photo: 'b' } }), words, `${name}: words only chosen in the same form`);
    assert.equal(layoutForPhoto(site, { ...saved, variant: shows }, { variant: shows, data: { photo: 'b' } }), shows, `${name}: already shows photos`);
  }
  const editorial = wordsOnly();
  assert.equal(layoutForPhoto(editorial, { ...heroOf(editorial), variant: 'editorial' }, { variant: 'editorial', data: { photo: 'a' } }), 'editorial', 'a layout that shows photos stays');
  const about = { ...blankSection('about', 'text'), id: 'about' };
  assert.equal(layoutForPhoto(editorial, about, { variant: 'text', data: { photo: 'a' } }), 'text', 'other sections are left alone');
});

test('a photo saved on a words-only hero reaches the published site in every theme', async () => {
  for (const family of FAMILIES) {
    await start(switchFamily(wordsOnly(), family));
    assert.equal((await liveHero()).variant, 'type', `${family}: starts words only`);
    const r = await post(HERO, heroForm({ return: 'editor', variant: 'type', photo_layout: 'auto', 'f.photo': photoA }));
    assert.equal(r.headers.location, '/admin/site/editor?page=home&s=hero&ok=photo_layout', family);
    assert.match(String((await post('/admin/site/publish', { return: 'editor' })).headers.location), /ok=published/);
    const hero = await liveHero();
    assert.deepEqual([hero.variant, hero.data.photo, hero.data.headline_pt], ['photo', photoA, 'Olá'], family);
    assert.ok(await shownLive(photoA), `${family}: the photo is on the page`);
  }
});

test('the change is explained in both languages and undone in one step, photo included', async () => {
  for (const family of ['editorial', 'sereno'] as const) {
    await start(switchFamily(wordsOnly(), family));
    const form = heroForm({ return: 'editor', variant: 'type', 'f.photo': photoA });
    const saved = await post(HERO, form);
    const at = String(saved.headers.location);
    assert.match((await send('GET', at)).text, /ed-toast" role="status">Guardado no rascunho\. A disposição mudou para «Foto grande», para a foto aparecer no site\. Pode escolher outra em «Design da secção»\./);
    // The dashboard follows the signed-in user, never the visitor cookie.
    await sql`update users set locale = 'en' where tenant_id = ${tenantId}`;
    assert.match((await send('GET', at)).text, /ed-toast" role="status">Saved to the draft\. The layout changed to “Big photo” so the photo shows on the site\. You can choose another under “Section design”\./);

    await sql`update users set locale = 'pt' where tenant_id = ${tenantId}`;

    // The section's own undo.
    assert.match(String((await post(`${HERO}/undo`, { return: 'editor' })).headers.location), /ok=undone/);
    let hero = await draftHero();
    assert.deepEqual([hero.variant, hero.data.photo], ['type', undefined], family);

    // The editor's undo and redo.
    await post(HERO, form);
    assert.match(String((await post('/admin/site/undo')).headers.location), /ok=step_back/);
    hero = await draftHero();
    assert.deepEqual([hero.variant, hero.data.photo], ['type', undefined], family);
    assert.match(String((await post('/admin/site/redo')).headers.location), /ok=step_forward/);
    hero = await draftHero();
    assert.deepEqual([hero.variant, hero.data.photo], ['photo', photoA], family);
  }
  // The plain section page names its own field.
  await start(wordsOnly('soft'));
  const plain = await post(HERO, heroForm({ variant: 'text', 'f.photo': photoA }));
  assert.equal(plain.headers.location, `${HERO}?ok=photo_layout`);
  assert.match((await send('GET', `${HERO}?ok=photo_layout`)).text, /role="status">Guardado no rascunho\. A disposição mudou para «Foto ao lado»[^<]*em «Disposição»\./);
});

test('words only, chosen on purpose, survives other edits and keeps the photo', async () => {
  await start(switchFamily(wordsOnly(), 'editorial'));
  await post(HERO, heroForm({ variant: 'type', 'f.photo': photoA }));
  const back = await post(HERO, heroForm({ variant: 'type', 'f.photo': photoA }));
  assert.match(String(back.headers.location), /ok=draft$/);
  await post(HERO, heroForm({ variant: 'type', 'f.photo': photoA, 'f.headline_pt': 'Outra frase' }));
  let hero = await draftHero();
  assert.deepEqual([hero.variant, hero.data.photo, hero.data.headline_pt], ['type', photoA, 'Outra frase']);
  // The visual editor says the layout in its form was chosen there: a new photo doesn't override it.
  await post(HERO, heroForm({ variant: 'type', photo_layout: 'chosen', 'f.photo': photoB }));
  hero = await draftHero();
  assert.deepEqual([hero.variant, hero.data.photo], ['type', photoB]);
  // A refused save changes nothing.
  assert.equal((await post(HERO, heroForm({ variant: 'type', 'f.photo': 'https://x.example/a.jpg' }))).status, 422);
  hero = await draftHero();
  assert.deepEqual([hero.variant, hero.data.photo], ['type', photoB]);
});

test('visual editor: upload, save and publish show the photo; a later words-only choice stays', async (t) => {
  const browser = await chromium.launch().catch(() => null);
  if (!browser) return t.skip('Chromium unavailable');
  t.after(() => browser.close());
  const base = `http://localhost:${port}`;
  const context = await browser.newContext({ locale: 'pt-PT', viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(`${base}/admin/login`);
  await page.fill('[name=email]', DEMO.email);
  const toggle = page.locator('.access-password button[type=button]');
  await toggle.click();
  assert.equal(await page.getAttribute('[name=password]', 'type'), 'text');
  await toggle.click();
  assert.equal(await page.getAttribute('[name=password]', 'type'), 'password');
  await page.fill('[name=password]', DEMO.password);
  await Promise.all([page.waitForURL(/\/admin$/), page.click('form[action^="/admin/login"] button[type=submit]')]);

  const form = page.locator('.ed-form[data-for="hero"]');
  const layout = () => form.locator('input[name=variant]:checked').inputValue();
  const note = form.locator('.ed-photo-note p');
  const pick = (file: string) => form.locator(`.pick:has(input[value="${file}"])`).click();
  const saved = () => page.waitForFunction(() => !document.body.hasAttribute('data-editor-dirty'));

  for (const family of ['editorial', 'sereno'] as const) {
    await start(switchFamily(wordsOnly(), family));
    await page.goto(`${base}/admin/site/editor`);
    await page.click('.ed-list [data-select="hero"]');
    assert.equal(await layout(), 'type');
    assert.equal(await note.isVisible(), false);

    // Choosing a photo moves the layout at once and says so; taking it back before saving moves it back.
    await pick(photoA);
    assert.equal(await layout(), 'photo');
    assert.match(await note.innerText(), /A disposição mudou para «Foto grande»/);
    assert.match(await form.locator('.ed-design summary small').innerText(), /Foto grande/);
    await form.locator('.pick-none').click();
    assert.equal(await layout(), 'type');
    assert.equal(await note.isVisible(), false);

    // Upload, Guardar, Publicar.
    await form.locator('[data-field="f.photo"] .js-pick-upload').setInputFiles({ name: 'capa.png', mimeType: 'image/png', buffer: makePng(60, 40) });
    await note.waitFor({ state: 'visible' });
    assert.equal(await layout(), 'photo');
    assert.equal(await page.locator('[data-open=publish]').isDisabled(), true, 'an uploaded photo is an unsaved change');
    const uploaded = await form.locator('input[name="f.photo"]:checked').inputValue();
    await form.locator('.ed-actions button').click();
    await saved();
    await page.click('[data-open=publish]');
    await Promise.all([page.waitForURL(/ok=published/), page.click('#publish button[type=submit]')]);
    const live = await liveHero();
    assert.deepEqual([live.variant, live.data.photo], ['photo', uploaded], family);
    assert.ok(await shownLive(uploaded), `${family}: the photo is on the page`);

    // «Só texto» afterwards is the owner's decision: it keeps the photo and survives other edits.
    await page.click('.ed-list [data-select="hero"]');
    await form.locator('.ed-design summary').click();
    const words = form.locator('.variant-choice:has(input[value="type"])');
    await words.click();
    await saved();
    await form.locator('[name="f.headline_pt"]').fill('Uma frase nova');
    await form.locator('.ed-actions button').click();
    await saved();
    let hero = await draftHero();
    assert.deepEqual([hero.variant, hero.data.photo, hero.data.headline_pt], ['type', uploaded, 'Uma frase nova'], family);

    // Also when it is chosen right after picking another photo, in the same form.
    await pick(photoB);
    assert.equal(await layout(), 'photo');
    await words.click();
    await saved();
    hero = await draftHero();
    assert.deepEqual([hero.variant, hero.data.photo], ['type', photoB], family);
    assert.equal(await note.isVisible(), false);
  }
});

test('pages scroll smoothly only for people who have not asked for less motion', async (t) => {
  const browser = await chromium.launch().catch(() => null);
  if (!browser) return t.skip('Chromium unavailable');
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent('<main>Site</main>');
  await page.addStyleTag({ path: 'public/css/site/base.css' });
  const behaviour = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await behaviour(), 'auto');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await behaviour(), 'smooth');
});
