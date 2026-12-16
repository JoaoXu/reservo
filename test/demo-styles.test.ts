// The demo restyle (scripts/demo-styles.ts) against a real Postgres: what it
// changes, what it must leave alone, and what makes it refuse.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

process.env.DATABASE_URL ??= 'postgres://postgres@127.0.0.1:5432/reservo_test';
process.env.LOG_LEVEL = 'error';
process.env.INLINE_WORKER = 'false';
process.env.MEDIA_DIR = mkdtempSync(join(tmpdir(), 'reservo-media-'));

const { sql, closeDb } = await import('../src/db.ts');
const { config } = await import('../src/config.ts');
const { migrate } = await import('../scripts/migrate.ts');
const { DEMO_FILE, demoFiles, seedDemoBookings, seedDemoFile } = await import('../scripts/seed-demo.ts');
const { DEMO_STYLES, DemoStyleError, STYLED_BY, resolvePhoto, styleDemos } = await import('../scripts/demo-styles.ts');
const { createAppServer } = await import('../src/server.ts');
const { addDomain, setPrimary } = await import('../src/domain/domains.ts');
const { FAMILY_FONTS, FAMILY_PALETTES, tokenProblems, tokensFor } = await import('../src/domain/families.ts');
const { contentFileName } = await import('../src/domain/media.ts');
const { draftVersion, publishedVersion, restoreVersion, saveDraft, siteOf } = await import('../src/domain/sites.ts');
const { applyClient, parseClientSpec } = await import('../src/domain/provision.ts');

const CLIENTS = dirname(DEMO_FILE);
const ids: Record<string, string> = {};
let server: ReturnType<typeof createAppServer>;
let port = 0;

before(async () => {
  assert.match(new URL(config.databaseUrl).pathname, /test/, 'this file wipes its database');
  await sql.unsafe('drop schema public cascade; create schema public;');
  await migrate();
  for (const file of await demoFiles()) {
    const d = await seedDemoFile(file);
    ids[d.slug] = d.id;
    await seedDemoBookings(d.id);
  }
  server = createAppServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await closeDb();
});

const libraryFile = async (slug: string, photo: string) => contentFileName(await readFile(join(CLIENTS, slug, photo)));

async function live(slug: string) {
  const v = (await publishedVersion(ids[slug]))!;
  const site = siteOf(v);
  const home = site.pages[0].sections;
  return { v, site, home, hero: home.find((s) => s.type === 'hero')!, gallery: home.find((s) => s.type === 'gallery')! };
}

const rows = async (table: string) =>
  (await sql<{ r: unknown }[]>`select to_jsonb(x) - 'focal_x'::text - 'focal_y'::text as r from ${sql(table)} x order by to_jsonb(x)::text`).map((x) => x.r);
const sorted = (list: unknown[]) => list.map((x) => JSON.stringify(x)).sort();

/** Everything the restyle must not touch. */
async function untouched() {
  const out: Record<string, string[]> = {};
  for (const table of ['bookings', 'payments', 'customers', 'services', 'staff', 'staff_services', 'working_hours', 'users', 'media']) out[table] = sorted(await rows(table));
  return out;
}

const sites = async () => sorted(await rows('site_versions'));
const domains = async () => sorted(await rows('tenant_domains'));

function get(host: string, path = '/'): Promise<{ status: number; location?: string; text: string }> {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
      let text = '';
      res.setEncoding('utf8').on('data', (c) => { text += c; }).on('end', () => resolve({ status: res.statusCode!, location: res.headers.location, text }));
    }).on('error', reject).end();
  });
}

test('every look uses a known palette and font pair and passes the contrast rules', () => {
  assert.deepEqual(DEMO_STYLES.map((s) => s.slug).sort(), ['esmalte', 'mare', 'navalha']);
  for (const s of DEMO_STYLES) {
    assert.ok(s.scheme in FAMILY_PALETTES, s.scheme);
    assert.ok(s.fontPair in FAMILY_FONTS, s.fontPair);
    assert.deepEqual(tokenProblems(tokensFor({ family: s.family, scheme: s.scheme, fontPair: s.fontPair, density: s.density })), [], s.slug);
  }
});

test('refuses anything that is not exactly the seeded demo, and then changes none of them', async () => {
  const was = await sites();
  const refuses = (pattern: RegExp, styles = DEMO_STYLES) =>
    assert.rejects(styleDemos({ apply: true, styles }), (e: unknown) => e instanceof DemoStyleError && pattern.test(e.message));

  // A customer who happens to have the address, then another name or trade.
  await sql`update tenants set status = 'active' where id = ${ids.navalha}`;
  await refuses(/navalha: its status is "active"/);
  await sql`update tenants set status = 'demo', name = 'Navalha & Filhos' where id = ${ids.navalha}`;
  await refuses(/navalha: its name is/);
  await sql`update tenants set name = 'Navalha', business_type = 'salon' where id = ${ids.navalha}`;
  await refuses(/navalha: its type is/);
  await sql`update tenants set business_type = 'barber' where id = ${ids.navalha}`;

  const navalha = DEMO_STYLES.find((s) => s.slug === 'navalha')!;
  await refuses(/navalha: nao-existe\.jpg is not in the photo library/, [...DEMO_STYLES.filter((s) => s !== navalha), { ...navalha, hero: { photo: 'nao-existe.jpg' } }]);
  await refuses(/ninguem: not found/, [{ ...navalha, slug: 'ninguem' }]);
  assert.deepEqual(await sites(), was, 'the other two were rolled back as well');
});

test('a photo is found by its content, or by its name when only one has it', async () => {
  const corte = await libraryFile('navalha', 'corte.jpg');
  assert.equal(await resolvePhoto(sql, ids.navalha, 'navalha', 'corte.jpg'), corte);
  assert.equal(await resolvePhoto(sql, ids.mare, 'navalha', 'corte.jpg'), null, 'another business’s photo is never used');
  const rollback = new Error('rollback');
  await assert.rejects(sql.begin(async (tx) => {
    const other = `${'a'.repeat(32)}.webp`;
    await tx`update media set file = ${other} where tenant_id = ${ids.navalha} and file = ${corte}`;
    assert.equal(await resolvePhoto(tx, ids.navalha, 'navalha', 'corte.jpg'), other);
    await tx`update media set name = 'corte.jpg' where tenant_id = ${ids.navalha}`;
    assert.equal(await resolvePhoto(tx, ids.navalha, 'navalha', 'corte.jpg'), null, 'several photos with the name: not a guess');
    throw rollback;
  }), (e: unknown) => e === rollback);
});

test('dry run by default, then applied once: new looks, everything else as it was', async () => {
  // Navalha answers on its own domain, Maré has an unpublished draft, and there is a real customer.
  await addDomain(ids.navalha, 'navalha.test', { www: false });
  await sql`update tenant_domains set status = 'active', checked_at = now() where domain = 'navalha.test'`;
  await setPrimary('navalha.test');
  await saveDraft(ids.mare, (cur) => ({ ...cur, content: { ...cur.content, phone: '+351 211 111 111' } }), 'Teresa');
  const raw = JSON.parse(await readFile(DEMO_FILE, 'utf8'));
  const { tenantId: customer } = await applyClient(parseClientSpec({ ...raw, slug: 'cliente', name: 'Cliente' }), { baseDir: CLIENTS });
  await sql`update tenants set status = 'active' where id = ${customer}`;

  const old = { mare: await live('mare'), navalha: await live('navalha'), esmalte: await live('esmalte') };
  const customerSite = (await publishedVersion(customer))!;
  const draft = await draftVersion(ids.mare);
  const kept = await untouched();
  assert.ok(kept.bookings.length > 0);
  const versions = await sites(), hosts = await domains();

  const planned = await styleDemos();
  assert.ok(planned.every((r) => r.changes.length > 0));
  assert.deepEqual([await sites(), await domains(), await untouched()], [versions, hosts, kept], 'a dry run saves nothing');

  const done = await styleDemos({ apply: true });
  assert.deepEqual(done, planned, 'the dry run said what would happen');
  assert.ok(done.find((r) => r.slug === 'mare')!.warnings.some((w) => /unpublished draft/.test(w)));
  assert.deepEqual(await untouched(), kept, 'bookings, payments, team, services and photos are the same');
  assert.deepEqual(await draftVersion(ids.mare), draft, 'the draft is the same');
  assert.deepEqual(await publishedVersion(customer), customerSite, 'a customer’s site is the same');

  for (const style of DEMO_STYLES) {
    const now = await live(style.slug), was = old[style.slug as keyof typeof old];
    assert.deepEqual([now.site.design.family, now.site.design.scheme, now.site.design.fontPair], [style.family, style.scheme, style.fontPair]);
    assert.equal(now.hero.variant, 'photo');
    assert.equal(now.hero.data.photo, await libraryFile(style.slug, style.hero.photo));
    assert.equal(now.hero.data.openings, true);
    assert.equal(now.v.created_by, STYLED_BY);
    assert.deepEqual(now.v.content, was.v.content, 'address and contacts stay');
    assert.deepEqual(now.site.pages.map((p) => [p.slug, p.sections.map((s) => s.id)]), was.site.pages.map((p) => [p.slug, p.sections.map((s) => s.id)]), 'no page or section is lost');
    const [{ status }] = await sql<{ status: string }[]>`select status from site_versions where id = ${was.v.id}`;
    assert.equal(status, 'archived', 'the earlier site is in the history');
    const page = await get(`${style.slug}.localhost`);
    assert.equal(page.status, 200);
    assert.match(page.text, new RegExp(`<body class="[^"]*\\bfam-${style.family}\\b`));
    assert.ok(page.text.includes(now.hero.data.photo as string));
  }

  const esmalte = await live('esmalte');
  assert.equal(esmalte.hero.data.headline_pt, 'Preto, âmbar e brilho.');
  assert.equal(esmalte.hero.data.headline_en, 'Black, amber and gloss.');
  const banner = esmalte.home.find((s) => s.type === 'banner')!;
  assert.equal(banner.visible, false);
  assert.match(String(banner.data.text_pt), /Novidade/, 'hidden, not deleted');
  assert.doesNotMatch((await get('esmalte.localhost')).text, /Novidade: verniz gel/);
  const shown = (esmalte.gallery.data.photos as { file: string }[]).map((p) => p.file);
  assert.ok(shown.includes(await libraryFile('esmalte', 'manicure.jpg')) && !shown.includes(esmalte.hero.data.photo as string), 'the two photos swapped places');
  assert.equal((await live('mare')).hero.data.headline_pt, old.mare.hero.data.headline_pt, 'Maré keeps its headline');

  const own = await sql<{ domain: string; is_primary: boolean; status: string }[]>`select domain, is_primary, status from tenant_domains where tenant_id = ${ids.navalha} order by domain`;
  assert.deepEqual(own.map((d) => [d.domain, d.is_primary, d.status]), [['navalha.localhost', true, 'active'], ['navalha.test', false, 'active']]);
  assert.equal((await get('navalha.test')).status, 200, 'the own domain still answers');

  const after = [await sites(), await domains()];
  assert.ok((await styleDemos({ apply: true })).every((r) => r.changes.length === 0), 'a second run has nothing to do');
  assert.deepEqual([await sites(), await domains()], after);

  await restoreVersion(ids.esmalte, old.esmalte.v.id, null, 'teste');
  assert.deepEqual((await live('esmalte')).site, old.esmalte.site, 'the earlier site can be restored');
});

test('the platform address is only made primary when it is active and this business’s own', async () => {
  await sql`update tenant_domains set is_primary = false where tenant_id = ${ids.navalha}`;
  await sql`update tenant_domains set is_primary = true where domain = 'navalha.test'`;
  await sql`update tenant_domains set status = 'pending' where domain = 'navalha.localhost'`;
  const report = (await styleDemos({ apply: true })).find((r) => r.slug === 'navalha')!;
  assert.match(report.warnings.join(), /navalha\.localhost is not an active address/);
  const [{ domain }] = await sql<{ domain: string }[]>`select domain from tenant_domains where tenant_id = ${ids.navalha} and is_primary`;
  assert.equal(domain, 'navalha.test');
});

test('older examples import missing campaign assets only on apply, leaving other data intact', async () => {
  const id = ids.esmalte;
  const file = await libraryFile('esmalte', 'tartaruga.jpg');
  await sql`update media set file='11111111111111111111111111111111.webp', name='previous.jpg' where tenant_id=${id} and file=${file}`;
  const prior = await untouched();
  const reports = await styleDemos({ refresh: true });
  assert.ok(reports.find(r=>r.slug==='esmalte')!.changes.includes('add demo photo esmalte/tartaruga.jpg'));
  assert.deepEqual(await untouched(),prior);
  await styleDemos({ refresh:true, apply:true });
  assert.equal((await live('esmalte')).hero.data.photo,file);
  assert.equal((await sql`select file from media where tenant_id=${id} and file=${file}`).length,1);
  const after = await untouched();
  for (const key of Object.keys(prior)) if (key !== 'media') assert.deepEqual(after[key],prior[key]);
  assert.ok((await styleDemos({refresh:true})).every(r=>!r.changes.length));
});
