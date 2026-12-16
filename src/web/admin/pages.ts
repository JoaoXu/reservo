// The editor for one page of the site and its sections: page settings, the
// list of sections (move, show/hide, undo, delete), adding a section and the
// form for each section. Every change goes to the draft. Forms work without
// JavaScript; ids are looked up inside this business's own site only.
import { html, type SafeHtml } from '../../lib/html.ts';
import { HttpError, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import { listServices, listStaff } from '../../domain/bookings.ts';
import { listMedia } from '../../domain/media.ts';
import { SiteError } from '../../domain/sites.ts';
import { addSection, deleteSection, duplicateSection, findSection, layoutForPhoto, moveSection, saveSection, siteVariants, undoSection, undoable, updatePage } from '../../domain/site-edit.ts';
import { SECTION_TYPES, type Section, type SectionType } from '../../domain/sections.ts';
import type { Page, SiteConfig } from '../../domain/tenants.ts';
import { ID_RE, editorState, fresh, guard, moveButton, problemsBox, saveCtxDraft, siteShell } from './site.ts';
import { photoLayoutNote, problemText, readSectionFields, sectionFields, sectionSummary, sectionTypeName, variantName, variantSketch, type FormSources } from './fields.ts';
import { csrfField, tr } from './layout.ts';

function ids(ctx: Ctx): { pid: string; sid: string } {
  const { pid, sid = 'x' } = ctx.params;
  if (!ID_RE.test(pid) || !ID_RE.test(sid)) throw new HttpError(404, 'Not found');
  return { pid, sid };
}

function pageOf(site: SiteConfig, pid: string): Page {
  const page = site.pages.find((p) => p.id === pid);
  if (!page) throw new HttpError(404, 'Not found');
  return page;
}

const pageName = (p: Page, ctx: Ctx) => (p.slug ? p.title_pt : tr(ctx.locale, 'Página inicial', 'Home page'));
const pagePath = (p: Page) => (p.slug ? `/${p.slug}` : '/');

// --- Page ------------------------------------------------------------------------
export async function pageEditor(ctx: Ctx, problems: string[] = []): Promise<Reply> {
  const l = ctx.locale;
  const { pid } = ids(ctx);
  const state = await editorState(ctx);
  const page = pageOf(state.site, pid);
  const canUndo = await undoable(ctx.tenant!.id, page.sections.map((s) => s.id));
  const base = `/admin/site/pages/${page.id}`;
  const body = html`
  ${problemsBox(ctx, problems)}
  <ol class="section-list">${page.sections.map((s, i) => html`<li class="section-card ${s.visible ? '' : 'is-hidden'}">
    <a class="section-card-main" href="${base}/sections/${s.id}">
      ${variantSketch(s.type, s.variant)}
      <span><strong>${sectionTypeName(s.type, l)}</strong>${s.visible ? '' : html` <span class="badge">${tr(l, 'escondida', 'hidden')}</span>`}
        <small>${variantName(s.type, s.variant, l)} · ${sectionSummary(s, l)}</small></span>
    </a>
    <div class="card-actions">
      <a class="btn btn-small" href="${base}/sections/${s.id}">${tr(l, 'Editar', 'Edit')}</a>
      ${i > 0 ? moveButton(ctx, `${base}/sections/${s.id}/move`, 'up') : ''}
      ${i < page.sections.length - 1 ? moveButton(ctx, `${base}/sections/${s.id}/move`, 'down') : ''}
      <form method="post" action="${base}/sections/${s.id}/toggle" class="inline">${csrfField(ctx)}<button class="btn btn-quiet btn-small" type="submit">${s.visible ? tr(l, 'Esconder', 'Hide') : tr(l, 'Mostrar', 'Show')}</button></form>
      ${canUndo.has(s.id) ? html`<form method="post" action="${base}/sections/${s.id}/undo" class="inline">${csrfField(ctx)}<button class="btn btn-quiet btn-small" type="submit">${tr(l, 'Desfazer', 'Undo')}</button></form>` : ''}
      <a class="linklike danger" href="${base}/sections/${s.id}/delete">${tr(l, 'Apagar', 'Delete')}</a>
    </div>
  </li>`)}</ol>
  ${page.sections.length ? '' : html`<p class="empty">${tr(l, 'Esta página ainda não tem secções.', 'This page has no sections yet.')}</p>`}
  ${page.sections.length < 30 ? html`<p><a class="btn" href="${base}/add">+ ${tr(l, 'Adicionar secção', 'Add a section')}</a></p>` : ''}

  <form method="post" action="${base}" class="form panel">${csrfField(ctx)}
    <h2>${tr(l, 'Definições da página', 'Page settings')}</h2>
    <div class="row">
      <label>${tr(l, 'Título (português)', 'Title (Portuguese)')}<input name="title_pt" value="${page.title_pt}" maxlength="60" ${page.slug ? 'required' : ''}></label>
      <label>${tr(l, 'Título (inglês)', 'Title (English)')}<input name="title_en" value="${page.title_en}" maxlength="60"></label>
    </div>
    ${page.slug ? html`<label>${tr(l, 'Endereço', 'Address')}<input name="slug" value="${page.slug}" maxlength="40" required>
        <small>${tr(l, 'Se mudar, os botões do site que levam a esta página seguem o novo endereço.', 'If you change it, buttons on the site that lead here follow the new address.')}</small></label>
      <label class="check"><input type="checkbox" name="show_in_nav" ${page.show_in_nav ? 'checked' : ''}> ${tr(l, 'Mostrar no menu do site', 'Show in the site menu')}</label>`
      : html`<p class="muted">${tr(l, 'A página inicial não tem endereço próprio e não pode ser apagada.', 'The home page has no address of its own and can’t be deleted.')}</p>`}
    <button class="btn btn-quiet" type="submit">${tr(l, 'Guardar no rascunho', 'Save to draft')}</button>
  </form>`;
  return siteShell(ctx, {
    ...state, title: pageName(page, ctx), back: { href: '/admin/site', text: tr(l, 'Páginas', 'Pages') }, body, preview: pagePath(page),
    status: problems.length ? 422 : 200,
  });
}

export async function pageSave(ctx: Ctx): Promise<Reply> {
  const { pid } = ids(ctx);
  const body = await readBody(ctx);
  const l = ctx.locale;
  try {
    await guard(() => saveCtxDraft(ctx, (cur) => ({
      ...cur,
      site: updatePage(cur.site, pid, {
        title_pt: String(body.title_pt ?? '').trim().slice(0, 60), title_en: String(body.title_en ?? '').trim().slice(0, 60),
        slug: String(body.slug ?? '').trim(), show_in_nav: body.show_in_nav === 'on',
      }),
    }), ctx.session!.name));
  } catch (err) {
    if (!(err instanceof SiteError)) throw err;
    return pageEditor(ctx, err.problems.map((p) => p.includes('already used') ? tr(l, 'Já há uma página com esse endereço.', 'There is already a page with that address.')
      : p.includes('used by the site') ? tr(l, 'Esse endereço é usado pelo próprio site.', 'That address is used by the site itself.')
        : p.startsWith('slug') ? tr(l, 'O endereço só pode ter letras minúsculas, números e hífenes (2 a 40).', 'The address can only have lowercase letters, digits and hyphens (2 to 40).')
          : p.includes('title_pt') ? tr(l, 'Dê um título à página.', 'Give the page a title.') : p));
  }
  return redirect(`/admin/site/pages/${pid}?ok=draft`);
}

// --- Adding a section ---------------------------------------------------------------
export async function sectionChooser(ctx: Ctx): Promise<Reply> {
  const l = ctx.locale;
  const { pid } = ids(ctx);
  const state = await editorState(ctx);
  const page = pageOf(state.site, pid);
  const body = html`<p class="muted">${tr(l, 'Escolha o tipo de secção e a disposição. O conteúdo preenche-se a seguir.', 'Choose the kind of section and its layout. You fill in the content next.')}</p>
  <form method="post" action="/admin/site/pages/${page.id}/sections" class="form">${csrfField(ctx)}
    ${SECTION_TYPES.map((type) => html`<fieldset class="type-choice"><legend>${sectionTypeName(type, l)}</legend>
      <div class="variant-choices">${siteVariants(state.site, type).map((v) => html`<label class="variant-choice">
        <input type="radio" name="kind" value="${type}:${v}" required>${variantSketch(type, v)}<span>${variantName(type, v, l)}</span></label>`)}</div>
    </fieldset>`)}
    <div class="sticky-actions"><button class="btn" type="submit">${tr(l, 'Adicionar e editar', 'Add and edit')}</button></div>
  </form>`;
  return siteShell(ctx, { ...state, title: tr(l, 'Adicionar secção', 'Add a section'), back: { href: `/admin/site/pages/${page.id}`, text: pageName(page, ctx) }, body, preview: pagePath(page) });
}

/**
 * Forms in the visual editor send return=editor: the change is made the same
 * way, then the owner goes back to the editor with the same section selected.
 */
async function editorReturn(ctx: Ctx, pid: string, sid: string | null, ok: string): Promise<Reply | null> {
  const body = await readBody(ctx);
  if (body.return !== 'editor') return null;
  return redirect(`/admin/site/editor?page=${encodeURIComponent(pid)}${sid ? `&s=${encodeURIComponent(sid)}` : ''}&ok=${ok}`);
}

function sectionPosition(value: unknown): number | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) throw new HttpError(400, 'Invalid position');
  return Number(value);
}

export async function sectionAdd(ctx: Ctx): Promise<Reply> {
  const { pid } = ids(ctx);
  const body = await readBody(ctx);
  const [type, variant] = String(body.kind ?? '').split(':') as [SectionType, string];
  if (!(SECTION_TYPES as readonly string[]).includes(type)) return redirect(`/admin/site/pages/${pid}/add`);
  let sid = '';
  await guard(() => saveCtxDraft(ctx, (cur) => {
    if (!siteVariants(cur.site, type).includes(variant)) throw new HttpError(400, tr(ctx.locale, 'Disposição inválida.', 'Invalid layout.'));
    const r = addSection(cur.site, pid, type, variant, sectionPosition(body.position));
    sid = r.section.id;
    return { ...cur, site: r.site };
  }, ctx.session!.name));
  return (await editorReturn(ctx, pid, sid, 'section_added')) ?? redirect(`/admin/site/pages/${pid}/sections/${sid}?ok=section_added`);
}

// --- One section ---------------------------------------------------------------------
export async function sources(ctx: Ctx, site: SiteConfig): Promise<FormSources> {
  const l = ctx.locale;
  const [media, services, staff] = await Promise.all([listMedia(ctx.tenant!.id), listServices(ctx.tenant!.id), listStaff(ctx.tenant!.id)]);
  const categories: FormSources['categories'] = [];
  for (const s of services) if (!categories.some((c) => c.name === s.category)) categories.push({ name: s.category, label: (l === 'en' && s.category_en) || s.category });
  return { media, categories, staff: staff.map((p) => ({ id: p.id, name: p.name })), pages: site.pages };
}

export async function sectionEditor(ctx: Ctx, rejected?: { section: Section; problems: string[] }): Promise<Reply> {
  const l = ctx.locale;
  const { pid, sid } = ids(ctx);
  const state = await editorState(ctx);
  const page = pageOf(state.site, pid);
  const stored = findSection(state.site, pid, sid);
  if (!stored) throw new HttpError(404, 'Not found');
  const s = rejected?.section ?? stored;
  const canUndo = (await undoable(ctx.tenant!.id, [sid])).has(sid);
  const src = await sources(ctx, state.site);
  const base = `/admin/site/pages/${page.id}/sections/${sid}`;
  const body = html`
  ${rejected ? problemsBox(ctx, rejected.problems.map((p) => problemText(s.type, p, l))) : ''}
  ${!rejected && s.type === 'hero' && ctx.query.get('ok') === 'photo_layout' ? html`<p class="flash flash-ok" role="status">${tr(l, 'Guardado no rascunho.', 'Saved to the draft.')} ${photoLayoutNote(s.variant, l, tr(l, 'Disposição', 'Layout'))}</p>` : ''}
  <form method="post" action="${base}" class="form section-form">${csrfField(ctx)}
    ${siteVariants(state.site, s.type).length > 1 ? html`<fieldset><legend>${tr(l, 'Disposição', 'Layout')}</legend>
      <div class="variant-choices">${siteVariants(state.site, s.type).map((v) => html`<label class="variant-choice">
        <input type="radio" name="variant" value="${v}" ${s.variant === v ? 'checked' : ''}>${variantSketch(s.type, v)}<span>${variantName(s.type, v, l)}</span></label>`)}</div>
    </fieldset>` : html`<input type="hidden" name="variant" value="${s.variant}">`}
    <label class="check"><input type="checkbox" name="visible" ${s.visible ? 'checked' : ''}> ${tr(l, 'Mostrar esta secção no site', 'Show this section on the site')}</label>
    ${sectionFields(ctx, s, src, state.site.design.family)}
    <div class="sticky-actions">
      <button class="btn" type="submit">${tr(l, 'Guardar no rascunho', 'Save to draft')}</button>
      <a class="btn btn-quiet" href="/admin/site/pages/${page.id}">${tr(l, 'Voltar à página', 'Back to the page')}</a>
    </div>
  </form>
  ${canUndo ? html`<form method="post" action="${base}/undo" class="inline">${csrfField(ctx)}<button class="btn btn-quiet btn-small" type="submit">${tr(l, 'Desfazer a última alteração', 'Undo the last change')}</button></form>` : ''}`;
  return siteShell(ctx, {
    ...state, title: sectionTypeName(s.type, l), back: { href: `/admin/site/pages/${page.id}`, text: pageName(page, ctx) }, body,
    preview: `${pagePath(page)}#s-${sid}`, status: rejected ? 422 : 200,
  });
}

export async function sectionSave(ctx: Ctx): Promise<Reply> {
  const { pid, sid } = ids(ctx);
  const body = await readBody(ctx);
  const state = await editorState(ctx);
  const current = findSection(state.site, pid, sid);
  if (!current) throw new HttpError(404, 'Not found');
  const submitted = String(body.variant ?? current.variant);
  const data = readSectionFields(current.type, body);
  const next = {
    // The visual editor changes the layout in the form itself, where the owner sees it, and says so
    // (photo_layout=chosen): its layout is final. Other forms get the layout their new photo needs.
    variant: body.photo_layout === 'chosen' ? submitted : layoutForPhoto(state.site, current, { variant: submitted, data }),
    visible: body.visible === 'on', data,
    // The band behind the section (absent from older forms: keep what it had).
    background: body.background === undefined ? current.background : (String(body.background) as Section['background']),
  };
  try {
    await fresh(ctx, (expect) => saveSection(ctx.tenant!.id, pid, sid, () => next, ctx.session!.name, expect));
  } catch (err) {
    if (!(err instanceof SiteError)) throw err;
    return sectionEditor(ctx, { section: { ...current, ...next, variant: submitted }, problems: err.problems });
  }
  const ok = next.variant === submitted ? 'draft' : 'photo_layout';
  return (await editorReturn(ctx, pid, sid, ok)) ?? redirect(`/admin/site/pages/${pid}/sections/${sid}?ok=${ok}`);
}

export async function sectionMove(ctx: Ctx): Promise<Reply> {
  const { pid, sid } = ids(ctx);
  const body = await readBody(ctx);
  const dir = body.dir === 'up' ? 'up' : 'down';
  await guard(() => saveCtxDraft(ctx, (cur) => {
    if (!findSection(cur.site, pid, sid)) throw new SiteError(['section not found']);
    return { ...cur, site: moveSection(cur.site, pid, sid, sectionPosition(body.position) ?? dir) };
  }, ctx.session!.name));
  return (await editorReturn(ctx, pid, sid, 'draft')) ?? redirect(`/admin/site/pages/${pid}?ok=draft`);
}

export async function sectionToggle(ctx: Ctx): Promise<Reply> {
  const { pid, sid } = ids(ctx);
  await guard(() => fresh(ctx, (expect) => saveSection(ctx.tenant!.id, pid, sid, (s) => ({ visible: !s.visible }), ctx.session!.name, expect)));
  return (await editorReturn(ctx, pid, sid, 'draft')) ?? redirect(`/admin/site/pages/${pid}?ok=draft`);
}

export async function sectionUndo(ctx: Ctx): Promise<Reply> {
  const { pid, sid } = ids(ctx);
  const done = await guard(() => fresh(ctx, (expect) => undoSection(ctx.tenant!.id, pid, sid, ctx.session!.name, expect)));
  const toEditor = await editorReturn(ctx, pid, sid, done ? 'undone' : 'nothing_to_undo');
  if (toEditor) return toEditor;
  const back = String(ctx.req.headers.referer ?? '').includes(`/sections/${sid}`) ? `/admin/site/pages/${pid}/sections/${sid}` : `/admin/site/pages/${pid}`;
  return redirect(`${back}?ok=${done ? 'undone' : 'nothing_to_undo'}`);
}

export async function sectionDeleteConfirm(ctx: Ctx): Promise<Reply> {
  const l = ctx.locale;
  const { pid, sid } = ids(ctx);
  const state = await editorState(ctx);
  const page = pageOf(state.site, pid);
  const s = findSection(state.site, pid, sid);
  if (!s) throw new HttpError(404, 'Not found');
  const body: SafeHtml = html`<p>${tr(l, `Apagar a secção “${sectionTypeName(s.type, l)}” (${sectionSummary(s, l)})?`, `Delete the “${sectionTypeName(s.type, l)}” section (${sectionSummary(s, l)})?`)}</p>
    <p class="muted">${tr(l, 'Só sai do site quando publicar. Para a esconder sem a perder, use “Esconder”.', 'It leaves the site when you publish. To hide it without losing it, use “Hide”.')}</p>
    <form method="post" action="/admin/site/pages/${pid}/sections/${sid}/delete" class="actions">${csrfField(ctx)}<input type="hidden" name="confirm" value="1">
      <button class="btn btn-danger" type="submit">${tr(l, 'Apagar secção', 'Delete section')}</button>
      <a class="btn btn-quiet" href="/admin/site/pages/${pid}">${tr(l, 'Manter', 'Keep it')}</a></form>`;
  return siteShell(ctx, { ...state, title: tr(l, 'Apagar secção', 'Delete section'), back: { href: `/admin/site/pages/${pid}`, text: pageName(page, ctx) }, body });
}

export async function sectionDelete(ctx: Ctx): Promise<Reply> {
  const { pid, sid } = ids(ctx);
  const body = await readBody(ctx);
  if (body.confirm !== '1') return redirect(`/admin/site/pages/${pid}/sections/${sid}/delete`);
  await guard(() => saveCtxDraft(ctx, (cur) => {
    if (!findSection(cur.site, pid, sid)) throw new SiteError(['section not found']);
    return { ...cur, site: deleteSection(cur.site, pid, sid) };
  }, ctx.session!.name));
  return (await editorReturn(ctx, pid, null, 'deleted')) ?? redirect(`/admin/site/pages/${pid}?ok=deleted`);
}

/** A copy of the section right after it (new id, same layout, content and background). */
export async function sectionDuplicate(ctx: Ctx): Promise<Reply> {
  const { pid, sid } = ids(ctx);
  let copy = '';
  await guard(() => saveCtxDraft(ctx, (cur) => {
    const r = duplicateSection(cur.site, pid, sid);
    copy = r.section.id;
    return { ...cur, site: r.site };
  }, ctx.session!.name));
  return (await editorReturn(ctx, pid, copy, 'section_added')) ?? redirect(`/admin/site/pages/${pid}/sections/${copy}?ok=section_added`);
}
