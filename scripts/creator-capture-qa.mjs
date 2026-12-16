// Local synthetic QA. See docs/creator-field-test.md. No worker or outbound delivery.
if (!/^[a-z][a-z0-9-]{1,25}$/.test(process.env.TAG || '') || !process.env.OUT)
  throw Error('Specify TAG and OUT, isolated localhost only');
if (!process.argv.slice(2).length || process.argv.slice(2).some(id => !/^(?:[1-9]|1[0-3])$/.test(id)))
  throw Error('Use numeric creator fixture IDs from 1 to 13');
import { chromium } from 'playwright';
import fs from 'node:fs';
const b = await chromium.launch();
const stage = process.env.STAGE || 'A';
if (!['A', 'B', 'C'].includes(stage)) throw Error('Invalid capture stage');
async function run(n) {
  const slug = process.env.TAG + '-' + n,
    dir = process.env.OUT + '/' + slug + '/' + stage;
  fs.mkdirSync(dir, { recursive: true });
  const url = 'http://' + slug + '.localhost:3423';
  const p = await b.newPage({ locale: 'pt-PT', reducedMotion: 'reduce' });
  p.setDefaultTimeout(4000);
  p.on('pageerror', (err) => console.log(slug, err.message));
  const metrics = [];
  try {
    for (const width of stage === 'A' ? [390, 320, 375, 430, 574, 768, 1024, 1440, 1920] : [390, 1440]) {
      await p.setViewportSize({ width, height: width < 600 ? 844 : 920 });
      if (width === 390 && !(await p.goto(url))?.ok()) throw Error('Site unavailable');
      await p.evaluate(async () => {
        scrollTo(0, 0);
        await document.fonts.ready;
        await Promise.all(
          [...document.images].map((e) => {
            e.loading = 'eager';
            return e.decode().catch(() => {});
          }),
        );
      });
      const path = dir + '/' + width;
      await p.screenshot({ path: path + '.jpg', quality: 78 });
      const m = await p.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
        document.body.scrollHeight,
        document.images.length,
        [...document.images].filter((e) => !e.naturalWidth).length,
      ]);
      metrics.push(m);
      if (m[0] < m[1] || m[4]) { process.exitCode = 1; console.log(slug, m); }
      if (width === 390 || width === 1440) {
        await p.screenshot({ path: path + '-full.jpg', fullPage: true, quality: 78 });
        for (const id of ['tratamentos', 'equipa', 'visite']) {
          const el = p.locator('#' + id);
          if (await el.count())
            await el.screenshot({ path: path + '-' + id + '.jpg', timeout: 1500 }).catch(() => {});
        }
      }
    }
    fs.writeFileSync(dir + '/results.json', JSON.stringify(metrics));
    const editor = await b.newPage({
      storageState: '/tmp/mm-auth/' + slug + '/auth.json',
      locale: 'pt-PT',
      viewport: { width: 1440, height: 920 },
    });
    await editor.goto(url + '/admin/site/editor');
    await editor.locator('.ed-frame').waitFor({ state: 'attached', timeout: 5000 });
    for (const width of [1440, 390]) {
      await editor.setViewportSize({ width, height: 900 });
      await editor.waitForTimeout(200);
      await editor.screenshot({ path: dir + '/editor-' + width + '.jpg' });
    }
    await editor.close();
  } catch (e) {
    process.exitCode = 1;
    console.log(slug, e.message.slice(0, 100));
  }
  await p.close();
}
const jobs = process.argv.slice(2);
await Promise.all(
  [1, 2, 3].map(async () => {
    while (jobs.length) await run(jobs.shift());
  }),
);
await b.close();
