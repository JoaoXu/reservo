// «Partilhar» (/admin/partilhar): what gets the first bookings in. The site's
// address to copy, a line for the Instagram bio, a WhatsApp message, an image
// for Instagram stories and a printable poster with a QR code, both made on
// the server in the business's own style (sharp, the direction's display face,
// the hand-written QR encoder in src/lib/qr.ts).
import sharp from 'sharp';
import { html } from '../../lib/html.ts';
import { HttpError, htmlReply, type Ctx, type Reply } from '../../http/core.ts';
import { siteOf } from '../../domain/sites.ts';
import { tenantBaseUrl, type Tenant } from '../../domain/tenants.ts';
import { qrSvg } from '../../lib/qr.ts';
import { tb } from '../../lib/i18n.ts';
import { DISPLAY, esc, hex, text } from '../og-image.ts';
import { adminPage, tr } from './layout.ts';

/** The address people type or tap: the primary domain if there is one, without the scheme. */
const shortUrl = (t: Tenant) => tenantBaseUrl(t).replace(/^https?:\/\//, '');

function colours(t: Tenant) {
  const dark = siteOf(t).design.direction === 'dark';
  const ink = hex(t.theme.ink, '#141414'), paper = hex(t.theme.paper, '#f4f4f1');
  return { bg: dark ? ink : paper, fg: dark ? paper : ink, accent: hex(t.theme.accent, '#555555'), dark };
}

const cache = new Map<string, Buffer>();
async function cached(key: string, make: () => Promise<Buffer>): Promise<Buffer> {
  const hit = cache.get(key);
  if (hit) return hit;
  const png = await make();
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  cache.set(key, png);
  return png;
}
const versionKey = (t: Tenant, kind: string, l: string) => `${kind}:${t.id}:${(t as { updated_at?: Date }).updated_at?.getTime() ?? 0}:${l}:${tenantBaseUrl(t)}`;

/** 1080×1920, for Instagram and WhatsApp stories: the name, «Marque online», a QR code and the address. */
export async function storyImage(t: Tenant, l: 'pt' | 'en'): Promise<Buffer> {
  return cached(versionKey(t, 'story', l), async () => {
    const W = 1080, H = 1920, PAD = 96;
    const c = colours(t);
    const d = DISPLAY[siteOf(t).design.direction];
    const set = (s: string, size: number, h: number) => text(`<span foreground="${c.fg}">${esc(s)}</span>`, d, W - 2 * PAD, h, 'centre', size);
    const name = await set(c.dark ? t.name.toUpperCase() : t.name, t.name.length > 18 ? 104 : 150, 460);
    const call = await set(l === 'en' ? 'Book online' : 'Marque online', 60, 120);
    const url = await set(shortUrl(t), 40, 80);
    const qrSize = 520, panel = qrSize + 64;
    const qr = await sharp(Buffer.from(qrSvg(tenantBaseUrl(t) + '/', { size: qrSize }))).png().toBuffer();
    const card = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${panel}" height="${panel}"><rect width="100%" height="100%" rx="36" fill="#ffffff"/></svg>`);
    // Top to bottom, centred as one block: accent rule, name, call, QR card, address.
    const block = 10 + 70 + name.h + 40 + call.h + 90 + panel + 48 + url.h;
    let y = Math.max(PAD, Math.round((H - block) / 2));
    const at = (h: number, gap: number) => { const top = y; y += h + gap; return top; };
    const rule = at(10, 70), nameTop = at(name.h, 40), callTop = at(call.h, 90), panelTop = at(panel, 48), urlTop = at(url.h, 0);
    return sharp({ create: { width: W, height: H, channels: 3, background: c.bg } })
      .composite([
        { input: { create: { width: 120, height: 10, channels: 3, background: c.accent } }, left: (W - 120) / 2, top: rule },
        { input: name.input, left: Math.round((W - name.w) / 2), top: nameTop },
        { input: call.input, left: Math.round((W - call.w) / 2), top: callTop },
        { input: card, left: Math.round((W - panel) / 2), top: panelTop },
        { input: qr, left: Math.round((W - qrSize) / 2), top: panelTop + 32 },
        { input: url.input, left: Math.round((W - url.w) / 2), top: urlTop },
      ])
      .png({ compressionLevel: 9 })
      .toBuffer();
  });
}

/** A4 at 150 dpi (1240×1754), for the counter or the door: name, trade, a big QR code, «point the camera», the address. Printed on white. */
export async function posterImage(t: Tenant, l: 'pt' | 'en'): Promise<Buffer> {
  return cached(versionKey(t, 'poster', l), async () => {
    const W = 1240, H = 1754, PAD = 110;
    const c = colours(t);
    const ink = c.dark ? hex(t.theme.ink, '#141414') : c.fg;
    const d = DISPLAY[siteOf(t).design.direction];
    const set = (s: string, size: number, h: number) => text(`<span foreground="${ink}">${esc(s)}</span>`, d, W - 2 * PAD, h, 'centre', size);
    const name = await set(c.dark ? t.name.toUpperCase() : t.name, t.name.length > 18 ? 96 : 140, 340);
    const sub = await set(tb(l, t.business_type, 'biz.category'), 40, 80);
    const line = await set(l === 'en' ? 'Point your phone’s camera here to book' : 'Aponte a câmara do telemóvel para marcar', 40, 100);
    const url = await set(shortUrl(t), 48, 90);
    const fixed = 12 + 60 + name.h + 20 + sub.h + 70 + 60 + line.h + 24 + url.h;
    const qrSize = Math.min(820, H - 2 * PAD - fixed);
    const qr = await sharp(Buffer.from(qrSvg(tenantBaseUrl(t) + '/', { size: qrSize, dark: ink }))).png().toBuffer();
    let y = Math.max(PAD, Math.round((H - fixed - qrSize) / 2));
    const at = (h: number, gap: number) => { const top = y; y += h + gap; return top; };
    const rule = at(12, 60), nameTop = at(name.h, 20), subTop = at(sub.h, 70), qrTop = at(qrSize, 60), lineTop = at(line.h, 24), urlTop = at(url.h, 0);
    return sharp({ create: { width: W, height: H, channels: 3, background: '#ffffff' } })
      .composite([
        { input: { create: { width: 140, height: 12, channels: 3, background: c.accent } }, left: (W - 140) / 2, top: rule },
        { input: name.input, left: Math.round((W - name.w) / 2), top: nameTop },
        { input: sub.input, left: Math.round((W - sub.w) / 2), top: subTop },
        { input: qr, left: Math.round((W - qrSize) / 2), top: qrTop },
        { input: line.input, left: Math.round((W - line.w) / 2), top: lineTop },
        { input: url.input, left: Math.round((W - url.w) / 2), top: urlTop },
      ])
      .png({ compressionLevel: 9 })
      .toBuffer();
  });
}

/** The QR code alone, for a price list, a card or a sticker. */
export async function qrImage(t: Tenant): Promise<Buffer> {
  return cached(versionKey(t, 'qr', ''), () => sharp(Buffer.from(qrSvg(tenantBaseUrl(t) + '/', { size: 1000 }))).png().toBuffer());
}

const FILES: Record<string, { make: (t: Tenant, l: 'pt' | 'en') => Promise<Buffer>; name: string }> = {
  historia: { make: storyImage, name: 'historia' },
  cartaz: { make: posterImage, name: 'cartaz' },
  qr: { make: (t) => qrImage(t), name: 'qr' },
};

/** GET /admin/partilhar/:file.png (?download=1 saves it). */
export async function shareFile(ctx: Ctx): Promise<Reply> {
  const kind = ctx.params.file.replace(/\.png$/, '');
  const f = FILES[kind];
  if (!f) throw new HttpError(404, 'Not found');
  const t = ctx.tenant!;
  const png = await f.make(t, ctx.locale === 'en' ? 'en' : 'pt');
  const headers: Record<string, string> = { 'content-type': 'image/png', 'cache-control': 'private, max-age=300' };
  if (ctx.query.get('download') === '1') headers['content-disposition'] = `attachment; filename="${t.slug}-${f.name}.png"`;
  return { status: 200, headers, body: png };
}

/** GET /admin/partilhar */
export function sharePage(ctx: Ctx): Reply {
  const l = ctx.locale;
  const t = ctx.tenant!;
  const site = `${tenantBaseUrl(t)}/`;
  const bio = tr(l, `Marcações online: ${shortUrl(t)}`, `Book online: ${shortUrl(t)}`);
  const message = tr(l, `Olá! Já pode marcar comigo online, a qualquer hora: ${site}`, `Hi! You can now book with me online, any time: ${site}`);
  const copy = (value: string) => html`<button type="button" class="btn btn-quiet js-copy" data-copy="${value}" data-done="${tr(l, 'Copiado', 'Copied')}" hidden>${tr(l, 'Copiar', 'Copy')}</button>`;
  const body = html`<h1>${tr(l, 'Partilhar o site', 'Share your site')}</h1>
  <p class="muted">${tr(l, 'As primeiras marcações chegam de quem já a conhece. Ponha o link onde os seus clientes estão.', 'The first bookings come from people who already know you. Put the link where your customers are.')}</p>
  <section class="panel share-item">
    <h2>${tr(l, 'O link do seu site', 'Your site’s link')}</h2>
    <p class="share-value"><a href="${site}" target="_blank" rel="noopener">${shortUrl(t)}</a></p>
    <p class="actions">${copy(site)}</p>
  </section>
  <section class="panel share-item">
    <h2>${tr(l, 'Na bio do Instagram', 'In your Instagram bio')}</h2>
    <p class="muted">${tr(l, 'No Instagram: Editar perfil, Links, Adicionar link externo. Cole o link e, na bio, esta frase:', 'On Instagram: Edit profile, Links, Add external link. Paste the link and put this line in your bio:')}</p>
    <p class="share-value">${bio}</p>
    <p class="actions">${copy(bio)}</p>
  </section>
  <section class="panel share-item">
    <h2>${tr(l, 'Por WhatsApp', 'On WhatsApp')}</h2>
    <p class="share-value">${message}</p>
    <p class="actions"><a class="btn" href="https://wa.me/?text=${encodeURIComponent(message)}" target="_blank" rel="noopener">${tr(l, 'Enviar pelo WhatsApp', 'Send on WhatsApp')}</a> ${copy(message)}</p>
  </section>
  <section class="panel share-item share-images">
    <div>
      <h2>${tr(l, 'Imagem para as histórias', 'Image for stories')}</h2>
      <p class="muted">${tr(l, 'Para o Instagram e o WhatsApp. Junte o autocolante de link com o endereço do site.', 'For Instagram and WhatsApp. Add the link sticker with your site’s address.')}</p>
      <img class="share-story" src="/admin/partilhar/historia.png" alt="${tr(l, `Imagem de ${t.name} com o código QR e o endereço do site`, `Image of ${t.name} with the QR code and the site address`)}" width="1080" height="1920" loading="lazy">
      <p class="actions"><a class="btn" href="/admin/partilhar/historia.png?download=1">${tr(l, 'Guardar a imagem', 'Save the image')}</a></p>
    </div>
    <div>
      <h2>${tr(l, 'Cartaz com código QR', 'Poster with a QR code')}</h2>
      <p class="muted">${tr(l, 'Imprima em A4 para o balcão, o espelho ou a porta: quem aponta a câmara do telemóvel abre a página de marcação.', 'Print it on A4 for the counter, the mirror or the door: pointing a phone camera at it opens the booking page.')}</p>
      <img class="share-poster" src="/admin/partilhar/cartaz.png" alt="${tr(l, `Cartaz de ${t.name} com o código QR`, `Poster for ${t.name} with the QR code`)}" width="1240" height="1754" loading="lazy">
      <p class="actions"><a class="btn" href="/admin/partilhar/cartaz.png?download=1">${tr(l, 'Guardar o cartaz', 'Save the poster')}</a>
        <a class="btn btn-quiet" href="/admin/partilhar/qr.png?download=1">${tr(l, 'Só o código QR', 'Just the QR code')}</a></p>
    </div>
  </section>`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Partilhar', 'Share'), body, scripts: ['/static/js/phone.js'] }), 200, { 'cache-control': 'private, no-store' });
}
