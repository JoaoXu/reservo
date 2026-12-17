// Local synthetic QA. See docs/creator-field-test.md. No worker or outbound delivery.
if (!/^[a-z][a-z0-9-]{1,25}$/.test(process.env.TAG || '') || !process.env.OUT)
  throw Error('Specify TAG and OUT, isolated localhost only');
if (!process.argv.slice(2).length || process.argv.slice(2).some(id => !/^(?:[1-9]|1[0-3])$/.test(id)))
  throw Error('Use numeric creator fixture IDs from 1 to 13');
import { locale, reportFailure, runFixtures, verifyEmail } from './creator-inbox-qa.mjs';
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
  ['Olhar da Rita', 'Évora', 6, 'Atendimento individual com hora marcada.', 'Rita'],
  ['Dobra', 'Viseu', 2, 'Cortes curtos e barba no centro histórico de Viseu.', 'Tomás'],
  ['Água & Sal', 'Funchal', 3, 'Manicure, pedicure e desenhos geométricos.', 'Lígia'],
];
async function run(i, b, app, takeCode) {
  const [name, city, t, brief, owner] = biz[i];
  const slug = process.env.TAG + '-' + (i + 1),
    dir = process.env.OUT + '/' + slug;
  fs.mkdirSync('/tmp/mm-auth/' + slug, { recursive: true, mode: 0o700 });
  fs.mkdirSync(dir, { recursive: true });
  const c = await b.newContext({
    locale,
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const p = await c.newPage();
  p.setDefaultTimeout(10000);
  const shot = async (n) => {
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: dir + '/' + n + '.jpg' });
  };
  try {
    const start = Date.now();
    if (i >= 10) await p.setViewportSize({ width: 390, height: 844 });
    await verifyEmail(p, app, slug, takeCode);
    for (const [k, v] of Object.entries({ name, city, brief, owner_name: owner, phone: '912345678' }))
      await p.fill('[name=' + k + ']', v);
    await p.check(
      'input[name=trade][value=' +
        ['massagem', 'cabeleireiro', 'barbearia', 'unhas', 'depilacao', 'rosto', 'olhar'][t] +
        ']',
    );
    await p.click('.sticky-actions button[type=submit]');
    await p.waitForURL(/\/criar\/3$/);
    await p.frameLocator('.creator-canvas iframe').locator('body').waitFor();
    const preview = Date.now() - start;
    await shot('creator');
    if (i === 0 && (await p.locator('.creator-device').count())) {
      await p.click('.creator-device a:last-child');
      await p.frameLocator('.creator-canvas iframe').locator('body').waitFor();
      if (
        (await p
          .frameLocator('.creator-canvas iframe')
          .locator('body')
          .evaluate((e) => e.ownerDocument.defaultView.innerWidth)) !== 390
      )
        throw Error('wrong viewport');
      await shot('phone-preview');
      await p.click('.creator-device a:first-child');
    }
    const style = await p.locator('input[name=family]').first().inputValue();
    await p.click('.creator-stage button[type=submit]');
    await p.waitForURL(/\/criar\/4$/);
    if (process.env.QA_TEAM_HOME === '1') {
      await p.click('[href="/criar/equipa"]');
      await p.fill('[name=person_1]', 'Inês Pereira');
      await p.click('.sticky-actions button');
      await p.waitForURL('**/criar/4?ok=equipa');
      await p.click('[href="/criar/local"]');
      await p.check('[name=place][value=home]');
      await p.fill('[name=address]', 'Rua Fictícia QA 472');
      await p.click('.sticky-actions button');
      await p.waitForURL('**/criar/4?ok=local');
    }
    await shot('review');
    await p.click('[href="/criar/publicar"]');
    await p.waitForURL(/\/criar\/publicar$/);
    await p.fill('[name=slug]', slug);
    await p.locator('.slug-ok').waitFor();
    if (await p.locator('[name=reviewed]').count()) await p.check('[name=reviewed]');
    await p.screenshot({ path: dir + '/summary.jpg', fullPage: true });
    await p.locator('[name=terms]').check();
    await p.locator('[name=dpa]').check();
    await p.click('.sticky-actions button');
    await p.waitForLoadState('load');
    fs.writeFileSync(dir + '/time.json', JSON.stringify({ style, preview, publish: Date.now() - start }));
    await shot('published');
    await p.click('.done a.mc-btn');
    await p.waitForLoadState('load');
    await c.storageState({ path: '/tmp/mm-auth/' + slug + '/auth.json' });
    await p.goto(app.replace('app.localhost', slug + '.localhost') + '/admin');
    if (!p.url().endsWith('/admin')) throw Error('dashboard failed');
    console.log(slug, style);
  } catch (e) {
    await reportFailure(p, slug, dir, e);
  } finally {
    await c.close();
  }
}
await runFixtures(run);
