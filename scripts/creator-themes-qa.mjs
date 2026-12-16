// Local synthetic QA. See docs/creator-field-test.md. No worker or outbound delivery.
if (!/^[a-z][a-z0-9-]{1,25}$/.test(process.env.TAG || '') || !process.env.OUT)
  throw Error('Specify TAG and OUT, isolated localhost only');
if (!process.argv.slice(2).length || process.argv.slice(2).some(id => !/^(?:[1-9]|1[0-3])$/.test(id)))
  throw Error('Use numeric creator fixture IDs from 1 to 13');
import { chromium } from 'playwright';
import fs from 'node:fs';
const biz = [
  [
    'Maison Lumière',
    'Chiado, Lisboa',
    1,
    'Corte, cor e madeixas no Chiado. Escolhemos o tom consigo à luz natural.',
    'Camila',
  ],
  ['Ferro & Navalha', 'Porto', 2, 'Do degradê à barba à navalha. Escolha o seu barbeiro e marque a hora.', 'Rui'],
  [
    'Studio Inês',
    'Coimbra',
    3,
    'Unhas naturais, verniz gel e desenhos à mão livre. Traga a sua inspiração.',
    'Inês',
  ],
  ['Sereno Spa', 'Cascais', 0, 'Massagens e rituais de corpo junto ao mar, em Cascais.', 'Maria'],
  [
    'Lotus Thai Massage',
    'Lisboa',
    0,
    'Massagem tailandesa com ou sem óleo. Escolha entre 30, 60 ou 90 minutos.',
    'Lara',
  ],
  [
    'Clínica Aurora',
    'Braga',
    5,
    'Cuidados de rosto em Braga. Falamos sobre a sua rotina antes de cada sessão.',
    'Sofia',
  ],
  ['Cabeleireiro da Ana', 'Amadora', 1, 'Cortes e penteados para toda a família.', 'Ana'],
  ['Beatriz Beauty', 'Setúbal', 4, 'Pestanas e sobrancelhas. Morada enviada após a marcação.', 'Beatriz'],
  [
    'Studio Central Hair & Beauty',
    'Parque das Nações, Lisboa',
    1,
    'Cabelo, unhas e estética num só espaço.',
    'Marta',
  ],
  ['Espaço Bem-Estar', 'Faro', 0, '', 'João'],
];
const b = await chromium.launch();
const app = 'http://app.localhost:3423';
async function run(i) {
  const [name, city, t, brief, owner] = biz[i];
  const slug = process.env.TAG + '-themes-' + (i + 1),
    dir = process.env.OUT + '/' + slug;
  fs.mkdirSync('/tmp/mm-auth/' + slug, { recursive: true, mode: 0o700 });
  fs.mkdirSync(dir, { recursive: true });
  const c = await b.newContext({
    locale: 'pt-PT',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const p = await c.newPage();
  p.setDefaultTimeout(5000);
  const shot = async (n) => {
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: dir + '/' + n + '.jpg' });
  };
  try {
    const start = Date.now();
    await p.goto(app + '/criar/inicio?lang=pt');
    await p.fill('input[name=email]', slug + '@example.invalid');
    await p.locator('main form button[type=submit]').click();
    await p.waitForURL(/\/criar\/2$/);
    for (const [k, v] of Object.entries({ name, city, brief, owner_name: owner, phone: '912345678' }))
      await p.fill('[name=' + k + ']', v);
    await p.check(
      'input[name=trade][value=' +
        ['massagem', 'cabeleireiro', 'barbearia', 'unhas', 'depilacao', 'rosto'][t] +
        ']',
    );
    await p.click('.sticky-actions button[type=submit]');
    await p.waitForURL(/\/criar\/3$/);
    await p.frameLocator('.creator-canvas iframe').locator('body').waitFor();
    const preview = Date.now() - start;
    await shot('creator');
    const style = await p.locator('input[name=family]').first().inputValue();

    const opts = await p.locator('.creator-option').evaluateAll((es) => es.map((e) => e.href));
    for (const href of opts) {
      await p.goto(href);
      const family = new URL(href).searchParams.get('familia');
      const u = await p.locator('.creator-canvas iframe').getAttribute('src');
      const a = await c.newPage();
      for (const width of [1440, 390]) {
        await a.setViewportSize({ width, height: 900 });
        if (width === 1440) await a.goto(app + u);
        await a.evaluate(() => document.fonts.ready);
        await a.screenshot({ path: dir + '/' + family + '-' + width + '.jpg' });
        if (await a.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
          process.exitCode = 1;
          console.log('overflow', slug, family, width);
        }
      }
      await a.close();
    }
    console.log(slug, opts.length);
  } catch (e) {
    process.exitCode = 1;
    console.log(
      slug,
      p.url().split('?')[0],
      e.message.slice(0, 180),
      (await p.locator('body').innerText()).slice(-250),
    );
    await shot('failure');
  }
  await c.close();
}
const jobs = process.argv.slice(2).map((n) => Number(n) - 1);
await Promise.all(
  [1, 2].map(async () => {
    while (jobs.length) await run(jobs.shift());
  }),
);
await b.close();
