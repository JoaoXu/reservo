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
    if (photo) {
      await s.locator('.ed-design summary').click();
      const choices = s.locator('input[name=variant]');
      const opts = await choices.evaluateAll((es) => es.map((e) => e.value));
      const alt = opts.find((v) => v === 'photo') || opts.find((v) => v !== 'type');
      if (alt) await s.locator('[name=variant][value=' + alt + ']').evaluate((e) => e.click());
      console.log(slug, opts, alt);
      await p.waitForTimeout(700);
    }
    await p.click('[data-tab=style]');
    const scheme = [
      'cartaz',
      'brasa',
      'petala',
      'duna',
      'floresta',
      'nevoa',
      'linho',
      'veludo',
      'tinta',
      'mineral',
      'petala',
      'sombra',
      'sal',
    ][n - 1];
    const opt = p.locator('[name=scheme][value=' + scheme + ']');
    if (!(await opt.isChecked())) {
      if (!(await opt.evaluate((e) => e.parentElement.offsetWidth > 0)))
        await p.locator('summary:visible').filter({ hasText: 'Todas as paletas' }).first().click();
      await opt.evaluate((e) => e.click());
      await p.getByText('Guardar no rascunho', { exact: true }).first().click();
      await p.waitForTimeout(650);
    }
    if (await p.isDisabled('[data-open=publish]')) {
      console.log(slug, 'unchanged');
      await p.close();
      return;
    }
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
