// Local synthetic QA. See docs/creator-field-test.md. No worker or outbound delivery.
if (!/^[a-z][a-z0-9-]{1,25}$/.test(process.env.TAG || '') || !process.env.OUT)
  throw Error('Specify TAG and OUT, isolated localhost only');
if (!process.argv.slice(2).length || process.argv.slice(2).some(id => !/^[1-4]$/.test(id)))
  throw Error('Use numeric creator fixture IDs from 1 to 4');
import { locale, reportFailure, runFixtures, verifyEmail, themeLinks } from './creator-inbox-qa.mjs';
import fs from 'node:fs';
async function run(i, b, app, takeCode) {
  const [city, t, brief, owner] = [
    'Vila Real de Santo António',
    [1, 3, 2, 0][i],
    'Massagens & bem-estar. ' + 'Extraordinariamente'.repeat(10),
    'Joana',
  ];
  const name = [
    'Cabeleireiro ExtraordinariamenteLongoComMuitasLetras & Companhia do Algarve',
    'É',
    'L’Atelier & Associados',
    'Joana',
  ][i];
  const slug = process.env.TAG + '-edge-' + (i + 1),
    dir = process.env.OUT + '/' + slug;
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
    await verifyEmail(p, app, slug, takeCode);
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
    await shot('creator');

    await p.click('.creator-photos');
    const sharp = (await import('sharp')).default;
    const testImage = async (w, h, logo) => ({
      name: logo ? 'logo.png' : 'sample.png',
      mimeType: 'image/png',
      buffer: await sharp(
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="' +
            w +
            '" height="' +
            h +
            '">' +
            (i === 2 ? '<rect width="100%" height="100%" fill="white"/>' : '') +
            '<circle cx="50%" cy="50%" r="46%" fill="#835b46"/><path d="M0 0 L' +
            w +
            ' ' +
            h +
            '" stroke="#144" stroke-width="4"/></svg>',
        ),
      )
        .png()
        .toBuffer(),
    });
    await p.setInputFiles(
      '[name=cover]',
      await testImage(
        ...[
          [1200, 500],
          [640, 1100],
          [800, 800],
          [72, 54],
        ][i],
        false,
      ),
    );
    await p.setInputFiles('[name=logo]', await testImage(i === 0 ? 1800 : 220, 200, true));
    await p.click('.sticky-actions button[type=submit]');
    await p.waitForLoadState('load');
    await shot('photo');
    const opts = await themeLinks(p);
    for (const href of i === 0 ? opts : opts.slice(0, 1)) {
      await p.goto(href);
      const family = new URL(href).searchParams.get('familia');
      const u = await p.locator('.creator-canvas iframe').getAttribute('src');
      const a = await c.newPage();
      for (const width of [320, 390, 1440]) {
        await a.setViewportSize({ width, height: 900 });
        if (width === 320) await a.goto(app + u);
        await a.evaluate(() => document.fonts.ready);
        await a.screenshot({ path: dir + '/' + family + '-' + width + '.jpg' });
        if (await a.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
          process.exitCode = 1;
          console.log('overflow', slug, family, width);
        }
      }
      await a.close();
    }
    await p.click('.creator-stage button[type=submit]');
    await p.goto(app + '/criar/servicos');
    const remove = await p.locator('.service-row .service-remove:visible').all();
    if (remove.length < 2) throw Error('Expected multiple services to exercise removal');
    for (const x of remove.slice(1)) await x.click();
    await p.click('.sticky-actions button');
    await p.goto(app + '/criar/previa');
    const count = await p.locator('#tratamentos a').count();
    if (count !== 1) throw Error('Expected exactly one service after removal, got ' + count);
    console.log(slug, 'single', count);
    await shot('single');
  } catch (e) {
    await reportFailure(p, slug, dir, e);
  } finally {
    await c.close();
  }
}
await runFixtures(run);
