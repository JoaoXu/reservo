// The visual site editor (phase 1 spike; grows into the phase 4 editor).
// The draft page is shown in a same-origin frame (/?preview=1&edit=1), which
// reports the section the owner taps. Its form, the same one the section page
// uses (fields.ts), opens in a side panel on computers or a bottom sheet on
// phones. Saving goes through the existing section save (saveSection: checked,
// stored in the draft, undoable); the frame then reloads at that section.
// Nothing here writes HTML in the browser: every form is rendered here.
import { html, type SafeHtml } from '../../lib/html.ts';
import { config } from '../../config.ts';
import { HttpError, htmlReply, type Ctx, type Reply } from '../../http/core.ts';
import { SECTION_SPECS } from '../../domain/sections.ts';
import type { Page } from '../../domain/tenants.ts';
import { editorState } from './site.ts';
import { sources } from './pages.ts';
import { sectionFields, sectionTypeName, variantName, variantSketch } from './fields.ts';
import { csrfField, tr } from './layout.ts';
import { ASSET_VERSION } from '../layout.ts';

export async function editorPage(ctx: Ctx): Promise<Reply> {
  // A spike until phase 4: kept off production.
  if (config.isProd) throw new HttpError(404, 'Not found');
  ctx.framesOwnOrigin = true;
  const l = ctx.locale;
  const state = await editorState(ctx);
  const page: Page = state.site.pages.find((p) => p.id === (ctx.query.get('page') ?? 'home')) ?? state.site.pages[0];
  const src = await sources(ctx, state.site);
  const frameSrc = `${page.slug ? `/${page.slug}` : '/'}?preview=1&edit=1`;

  const forms: SafeHtml[] = page.sections.map((s) => {
    const spec = SECTION_SPECS[s.type];
    return html`<form method="post" action="/admin/site/pages/${page.id}/sections/${s.id}" class="form ed-form" data-for="${s.id}" hidden>${csrfField(ctx)}
      <header class="ed-form-head"><h2>${sectionTypeName(s.type, l)}</h2>
        <button type="button" class="ed-close" aria-label="${tr(l, 'Fechar', 'Close')}">×</button></header>
      ${spec.variants.length > 1 ? html`<fieldset><legend>${tr(l, 'Disposição', 'Layout')}</legend>
        <div class="variant-choices">${spec.variants.map((v) => html`<label class="variant-choice">
          <input type="radio" name="variant" value="${v}" ${s.variant === v ? 'checked' : ''}>${variantSketch(s.type, v)}<span>${variantName(s.type, v, l)}</span></label>`)}</div>
      </fieldset>` : html`<input type="hidden" name="variant" value="${s.variant}">`}
      <label class="check"><input type="checkbox" name="visible" ${s.visible ? 'checked' : ''}> ${tr(l, 'Mostrar no site', 'Show on the site')}</label>
      ${sectionFields(ctx, s, src)}
      <p class="ed-error" role="alert" hidden>${tr(l, 'Não foi possível guardar. Verifique os campos ou abra a', 'Couldn’t save. Check the fields or open the')} <a href="/admin/site/pages/${page.id}/sections/${s.id}">${tr(l, 'página da secção', 'section page')}</a>.</p>
      <div class="ed-actions"><button class="btn" type="submit">${tr(l, 'Guardar', 'Save')}</button></div>
    </form>`;
  });

  const body = html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>${tr(l, 'Editar o site', 'Edit the site')} | ${state.t.name}</title>
<link rel="stylesheet" href="/static/css/admin.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/editor.css?v=${ASSET_VERSION}">
</head>
<body class="ed">
<header class="ed-top">
  <a class="ed-back" href="/admin/site">← ${tr(l, 'Painel', 'Dashboard')}</a>
  <p class="ed-name">${state.t.name}</p>
  <p class="ed-status" role="status" aria-live="polite">${state.draft ? tr(l, 'Rascunho por publicar', 'Unpublished draft') : tr(l, 'Tudo publicado', 'All published')}</p>
  <div class="ed-device" role="group" aria-label="${tr(l, 'Pré-visualizar em', 'Preview on')}">
    <button type="button" data-device="desktop" aria-pressed="true">${tr(l, 'Computador', 'Desktop')}</button>
    <button type="button" data-device="phone" aria-pressed="false">${tr(l, 'Telemóvel', 'Phone')}</button>
  </div>
  <a class="btn btn-small" href="/admin/site">${tr(l, 'Publicar', 'Publish')}</a>
</header>
<div class="ed-body">
  <aside class="ed-panel" aria-label="${tr(l, 'Secções', 'Sections')}">
    <div class="ed-outline">
      <h2>${tr(l, 'Secções', 'Sections')}</h2>
      <p class="muted">${tr(l, 'Toque numa secção do site, ou escolha-a aqui.', 'Tap a section of the site, or pick it here.')}</p>
      <ol>${page.sections.map((s) => html`<li><button type="button" data-select="${s.id}">${sectionTypeName(s.type, l)}${s.visible ? '' : html` <span class="muted">(${tr(l, 'escondida', 'hidden')})</span>`}</button></li>`)}</ol>
    </div>
    <div class="ed-forms">${forms}</div>
  </aside>
  <div class="ed-stage"><iframe class="ed-frame" src="${frameSrc}" title="${tr(l, 'Pré-visualização do rascunho', 'Draft preview')}"></iframe></div>
</div>
<script src="/static/js/admin-media.js?v=${ASSET_VERSION}" defer></script>
<script src="/static/js/editor.js?v=${ASSET_VERSION}" defer></script>
</body>
</html>`;
  return htmlReply(body, 200, { 'cache-control': 'private, no-store' });
}
