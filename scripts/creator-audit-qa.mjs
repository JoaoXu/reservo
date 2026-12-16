// Local synthetic QA. See docs/creator-field-test.md. No worker or outbound delivery.
if (!/^[a-z][a-z0-9-]{1,25}$/.test(process.env.TAG || '') || !process.env.OUT)
  throw Error('Specify TAG and OUT, isolated localhost only');
if (!process.argv.slice(2).length || process.argv.slice(2).some(id => !/^(?:[1-9]|1[0-3])$/.test(id)))
  throw Error('Use numeric creator fixture IDs from 1 to 13');
import { chromium } from 'playwright';
import fs from 'node:fs';
const b = await chromium.launch();
const jobs = process.argv.slice(2);
await Promise.all(
  [1, 2].map(async () => {
    while (jobs.length) {
      const slug = process.env.TAG + '-' + jobs.shift();
      const data = [];
      for (const width of [390, 1440]) {
        const p = await b.newPage({
          bypassCSP: true,
          locale: 'pt-PT',
          viewport: { width, height: 900 },
          reducedMotion: 'reduce',
        });
        await p.addInitScript(() => {
          window.cls = 0;
          new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.lcp = e.startTime))).observe({
            type: 'largest-contentful-paint',
            buffered: true,
          });
          new PerformanceObserver((l) =>
            l.getEntries().forEach((e) => {
              if (!e.hadRecentInput) window.cls += e.value;
            }),
          ).observe({ type: 'layout-shift', buffered: true });
        });
        await p.goto('http://' + slug + '.localhost:3423/');
        await p.waitForTimeout(360);
        const m = await p.evaluate(() => ({
          w: innerWidth,
          lcp: window.lcp,
          cls: window.cls,
          bytes: performance.getEntriesByType('resource').reduce((n, r) => n + r.transferSize, 0),
          email: document.documentElement.outerHTML.includes('@example.invalid'),
          images: document.images.length,
        }));
        await p.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
        m.axe = await p.evaluate(async () =>
          (
            await axe.run({
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
            })
          ).violations.map((v) => [v.id, v.impact, v.nodes.length, v.nodes[0].target]),
        );
        if (m.axe.length) console.log(slug, width, m.axe);
        if (m.axe.some(([, impact]) => ['critical', 'serious'].includes(impact))) process.exitCode = 1;
        data.push(m);
        await p.close();
      }
      fs.writeFileSync(process.env.OUT + '/' + slug + '/audit.json', JSON.stringify(data));
    }
  }),
);
await b.close();
