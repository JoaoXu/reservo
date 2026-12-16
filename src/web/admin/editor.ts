// The visual site editor. The draft page is shown in a same-origin frame
// (/<page>?preview=1&edit=1), which reports the section the owner taps. Its
// form opens in the side panel on computers or in a bottom sheet on phones.
// Everything saves through the existing handlers and domain functions:
// section forms (saveSection: checked, kept in the draft, undoable), the
// style and business forms (siteSave), and move, hide, duplicate, delete,
// undo, add and publish (plain form posts with return=editor). Nothing here
// writes HTML in the browser: every form is rendered on the server.
import { config } from '../../config.ts';
import { html, raw, type SafeHtml } from '../../lib/html.ts';
import { HttpError, htmlReply, type Ctx, type Reply } from '../../http/core.ts';
import { SECTION_SPECS, SECTION_TYPES, type Section } from '../../domain/sections.ts';
import { heroPhotoVariant, hidesHeroPhoto, siteVariants, undoable } from '../../domain/site-edit.ts';
import type { Page, SiteConfig } from '../../domain/tenants.ts';
import { businessTab, editorState, lookTab, staleMessage } from './site.ts';
import { sources } from './pages.ts';
import { photoLayoutNote, sectionFields, sectionSummary, sectionTypeName, variantName, variantSketch, type FormSources } from './fields.ts';
import { csrfField, flashFrom, tr } from './layout.ts';
import { ASSET_VERSION } from '../layout.ts';
import { mark } from '../brand.ts';
import { focalControl } from './media.ts';
import { mediaThumbUrl } from '../../domain/media.ts';
import { isFamily } from '../../domain/families.ts';
import { draftSteps } from '../../domain/sites.ts';
import { aiBox } from './ai.ts';
import { aiAvailable } from '../../ai/provider.ts';
import { businessFacts, historyButtons, themesCss, themesTab } from './themes.ts';

type Tab = 'sections' | 'style' | 'business';

const BACKGROUNDS: [NonNullable<Section['background']>, string, string][] = [
  ['default', 'Página', 'Page'], ['surface', 'Suave', 'Soft'], ['accent', 'Destaque', 'Accent'], ['ink', 'Escuro', 'Dark'],
];

function pagePath(p: Page): string {
  return p.slug ? `/${p.slug}` : '/';
}

/** One action on a section: its own small form (forms can't nest), returning to the editor. */
function tool(ctx: Ctx, action: string, label: string, opts: { name?: string; value?: string; confirm?: string; danger?: boolean; icon?: string } = {}): SafeHtml {
  return html`<form method="post" action="${action}"${opts.confirm ? html` data-confirm="${opts.confirm}"` : ''}>${csrfField(ctx)}
    <input type="hidden" name="return" value="editor">${opts.name ? html`<input type="hidden" name="${opts.name}" value="${opts.value ?? ''}">` : ''}
    <button type="submit" class="mc-btn mc-btn-sm ${opts.danger ? 'mc-btn-danger' : 'mc-btn-secondary'}">${opts.icon ? html`<span aria-hidden="true">${opts.icon}</span> ` : ''}${label}</button></form>`;
}

function sectionPanel(ctx: Ctx, site: SiteConfig, page: Page, s: Section, i: number, src: FormSources, canUndo: boolean): SafeHtml {
  const l = ctx.locale;
  const spec = SECTION_SPECS[s.type];
  const variants = siteVariants(site, s.type);
  const base = `/admin/site/pages/${page.id}/sections/${s.id}`;
  const bg = s.background ?? 'default';
  // A hero's layouts say whether they show its photo: editor.js moves to one that does when a photo is chosen.
  const photoVariant = s.type === 'hero' ? heroPhotoVariant(site) : '';
  const photoRole = (v: string) => (!photoVariant ? '' : v === photoVariant ? raw('data-shows-photo') : hidesHeroPhoto(v) ? raw('data-hides-photo') : '');
  // The section's photos, each with its framing (a separate form: forms can't nest).
  const photos = spec.fields.filter((f) => f.kind === 'photo')
    .map((f) => src.media.find((m) => m.file === s.data[f.key]))
    .filter((m) => m !== undefined);
  // Thumbnails of the section's photos (single photos first, then a gallery's), for the layout sketches.
  const own = [...photos, ...(Array.isArray(s.data.photos) ? (s.data.photos as unknown[]) : [])
    .map((f) => (f && typeof f === 'object' ? (f as { file?: unknown }).file : f))
    .map((f) => src.media.find((m) => m.file === f)).filter((m) => m !== undefined)].map((m) => mediaThumbUrl(m));
  return html`<section class="ed-section" data-for="${s.id}" hidden aria-labelledby="ed-h-${s.id}">
  <header class="ed-section-head">
    <button type="button" class="ed-back-outline mc-btn mc-btn-quiet mc-btn-sm" data-select="">← ${tr(l, 'Secções', 'Sections')}</button>
    <h2 class="mc-h3" id="ed-h-${s.id}">${sectionTypeName(s.type, l)}</h2>
  </header>
  <div class="ed-tools" role="group" aria-label="${tr(l, 'Ações da secção', 'Section actions')}">
    ${i > 0 ? tool(ctx, `${base}/move`, tr(l, 'Subir', 'Up'), { name: 'dir', value: 'up', icon: '↑' }) : ''}
    ${i < page.sections.length - 1 ? tool(ctx, `${base}/move`, tr(l, 'Descer', 'Down'), { name: 'dir', value: 'down', icon: '↓' }) : ''}
    ${tool(ctx, `${base}/duplicate`, tr(l, 'Duplicar', 'Duplicate'))}
    ${tool(ctx, `${base}/toggle`, s.visible ? tr(l, 'Esconder', 'Hide') : tr(l, 'Mostrar', 'Show'))}
    ${canUndo ? tool(ctx, `${base}/undo`, tr(l, 'Desfazer', 'Undo')) : ''}
    ${tool(ctx, `${base}/delete`, tr(l, 'Apagar', 'Delete'), { name: 'confirm', value: '1', danger: true, confirm: tr(l, `Apagar a secção “${sectionTypeName(s.type, l)}”? Só sai do site quando publicar.`, `Delete the “${sectionTypeName(s.type, l)}” section? It leaves the site when you publish.`) })}
  </div>
  ${s.visible ? '' : html`<p class="mc-notice">${tr(l, 'Esta secção está escondida: não aparece no site.', 'This section is hidden: it isn’t shown on the site.')}</p>`}
  ${s.type === 'services' ? html`<p class="mc-notice"><span>${tr(l, 'Os serviços, as durações e os preços mudam-se em', 'Services, lengths and prices are changed in')} <a href="/admin/services">${tr(l, 'Tratamentos', 'Treatments')}</a>${tr(l, '; aparecem aqui sozinhos, e na marcação.', '; they show here by themselves, and in booking.')}</span></p>` : ''}
  ${s.type === 'team' ? html`<p class="mc-notice"><span>${tr(l, 'As pessoas, as fotos e os horários mudam-se em', 'People, photos and hours are changed in')} <a href="/admin/team">${tr(l, 'Equipa', 'Team')}</a>.</span></p>` : ''}
  <form method="post" action="${base}" class="form ed-form mc-stack" data-for="${s.id}">${csrfField(ctx)}
    <input type="hidden" name="return" value="editor">
    <input type="hidden" name="visible" value="${s.visible ? 'on' : ''}">
    ${photoVariant ? html`<input type="hidden" name="photo_layout" value="auto">` : ''}
    <details class="ed-design">
      <summary><span>${tr(l, 'Design da secção', 'Section design')}</span><small></small></summary>
    ${variants.length > 1 ? html`<fieldset class="ed-group"><legend class="mc-label">${tr(l, 'Disposição', 'Layout')}</legend>
      <div class="variant-choices">${variants.map((v) => html`<label class="variant-choice">
        <input type="radio" name="variant" value="${v}" ${s.variant === v ? 'checked' : ''} ${photoRole(v)}>${variantSketch(s.type, v, own)}<span>${variantName(s.type, v, l)}</span></label>`)}</div>
    </fieldset>` : html`<input type="hidden" name="variant" value="${s.variant}">`}
    <fieldset class="ed-group"><legend class="mc-label">${tr(l, 'Fundo', 'Background')}</legend>
      <div class="ed-bgs">${BACKGROUNDS.map(([k, pt, en]) => html`<label class="ed-bg"><input type="radio" name="background" value="${k}" ${bg === k ? 'checked' : ''}><span class="ed-bg-swatch ed-bg-${k}" aria-hidden="true"></span><span>${tr(l, pt, en)}</span></label>`)}</div>
    </fieldset>
    </details>
    ${sectionFields(ctx, s, src, site.design.family)}
    <div class="ed-error mc-notice mc-notice-danger" role="alert" hidden><p>${tr(l, 'Não foi possível guardar:', 'Couldn’t save:')}</p><ul class="ed-problems"></ul></div>
    <div class="ed-actions">${photoVariant ? html`<div class="ed-photo-note" role="status"><p class="mc-notice" hidden>${photoLayoutNote(photoVariant, l, tr(l, 'Design da secção', 'Section design'))}</p></div>` : ''}<button class="mc-btn" type="submit">${tr(l, 'Guardar', 'Save')}</button></div>
  </form>
  ${photos.map((m, n) => html`<div class="ed-group ed-focal"><p class="mc-label">${photos.length > 1 ? tr(l, `Enquadramento da foto ${n + 1}`, `Framing of photo ${n + 1}`) : tr(l, 'Enquadramento da foto', 'Photo framing')}</p>
    ${focalControl(ctx, m, { page: page.id, section: s.id })}</div>`)}
</section>`;
}

function addPanel(ctx: Ctx, site: SiteConfig, page: Page): SafeHtml {
  const l = ctx.locale;
  const types = SECTION_TYPES.filter((t) => !(page.slug === '' && t === 'hero' && page.sections.some((s) => s.type === 'hero')));
  return html`<section class="ed-section" data-for="__add" hidden aria-labelledby="ed-h-add">
  <header class="ed-section-head">
    <button type="button" class="ed-back-outline mc-btn mc-btn-quiet mc-btn-sm" data-select="">← ${tr(l, 'Secções', 'Sections')}</button>
    <h2 class="mc-h3" id="ed-h-add">${tr(l, 'Adicionar uma secção', 'Add a section')}</h2>
  </header>
  <label class="mc-label">${tr(l, 'Posição', 'Position')}
    <select class="ed-position">
      <option value="0">${tr(l, 'No início', 'At the top')}</option>
      ${page.sections.map((s, i) => html`<option value="${i + 1}" ${i + 1 === page.sections.length ? 'selected' : ''}>${tr(l, 'Depois de', 'After')} ${i + 1} · ${sectionTypeName(s.type, l)}</option>`)}
    </select>
  </label>
  <div class="ed-add-grid">${types.map((t) => html`<form method="post" action="/admin/site/pages/${page.id}/sections">${csrfField(ctx)}
    <input type="hidden" name="return" value="editor"><input type="hidden" name="position" value=""><input type="hidden" name="kind" value="${t}:${siteVariants(site, t)[0]}">
    <button type="submit" class="ed-add">${variantSketch(t, siteVariants(site, t)[0])}<span>${sectionTypeName(t, l)}</span></button></form>`)}</div>
</section>`;
}

export async function editorPage(ctx: Ctx): Promise<Reply> {
  if (!ctx.tenant) throw new HttpError(404, 'Not found');
  ctx.framesOwnOrigin = true;
  const l = ctx.locale;
  const state = await editorState(ctx);
  const t = state.t;
  const page: Page = state.site.pages.find((p) => p.id === ctx.query.get('page')) ?? state.site.pages[0];
  const tab: Tab = (['sections', 'style', 'business'] as const).find((x) => x === ctx.query.get('tab')) ?? 'sections';
  const selected = ctx.query.get('s') ?? '';
  const [src, canUndo, look, steps, facts] = await Promise.all([sources(ctx, state.site), undoable(t.id, page.sections.map((s) => s.id)), lookTab(ctx, t, state.site, {}), draftSteps(t.id), businessFacts(t)]);
  // ?try=<theme>: the canvas shows the draft in that theme; nothing is saved until «Usar este tema».
  const asked = ctx.query.get('try');
  const trying = config.siteFamiliesEnabled && isFamily(asked) && asked !== state.site.design.family ? asked : null;
  const onFamily = !!state.site.design.family;
  // Saved without JavaScript: the server changed the hero's layout to show its new photo.
  const adapted = ctx.query.get('ok') === 'photo_layout' ? page.sections.find((s) => s.id === selected && s.type === 'hero') : undefined;
  const flash = adapted
    ? `${tr(l, 'Guardado no rascunho.', 'Saved to the draft.')} ${photoLayoutNote(adapted.variant, l, tr(l, 'Design da secção', 'Section design'))}`
    : flashFrom(ctx)?.text;
  const changes = state.draft?.changes ?? 0;
  // The preview shows the site in its main language: the fields typed first, and mirrored live.
  const lang = t.default_locale === 'en' ? 'en' : 'pt';
  const th = t.theme;
  const hex = (v: string | undefined, d: string) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
  // Background swatches in the business's own colours (values validated hex), in the nonce'd block.
  const swatches = `.ed-bg-default{background:${hex(th.paper, '#ffffff')}}.ed-bg-surface{background:${hex(th.soft, '#eeeeee')}}.ed-bg-accent{background:${hex(th.accent, '#555555')}}.ed-bg-ink{background:${hex(th.ink, '#111111')}}`;

  const outline = html`<div class="ed-outline">
    ${state.site.pages.length > 1 ? html`<nav class="ed-pages" aria-label="${tr(l, 'Páginas', 'Pages')}">${state.site.pages.map((p) => html`<a href="/admin/site/editor?page=${p.id}" ${p.id === page.id ? raw('aria-current="page"') : ''}>${p.slug ? (l === 'en' && p.title_en ? p.title_en : p.title_pt) : tr(l, 'Início', 'Home')}</a>`)}</nav>` : ''}
    <p class="mc-hint">${tr(l, 'Toque no texto para escrever na pré-visualização. Arraste os pontos para reordenar.', 'Tap text to edit it in the preview. Drag the handles to reorder.')}</p>
    <ol class="ed-list">${page.sections.map((s, i) => html`<li>
      <form class="ed-sort" method="post" action="/admin/site/pages/${page.id}/sections/${s.id}/move">${csrfField(ctx)}
        <input type="hidden" name="return" value="editor"><input type="hidden" name="position">
        <button type="button" class="ed-handle" aria-label="${tr(l, 'Mover', 'Move')} ${sectionTypeName(s.type, l)}" title="${tr(l, 'Arraste ou use as setas', 'Drag or use arrow keys')}"><svg width="16" height="22" aria-hidden="true" fill="currentColor">${[5,11,17].map(y => html`<circle cx="5" cy="${y}" r="1.6"/><circle cx="11" cy="${y}" r="1.6"/>`)}</svg></button>
      </form>
      <button type="button" data-select="${s.id}" class="${s.visible ? '' : 'is-hidden'}">
      <span class="ed-list-name">${sectionTypeName(s.type, l)}</span><span class="ed-list-sub">${s.visible ? sectionSummary(s, l) : tr(l, 'Escondida', 'Hidden')}</span></button>
      <button type="button" class="ed-insert" data-select="__add" data-position="${i + 1}" aria-label="${tr(l, 'Adicionar secção depois de', 'Add section after')} ${sectionTypeName(s.type, l)}">+</button>
    </li>`)}</ol>
    <button type="button" class="mc-btn mc-btn-secondary mc-btn-block" data-select="__add">+ ${tr(l, 'Adicionar secção', 'Add section')}</button>
    <p class="mc-hint"><a href="/admin/site?s=pages">${tr(l, 'Páginas e histórico de versões', 'Pages and version history')}</a></p>
  </div>`;

  const paneError = html`<p class="ed-error mc-notice mc-notice-danger" role="alert" hidden>${tr(l, 'Não foi possível guardar. Verifique os campos e tente de novo.', 'Couldn’t save. Check the fields and try again.')}</p>`;
  const body = html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}" class="mc">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="robots" content="noindex">
<title>${tr(l, 'Editar o site', 'Edit the site')} | ${t.name}</title>
<link rel="preload" href="/static/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/admin.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/platform.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/editor.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/themes.css?v=${ASSET_VERSION}">
<style nonce="${ctx.nonce}">${swatches}${themesCss()}</style>
</head>
<body class="ed" data-lang="${lang}" data-tab="${tab}" data-selected="${selected}" data-saving="${tr(l, 'A guardar…', 'Saving…')}" data-saved="${tr(l, 'Guardado no rascunho', 'Saved to draft')}" data-failed="${tr(l, 'Não guardado', 'Not saved')}" data-edit-label="${tr(l, 'Editar', 'Edit')}" data-stale="${staleMessage(l)}" data-reload="${tr(l, 'Recarregar', 'Reload')}">
<header class="ed-top">
  <a class="ed-back mc-btn mc-btn-quiet mc-btn-sm" href="/admin">← <span class="ed-back-text">${tr(l, 'Painel', 'Dashboard')}</span></a>
  <span class="ed-brand">${mark()}<span class="ed-name">${t.name}</span></span>
  <p class="ed-status" role="status" aria-live="polite">${changes ? tr(l, `${changes} ${changes === 1 ? 'alteração' : 'alterações'} por publicar`, `${changes} unpublished ${changes === 1 ? 'change' : 'changes'}`) : tr(l, 'Tudo publicado', 'All published')}</p>
  ${historyButtons(ctx, steps, tab)}
  <div class="mc-segmented ed-device" role="group" aria-label="${tr(l, 'Pré-visualizar em', 'Preview on')}">
    <button type="button" data-device="desktop" aria-pressed="true">${tr(l, 'Computador', 'Desktop')}</button>
    <button type="button" data-device="phone" aria-pressed="false">${tr(l, 'Telemóvel', 'Phone')}</button>
  </div>
  <a class="mc-btn mc-btn-quiet mc-btn-sm ed-view" href="/admin/site?s=history">${tr(l, 'Versões', 'Versions')}</a>
  <a class="mc-btn mc-btn-secondary mc-btn-sm ed-view" href="${pagePath(page)}?preview=1&amp;lang=${lang}" target="_blank" rel="noopener">${tr(l, 'Ver', 'View')}</a>
  <button type="button" class="mc-btn mc-btn-sm" data-save-section hidden>${tr(l, 'Guardar', 'Save')}</button>
  <button type="button" class="mc-btn mc-btn-sm" data-open="publish" ${changes ? '' : 'disabled'}>${tr(l, 'Publicar', 'Publish')}</button>
</header>
<div class="ed-body">
  <aside class="ed-panel" aria-label="${tr(l, 'Editor', 'Editor')}">
    <button type="button" class="ed-grip" aria-expanded="false" aria-label="${tr(l,'Mostrar ou ocultar o painel','Show or hide editing panel')}"><span class="mc-sheet-handle"></span></button>
    <nav class="mc-tabs ed-tabs" role="tablist">
      <button type="button" role="tab" data-tab="sections" aria-selected="${tab === 'sections'}">${tr(l, 'Secções', 'Sections')}</button>
      <button type="button" role="tab" data-tab="style" aria-selected="${tab === 'style'}">${tr(l, 'Estilo', 'Style')}</button>
      <button type="button" role="tab" data-tab="business" aria-selected="${tab === 'business'}">${tr(l, 'Negócio', 'Business')}</button>
    </nav>
    <div class="ed-pane" data-pane="sections">
      ${aiAvailable() ? html`<details class="ed-assistant">
        <summary>${tr(l, 'Pedir uma alteração à IA', 'Ask AI for a change')}</summary>
        ${aiBox(ctx, 'edit')}
      </details>` : ''}
      ${outline}
      ${page.sections.map((s, i) => sectionPanel(ctx, state.site, page, s, i, src, canUndo.has(s.id)))}
      ${addPanel(ctx, state.site, page)}
    </div>
    <div class="ed-pane" data-pane="style" hidden>
      ${config.siteFamiliesEnabled && aiAvailable() && !trying ? html`<details class="ed-assistant"><summary>${tr(l,'Explorar estilos com IA','Explore styles with AI')}</summary>${aiBox(ctx, 'generate')}</details>` : ''}
      ${aiAvailable() ? html`<button type="button" class="mc-btn mc-btn-secondary" data-end-preview>${tr(l,'Voltar ao rascunho','Return to draft')}</button>` : ''}
      ${config.siteFamiliesEnabled ? themesTab(ctx, state.site, facts, trying, t, src.media) : ''}
      ${onFamily ? '' : html`<details class="th-legacy"><summary>${tr(l, 'Cores e letras do design atual', 'Colours and letters of the current design')}</summary><div class="ed-pane-form">${paneError}${look}</div></details>`}
    </div>
    <div class="ed-pane ed-pane-form" data-pane="business" hidden>
      ${paneError}${businessTab(ctx, t, {})}
      <div class="mc-stack ed-links">
        <p class="mc-label">${tr(l, 'Também no site, editados no painel', 'Also on the site, edited in the dashboard')}</p>
        <a href="/admin/services">${tr(l, 'Serviços e preços', 'Services and prices')}</a>
        <a href="/admin/team">${tr(l, 'Equipa e horários', 'Team and hours')}</a>
        <a href="/admin/media">${tr(l, 'Fotos', 'Photos')}</a>
        <p class="mc-hint">${tr(l, 'Estes dados também mudam as marcações.', 'These also change booking.')}</p>
      </div>
    </div>
  </aside>
  <div class="ed-stage"><iframe class="ed-frame" src="${pagePath(page)}?preview=1&amp;edit=1&amp;lang=${lang}${trying ? `&family=${trying}` : ''}${selected ? `#mc-${selected}` : ''}" title="${tr(l, 'Pré-visualização do rascunho', 'Draft preview')}"></iframe></div>
</div>
<dialog class="mc-dialog" id="publish" aria-labelledby="publish-title">
  <form method="post" action="/admin/site/publish">${csrfField(ctx)}<input type="hidden" name="return" value="editor">
    <div class="mc-dialog-body">
      <h2 class="mc-h2" id="publish-title">${tr(l, 'Publicar o site?', 'Publish the site?')}</h2>
      <p>${tr(l, `${changes} ${changes === 1 ? 'alteração passa a estar visível' : 'alterações passam a estar visíveis'} para os seus clientes.`, `${changes} ${changes === 1 ? 'change becomes' : 'changes become'} visible to your customers.`)}</p>
      <p class="mc-hint">${tr(l, 'Pode voltar a uma versão anterior no histórico, a qualquer momento.', 'You can go back to an earlier version in the history at any time.')}</p>
    </div>
    <div class="mc-dialog-actions"><button type="button" class="mc-btn mc-btn-quiet" data-close>${tr(l, 'Cancelar', 'Cancel')}</button><button type="submit" class="mc-btn">${tr(l, 'Publicar', 'Publish')}</button></div>
  </form>
</dialog>
${flash ? html`<p class="mc-toast ed-toast" role="status">${flash}</p>` : ''}
<script src="/static/js/admin.js?v=${ASSET_VERSION}" defer></script>
<script src="/static/js/admin-media.js?v=${ASSET_VERSION}" defer></script>
<script src="/static/js/editor.js?v=${ASSET_VERSION}" defer></script>
${config.siteFamiliesEnabled ? html`<script src="/static/js/designer.js?v=${ASSET_VERSION}" defer></script>` : ''}
${aiAvailable() ? html`<script src="/static/js/editor-ai.js?v=${ASSET_VERSION}" defer></script>` : ''}
</body>
</html>`;
  return htmlReply(body, 200, { 'cache-control': 'private, no-store' });
}
