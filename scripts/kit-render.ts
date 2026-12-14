// Development aid: renders the sharing kit's story image and poster for a few
// made-up businesses, one per direction, into a folder. Run it inside the
// production image to see the real display faces (macOS ignores sharp's fontfile):
//   docker run --rm -v "$PWD/src:/app/src" -v "$PWD/scripts:/app/scripts" -v /tmp/kit:/out -e NODE_ENV=development <image> node scripts/kit-render.ts /out
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { posterImage, storyImage } from '../src/web/admin/share.ts';
import { PALETTES, DIRECTION_INFO, DIRECTIONS } from '../src/domain/design.ts';
import type { Tenant } from '../src/domain/tenants.ts';

const out = process.argv[2] ?? '.';
const names: Record<string, string> = { organic: 'Maré', soft: 'Esmalte Coimbra', dark: 'Navalha', editorial: 'Atelier do Cabelo', minimal: 'Unhas da Rita' };
for (const direction of DIRECTIONS) {
  const p = PALETTES[DIRECTION_INFO[direction].palettes[0]];
  const t = {
    id: direction, slug: direction, name: names[direction], business_type: 'beauty', primary_domain: null,
    theme: { ink: p.ink, paper: p.paper, accent: p.accent, soft: p.soft },
    site: { schema: 2, design: { direction, palette: DIRECTION_INFO[direction].palettes[0], font: DIRECTION_INFO[direction].fonts[0] }, pages: [] },
    content: {},
  } as unknown as Tenant;
  writeFileSync(join(out, `${direction}-story.png`), await storyImage(t, 'pt'));
  writeFileSync(join(out, `${direction}-poster.png`), await posterImage(t, 'pt'));
}
console.log('written to', out);
