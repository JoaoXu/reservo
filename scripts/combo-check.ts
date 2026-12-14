// Development: every direction × every section background × every palette of
// that direction, on one fixture business in the dev database (restored at the
// end). For each combination: axe colour contrast and horizontal overflow at
// phone width. Finds combinations an owner could pick that read badly.
//
//   DATABASE_URL=postgres://…/reservo node --disable-warning=ExperimentalWarning scripts/combo-check.ts [slug]
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { sql } from '../src/db.ts';
import { DIRECTIONS, DIRECTION_INFO, PALETTES } from '../src/domain/design.ts';
import { invalidateTenantCache } from '../src/domain/tenants.ts';
import { createAppServer } from '../src/server.ts';
import type { AddressInfo } from 'node:net';

// Its own app server in this process, so the tenant cache can be cleared after each change.
const server = createAppServer();
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as AddressInfo).port;

const slug = process.argv[2] ?? 'unhas-da-rita';
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const [t] = await sql<{ id: string; site: { design: Record<string, string>; pages: { sections: { background?: string }[] }[] }; theme: Record<string, string> }[]>`select id, site, theme from tenants where slug = ${slug}`;
const original = { site: structuredClone(t.site), theme: structuredClone(t.theme) };
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, bypassCSP: true })).newPage();
const problems: string[] = [];
let n = 0;
try {
  for (const direction of DIRECTIONS) for (const palette of DIRECTION_INFO[direction].palettes) for (const bg of ['default', 'surface', 'accent', 'ink']) {
    const p = PALETTES[palette];
    const site = structuredClone(original.site);
    site.design = { ...site.design, direction, palette, font: DIRECTION_INFO[direction].fonts[0] };
    site.pages[0].sections.forEach((s, i) => { if (i > 0) s.background = bg; });
    await sql`update tenants set site = ${sql.json(site as never)}, theme = ${sql.json({ ...original.theme, ink: p.ink, paper: p.paper, accent: p.accent, soft: p.soft, palette } as never)}, updated_at = now() where id = ${t.id}`;
    invalidateTenantCache();
    await page.goto(`http://${slug}.localhost:${port}/`);
    await page.addScriptTag({ content: AXE });
    const r = await page.evaluate(async () => (window as unknown as { axe: { run: (d: Document, o: unknown) => Promise<{ violations: { id: string; nodes: { target: string[]; any: { message: string }[] }[] }[] }> } }).axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] } }));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    n++;
    for (const v of r.violations) for (const node of v.nodes.slice(0, 2)) problems.push(`${direction}/${palette}/bg=${bg}: ${node.target.join(' ')}: ${node.any[0]?.message.slice(0, 110)}`);
    if (wide > 1) problems.push(`${direction}/${palette}/bg=${bg}: ${wide}px overflow`);
  }
} finally {
  await sql`update tenants set site = ${sql.json(original.site as never)}, theme = ${sql.json(original.theme as never)}, updated_at = now() where id = ${t.id}`;
  invalidateTenantCache();
  await browser.close();
  server.close();
  await sql.end();
}
console.log(`${n} combinations, ${problems.length} problems`);
for (const p of problems) console.log(' ', p);
