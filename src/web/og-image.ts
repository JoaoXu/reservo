// The link-preview image (Open Graph) for a business without a photo: a
// 1200×630 card in its own palette, with its name set in its direction's
// display face, and the trade and town underneath. Shown when the site is
// shared on WhatsApp, Instagram or Facebook. Rendered with sharp's text input
// from the TrueType fonts in src/assets/og-fonts (the server image has no
// system fonts), and kept in memory per site version.
import { resolve } from 'node:path';
import sharp from 'sharp';
import { inTown, tb, type Locale } from '../lib/i18n.ts';
import { log } from '../lib/log.ts';
import type { Ctx, Reply } from '../http/core.ts';
import { siteOf } from '../domain/sites.ts';
import type { Direction } from '../domain/design.ts';
import type { Tenant } from '../domain/tenants.ts';

const FONT_DIR = resolve(import.meta.dirname, '..', 'assets', 'og-fonts');
// Fontconfig reads this once, when sharp first renders text.
process.env.FONTCONFIG_FILE ??= resolve(FONT_DIR, 'fonts.conf');

export const DISPLAY: Record<Direction, { file: string; family: string }> = {
  organic: { file: 'Newsreader.ttf', family: 'Newsreader' },
  soft: { file: 'Jost.ttf', family: 'Jost' },
  dark: { file: 'Oswald.ttf', family: 'Oswald' },
  editorial: { file: 'InstrumentSerif.ttf', family: 'Instrument Serif' },
  minimal: { file: 'SchibstedGrotesk.ttf', family: 'Schibsted Grotesk' },
};

const W = 1200, H = 630, PAD = 80;
const cache = new Map<string, Buffer>();

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const hex = (v: string | undefined, d: string) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : d);

/** Rendered text (Pango markup, escaped) as a PNG buffer, fitted into the box, in a direction's display face. */
export async function text(markup: string, d: (typeof DISPLAY)[Direction], width: number, height: number, align: 'left' | 'centre' = 'left', size?: number): Promise<{ input: Buffer; h: number; w: number }> {
  // With a size, the text is set at that size and wraps at the width; without, it is fitted into the box.
  const box = size ? { font: `${d.family} ${size}` } : { font: d.family, height };
  const img = sharp({ text: { text: markup, ...box, fontfile: resolve(FONT_DIR, d.file), width, rgba: true, wrap: 'word', align: align === 'centre' ? 'centre' : 'left' } });
  const { data, info } = await img.png().toBuffer({ resolveWithObject: true });
  return { input: data, h: info.height, w: info.width };
}

export async function ogImageFor(t: Tenant, l: Locale): Promise<Buffer> {
  const design = siteOf(t).design;
  const updated = (t as { updated_at?: Date }).updated_at?.getTime() ?? 0;
  const key = `${t.id}:${updated}:${design.direction}:${l}:${t.name}:${t.content.city ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const th = t.theme;
  const dark = design.direction === 'dark';
  const bg = dark ? hex(th.ink, '#1c1c1c') : hex(th.paper, '#f4f4f1');
  const fg = dark ? hex(th.paper, '#f2f0eb') : hex(th.ink, '#141414');
  const accent = hex(th.accent, '#555555');
  const d = DISPLAY[design.direction];
  const name = dark ? t.name.toUpperCase() : t.name;
  const sub = `${tb(l, t.business_type, 'biz.category')}${t.content.city ? ` ${inTown(t.content.city, l)}` : ''}`;
  const title = await text(`<span foreground="${fg}">${esc(name)}</span>`, d, W - 2 * PAD, 300);
  const line = await text(`<span foreground="${fg}">${esc(sub)}</span>`, d, W - 2 * PAD, 44);
  const titleTop = Math.round((H - title.h) / 2) - 30;
  const png = await sharp({ create: { width: W, height: H, channels: 3, background: bg } })
    .composite([
      { input: { create: { width: 96, height: 8, channels: 3, background: accent } }, left: PAD, top: PAD },
      { input: title.input, left: PAD, top: Math.max(PAD + 40, titleTop) },
      { input: line.input, left: PAD, top: H - PAD - line.h },
    ])
    .png({ compressionLevel: 9 })
    .toBuffer();
  if (cache.size > 300) cache.delete(cache.keys().next().value!);
  cache.set(key, png);
  return png;
}

/** GET /og.png on a business's site. */
export async function ogImage(ctx: Ctx): Promise<Reply> {
  try {
    const png = await ogImageFor(ctx.tenant!, ctx.locale);
    return { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' }, body: png };
  } catch (err) {
    log.warn('preview image failed', { tenant: ctx.tenant?.slug, err });
    return { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: 'Not found' };
  }
}
