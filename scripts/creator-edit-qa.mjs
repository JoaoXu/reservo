// Local synthetic QA. See docs/creator-field-test.md. No worker or outbound delivery.
if (!/^[a-z][a-z0-9-]{1,25}$/.test(process.env.TAG || '') || !process.env.OUT)
  throw Error('Specify TAG and OUT, isolated localhost only');
if (!process.argv.slice(2).length || process.argv.slice(2).some(id => !/^(?:[1-9]|1[0-3])$/.test(id)))
  throw Error('Use numeric creator fixture IDs from 1 to 13');
import { chromium } from 'playwright';
import fs from 'node:fs';
const b = await chromium.launch();
const photos = [
  'fixtures/atelier/ondas',
  'navalha/corte',
  'esmalte/francesa',
  'mare/sala',
  'mare/massagem',
  'mare/toalhas',
  'fixtures/atelier/brushing',
  null,
  'fixtures/atelier/espaco',
  null,
  null,
  'navalha/loja',
  'esmalte/natural',
];
const titles = [
  'Maison Lumière',
  'Ferro & Navalha',
  'Unhas por Inês',
  'Sereno Spa',
  'Massagem tailandesa',
  'Cuidados de rosto',
  'O seu corte na Amadora',
  'Pestanas e sobrancelhas',
  'Cabelo, unhas e estética',
  'Massagens em Faro',
  'O seu olhar',
  'Cabelo e barba',
  'Linhas e cor',
];
async function run(n) {
  const slug = process.env.TAG + '-' + n,
    dir = process.env.OUT + '/' + slug;
  const url = 'http://' + slug + '.localhost:3423';
  const p = await b.newPage({
    locale: 'pt-PT',
    reducedMotion: 'reduce',
    storageState: '/tmp/mm-auth/' + slug + '/auth.json',
  });
  p.setDefaultTimeout(4500);
  try {
    await p.goto(url + '/admin/site/editor');
    const start = Date.now();
    await p.click('.ed-list button[data-select]');
    const s = p.locator('.ed-section:visible');
    const photo = photos[n - 1];
    await s.locator('[name="f.headline_pt"]').fill(titles[n - 1]);
    if (photo) {
      await s
        .locator('input[type=file]')
        .first()
        .setInputFiles('clients/' + photo + '.jpg');
      await s.locator('[name="f.photo"]:checked:not([value=""])').first().waitFor({ state: 'attached' });
    }
    await s.getByText('Guardar', { exact: true }).last().click();
    await p.waitForTimeout(800);
    const mode = () => p.locator('.ed-section:visible [name=variant]:checked').first().inputValue();
    console.log(slug, await mode(), await p.frameLocator('.ed-frame').locator('h1').first().innerText());
    await p.click('[data-open=publish]');
    await p.click('#publish button[type=submit]');
    await p.waitForTimeout(500);
    console.log(slug, Date.now() - start, (await p.locator('.ed-status').innerText()).slice(0, 40));
  } catch (e) {
    process.exitCode = 1;
    console.log(slug, e.message.slice(0, 150));
    await p.screenshot({ path: dir + '/err.jpg' });
  }
  await p.close();
}
const jobs = process.argv.slice(2);
await Promise.all(
  [1, 2].map(async () => {
    while (jobs.length) await run(Number(jobs.shift()));
  }),
);
await b.close();
