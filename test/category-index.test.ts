// Category links on long services menus, through the real page renderer: no network, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photos, renderPage, type RenderCtx } from '../src/web/sections.ts';

const FAMILIES = ['editorial', 'muse', 'noir', 'tipo', 'sereno', 'aura', 'linha'];

/** One entry per category: its name and how many services it has. */
const menu = (...cats: [name: string, count: number][]) => cats.flatMap(([category, count], c) =>
  Array.from({ length: count }, (_, i) => ({
    id: `sv${c}-${i}`, category, category_en: category && `${category} EN`, name_pt: `Serviço ${c}-${i}`, name_en: '', description_pt: '', description_en: '',
    duration_min: 30, buffer_min: 0, price_cents: 2500, active: true, sort: i,
  })));

function render(family: string, services: ReturnType<typeof menu>, o: { l?: 'pt' | 'en'; sections?: string[] } = {}): string {
  const rc = {
    tenant: { slug: 'teste', name: 'Estúdio Teste', business_type: 'salon', timezone: 'Europe/Lisbon', content: {} },
    site: { design: { family }, pages: [] }, l: o.l ?? 'pt', services, staff: [], hours: new Map(), openings: [], pics: photos(new Map()),
  } as unknown as RenderCtx;
  const page = { slug: '', sections: (o.sections ?? ['menu']).map((id) => ({ id, type: 'services', variant: 'list', visible: true, data: {} })) };
  return renderPage(page as unknown as Parameters<typeof renderPage>[0], rc).body.value;
}
const links = (out: string) => [...out.matchAll(/<a href="#([^"]+)">([^<]+)<\/a>/g)].map((m) => ({ id: m[1], name: m[2] }));

const LONG = menu(['Cabelo', 12], ['Cor', 10], ['Unhas', 10], ['Rosto', 8], ['Corpo', 7], ['Depilação', 5]);

test('a long menu links to each category, and every link lands on its own heading', () => {
  for (const family of FAMILIES) {
    // Two menus on one page: their anchors must not collide.
    const out = render(family, LONG, { sections: ['um', 'dois'] });
    assert.equal(out.match(/<nav class="cm-jump" aria-label="Categorias">/g)?.length, 2, family);
    const found = links(out);
    assert.deepEqual(found.map((x) => x.name), Array(2).fill(['Cabelo', 'Cor', 'Unhas', 'Rosto', 'Corpo', 'Depilação']).flat(), family);
    for (const x of found) assert.match(out, new RegExp(` id="${x.id}" data-jump>\\s*(?:<h3>)?${x.name}<`), `${family}: ${x.id}`);
    const ids = [...out.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${family}: no id twice`);
  }
});

test('a short menu, or one with fewer than three named categories, is left alone', () => {
  for (const family of FAMILIES) {
    for (const services of [menu(['A', 4], ['B', 4], ['C', 3]), menu(['A', 20], ['B', 20]), menu(['A', 8], ['B', 8], ['', 8])]) {
      const out = render(family, services);
      assert.match(out, /Serviço 0-0/, `${family}: the menu is there`);
      assert.doesNotMatch(out, /cm-jump|data-jump/, family);
    }
    assert.equal(links(render(family, menu(['A', 4], ['B', 4], ['C', 4]))).length, 3, `${family}: twelve services in three categories is enough`);
  }
});

test('category links: unnamed services are skipped, names are translated and escaped', () => {
  for (const family of FAMILIES) {
    const out = render(family, menu(['A', 5], ['', 5], ['<b>B</b>', 5], ['C', 5]), { l: 'en' });
    assert.match(out, /<nav class="cm-jump" aria-label="Categories">/, family);
    assert.deepEqual(links(out), [{ id: 'menu-c0', name: 'A EN' }, { id: 'menu-c2', name: '&lt;b&gt;B&lt;/b&gt; EN' }, { id: 'menu-c3', name: 'C EN' }], family);
  }
});
