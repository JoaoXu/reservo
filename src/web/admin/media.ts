// The image library: upload (shrunk in the browser when JavaScript runs,
// processed again on the server), describe, browse, delete. Owner only. Also
// the picker used by the website and team forms, which can upload in place.
import { awaitingOwner } from '../../domain/tenants.ts';
import { extname } from 'node:path';
import { html, type SafeHtml } from '../../lib/html.ts';
import { IMAGE_ACCEPT, ImageError, looksHeic } from '../../lib/images.ts';
import { isUuid } from '../../lib/validate.ts';
import { config } from '../../config.ts';
import { HttpError, checkSameOrigin, htmlReply, jsonReply, readBody, redirect, type Ctx, type Handler, type Reply } from '../../http/core.ts';
import { readMultipart } from '../../http/multipart.ts';
import { ID_RE } from './site.ts';
import { MediaError, STORED_RE, addMedia, deleteMedia, listMedia, mediaThumbUrl, readLocal, setFocalPoint, setMediaAlt, type Media } from '../../domain/media.ts';
import { adminPage, csrfField, flashFrom, tr } from './layout.ts';

const FILES_PER_REQUEST = 10;

/**
 * Uploads are multipart forms, which the usual form-body CSRF check can't
 * read: the token comes in a header (the dashboard script) or as the first
 * form field (plain form), checked before any file is stored.
 */
export function ownerUpload(h: Handler): Handler {
  return async (ctx) => {
    const l = ctx.locale;
    if (!ctx.session) throw new HttpError(401, tr(l, 'Inicie sessão outra vez.', 'Please sign in again.'));
    checkSameOrigin(ctx);
    if (ctx.session.role !== 'owner' || awaitingOwner(ctx.tenant!)) throw new HttpError(403, tr(l, 'Só o responsável pode alterar isto.', 'Only the owner can change this.'));
    return h(ctx);
  };
}

interface UploadResult { name: string; status: number; error?: string; media?: Media }

export async function mediaUpload(ctx: Ctx): Promise<Reply> {
  const l = ctx.locale;
  const results: UploadResult[] = [];
  const header = ctx.req.headers['x-csrf-token'];
  const fields = await readMultipart(ctx, { maxFileBytes: config.media.maxBytes, maxFiles: FILES_PER_REQUEST }, async (f, fields) => {
    if ((header ?? fields._csrf) !== ctx.session!.csrf) throw new HttpError(403, 'Invalid form token');
    const name = f.name.slice(0, 200);
    if (f.tooLarge) {
      results.push({ name, status: 413, error: tr(l, `Ficheiro maior do que ${config.media.maxBytes / 1024 / 1024} MB.`, `File larger than ${config.media.maxBytes / 1024 / 1024} MB.`) });
      return;
    }
    try {
      const media = await addMedia(ctx.tenant!.id, f.data, { name: name.replace(extname(name), ''), by: ctx.session!.name });
      results.push({ name, status: 201, media });
    } catch (err) {
      if (err instanceof ImageError) results.push({ name, status: 415, error: looksHeic(name)
        ? tr(l, 'Foto HEIC do iPhone: escolha-a pela app Fotos (não pela app Ficheiros) e é convertida sozinha.', 'iPhone HEIC photo: pick it from the Photos app (not the Files app) and it converts by itself.')
        : tr(l, 'Este ficheiro não é uma imagem JPEG, PNG ou WebP válida.', 'This file isn’t a valid JPEG, PNG or WebP image.') });
      else if (err instanceof MediaError && err.code === 'too_many') {
        results.push({ name, status: 409, error: tr(l, `Chegou ao limite de ${config.media.maxPerTenant} fotos. Apague algumas antes de carregar mais.`, `You’ve reached the limit of ${config.media.maxPerTenant} photos. Delete some first.`) });
      } else throw err;
    }
  });
  if (!results.length && (header ?? fields._csrf) !== ctx.session!.csrf) throw new HttpError(403, 'Invalid form token');

  if (String(ctx.req.headers.accept ?? '').includes('application/json')) {
    // The dashboard script sends one file per request.
    const r = results[0];
    if (!r) return jsonReply({ error: tr(l, 'Nenhum ficheiro recebido.', 'No file received.') }, 400);
    if (!r.media) return jsonReply({ error: r.error }, r.status);
    const m = r.media;
    return jsonReply({ id: m.id, file: m.file, url: mediaThumbUrl(m), width: m.width, height: m.height }, 201);
  }
  const failed = results.filter((r) => r.error);
  if (!failed.length) return redirect(results.length ? '/admin/media?ok=uploaded' : '/admin/media');
  return mediaPage(ctx, failed.map((r) => `${r.name}: ${r.error}`).join(' · '));
}

function kb(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

/** Data attributes the upload script reads: the form token and its messages. */
function uploadAttrs(ctx: Ctx): SafeHtml {
  const l = ctx.locale;
  return html`data-csrf="${ctx.session!.csrf}" data-msg-working="${tr(l, 'A enviar', 'Uploading')}" data-msg-done="${tr(l, 'Pronto', 'Done')}"
    data-msg-failed="${tr(l, 'Falhou', 'Failed')}" data-msg-unreadable="${tr(l, 'Não foi possível abrir esta imagem. Use JPEG ou PNG.', 'Couldn’t open this image. Use JPEG or PNG.')}"`;
}

export async function mediaPage(ctx: Ctx, error = ''): Promise<Reply> {
  const l = ctx.locale;
  const items = await listMedia(ctx.tenant!.id);
  const body = html`<h1>${tr(l, 'Fotos', 'Photos')}</h1>
  <p class="muted">${tr(l, 'Logótipo, foto de capa, galeria e fotos da equipa. A localização GPS e outros dados escondidos nas fotos são sempre removidos.', 'Logo, cover photo, gallery and team photos. GPS location and other data hidden in photos is always removed.')}
    ${tr(l, `JPEG, PNG ou WebP, até ${config.media.maxBytes / 1024 / 1024} MB cada, no máximo ${config.media.maxPerTenant} fotos.`, `JPEG, PNG or WebP, up to ${config.media.maxBytes / 1024 / 1024} MB each, ${config.media.maxPerTenant} photos at most.`)}</p>
  ${error ? html`<p class="flash flash-error" role="alert">${error}</p>` : ''}
  <form class="upload" method="post" action="/admin/media/upload" enctype="multipart/form-data">
    ${csrfField(ctx)}
    <label class="btn" for="media-files">${tr(l, 'Carregar fotos', 'Upload photos')}</label>
    <input id="media-files" class="sr-only js-media-files" type="file" name="files" accept="${IMAGE_ACCEPT}" multiple ${uploadAttrs(ctx)}>
    <button class="btn btn-quiet js-nojs" type="submit">${tr(l, 'Enviar as fotos escolhidas', 'Send the chosen photos')}</button>
    <ul id="media-status" class="upload-status" aria-live="polite"></ul>
  </form>
  ${items.length ? html`<ul class="media-grid">${items.map((m) => html`<li class="media-card">
    <img src="${mediaThumbUrl(m)}" alt="" loading="lazy" width="${m.width}" height="${m.height}">
    <div class="media-meta">
      <span class="media-name">${m.name || m.file}</span>
      <small class="muted">${m.width}×${m.height}, ${kb(m.bytes)}</small>
      <form class="media-alt" method="post" action="/admin/media/${m.id}">${csrfField(ctx)}
        <label>${tr(l, 'Descrição (PT)', 'Description (PT)')}<input name="alt_pt" maxlength="200" value="${m.alt_pt}"></label>
        <label>${tr(l, 'Descrição (EN)', 'Description (EN)')}<input name="alt_en" maxlength="200" value="${m.alt_en}"></label>
        <button class="btn btn-small btn-quiet" type="submit">${tr(l, 'Guardar', 'Save')}</button>
      </form>
      <details class="media-focal"><summary>${tr(l, 'Enquadramento', 'Framing')}</summary>${focalControl(ctx, m)}</details>
      <form method="post" action="/admin/media/${m.id}/delete">${csrfField(ctx)}<button class="linklike danger" type="submit">${tr(l, 'Apagar', 'Delete')}</button></form>
    </div>
  </li>`)}</ul>` : html`<p class="empty">${tr(l, 'Ainda não há fotos.', 'No photos yet.')}</p>`}`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Fotos', 'Photos'), body, flash: flashFrom(ctx), scripts: ['/static/js/admin-media.js'] }), error ? 409 : 200);
}

export async function mediaSave(ctx: Ctx): Promise<Reply> {
  if (!isUuid(ctx.params.id)) throw new HttpError(404, 'Not found');
  const body = await readBody(ctx);
  const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!(await setMediaAlt(ctx.tenant!.id, ctx.params.id, { pt: clean(body.alt_pt), en: clean(body.alt_en) }))) throw new HttpError(404, 'Not found');
  return redirect('/admin/media?ok=saved');
}

/**
 * The focal point of a photo: the spot that stays in view wherever the photo is
 * cropped (cover, gallery tiles, team). Two sliders work without JavaScript;
 * with it, tapping the photo places the point (public/js/admin-media.js).
 * It belongs to the photo, so it applies at once wherever the photo is used.
 */
export function focalControl(ctx: Ctx, m: Media, back?: { page: string; section: string }): SafeHtml {
  const l = ctx.locale;
  return html`<form method="post" action="/admin/media/focal" class="focal js-focal">${csrfField(ctx)}
    <input type="hidden" name="file" value="${m.file}">
    ${back ? html`<input type="hidden" name="return" value="editor"><input type="hidden" name="page" value="${back.page}"><input type="hidden" name="s" value="${back.section}">` : ''}
    <div class="focal-frame"><img src="${mediaThumbUrl(m)}" alt="${tr(l, 'Toque no ponto principal da foto', 'Tap the main point of the photo')}" width="${m.width}" height="${m.height}"><span class="focal-dot" aria-hidden="true" hidden></span></div>
    <small class="muted">${tr(l, 'Escolha o ponto que deve ficar sempre à vista quando a foto é cortada. Aplica-se logo em todo o site, também no publicado.', 'Choose the spot that must stay in view when the photo is cropped. It applies at once across the site, the live one included.')}</small>
    <div class="focal-sliders">
      <label>${tr(l, 'Horizontal', 'Horizontal')}<input type="range" name="x" min="0" max="100" step="1" value="${m.focal_x ?? 50}"></label>
      <label>${tr(l, 'Vertical', 'Vertical')}<input type="range" name="y" min="0" max="100" step="1" value="${m.focal_y ?? 50}"></label>
    </div>
    <button class="btn btn-small btn-quiet focal-save" type="submit">${tr(l, 'Guardar enquadramento', 'Save framing')}</button>
  </form>`;
}

/** POST /admin/media/focal: sets a photo's focal point (only this business's photos). */
export async function mediaFocal(ctx: Ctx): Promise<Reply> {
  const body = await readBody(ctx);
  const x = Number(body.x), y = Number(body.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new HttpError(400, 'Bad request');
  if (!(await setFocalPoint(ctx.tenant!.id, String(body.file ?? ''), x, y))) throw new HttpError(404, 'Not found');
  if (body.return === 'editor' && ID_RE.test(String(body.page)) && ID_RE.test(String(body.s))) {
    return redirect(`/admin/site/editor?page=${encodeURIComponent(String(body.page))}&s=${encodeURIComponent(String(body.s))}&ok=saved`);
  }
  return redirect('/admin/media?ok=saved');
}

export async function mediaDelete(ctx: Ctx): Promise<Reply> {
  if (!isUuid(ctx.params.id)) throw new HttpError(404, 'Not found');
  const body = await readBody(ctx);
  try {
    await deleteMedia(ctx.tenant!.id, ctx.params.id, { force: body.confirm === '1' });
  } catch (err) {
    if (!(err instanceof MediaError)) throw err;
    if (err.code === 'not_found') throw new HttpError(404, 'Not found');
    return confirmDelete(ctx, err.where);
  }
  return redirect('/admin/media?ok=deleted');
}

/** The photo is in use: say where, and ask before removing it from there too. */
async function confirmDelete(ctx: Ctx, where: string[]): Promise<Reply> {
  const l = ctx.locale;
  const [m] = (await listMedia(ctx.tenant!.id)).filter((x) => x.id === ctx.params.id);
  const places = where.map((w) => w === 'published' ? tr(l, 'no site publicado', 'on the live site')
    : w === 'draft' ? tr(l, 'no rascunho', 'in the draft') : tr(l, `na foto de ${w.slice(6)}`, `as ${w.slice(6)}’s photo`)).join(', ');
  const body = html`<h1>${tr(l, 'Apagar esta foto?', 'Delete this photo?')}</h1>
  ${m ? html`<p><img class="confirm-thumb" src="${mediaThumbUrl(m)}" alt="" width="${m.width}" height="${m.height}"></p>` : ''}
  <p>${tr(l, `Esta foto está a ser usada (${places}). Se a apagar, deixa de aparecer nesses sítios.`, `This photo is in use (${places}). If you delete it, it disappears from there.`)}</p>
  <form method="post" action="/admin/media/${ctx.params.id}/delete" class="actions">${csrfField(ctx)}
    <input type="hidden" name="confirm" value="1">
    <button class="btn btn-danger" type="submit">${tr(l, 'Apagar mesmo assim', 'Delete anyway')}</button>
    <a class="btn btn-quiet" href="/admin/media">${tr(l, 'Manter a foto', 'Keep the photo')}</a>
  </form>`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Apagar foto', 'Delete photo'), body }), 409);
}

/** Serves locally stored images (development and tests). In production CloudFront serves them. */
export async function localMedia(ctx: Ctx): Promise<Reply> {
  const { tenant, file } = ctx.params;
  if (config.media.storage !== 'local' || !isUuid(tenant) || !STORED_RE.test(file)) throw new HttpError(404, 'Not found');
  const data = await readLocal(`t/${tenant}/${file}`);
  if (!data) throw new HttpError(404, 'Not found');
  const type = file.endsWith('.png') ? 'image/png' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  return { status: 200, headers: { 'content-type': type, 'cache-control': 'public, max-age=31536000, immutable' }, body: data };
}

/** Radio grid to pick one library image (or none) for a form field, with an upload button that adds to it. */
export function mediaPicker(ctx: Ctx, name: string, items: Media[], selected: string | null | undefined): SafeHtml {
  const l = ctx.locale;
  return html`<div class="picker" data-field="${name}">
    <label class="pick pick-none"><input type="radio" name="${name}" value="" ${selected ? '' : 'checked'}><span>${tr(l, 'Nenhuma', 'None')}</span></label>
    <label class="pick pick-upload js-only" hidden><input class="sr-only js-pick-upload" type="file" accept="${IMAGE_ACCEPT}" ${uploadAttrs(ctx)}><span>+ ${tr(l, 'Carregar', 'Upload')}</span></label>
    ${items.map((m) => html`<label class="pick"><input type="radio" name="${name}" value="${m.file}" ${selected === m.file ? 'checked' : ''}>
      <img src="${mediaThumbUrl(m)}" alt="${m.name || m.file}" loading="lazy"></label>`)}
  </div>
  <p class="upload-status pick-status" aria-live="polite"></p>
  <noscript><p class="muted"><a href="/admin/media">${tr(l, 'Carregue fotos na página Fotos', 'Upload photos on the Photos page')}</a></p></noscript>`;
}
