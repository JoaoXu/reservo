// The public website: texts, look and sections are edited as a draft, then
// previewed, published, or rolled back to an earlier version. Owner only.
// These tabs edit the home page's sections (the first of each type); the
// full page and section editor comes with phase 3 of the sites spec.
import { html, raw, type SafeHtml } from '../../lib/html.ts';
import { tb } from '../../lib/i18n.ts';
import { FieldErrors, email as emailField, hexColor, httpUrl, isUuid, phone as phoneField, str, bool } from '../../lib/validate.ts';
import { HttpError, htmlReply, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import type { SiteConfig, TenantContent } from '../../domain/tenants.ts';
import {
  SiteError, discardDraft, draftVersion, fontFor, listVersions, publishDraft, publishedVersion, restoreVersion, saveDraft, siteOf, withVersion,
  type SiteVersion,
} from '../../domain/sites.ts';
import { SECTION_SPECS, blankSection, type Obj, type Section, type SectionType } from '../../domain/sections.ts';
import { FONT_INFO, PALETTES, THEMES, THEME_INFO, contrastProblems, type Theme } from '../../domain/design.ts';
import { listMedia, mediaThumbUrl, ownFiles, type Media } from '../../domain/media.ts';
import { mediaPicker } from './media.ts';
import { adminPage, csrfField, fieldError, flashFrom, tr } from './layout.ts';

const TABS = ['texts', 'look', 'sections', 'gallery', 'testimonials', 'faq', 'history'] as const;
const EDITABLE = ['texts', 'look', 'sections', 'gallery', 'testimonials', 'faq'];
type Tab = (typeof TABS)[number];

const GALLERY_MAX = 30;

function sectionName(s: Section, ctx: Ctx): string {
  const l = ctx.locale;
  if (s.type === 'services') return tb(l, ctx.tenant!.business_type, 'services.title');
  return tr(l, SECTION_SPECS[s.type].pt, SECTION_SPECS[s.type].en);
}

/** The home page's first section of a type. */
function first(site: SiteConfig, type: SectionType): Section | undefined {
  return site.pages[0].sections.find((x) => x.type === type);
}

/** The site with the home page's first section of this type changed, added (before hours and address) if missing. */
function withSection(site: SiteConfig, type: SectionType, change: (data: Obj) => Obj, variant?: (s: Section) => string): SiteConfig {
  const home = site.pages[0];
  const existing = first(site, type);
  const s = existing ?? blankSection(type);
  const next: Section = { ...s, data: change({ ...s.data }) };
  if (variant) next.variant = variant(next);
  const sections = existing ? home.sections.map((x) => (x === existing ? next : x)) : [...home.sections];
  if (!existing) {
    const at = sections.findIndex((x) => x.type === 'hours_location');
    sections.splice(at < 0 ? sections.length : at, 0, next);
  }
  return { ...site, pages: [{ ...home, sections }, ...site.pages.slice(1)] };
}

const val = (d: Obj | undefined, k: string): string => (typeof d?.[k] === 'string' ? (d[k] as string) : '');

function draftBar(ctx: Ctx, draft: SiteVersion | null, published: SiteVersion | null): SafeHtml {
  const l = ctx.locale;
  if (!draft) {
    return html`<p class="site-status muted">${tr(l, 'Publicado', 'Published')}${published ? html`: ${tr(l, 'versão', 'version')} ${published.number}` : ''}. ${tr(l, 'As alterações ficam num rascunho até as publicar.', 'Changes go into a draft until you publish them.')}</p>`;
  }
  return html`<div class="site-status draft" role="status">
    <p><strong>${tr(l, 'Rascunho por publicar', 'Unpublished draft')}</strong> (${tr(l, 'versão', 'version')} ${draft.number}). ${tr(l, 'O site público ainda mostra a versão publicada.', 'The public site still shows the published version.')}</p>
    <div class="site-actions">
      <a class="btn btn-quiet btn-small" href="/?preview=1" target="_blank" rel="noopener">${tr(l, 'Pré-visualizar', 'Preview')}</a>
      <form method="post" action="/admin/site/publish" class="inline">${csrfField(ctx)}<button class="btn btn-small" type="submit">${tr(l, 'Publicar', 'Publish')}</button></form>
      <form method="post" action="/admin/site/discard" class="inline">${csrfField(ctx)}<button class="btn btn-danger btn-small" type="submit">${tr(l, 'Descartar rascunho', 'Discard draft')}</button></form>
    </div>
  </div>`;
}

export async function siteAdminPage(ctx: Ctx, errors: Record<string, string> = {}, values?: Record<string, unknown>): Promise<Reply> {
  const l = ctx.locale;
  const tab = (TABS as readonly string[]).includes(ctx.query.get('s') ?? '') ? (ctx.query.get('s') as Tab) : 'texts';
  const [draft, published] = await Promise.all([draftVersion(ctx.tenant!.id), publishedVersion(ctx.tenant!.id)]);
  const media = tab === 'look' || tab === 'gallery' ? await listMedia(ctx.tenant!.id) : [];
  // Forms show the draft if there is one, otherwise what's live.
  const t = draft ? withVersion(ctx.tenant!, draft) : ctx.tenant!;
  const site = siteOf(t);
  const hero = first(site, 'hero')?.data, about = first(site, 'about')?.data, visit = first(site, 'hours_location')?.data;
  // Texts that now live in sections are shown under their old field names.
  const fromSections = {
    tagline_pt: val(hero, 'headline_pt'), tagline_en: val(hero, 'headline_en'), intro_pt: val(hero, 'intro_pt'), intro_en: val(hero, 'intro_en'),
    about_pt: val(about, 'body_pt'), about_en: val(about, 'body_en'), hours_note_pt: val(visit, 'note_pt'), hours_note_en: val(visit, 'note_en'),
  };
  const c = { ...t.content, ...fromSections, ...(values ?? {}) } as TenantContent & Record<string, string>;
  const th = t.theme;
  let content: SafeHtml;

  if (tab === 'texts') {
    content = html`<form method="post" action="/admin/site?s=texts" class="form">${csrfField(ctx)}
    <label>${tr(l, 'Nome do negócio', 'Business name')}<input name="name" value="${String(values?.name ?? t.name)}" required maxlength="80">${fieldError(errors, 'name', l)}</label>
    ${errors.site ? html`<p class="flash flash-error" role="alert">${errors.site}</p>` : ''}
    <div class="row">
      <label>${tr(l, 'Frase principal (português)', 'Headline (Portuguese)')}<input name="tagline_pt" value="${c.tagline_pt ?? ''}" maxlength="120"></label>
      <label>${tr(l, 'Frase principal (inglês)', 'Headline (English)')}<input name="tagline_en" value="${c.tagline_en ?? ''}" maxlength="120"></label>
    </div>
    <label>${tr(l, 'Introdução (português)', 'Intro (Portuguese)')}<textarea name="intro_pt" rows="2" maxlength="300">${c.intro_pt ?? ''}</textarea></label>
    <label>${tr(l, 'Introdução (inglês)', 'Intro (English)')}<textarea name="intro_en" rows="2" maxlength="300">${c.intro_en ?? ''}</textarea></label>
    <label>${tr(l, 'Sobre nós (português)', 'About us (Portuguese)')}<textarea name="about_pt" rows="4" maxlength="3000">${c.about_pt ?? ''}</textarea></label>
    <label>${tr(l, 'Sobre nós (inglês)', 'About us (English)')}<textarea name="about_en" rows="4" maxlength="3000">${c.about_en ?? ''}</textarea></label>
    <div class="row">
      <label>${tr(l, 'Morada', 'Address')}<input name="address" value="${c.address ?? ''}" maxlength="120"></label>
      <label>${tr(l, 'Código postal', 'Postcode')}<input name="postal_code" value="${c.postal_code ?? ''}" maxlength="12"></label>
      <label>${tr(l, 'Localidade', 'Town')}<input name="city" value="${c.city ?? ''}" maxlength="60"></label>
    </div>
    <label>${tr(l, 'Link do Google Maps', 'Google Maps link')}<input name="map_url" type="url" value="${c.map_url ?? ''}">${fieldError(errors, 'map_url', l)}</label>
    <div class="row">
      <label>${tr(l, 'Telefone', 'Phone')}<input name="phone" value="${c.phone ?? ''}" maxlength="30"></label>
      <label>WhatsApp<input name="whatsapp" value="${c.whatsapp ?? ''}" maxlength="30">${fieldError(errors, 'whatsapp', l)}</label>
      <label>Email<input name="email" type="email" value="${c.email ?? ''}">${fieldError(errors, 'email', l)}</label>
      <label>Instagram<input name="instagram" value="${c.instagram ?? ''}" maxlength="40" placeholder="@"></label>
    </div>
    <div class="row">
      <label>${tr(l, 'Nota sobre horário (português)', 'Hours note (Portuguese)')}<input name="hours_note_pt" value="${c.hours_note_pt ?? ''}" maxlength="120"></label>
      <label>${tr(l, 'Nota sobre horário (inglês)', 'Hours note (English)')}<input name="hours_note_en" value="${c.hours_note_en ?? ''}" maxlength="120"></label>
    </div>
    <div class="row">
      <label>${tr(l, 'Nome legal (para o rodapé e privacidade)', 'Legal name (footer and privacy)')}<input name="legal_name" value="${c.legal_name ?? ''}" maxlength="120"></label>
      <label>NIF<input name="nif" value="${c.nif ?? ''}" maxlength="12" inputmode="numeric"></label>
    </div>
    <label>${tr(l, 'Política de cancelamento (português, opcional)', 'Cancellation policy (Portuguese, optional)')}<textarea name="policy_pt" rows="3" maxlength="2000">${c.policy_pt ?? ''}</textarea></label>
    <label>${tr(l, 'Política de cancelamento (inglês, opcional)', 'Cancellation policy (English, optional)')}<textarea name="policy_en" rows="3" maxlength="2000">${c.policy_en ?? ''}</textarea></label>
    <button class="btn" type="submit">${tr(l, 'Guardar no rascunho', 'Save to draft')}</button>
    </form>`;
  } else if (tab === 'look') {
    const font = fontFor(site.theme, th.font);
    const cover = val(hero, 'photo');
    // Re-shown after rejected custom colours: keep "custom" selected with what they typed.
    const palette = values ? 'custom' : th.palette && (th.palette === 'custom' || PALETTES[th.palette]) ? th.palette : 'custom';
    // Swatch colours go in a nonce'd style block: the CSP forbids style="".
    const swatches = Object.entries(PALETTES).map(([k, p]) => `.sw-${k} i:nth-child(1){background:${p.ink}}.sw-${k} i:nth-child(2){background:${p.paper}}.sw-${k} i:nth-child(3){background:${p.accent}}.sw-${k} i:nth-child(4){background:${p.soft}}`).join('');
    const v = (k: 'ink' | 'paper' | 'accent' | 'soft', d: string) => String(values?.[k] ?? th[k] ?? d);
    content = html`${raw(`<style nonce="${ctx.nonce}">${swatches}</style>`)}<form method="post" action="/admin/site?s=look" class="form">${csrfField(ctx)}
    <fieldset><legend>${tr(l, 'Tema', 'Theme')}</legend>
      ${THEMES.map((k) => html`<label class="check choice"><input type="radio" name="theme" value="${k}" ${site.theme === k ? 'checked' : ''}>
        <span><strong>${tr(l, THEME_INFO[k].pt, THEME_INFO[k].en)}</strong><br><small>${tr(l, THEME_INFO[k].hint_pt, THEME_INFO[k].hint_en)}</small></span></label>`)}
    </fieldset>
    <fieldset><legend>${tr(l, 'Letra', 'Font')}</legend>
      ${THEME_INFO[site.theme].fonts.map((k) => html`<label class="check"><input type="radio" name="font" value="${k}" ${font === k ? 'checked' : ''}> ${tr(l, FONT_INFO[k].pt, FONT_INFO[k].en)}</label>`)}
      <small>${tr(l, 'Cada tema tem as suas letras; ao mudar de tema, use a primeira até escolher outra.', 'Each theme has its own fonts; after changing theme, its first font is used until you pick another.')}</small>
    </fieldset>
    <fieldset><legend>${tr(l, 'Cores', 'Colours')}</legend>
      <div class="palettes">${[...THEME_INFO[site.theme].palettes.map((k) => [k, PALETTES[k]] as const), ...Object.entries(PALETTES).filter(([k]) => !THEME_INFO[site.theme].palettes.includes(k))].map(([k, p]) => html`<label class="check choice palette sw-${k}"><input type="radio" name="palette" value="${k}" ${palette === k ? 'checked' : ''}>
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
      <small>${tr(l, 'Aparece no topo em vez do nome. PNG com fundo transparente funciona melhor.', 'Shown at the top instead of the name. A PNG with a transparent background works best.')}</small>
      ${mediaPicker(ctx, 'logo_file', media, th.logo_file)}
    </fieldset>
    <fieldset><legend>${tr(l, 'Foto de capa', 'Cover photo')}</legend>
      <small>${tr(l, 'A foto grande do topo da página inicial. Fotos na horizontal ficam melhor.', 'The big photo at the top of the home page. Landscape photos work best.')}</small>
      ${mediaPicker(ctx, 'cover_file', media, cover)}
    </fieldset>
    <button class="btn" type="submit">${tr(l, 'Guardar no rascunho', 'Save to draft')}</button>
    </form>`;
  } else if (tab === 'sections') {
    const sections = site.pages[0].sections;
    content = html`<form method="post" action="/admin/site?s=sections" class="form">${csrfField(ctx)}
    <p class="muted">${tr(l, 'Escolha que secções aparecem na página inicial e por que ordem.', 'Choose which sections appear on the home page, and in what order.')}</p>
    <table class="table">
      <thead><tr><th>${tr(l, 'Secção', 'Section')}</th><th>${tr(l, 'Mostrar', 'Show')}</th><th>${tr(l, 'Ordem', 'Order')}</th></tr></thead>
      <tbody>${sections.map((s, i) => html`<tr>
        <td>${sectionName(s, ctx)}</td>
        <td>${s.type === 'services'
          ? html`<span class="muted">${tr(l, 'Sempre (é por aqui que se marca)', 'Always (it’s how people book)')}</span>`
          : html`<label class="check"><input type="checkbox" name="show_${s.id}" ${s.visible ? 'checked' : ''}> <span class="sr-only">${sectionName(s, ctx)}</span></label>`}</td>
        <td><input type="number" name="order_${s.id}" value="${i + 1}" min="1" max="${sections.length}" class="order-input" aria-label="${tr(l, 'Ordem', 'Order')}: ${sectionName(s, ctx)}"></td>
      </tr>`)}</tbody>
    </table>
    <button class="btn" type="submit">${tr(l, 'Guardar no rascunho', 'Save to draft')}</button>
    </form>`;
  } else if (tab === 'gallery') {
    content = galleryEditor(ctx, site, media);
  } else if (tab === 'testimonials' || tab === 'faq') {
    content = listEditor(ctx, tab, site, errors.site);
  } else {
    const versions = await listVersions(ctx.tenant!.id);
    const when = (d: Date) => new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : 'pt-PT', { dateStyle: 'medium', timeStyle: 'short', timeZone: ctx.tenant!.timezone }).format(d);
    const label: Record<SiteVersion['status'], [string, string]> = { draft: ['Rascunho', 'Draft'], published: ['Publicada', 'Live'], archived: ['Anterior', 'Earlier'] };
    content = html`<table class="table">
      <thead><tr><th>${tr(l, 'Versão', 'Version')}</th><th>${tr(l, 'Estado', 'Status')}</th><th>${tr(l, 'Quando', 'When')}</th><th>${tr(l, 'Por', 'By')}</th><th></th></tr></thead>
      <tbody>${versions.map((v) => html`<tr>
        <td>${v.number}${v.note ? html`<br><small class="muted">${v.note}</small>` : ''}</td>
        <td>${tr(l, label[v.status][0], label[v.status][1])}</td>
        <td>${when(v.published_at ?? v.created_at)}</td>
        <td>${v.created_by}</td>
        <td>${v.status === 'archived' ? html`<form method="post" action="/admin/site/versions/${v.id}/restore" class="inline">${csrfField(ctx)}<button class="btn btn-quiet btn-small" type="submit">${tr(l, 'Repor e publicar', 'Restore and publish')}</button></form>` : ''}</td>
      </tr>`)}</tbody>
    </table>`;
  }

  const names: Record<Tab, [string, string]> = {
    texts: ['Textos', 'Texts'], look: ['Aspeto', 'Look'], sections: ['Secções', 'Sections'], gallery: ['Galeria', 'Gallery'],
    testimonials: ['Opiniões', 'Reviews'], faq: ['Perguntas', 'FAQ'], history: ['Histórico', 'History'],
  };
  const body = html`<h1>${tr(l, 'Site', 'Website')}</h1>
  ${draftBar(ctx, draft, published)}
  <nav class="tabs" aria-label="${tr(l, 'Secções', 'Sections')}">${TABS.map((s) => html`<a href="/admin/site?s=${s}" ${s === tab ? html`aria-current="page"` : ''}>${tr(l, names[s][0], names[s][1])}</a>`)}</nav>
  ${content}`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Site', 'Website'), body, flash: flashFrom(ctx), scripts: ['/static/js/admin-media.js'] }), Object.keys(errors).length ? 422 : 200);
}

export async function siteSave(ctx: Ctx): Promise<Reply> {
  const tab = ctx.query.get('s') as Tab;
  if (!EDITABLE.includes(tab)) throw new HttpError(400, 'Unknown section');
  const body = await readBody(ctx);
  const errs = new FieldErrors();

  if (tab === 'texts') {
    const name = str(body, 'name', errs, { max: 80 });
    const texts: Record<string, string> = {};
    for (const [k, max] of [['tagline_pt', 120], ['tagline_en', 120], ['intro_pt', 300], ['intro_en', 300], ['about_pt', 3000], ['about_en', 3000],
      ['hours_note_pt', 160], ['hours_note_en', 160]] as const) {
      texts[k] = str(body, k, errs, { max, required: false });
    }
    const content: Record<string, string> = {};
    for (const [k, max] of [['address', 120], ['postal_code', 12], ['city', 60], ['phone', 30], ['instagram', 40],
      ['legal_name', 120], ['nif', 12], ['policy_pt', 2000], ['policy_en', 2000]] as const) {
      content[k] = str(body, k, errs, { max, required: false });
    }
    content.map_url = httpUrl(body, 'map_url', errs) ?? '';
    content.email = emailField(body, 'email', errs, false) ?? '';
    content.whatsapp = str(body, 'whatsapp', errs, { max: 30, required: false }) ? phoneField(body, 'whatsapp', errs, false) : '';
    if (!errs.ok) return siteAdminPage(ctx, errs.errors, body);
    return save(ctx, body, (cur) => {
      let site = withSection(cur.site, 'hero', (d) => ({ ...d, headline_pt: texts.tagline_pt, headline_en: texts.tagline_en, intro_pt: texts.intro_pt, intro_en: texts.intro_en }));
      site = withSection(site, 'about', (d) => ({ ...d, body_pt: texts.about_pt, body_en: texts.about_en }));
      site = withSection(site, 'hours_location', (d) => ({ ...d, note_pt: texts.hours_note_pt, note_en: texts.hours_note_en }));
      return { ...cur, name, content: { ...cur.content, ...content }, site };
    });
  } else if (tab === 'look') {
    const theme = (THEMES as readonly string[]).includes(String(body.theme)) ? (body.theme as Theme) : 'spa';
    const font = fontFor(theme, body.font);
    const key = String(body.palette ?? 'custom');
    const preset = PALETTES[key];
    const colours = preset
      ? { ink: preset.ink, paper: preset.paper, accent: preset.accent, soft: preset.soft }
      : { ink: hexColor(body, 'ink', errs, '#1d3a35'), paper: hexColor(body, 'paper', errs, '#eef2ee'), accent: hexColor(body, 'accent', errs, '#7a4e63'), soft: hexColor(body, 'soft', errs, '#dfe7e1') };
    // Only this business's own library files.
    const picked = [String(body.logo_file ?? ''), String(body.cover_file ?? '')];
    const own = await ownFiles(ctx.tenant!.id, picked);
    const [logo_file, cover_file] = picked.map((f) => (own.has(f) ? f : ''));
    if (!errs.ok) return siteAdminPage(ctx, errs.errors);
    const bad = contrastProblems(colours);
    if (bad.length) {
      const l = ctx.locale;
      const msg = bad.map(({ rule, ratio }) => `${tr(l, rule.pt, rule.en)} ${ratio.toFixed(1).replace('.', l === 'pt' ? ',' : '.')}:1`).join('; ');
      return siteAdminPage(ctx, { colors: tr(l, `Estas cores não se leem bem: ${msg}. O mínimo é 4,5:1.`, `These colours aren’t readable enough: ${msg}. The minimum is 4.5:1.`) }, colours);
    }
    // The cover is the home hero's photo: choosing one shows it, clearing it leaves a text-only hero.
    return save(ctx, body, (cur) => ({
      ...cur,
      theme: { ...cur.theme, ...colours, palette: preset ? key : 'custom', font, logo_file },
      site: withSection({ ...cur.site, theme }, 'hero', (d) => ({ ...d, photo: cover_file || undefined }),
        (s) => (!cover_file ? 'text' : s.variant === 'text' ? 'photo' : s.variant)),
    }));
  } else if (tab === 'gallery') {
    const media = await listMedia(ctx.tenant!.id);
    const photos = media
      .map((m, i) => ({ m, i, order: Number(body[`order_${m.file}`]) || 999 }))
      .filter(({ m }) => bool(body, `show_${m.file}`))
      .sort((a, b) => a.order - b.order || a.i - b.i)
      .slice(0, GALLERY_MAX)
      .map(({ m }) => ({ file: m.file, alt_pt: String(body[`alt_pt_${m.file}`] ?? ''), alt_en: String(body[`alt_en_${m.file}`] ?? '') }));
    return save(ctx, body, (cur) => ({ ...cur, site: withSection(cur.site, 'gallery', (d) => ({ ...d, photos })) }));
  } else if (tab === 'testimonials' || tab === 'faq') {
    const items = readRows(body, tab);
    return save(ctx, body, (cur) => ({ ...cur, site: withSection(cur.site, tab === 'faq' ? 'faq' : 'reviews', (d) => ({ ...d, items })) }));
  }
  // Sections: sort by the typed order; ties keep the current order. Services always shows.
  return save(ctx, body, (cur) => {
    const home = cur.site.pages[0];
    const sections = home.sections
      .map((s, i) => ({ s: { ...s, visible: s.type === 'services' || bool(body, `show_${s.id}`) }, order: Number(body[`order_${s.id}`]) || i + 1, i }))
      .sort((a, b) => a.order - b.order || a.i - b.i)
      .map(({ s }) => s);
    return { ...cur, site: { ...cur.site, pages: [{ ...home, sections }, ...cur.site.pages.slice(1)] } };
  });
}

/** Saves to the draft; a change the site rules refuse is shown on the same tab. */
async function save(ctx: Ctx, body: Record<string, unknown>, change: Parameters<typeof saveDraft>[1]): Promise<Reply> {
  const tab = ctx.query.get('s') as Tab;
  try {
    await saveDraft(ctx.tenant!.id, change, ctx.session!.name);
  } catch (err) {
    if (!(err instanceof SiteError)) throw err;
    const l = ctx.locale;
    return siteAdminPage(ctx, { site: tr(l, `Não foi possível guardar: ${err.problems.join('; ')}`, `Couldn’t save: ${err.problems.join('; ')}`) }, tab === 'texts' ? body : undefined);
  }
  return redirect(`/admin/site?s=${tab}&ok=draft`);
}

export async function sitePublish(ctx: Ctx): Promise<Reply> {
  const v = await publishDraft(ctx.tenant!.id, ctx.session!.userId);
  return redirect(`/admin/site?ok=${v ? 'published' : 'nodraft'}`);
}

export async function siteDiscard(ctx: Ctx): Promise<Reply> {
  await discardDraft(ctx.tenant!.id);
  return redirect('/admin/site?ok=discarded');
}

export async function siteRestore(ctx: Ctx): Promise<Reply> {
  const id = ctx.params.id;
  if (!isUuid(id)) throw new HttpError(404, 'Not found');
  const v = await restoreVersion(ctx.tenant!.id, id, ctx.session!.userId, ctx.session!.name);
  if (!v) throw new HttpError(404, 'Not found');
  return redirect('/admin/site?s=history&ok=restored');
}

// --- Gallery: pick from the library ------------------------------------------------
function galleryEditor(ctx: Ctx, site: SiteConfig, media: Media[]): SafeHtml {
  const l = ctx.locale;
  if (!media.length) return html`<p class="empty">${tr(l, 'Ainda não há fotos.', 'No photos yet.')} <a href="/admin/media">${tr(l, 'Carregar fotos', 'Upload photos')}</a></p>`;
  const current = (first(site, 'gallery')?.data.photos ?? []) as { file: string; alt_pt?: string; alt_en?: string }[];
  const pos = new Map(current.map((g, i) => [g.file, { ...g, order: i + 1 }]));
  // Shown ones first, in gallery order; then the rest of the library.
  const sorted = [...media].sort((a, b) => (pos.get(a.file)?.order ?? 999) - (pos.get(b.file)?.order ?? 999));
  return html`<form method="post" action="/admin/site?s=gallery" class="form">${csrfField(ctx)}
    <p class="muted">${tr(l, `Escolha até ${GALLERY_MAX} fotos e a ordem. Uma descrição curta ajuda quem usa leitores de ecrã e o Google.`, `Pick up to ${GALLERY_MAX} photos and their order. A short description helps screen-reader users and Google.`)}
      <a href="/admin/media">${tr(l, 'Carregar mais fotos', 'Upload more photos')}</a></p>
    <ul class="gallery-pick">${sorted.map((m) => {
      const g = pos.get(m.file);
      return html`<li class="media-card">
        <img src="${mediaThumbUrl(m)}" alt="" loading="lazy">
        <div class="media-meta">
          <label class="check"><input type="checkbox" name="show_${m.file}" ${g ? 'checked' : ''}> ${tr(l, 'Mostrar', 'Show')}</label>
          <label>${tr(l, 'Ordem', 'Order')}<input type="number" class="order-input" name="order_${m.file}" min="1" max="99" value="${g?.order ?? ''}"></label>
          <label>${tr(l, 'Descrição (português)', 'Description (Portuguese)')}<input name="alt_pt_${m.file}" maxlength="140" value="${g?.alt_pt || m.alt_pt}"></label>
          <label>${tr(l, 'Descrição (inglês)', 'Description (English)')}<input name="alt_en_${m.file}" maxlength="140" value="${g?.alt_en || m.alt_en}"></label>
        </div>
      </li>`;
    })}</ul>
    <button class="btn" type="submit">${tr(l, 'Guardar no rascunho', 'Save to draft')}</button>
  </form>`;
}

// --- List editors (testimonials, FAQ) ----------------------------------------------
// Plain forms with numbered rows: existing items plus empty rows up to the
// limit. Clearing a row removes it; normalizeSite drops incomplete rows.

const LIST_FIELDS = {
  testimonials: [['quote_pt', 'Opinião (português)', 'Review (Portuguese)', 400], ['quote_en', 'Opinião (inglês)', 'Review (English)', 400], ['name', 'Nome', 'Name', 60]],
  faq: [['q_pt', 'Pergunta (português)', 'Question (Portuguese)', 160], ['a_pt', 'Resposta (português)', 'Answer (Portuguese)', 800], ['q_en', 'Pergunta (inglês)', 'Question (English)', 160], ['a_en', 'Resposta (inglês)', 'Answer (English)', 800]],
} as const;
type ListTab = keyof typeof LIST_FIELDS;
const LIST_MAX: Record<ListTab, number> = { testimonials: 12, faq: 20 };

function listEditor(ctx: Ctx, tab: ListTab, site: SiteConfig, error?: string): SafeHtml {
  const l = ctx.locale;
  const items = (first(site, tab === 'faq' ? 'faq' : 'reviews')?.data.items ?? []) as Record<string, string>[];
  const count = Math.min(LIST_MAX[tab], items.length + 2);
  const hint: Record<ListTab, [string, string]> = {
    testimonials: ['Opiniões de clientes reais, com autorização. Curtas funcionam melhor.', 'Reviews from real clients, with their permission. Short ones work best.'],
    faq: ['Respostas às perguntas que mais vos fazem (estacionamento, o que trazer, gravidez, cartões de oferta...).', 'Answers to what people ask most (parking, what to bring, pregnancy, gift cards...).'],
  };
  const big = (f: string) => f.startsWith('quote') || f.startsWith('a_');
  return html`<form method="post" action="/admin/site?s=${tab}" class="form">${csrfField(ctx)}
    ${error ? html`<p class="flash flash-error" role="alert">${error}</p>` : ''}
    <p class="muted">${tr(l, hint[tab][0], hint[tab][1])} ${tr(l, `Até ${LIST_MAX[tab]}. Para remover, apague os campos.`, `Up to ${LIST_MAX[tab]}. To remove one, clear its fields.`)}</p>
    ${Array.from({ length: count }, (_, i) => html`<fieldset><legend>${i + 1}</legend>
      ${LIST_FIELDS[tab].map(([f, pt, en, max]) => html`<label>${tr(l, pt, en)}${big(f)
        ? html`<textarea name="${f}_${i}" rows="2" maxlength="${max}">${items[i]?.[f] ?? ''}</textarea>`
        : html`<input name="${f}_${i}" value="${items[i]?.[f] ?? ''}" maxlength="${max}">`}</label>`)}
    </fieldset>`)}
    <button class="btn" type="submit">${tr(l, 'Guardar no rascunho', 'Save to draft')}</button>
  </form>`;
}

function readRows(body: Record<string, unknown>, tab: ListTab): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  for (let i = 0; i < LIST_MAX[tab]; i++) {
    const row = Object.fromEntries(LIST_FIELDS[tab].map(([f]) => [f, typeof body[`${f}_${i}`] === 'string' ? (body[`${f}_${i}`] as string) : '']));
    if (Object.values(row).some((v) => v.trim())) rows.push(row);
  }
  return rows; // checkSite trims them and refuses rows missing required text
}
