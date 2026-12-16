// "O meu site": the owner's website editor. Everything is saved to a draft,
// previewed, then published; any earlier version can be restored. This file
// has the frame shared by every editor page (draft bar, tabs) and the Pages,
// Look, Business and History tabs; pages and sections are in pages.ts.
// Owner only (staff can't change the site).
import { html, raw, type SafeHtml } from '../../lib/html.ts';
import { FieldErrors, email as emailField, hexColor, httpUrl, isUuid, phone as phoneField, str } from '../../lib/validate.ts';
import { HttpError, htmlReply, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import type { SiteConfig, Tenant, TenantContent } from '../../domain/tenants.ts';
import {
  SiteError, discardDraft, draftVersion, listVersions, publishDraft, publishedVersion, restoreVersion, saveDraft, siteOf, withVersion, type SiteVersion, StaleDraftError, draftToken, type DraftToken, type SiteFields,
} from '../../domain/sites.ts';
import { PAGE_TEMPLATES, addPage, deletePage, movePage } from '../../domain/site-edit.ts';
import { DIRECTIONS, DIRECTION_INFO, FONT_INFO, PALETTES, contrastProblems, directionOf, fontPairFor, type Direction } from '../../domain/design.ts';
import { listMedia, ownFiles } from '../../domain/media.ts';
import { instagramToSave } from '../contact.ts';
import { mediaPicker } from './media.ts';
import { adminPage, csrfField, fieldError, flashFrom, tr } from './layout.ts';

const TABS = ['pages', 'look', 'business', 'history'] as const;
type Tab = (typeof TABS)[number];
const TAB_NAMES: Record<Tab, [string, string]> = { pages: ['Páginas', 'Pages'], look: ['Aspeto', 'Look'], business: ['Negócio', 'Business'], history: ['Histórico', 'History'] };

export const ID_RE = /^[a-z0-9-]{1,24}$/;

/** What the editor works on: the draft if there is one, otherwise what's live. */
export async function editorState(ctx: Ctx): Promise<{ draft: SiteVersion | null; published: SiteVersion | null; t: Tenant; site: SiteConfig }> {
  const [draft, published] = await Promise.all([draftVersion(ctx.tenant!.id), publishedVersion(ctx.tenant!.id)]);
  const t = draft ? withVersion(ctx.tenant!, draft) : ctx.tenant!;
  // Every form rendered from here on carries this state (csrfField).
  ctx.draftToken = draftToken(draft);
  return { draft, published, t, site: siteOf(t) };
}

export const staleMessage = (l: 'pt' | 'en'): string => tr(l,
  'O rascunho mudou entretanto (noutro separador ou aparelho). Nada foi alterado: recarregue a página para ver o estado atual e repita a alteração.',
  'The draft changed in the meantime (another tab or device). Nothing was changed: reload the page to see the current state and make the change again.');

/** The draft state a submitted form was made from. A form without it is refused: every editor form carries it. */
export async function draftExpect(ctx: Ctx): Promise<DraftToken> {
  const body = await readBody(ctx);
  const rev = Number.parseInt(String(body.rev ?? ''), 10);
  if (body.rev === undefined || Number.isNaN(rev)) throw new HttpError(409, staleMessage(ctx.locale));
  return { draftId: String(body.draft ?? ''), rev };
}

/** Runs a change to the draft; one based on an older state answers 409 and changes nothing. */
export async function fresh<T>(ctx: Ctx, fn: (expect: DraftToken) => Promise<T>): Promise<T> {
  const expect = await draftExpect(ctx);
  try {
    return await fn(expect);
  } catch (err) {
    if (err instanceof StaleDraftError) throw new HttpError(409, staleMessage(ctx.locale));
    throw err;
  }
}

/** saveDraft for the editor's handlers: always checked against the state the form was made from. */
export function saveCtxDraft(ctx: Ctx, change: (current: SiteFields) => SiteFields, by: string): Promise<SiteVersion> {
  return fresh(ctx, (expect) => saveDraft(ctx.tenant!.id, change, by, null, { expect }));
}

/** The bar on every editor page: what's waiting to be published, and the buttons to do it. */
function draftBar(ctx: Ctx, draft: SiteVersion | null, published: SiteVersion | null, previewPath: string): SafeHtml {
  const l = ctx.locale;
  if (!draft) {
    return html`<div class="site-status" role="status"><p>${tr(l, 'Tudo publicado', 'Everything is published')}${published ? html` (${tr(l, 'versão', 'version')} ${published.number})` : ''}. ${tr(l, 'As alterações ficam num rascunho até as publicar.', 'Changes go into a draft until you publish them.')}</p>
      <a class="btn btn-quiet btn-small" href="/" target="_blank" rel="noopener">${tr(l, 'Ver o meu site', 'View my site')}</a></div>`;
  }
  const n = draft.changes || 1;
  return html`<div class="site-status draft" role="status">
    <p><strong>${tr(l, n === 1 ? '1 alteração por publicar' : `${n} alterações por publicar`, n === 1 ? '1 change to publish' : `${n} changes to publish`)}</strong>
      <span class="muted">${tr(l, 'O site público ainda mostra a versão anterior.', 'The public site still shows the previous version.')}</span></p>
    <div class="site-actions">
      <a class="btn btn-quiet btn-small" href="${previewPath}${previewPath.includes('?') ? '&' : '?'}preview=1" target="_blank" rel="noopener">${tr(l, 'Pré-visualizar', 'Preview')}</a>
      <form method="post" action="/admin/site/publish" class="inline">${csrfField(ctx)}<button class="btn btn-small" type="submit">${tr(l, 'Publicar', 'Publish')}</button></form>
      <form method="post" action="/admin/site/discard" class="inline">${csrfField(ctx)}<button class="linklike danger" type="submit">${tr(l, 'Descartar', 'Discard')}</button></form>
    </div>
  </div>`;
}

/** The frame of every editor page. */
export function siteShell(ctx: Ctx, o: { draft: SiteVersion | null; published: SiteVersion | null; tab?: Tab; title?: string; back?: { href: string; text: string }; body: SafeHtml; status?: number; preview?: string }): Reply {
  const l = ctx.locale;
  const body = html`${o.back ? html`<p class="back"><a href="${o.back.href}">← ${o.back.text}</a></p>` : ''}
  ${o.tab ? html`<header class="adm-head"><h1>${tr(l, 'O meu site', 'My website')}</h1><a class="btn" href="/admin/site/editor">${tr(l, 'Abrir o editor', 'Open the editor')}</a></header>` : html`<h1>${o.title ?? tr(l, 'O meu site', 'My website')}</h1>`}
  ${draftBar(ctx, o.draft, o.published, o.preview ?? '/')}
  ${o.tab ? html`<nav class="tabs" aria-label="${tr(l, 'O meu site', 'My website')}">${TABS.map((s) => html`<a href="/admin/site?s=${s}" ${s === o.tab ? html`aria-current="page"` : ''}>${tr(l, TAB_NAMES[s][0], TAB_NAMES[s][1])}</a>`)}</nav>` : ''}
  ${o.body}`;
  return htmlReply(adminPage(ctx, { title: o.title ?? tr(l, 'O meu site', 'My website'), body, flash: flashFrom(ctx), scripts: ['/static/js/admin-media.js', '/static/js/admin-site.js'] }), o.status ?? 200);
}

/** Problems from a refused save, as a list the owner can read. */
export function problemsBox(ctx: Ctx, problems: string[]): SafeHtml | '' {
  if (!problems.length) return '';
  return html`<div class="flash flash-error" role="alert"><p>${tr(ctx.locale, 'Não foi possível guardar:', 'Couldn’t save:')}</p><ul>${problems.map((p) => html`<li>${p}</li>`)}</ul></div>`;
}

// --- Tabs ------------------------------------------------------------------------
export async function siteAdminPage(ctx: Ctx, errors: Record<string, string> = {}, values?: Record<string, unknown>): Promise<Reply> {
  const tab = (TABS as readonly string[]).includes(ctx.query.get('s') ?? '') ? (ctx.query.get('s') as Tab) : 'pages';
  const state = await editorState(ctx);
  let body: SafeHtml;
  if (tab === 'look') body = await lookTab(ctx, state.t, state.site, errors, values);
  else if (tab === 'business') body = businessTab(ctx, state.t, errors, values);
  else if (tab === 'history') body = await historyTab(ctx);
  else body = pagesTab(ctx, state.site, errors);
  return siteShell(ctx, { ...state, tab, body, status: Object.keys(errors).length ? 422 : 200 });
}

function pagesTab(ctx: Ctx, site: SiteConfig, errors: Record<string, string>): SafeHtml {
  const l = ctx.locale;
  return html`<ul class="page-list">${site.pages.map((p, i) => html`<li class="page-card">
    <div class="page-card-main">
      <a class="page-card-title" href="/admin/site/editor?page=${p.id}">${p.slug ? p.title_pt : tr(l, 'Página inicial', 'Home page')}</a>
      <small class="muted">${p.slug ? `/${p.slug}` : '/'} · ${tr(l, `${p.sections.length} secções`, `${p.sections.length} sections`)}${p.slug && !p.show_in_nav ? tr(l, ' · fora do menu', ' · not in the menu') : ''}</small>
    </div>
    <div class="card-actions">
      <a class="btn btn-small" href="/admin/site/editor?page=${p.id}">${tr(l, 'Editar', 'Edit')}</a>
      <a class="btn btn-small btn-quiet" href="/admin/site/pages/${p.id}">${tr(l, 'Título e endereço', 'Title and address')}</a>
      ${i > 1 ? moveButton(ctx, `/admin/site/pages/${p.id}/move`, 'up') : ''}
      ${i > 0 && i < site.pages.length - 1 ? moveButton(ctx, `/admin/site/pages/${p.id}/move`, 'down') : ''}
      ${i > 0 ? html`<a class="linklike danger" href="/admin/site/pages/${p.id}/delete">${tr(l, 'Apagar', 'Delete')}</a>` : ''}
    </div>
  </li>`)}</ul>
  ${site.pages.length < 10 ? html`<form method="post" action="/admin/site/pages" class="form panel">${csrfField(ctx)}
    <h2>${tr(l, 'Adicionar uma página', 'Add a page')}</h2>
    ${errors.page ? html`<p class="flash flash-error" role="alert">${errors.page}</p>` : ''}
    <div class="row">
      <label>${tr(l, 'Título (português)', 'Title (Portuguese)')}<input name="title_pt" required maxlength="60" placeholder="A nossa história"></label>
      <label>${tr(l, 'Título (inglês)', 'Title (English)')}<input name="title_en" maxlength="60" placeholder="Our story"></label>
    </div>
    <label>${tr(l, 'Endereço (opcional)', 'Address (optional)')}<input name="slug" maxlength="40" placeholder="historia"><small>${tr(l, 'Fica /endereço. Vazio: feito a partir do título.', 'Becomes /address. Empty: made from the title.')}</small></label>
    <fieldset><legend>${tr(l, 'Começar com', 'Start with')}</legend>
      ${Object.entries(PAGE_TEMPLATES).map(([k, v], i) => html`<label class="check"><input type="radio" name="template" value="${k}" ${i === 0 ? 'checked' : ''}> ${tr(l, v.pt, v.en)}</label>`)}
    </fieldset>
    <button class="btn" type="submit">${tr(l, 'Adicionar página', 'Add page')}</button>
  </form>` : html`<p class="muted">${tr(l, 'Chegou ao máximo de 10 páginas.', 'You’ve reached the maximum of 10 pages.')}</p>`}`;
}

export function moveButton(ctx: Ctx, action: string, dir: 'up' | 'down'): SafeHtml {
  const l = ctx.locale;
  return html`<form method="post" action="${action}" class="inline">${csrfField(ctx)}<input type="hidden" name="dir" value="${dir}"><button class="btn btn-quiet btn-small" type="submit" aria-label="${dir === 'up' ? tr(l, 'Subir', 'Move up') : tr(l, 'Descer', 'Move down')}">${dir === 'up' ? '↑' : '↓'}</button></form>`;
}

/** A small drawing of the owner's own name and headline in each style (direction), so the choice is concrete. */
function themeCard(ctx: Ctx, t: Tenant, site: SiteConfig, k: Direction): SafeHtml {
  const l = ctx.locale;
  const hero = site.pages[0].sections.find((s) => s.type === 'hero');
  const headline = (hero && typeof hero.data.headline_pt === 'string' && hero.data.headline_pt) || t.name;
  return html`<label class="theme-card">
    <input type="radio" name="theme" value="${k}" ${site.design.direction === k ? 'checked' : ''}>
    <span class="mini mini-${k}" aria-hidden="true">
      <span class="mini-bar"><span class="mini-name">${t.name}</span><span class="mini-btn"></span></span>
      <span class="mini-hero"><span class="mini-title">${headline.length > 48 ? `${headline.slice(0, 46)}…` : headline}</span><span class="mini-photo"></span></span>
      <span class="mini-rows"><i></i><i></i><i></i></span>
    </span>
    <span class="theme-card-text"><strong>${tr(l, DIRECTION_INFO[k].pt, DIRECTION_INFO[k].en)}</strong><small>${tr(l, DIRECTION_INFO[k].hint_pt, DIRECTION_INFO[k].hint_en)}</small>
      <a href="/?preview=1&amp;theme=${k}" target="_blank" rel="noopener">${tr(l, 'Ver o meu site neste estilo', 'See my site in this style')}</a></span>
  </label>`;
}

export async function lookTab(ctx: Ctx, t: Tenant, site: SiteConfig, errors: Record<string, string>, values?: Record<string, unknown>): Promise<SafeHtml> {
  const l = ctx.locale;
  // A site on one of the themes changes its look in the editor (theme, colours, letters); this form is for the earlier designs.
  if (site.design.family) {
    return html`<p class="mc-notice">${tr(l, 'Este site usa um dos temas novos.', 'This site uses one of the new themes.')} <a href="/admin/site/editor?tab=style">${tr(l, 'Mudar o tema, as cores e as letras no editor', 'Change the theme, colours and letters in the editor')}</a></p>`;
  }
  const th = t.theme;
  const media = await listMedia(ctx.tenant!.id);
  const font = site.design.font;
  // Re-shown after rejected custom colours: keep "custom" selected with what they typed.
  const palette = values ? 'custom' : th.palette && (th.palette === 'custom' || PALETTES[th.palette]) ? th.palette : 'custom';
  // Swatch colours go in a nonce'd style block: the CSP forbids style="".
  const swatches = Object.entries(PALETTES).map(([k, p]) => `.sw-${k} i:nth-child(1){background:${p.ink}}.sw-${k} i:nth-child(2){background:${p.paper}}.sw-${k} i:nth-child(3){background:${p.accent}}.sw-${k} i:nth-child(4){background:${p.soft}}`).join('');
  const v = (k: 'ink' | 'paper' | 'accent' | 'soft', d: string) => String(values?.[k] ?? th[k] ?? d);
  const dir = DIRECTION_INFO[site.design.direction];
  const ordered = [...dir.palettes.map((k) => [k, PALETTES[k]] as const), ...Object.entries(PALETTES).filter(([k]) => !dir.palettes.includes(k))];
  return html`${raw(`<style nonce="${ctx.nonce}">${swatches}</style>`)}<form method="post" action="/admin/site?s=look" class="form">${csrfField(ctx)}
    <fieldset><legend>${tr(l, 'Estilo', 'Style')}</legend>
      <small>${tr(l, 'O estilo muda a disposição e as letras do site inteiro. Guarde e pré-visualize antes de publicar.', 'The style changes the layout and type of the whole site. Save and preview before publishing.')}</small>
      <div class="theme-cards">${DIRECTIONS.map((k) => themeCard(ctx, t, site, k))}</div>
    </fieldset>
    <fieldset><legend>${tr(l, 'Letra', 'Font')}</legend>
      ${dir.fonts.map((k) => html`<label class="check"><input type="radio" name="font" value="${k}" ${font === k ? 'checked' : ''}> ${tr(l, FONT_INFO[k].pt, FONT_INFO[k].en)}</label>`)}
      <small>${tr(l, 'Cada estilo tem as suas letras; ao mudar de estilo, usa-se a primeira até escolher outra.', 'Each style has its own fonts; after changing style, its first font is used until you pick another.')}</small>
    </fieldset>
    <fieldset><legend>${tr(l, 'Cores', 'Colours')}</legend>
      <div class="palettes">${ordered.map(([k, p]) => html`<label class="check choice palette sw-${k}"><input type="radio" name="palette" value="${k}" ${palette === k ? 'checked' : ''}>
        <span class="swatch" aria-hidden="true"><i></i><i></i><i></i><i></i></span> ${tr(l, p.pt, p.en)}</label>`)}
        <label class="check choice palette"><input type="radio" name="palette" value="custom" ${palette === 'custom' ? 'checked' : ''}> ${tr(l, 'Personalizadas (abaixo)', 'Custom (below)')}</label>
      </div>
      <div class="row">
        <label>${tr(l, 'Texto e botões', 'Text and buttons')}<input type="color" name="ink" value="${v('ink', '#1d3a35')}"></label>
        <label>${tr(l, 'Fundo', 'Background')}<input type="color" name="paper" value="${v('paper', '#eef2ee')}"></label>
        <label>${tr(l, 'Destaque', 'Highlight')}<input type="color" name="accent" value="${v('accent', '#7a4e63')}"></label>
        <label>${tr(l, 'Superfícies', 'Surfaces')}<input type="color" name="soft" value="${v('soft', '#dfe7e1')}"></label>
      </div>
      <small>${tr(l, 'As cores personalizadas só são aceites se o texto se ler bem (contraste de pelo menos 4,5:1).', 'Custom colours are accepted only if text stays readable (contrast of at least 4.5:1).')}</small>
      ${errors.colors ? html`<span class="field-error" role="alert">${errors.colors}</span>` : ''}
    </fieldset>
    <fieldset><legend>${tr(l, 'Logótipo', 'Logo')}</legend>
      <small>${tr(l, 'Aparece no topo em vez do nome. PNG com fundo transparente funciona melhor. A foto grande do topo muda-se na secção “Destaque” da página inicial.', 'Shown at the top instead of the name. A PNG with a transparent background works best. The big photo at the top is changed in the home page’s “Hero” section.')}</small>
      ${mediaPicker(ctx, 'logo_file', media, th.logo_file)}
    </fieldset>
    <button class="btn" type="submit">${tr(l, 'Guardar no rascunho', 'Save to draft')}</button>
  </form>`;
}

export function businessTab(ctx: Ctx, t: Tenant, errors: Record<string, string>, values?: Record<string, unknown>): SafeHtml {
  const l = ctx.locale;
  const c = { ...t.content, ...(values ?? {}) } as TenantContent & Record<string, string>;
  return html`<form method="post" action="/admin/site?s=business" class="form">${csrfField(ctx)}
    <p class="muted">${tr(l, 'Usado no rodapé, na secção de horário e morada, nas mensagens e na página de privacidade.', 'Used in the footer, the hours and address section, messages and the privacy page.')}</p>
    <label>${tr(l, 'Nome do negócio', 'Business name')}<input name="name" value="${String(values?.name ?? t.name)}" required maxlength="80">${fieldError(errors, 'name', l)}</label>
    <div class="row">
      <label>${tr(l, 'Morada', 'Address')}<input name="address" value="${c.address ?? ''}" maxlength="120"></label>
      <label>${tr(l, 'Código postal', 'Postcode')}<input name="postal_code" value="${c.postal_code ?? ''}" maxlength="12"></label>
      <label>${tr(l, 'Localidade', 'Town')}<input name="city" value="${c.city ?? ''}" maxlength="60"></label>
    </div>
    <label class="check"><input type="checkbox" name="address_private" ${c.address_private ? 'checked' : ''}> ${tr(l, 'Mostrar a morada só a quem marca. Não aparece no site, mas segue com a confirmação', 'Share the address only with customers who book. It’s not on the site, but comes with the confirmation')}</label>
    <label class="check"><input type="checkbox" name="mobile" ${c.mobile ? 'checked' : ''}> ${tr(l, 'Atendo ao domicílio. O site diz que vai a casa dos clientes e não mostra a morada', 'I work at customers’ homes. The site says you come to them and doesn’t show the address')}</label>
    <p class="muted">${tr(l, 'Com qualquer uma destas opções, o site mostra só a localidade, sem rua, código postal nem mapa.', 'With either option, the site shows only the town, with no street, postcode or map.')}</p>
    <label>${tr(l, 'Link do Google Maps (opcional)', 'Google Maps link (optional)')}<input name="map_url" type="url" value="${c.map_url ?? ''}"><small>${tr(l, 'Se deixar vazio, o site usa a sua morada, desde que seja pública e esteja completa.', 'If you leave this empty, the site uses your address, as long as it’s public and complete.')}</small>${fieldError(errors, 'map_url', l)}</label>
    <div class="row">
      <label>${tr(l, 'Telefone', 'Phone')}<input name="phone" value="${c.phone ?? ''}" maxlength="30"></label>
      <label>WhatsApp<input name="whatsapp" value="${c.whatsapp ?? ''}" maxlength="30">${fieldError(errors, 'whatsapp', l)}</label>
      <label>Email<input name="email" type="email" value="${c.email ?? ''}">${fieldError(errors, 'email', l)}</label>
      <label>Instagram<input name="instagram" value="${c.instagram ?? ''}" maxlength="200" placeholder="@" autocapitalize="off" spellcheck="false"><small>${tr(l, 'Escreva o seu @nome ou cole o link do perfil.', 'Type your @name or paste your profile link.')}</small>${fieldError(errors, 'instagram', l)}</label>
    </div>
    <div class="row">
      <label>${tr(l, 'Nome legal (para o rodapé e privacidade)', 'Legal name (footer and privacy)')}<input name="legal_name" value="${c.legal_name ?? ''}" maxlength="120"></label>
      <label>NIF<input name="nif" value="${c.nif ?? ''}" maxlength="12" inputmode="numeric"></label>
    </div>
    <label>${tr(l, 'Política de cancelamento (português, opcional)', 'Cancellation policy (Portuguese, optional)')}<textarea name="policy_pt" rows="3" maxlength="2000">${c.policy_pt ?? ''}</textarea></label>
    <label>${tr(l, 'Política de cancelamento (inglês, opcional)', 'Cancellation policy (English, optional)')}<textarea name="policy_en" rows="3" maxlength="2000">${c.policy_en ?? ''}</textarea></label>
    <button class="btn" type="submit">${tr(l, 'Guardar no rascunho', 'Save to draft')}</button>
  </form>`;
}

async function historyTab(ctx: Ctx): Promise<SafeHtml> {
  const l = ctx.locale;
  const versions = await listVersions(ctx.tenant!.id);
  const when = (d: Date) => new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : 'pt-PT', { dateStyle: 'medium', timeStyle: 'short', timeZone: ctx.tenant!.timezone }).format(d);
  const label: Record<SiteVersion['status'], [string, string]> = { draft: ['Rascunho', 'Draft'], published: ['Publicada', 'Live'], archived: ['Anterior', 'Earlier'] };
  return html`<p class="muted">${tr(l, 'Cada publicação fica guardada. Repor uma versão publica-a outra vez; o rascunho não é tocado.', 'Every publish is kept. Restoring a version publishes it again; the draft is left alone.')}</p>
  <div class="table-wrap"><table class="table">
    <thead><tr><th>${tr(l, 'Versão', 'Version')}</th><th>${tr(l, 'Estado', 'Status')}</th><th>${tr(l, 'Quando', 'When')}</th><th>${tr(l, 'Por', 'By')}</th><th></th></tr></thead>
    <tbody>${versions.map((v) => html`<tr>
      <td>${v.number}${v.note ? html`<br><small class="muted">${v.note}</small>` : ''}</td>
      <td>${tr(l, label[v.status][0], label[v.status][1])}</td>
      <td>${when(v.published_at ?? v.created_at)}</td>
      <td>${v.created_by}</td>
      <td>${v.status === 'archived' ? html`<form method="post" action="/admin/site/versions/${v.id}/restore" class="inline">${csrfField(ctx)}<button class="btn btn-quiet btn-small" type="submit">${tr(l, 'Repor e publicar', 'Restore and publish')}</button></form>` : ''}</td>
    </tr>`)}</tbody>
  </table></div>`;
}

/** Saves a tab (look or business) to the draft. */
export async function siteSave(ctx: Ctx): Promise<Reply> {
  const tab = ctx.query.get('s');
  const body = await readBody(ctx);
  const errs = new FieldErrors();
  const by = ctx.session!.name;
  const l = ctx.locale;

  if (tab === 'business') {
    const name = str(body, 'name', errs, { max: 80 });
    const content: Record<string, string | boolean> = {};
    for (const [k, max] of [['address', 120], ['postal_code', 12], ['city', 60], ['phone', 30],
      ['legal_name', 120], ['nif', 12], ['policy_pt', 2000], ['policy_en', 2000]] as const) {
      content[k] = str(body, k, errs, { max, required: false });
    }
    // Stored as «@nome», whatever form it was pasted in.
    const instagram = str(body, 'instagram', errs, { max: 200, required: false });
    const keep = instagramToSave(instagram, (await editorState(ctx)).t.content.instagram);
    if (keep === null) errs.add('instagram', 'invalid');
    content.instagram = keep ?? '';
    content.map_url = httpUrl(body, 'map_url', errs) ?? '';
    content.mobile = body.mobile === 'on';
    content.address_private = body.address_private === 'on';
    content.email = emailField(body, 'email', errs, false) ?? '';
    content.whatsapp = str(body, 'whatsapp', errs, { max: 30, required: false }) ? phoneField(body, 'whatsapp', errs, false) : '';
    if (!errs.ok) return siteAdminPage(ctx, errs.errors, body);
    await saveCtxDraft(ctx, (cur) => ({ ...cur, name, content: { ...cur.content, ...content } }), by);
    return redirect('/admin/site?s=business&ok=draft');
  }
  if (tab === 'look') {
    // The earlier designs' form must never overwrite a theme's design (it would lose the theme).
    if ((await editorState(ctx)).site.design.family) throw new HttpError(409, tr(l, 'Este site usa um tema novo: mude as cores no editor.', 'This site uses a new theme: change colours in the editor.'));
    const direction = directionOf(body.theme);
    const font = fontPairFor(direction, body.font);
    const key = String(body.palette ?? 'custom');
    const preset = PALETTES[key];
    const colours = preset
      ? { ink: preset.ink, paper: preset.paper, accent: preset.accent, soft: preset.soft }
      : { ink: hexColor(body, 'ink', errs, '#1d3a35'), paper: hexColor(body, 'paper', errs, '#eef2ee'), accent: hexColor(body, 'accent', errs, '#7a4e63'), soft: hexColor(body, 'soft', errs, '#dfe7e1') };
    const logo = String(body.logo_file ?? '');
    const logo_file = (await ownFiles(ctx.tenant!.id, [logo])).has(logo) ? logo : '';
    if (!errs.ok) return siteAdminPage(ctx, errs.errors);
    const bad = contrastProblems(colours);
    if (bad.length) {
      const msg = bad.map(({ rule, ratio }) => `${tr(l, rule.pt, rule.en)} ${ratio.toFixed(1).replace('.', l === 'pt' ? ',' : '.')}:1`).join('; ');
      return siteAdminPage(ctx, { colors: tr(l, `Estas cores não se leem bem: ${msg}. O mínimo é 4,5:1.`, `These colours aren’t readable enough: ${msg}. The minimum is 4.5:1.`) }, colours);
    }
    const palette = preset ? key : 'custom';
    await saveCtxDraft(ctx, (cur) => ({ ...cur, theme: { ...cur.theme, ...colours, palette, font, logo_file }, site: { ...cur.site, design: { direction, palette, font } } }), by);
    return redirect('/admin/site?s=look&ok=draft');
  }
  throw new HttpError(400, 'Unknown section');
}

// --- Pages (list level) -------------------------------------------------------------
export async function pageAdd(ctx: Ctx): Promise<Reply> {
  const body = await readBody(ctx);
  const l = ctx.locale;
  const title_pt = String(body.title_pt ?? '').trim().slice(0, 60);
  const title_en = String(body.title_en ?? '').trim().slice(0, 60);
  const template = body.template === 'historia' ? 'historia' : 'blank';
  if (!title_pt) return siteAdminPage(ctx, { page: tr(l, 'Dê um título à página.', 'Give the page a title.') });
  let pageId = '';
  try {
    await saveCtxDraft(ctx, (cur) => {
      const r = addPage(cur.site, { title_pt, title_en, slug: String(body.slug ?? '').trim(), template });
      pageId = r.page.id;
      return { ...cur, site: r.site };
    }, ctx.session!.name);
  } catch (err) {
    if (!(err instanceof SiteError)) throw err;
    const used = err.problems.some((p) => p.includes('already used'));
    const reserved = err.problems.some((p) => p.includes('used by the site'));
    return siteAdminPage(ctx, { page: used ? tr(l, 'Já há uma página com esse endereço.', 'There is already a page with that address.')
      : reserved ? tr(l, 'Esse endereço é usado pelo próprio site. Escolha outro.', 'That address is used by the site itself. Pick another.')
        : tr(l, 'O endereço só pode ter letras minúsculas, números e hífenes (2 a 40).', 'The address can only have lowercase letters, digits and hyphens (2 to 40).') });
  }
  return redirect(`/admin/site/pages/${pageId}?ok=page_added`);
}

export async function pageMove(ctx: Ctx): Promise<Reply> {
  const id = ctx.params.pid;
  if (!ID_RE.test(id)) throw new HttpError(404, 'Not found');
  const body = await readBody(ctx);
  const dir = body.dir === 'up' ? 'up' : 'down';
  await guard(() => saveCtxDraft(ctx, (cur) => ({ ...cur, site: movePage(cur.site, id, dir) }), ctx.session!.name));
  return redirect('/admin/site?ok=draft');
}

export async function pageDeleteConfirm(ctx: Ctx): Promise<Reply> {
  const l = ctx.locale;
  const state = await editorState(ctx);
  const page = state.site.pages.find((p) => p.id === ctx.params.pid);
  if (!page || !page.slug) throw new HttpError(404, 'Not found');
  return siteShell(ctx, { ...state, title: tr(l, 'Apagar página', 'Delete page'), back: { href: '/admin/site', text: tr(l, 'Páginas', 'Pages') }, body: html`
    <p>${tr(l, `Apagar a página “${page.title_pt}” (/${page.slug}) e as suas ${page.sections.length} secções?`, `Delete the page “${page.title_pt}” (/${page.slug}) and its ${page.sections.length} sections?`)}</p>
    <p class="muted">${tr(l, 'Fica apagada no rascunho; só sai do site quando publicar. Pode sempre repor uma versão anterior no Histórico.', 'It’s deleted in the draft and leaves the site when you publish. You can always restore an earlier version from History.')}</p>
    <form method="post" action="/admin/site/pages/${page.id}/delete" class="actions">${csrfField(ctx)}<input type="hidden" name="confirm" value="1">
      <button class="btn btn-danger" type="submit">${tr(l, 'Apagar página', 'Delete page')}</button>
      <a class="btn btn-quiet" href="/admin/site">${tr(l, 'Manter', 'Keep it')}</a></form>` });
}

export async function pageDelete(ctx: Ctx): Promise<Reply> {
  const id = ctx.params.pid;
  if (!ID_RE.test(id)) throw new HttpError(404, 'Not found');
  const body = await readBody(ctx);
  if (body.confirm !== '1') return redirect(`/admin/site/pages/${id}/delete`);
  await guard(() => saveCtxDraft(ctx, (cur) => ({ ...cur, site: deletePage(cur.site, id) }), ctx.session!.name));
  return redirect('/admin/site?ok=deleted');
}

/** Runs an edit; a page or section that doesn't exist (in this business's site) is a 404. */
export async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof SiteError && err.problems.some((p) => /not found|can’t be deleted/.test(p))) throw new HttpError(404, 'Not found');
    throw err;
  }
}

// --- Publish, discard, restore ------------------------------------------------------
export async function sitePublish(ctx: Ctx): Promise<Reply> {
  // Only the draft this confirmation was shown for: one changed since (another tab) is not published.
  const v = await fresh(ctx, (expect) => publishDraft(ctx.tenant!.id, ctx.session!.userId, expect));
  const body = await readBody(ctx);
  if (body.return === 'editor') return redirect(`/admin/site/editor?ok=${v ? 'published' : 'nodraft'}`);
  return redirect(`/admin/site?ok=${v ? 'published' : 'nodraft'}`);
}

export async function siteDiscard(ctx: Ctx): Promise<Reply> {
  // Only the draft this confirmation was shown for: newer work is never thrown away by an old page.
  await fresh(ctx, (expect) => discardDraft(ctx.tenant!.id, expect));
  return redirect('/admin/site?ok=discarded');
}

export async function siteRestore(ctx: Ctx): Promise<Reply> {
  const id = ctx.params.id;
  if (!isUuid(id)) throw new HttpError(404, 'Not found');
  const v = await restoreVersion(ctx.tenant!.id, id, ctx.session!.userId, ctx.session!.name);
  if (!v) throw new HttpError(404, 'Not found');
  return redirect('/admin/site?s=history&ok=restored');
}

/** On the agenda: a reminder when site changes have waited more than a day to be published. */
export async function draftReminder(ctx: Ctx): Promise<SafeHtml | ''> {
  if (ctx.session?.role !== 'owner') return '';
  const draft = await draftVersion(ctx.tenant!.id);
  if (!draft?.started_at || Date.now() - new Date(draft.started_at).getTime() < 24 * 3600_000) return '';
  const l = ctx.locale;
  return html`<p class="flash flash-reminder" role="status">${tr(l, 'Tem alterações no site por publicar desde', 'You have site changes waiting to be published since')} ${new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : 'pt-PT', { dateStyle: 'medium', timeZone: ctx.tenant!.timezone }).format(new Date(draft.started_at))}.
    <a href="/admin/site">${tr(l, 'Rever e publicar', 'Review and publish')}</a></p>`;
}
