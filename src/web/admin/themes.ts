// The editor's «Estilo» tab for the design families: three themes suggested
// for this business, the whole gallery, and the choices inside the current
// theme (colours, letters, spacing, the owner's own colour). Changing theme
// keeps every text, service and photo (domain/site-edit.ts switchFamily) and
// is one step in the draft's history, so «Anular» brings the old theme back.
// Every form carries the draft state it was made from; a stale one is refused.
import { config } from '../../config.ts';
import { html, raw, type SafeHtml } from '../../lib/html.ts';
import { jsonReply, HttpError, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import { sql } from '../../db.ts';
import type { SiteConfig, Tenant } from '../../domain/tenants.ts';
import { colourCss, spaceCss, shapeCss, typeCss } from '../families/index.ts';
import { defaultFamilyDesign, PAIRS, SCHEMES, SHAPES, DENSITIES, FAMILIES, FAMILY_FONTS, FAMILY_INFO, FAMILY_PALETTES, familyTheme, isFamily, recommendFamilies, tokensFor, type Family, type FamilyDesign } from '../../domain/families.ts';
import { SiteError, StaleDraftError, saveDraft, stepDraft, type DraftToken } from '../../domain/sites.ts';
import { switchFamily } from '../../domain/site-edit.ts';
import { csrfField, tr } from './layout.ts';
import { mediaPicker } from './media.ts';
import { ownFiles, type Media } from '../../domain/media.ts';
import { draftExpect } from './site.ts';


/** Counts for the suggestions: how many photos, services and people the business has. */
export async function businessFacts(t: Tenant): Promise<{ type: string; photos: number; services: number; staff: number }> {
  const [r] = await sql<{ photos: number; services: number; staff: number }[]>`
    select (select count(*)::int from media where tenant_id = ${t.id}) as photos,
           (select count(*)::int from services where tenant_id = ${t.id} and active) as services,
           (select count(*)::int from staff where tenant_id = ${t.id} and active) as staff`;
  return { type: t.business_type, ...r };
}

/** Per-card colours and letters, for the page's nonce'd style block (values come from the registry). */
export function themesCss(): string {
  return FAMILIES.map((f) => {
    const info = FAMILY_INFO[f];
    const p = FAMILY_PALETTES[info.palettes[0]], font = FAMILY_FONTS[info.fontPairs[0]];
    return `.th-${f}{--th-bg:${p.bg};--th-bg2:${p.bg2};--th-text:${p.text};--th-muted:${p.muted};--th-accent:${p.accent};--th-on:${p.onAccent};--th-border:${p.border};--th-display:${font.display};--th-body:${font.body}}`;
  }).join('') + Object.entries(FAMILY_PALETTES).map(([k, p]) => `.sw-${k}{--a:${p.bg};--b:${p.text};--c:${p.accent};--on:${p.onAccent};--tint:${p.bg2}}`).join('')
    + PAIRS.map(k => `.fp-${k}{--head:${FAMILY_FONTS[k].display};--copy:${FAMILY_FONTS[k].body}}`).join('');
}

function card(ctx: Ctx, f: Family, o: { current: boolean; trying: boolean; why?: string }): SafeHtml {
  const l = ctx.locale, info = FAMILY_INFO[f];
  return html`<li class="th-card th-${f}${o.current ? ' is-current' : ''}">
  <div class="th-specimen" aria-hidden="true"><span class="th-aa">${info[l === 'en' ? 'en' : 'pt']}</span><span class="th-line"></span><span class="th-btn"></span></div>
  <div class="th-body">
    <h4>${info[l === 'en' ? 'en' : 'pt']}${o.current ? html` <span class="mc-badge">${tr(l, 'Em uso', 'In use')}</span>` : ''}</h4>
    <p>${o.why ?? (l === 'en' ? info.hint_en : info.hint_pt)}</p>
    ${o.current ? '' : html`<div class="th-actions">
      <a class="mc-btn mc-btn-secondary mc-btn-sm" href="/admin/site/editor?tab=style&amp;try=${f}"${o.trying ? raw(' aria-current="true"') : ''}>${tr(l, 'Experimentar', 'Try it')}</a>
      <form method="post" action="/admin/site/family">${csrfField(ctx)}<input type="hidden" name="family" value="${f}">
        <button type="submit" class="mc-btn mc-btn-sm">${tr(l, 'Usar este tema', 'Use this theme')}</button></form>
    </div>`}
  </div>
</li>`;
}

const personalities: Record<string, [string,string]> = {
  'serif-instrument': ['Editorial','Editorial'], 'bodoni-instrument': ['Elegante','Elegant'],
  'grotesk-inter': ['Contemporâneo','Contemporary'], schibsted: ['Direto','Direct'], instrument: ['Minimalista','Minimal'],
  'cormorant-figtree': ['Clássico','Classic'], 'fraunces-figtree': ['Natural','Natural'], 'jost-inter': ['Geométrico','Geometric'],
  'newsreader-figtree': ['Sereno','Quiet'], 'oswald-inter': ['Forte','Bold'], 'sora-inter': ['Futurista','Futuristic'],
};

function styleForm(ctx: Ctx, d: FamilyDesign, tenant: Tenant, media: Media[]): SafeHtml {
  const l = ctx.locale, lang = l === 'en' ? 'en' : 'pt', info = FAMILY_INFO[d.family];
  const say = (pt: string, en: string) => tr(l, pt, en);
  const schemeKeys = [...new Set([d.scheme, ...info.palettes, 'cartaz', 'menta', 'amarelo', ...SCHEMES])];
  const fontKeys = [...new Set([d.fontPair, ...info.fontPairs, ...PAIRS])];
  const palette = (k: string) => {
    const p = FAMILY_PALETTES[k];
    const tags = [p.dark ? 'dark' : 'light', ['mineral','meianoite','planta','ardosia','cobalto','nevoa','agua','menta','floresta'].includes(k) ? 'cool' : ['petala','sal','duna','amarelo','cartaz','bordeus','brasa','veludo','tinta','linho'].includes(k) ? 'warm' : 'neutral'];
    if (['sinal','orbita','brasa','cobalto','bordeus','veludo','petala'].includes(k)) tags.push('bold');
    return html`<label class="ds-card sw-${k}" data-tags="${tags.join(' ')}">
      <input type="radio" name="scheme" value="${k}" data-css="${colourCss({ ...d, scheme:k, accent:undefined })}" data-accent="${p.accent}" ${k === d.scheme ? raw('checked') : ''}>
      <span class="ds-sample" aria-hidden="true"><b>Aa</b><i>${say('Marcar','Book')}</i></span>
      <span class="ds-caption">${p[lang]}</span></label>`;
  };
  const font = (k: string) => html`<label class="ds-card ds-font fp-${k}">
    <input type="radio" name="fontPair" value="${k}" data-css="${typeCss(k)}" ${k === d.fontPair ? raw('checked') : ''}>
    <span class="ds-caption">${say(...personalities[k])}</span>
    <b>${tenant.name}</b><small>${say('Escolha o seu horário','Choose your time')} · 45 min · 35 €</small>
    <small class="mc-hint">${FAMILY_FONTS[k][lang]}</small></label>`;
  const shapes = (key: 'buttons'|'corners', title: string) => html`<label class="mc-field">${title}<select name="${key}">${SHAPES.map((v,i) =>
    html`<option value="${v}" data-css="${shapeCss(key,v)}" ${v === (d[key] ?? 'default') ? raw('selected') : ''}>${[say('Do tema','Theme default'),say('Retos','Straight'),say('Suaves','Soft'),say('Redondos','Rounded')][i]}</option>`)}</select></label>`;
  return html`<section class="th-look">
  <div class="th-look-head">
    <h3 class="mc-label">${info[lang]} · ${say('Estilo atual','Current style')}</h3>
    <button type="button" class="mc-btn mc-btn-secondary mc-btn-sm" data-browse-themes>${say('Ver temas','Browse themes')} <span aria-hidden="true">↓</span></button>
  </div>
  <form method="post" action="/admin/site/family" class="th-form" data-business="${tenant.name}" data-base="${info.palettes[0]}" data-pair="${info.fontPairs[0]}">
    ${csrfField(ctx)}<input type="hidden" name="family" value="${d.family}">
    <fieldset><legend>${say('Cores','Colours')}</legend>
      <div class="ds-grid">${schemeKeys.slice(0,4).map(palette)}</div>
      <details class="ds-all"><summary>${say('Todas as paletas','All palettes')} (${SCHEMES.length})</summary>
        <div class="ds-filters" hidden>${['all','light','dark','warm','cool','bold'].map((key,i)=>html`<button type="button" data-filter="${key}" aria-pressed="${i === 0 ? 'true' : 'false'}">${['Todas','Claras','Escuras','Quentes','Frias','Fortes'].map((pt,j)=>say(pt,['All','Light','Dark','Warm','Cool','Bold'][j]))[i]}</button>`)}</div>
        <div class="ds-grid">${schemeKeys.slice(4).map(palette)}</div>
      </details>
    </fieldset>
    <details class="ds-logo"><summary>${say('Logótipo','Logo')}</summary>
      <p class="mc-hint">${say('Escolha uma imagem ou use o nome do negócio.','Choose an image or show the business name.')}</p>
      ${mediaPicker(ctx, 'logo_file', media, tenant.theme.logo_file)}
      <button type="button" class="mc-btn mc-btn-secondary mc-btn-sm" data-sample hidden>${say('Usar cor do logótipo','Use logo colour')}</button>
      <small role="status" id="ds-sampled"></small>
    </details>
    <details class="ds-custom" ${d.accent ? raw('open') : ''}><summary>${say('Cor da marca','Brand colour')}</summary>
      <label><input type="checkbox" name="own_accent" value="1" ${d.accent ? raw('checked') : ''}> ${say('Personalizar os destaques','Use a custom accent')}</label>
      <div class="th-accent"><input type="color" aria-label="${say('Cor','Colour')}" name="accent" value="${d.accent ?? tokensFor(d).accent}">
        <input id="ds-hex" aria-label="Hex" required pattern="#[a-fA-F0-9]{6}" maxlength="7" value="${d.accent ?? tokensFor(d).accent}" hidden></div>
      <small role="status" id="ds-adjust">${say('Ajustamos o contraste para facilitar a leitura.','We adjust contrast for readability.')} ${tokensFor(d).accent}</small>
    </details>
    <details><summary>${say('Tipografia','Typography')} · <span id="ds-type">${say(...personalities[d.fontPair])}</span></summary>${fontKeys.map(font)}</details>
    <details><summary>${say('Detalhes','Details')}</summary>
      <label class="mc-field">${say('Espaçamento','Spacing')}<select name="density">${DENSITIES.map((k,i)=>html`<option value="${k}" data-css="${spaceCss(k)}" ${k === d.density ? raw('selected') : ''}>${[say('Compacto','Compact'),say('Equilibrado','Balanced'),say('Amplo','Spacious')][i]}</option>`)}</select></label>
      ${shapes('buttons',say('Botões','Buttons'))}${shapes('corners',say('Cantos das imagens','Image corners'))}
    </details>
    <details class="ds-looks" hidden><summary>${say('Combinações rápidas','Quick combinations')}</summary>
      <p class="mc-hint">${say('Experimente uma paleta, letras e espaçamento em conjunto.','Try colours, type and spacing together.')}</p>
      ${([
        ['cartaz','bodoni-instrument','spacious','Elegância discreta','Quiet elegance'],
        ['menta','newsreader-figtree','spacious','Natural','Natural'],
        ['petala','serif-instrument','regular','Romântico','Romantic'],
        ['amarelo','instrument','regular','Escuro e acolhedor','Dark and warm'],
        ['meianoite','grotesk-inter','compact','Contraste urbano','Urban contrast'],
        ['agua','jost-inter','regular','Leve e moderno','Light and modern'],
      ] as const).map(([scheme,pair,spacing,pt,en]) => html`<button type="button" class="sw-${scheme}" data-scheme="${scheme}" data-pair="${pair}" data-spacing="${spacing}">${say(pt,en)}</button>`)}
    </details>
    <div class="ds-tools" hidden><button type="button" data-default>${say('Repor estilo do tema','Restore theme defaults')}</button></div>
    <div class="ds-save"><div class="ed-error mc-notice mc-notice-danger" role="alert" hidden>${say('Não foi possível guardar. Tente novamente.', 'Could not save. Try again.')}<ul class="ed-problems"></ul></div><small role="status" id="ds-state"></small>
      <button type="reset" class="mc-btn mc-btn-quiet mc-btn-sm" hidden>${say('Cancelar','Cancel')}</button>
      <button type="submit" class="mc-btn mc-btn-sm">${say('Guardar no rascunho','Save to draft')}</button></div>
  </form></section>`;
}

export async function accentPreview(ctx: Ctx): Promise<Reply> {
  const scheme = ctx.query.get('scheme') ?? '', accent = ctx.query.get('accent') ?? '';
  if (!config.siteFamiliesEnabled || !SCHEMES.includes(scheme) || !/^#[a-f0-9]{6}$/i.test(accent)) throw new HttpError(400,'Invalid colour');
  const design = { ...defaultFamilyDesign('studio'), scheme, accent };
  return jsonReply({ css: colourCss(design), applied: tokensFor(design).accent });
}


/** The «Estilo» tab. `trying` is the theme being previewed in the canvas, if any. */
export function themesTab(ctx: Ctx, site: SiteConfig, facts: { type: string; photos: number; services: number; staff: number }, trying: Family | null, tenant: Tenant, media: Media[]): SafeHtml {
  const l = ctx.locale;
  const d = site.design.family ? (site.design as FamilyDesign) : null;
  const picks = recommendFamilies(facts);
  const info = d ? FAMILY_INFO[d.family] : null;
  const name = (f: Family) => FAMILY_INFO[f][l === 'en' ? 'en' : 'pt'];
  return html`<div class="ed-themes">
${trying ? html`<div class="th-trying" role="status">
  <p>${tr(l, `A experimentar o tema ${name(trying)} com o seu conteúdo. Ainda nada foi alterado.`, `Trying the ${name(trying)} theme with your content. Nothing has changed yet.`)}</p>
  <form method="post" action="/admin/site/family">${csrfField(ctx)}<input type="hidden" name="family" value="${trying}">
    <button type="submit" class="mc-btn mc-btn-sm">${tr(l, 'Usar este tema', 'Use this theme')}</button>
    <a class="mc-btn mc-btn-quiet mc-btn-sm" href="/admin/site/editor?tab=style">${tr(l, 'Voltar ao meu', 'Back to mine')}</a></form>
</div>` : ''}
${trying ? '' : d && info ? styleForm(ctx,d,tenant,media) : html`<p class="mc-notice">${tr(l, 'O seu site usa um dos designs anteriores. Pode experimentar qualquer tema novo com o seu conteúdo: nada muda até escolher «Usar este tema», e pode sempre anular.', 'Your site uses one of the earlier designs. You can try any new theme with your own content: nothing changes until you choose “Use this theme”, and you can always undo.')}</p>`}
<section aria-labelledby="th-pick-h">
  <h3 id="th-pick-h" class="mc-label" tabindex="-1">${tr(l, 'Sugestões para o seu negócio', 'Suggested for your business')}</h3>
  <ul class="th-list">${picks.map((p) => card(ctx, p.family, { current: d?.family === p.family, trying: trying === p.family, why: l === 'en' ? p.en : p.pt }))}</ul>
</section>
<section aria-labelledby="th-all-h">
  <h3 id="th-all-h" class="mc-label">${tr(l, 'Todos os temas', 'All themes')}</h3>
  ${([
    [tr(l,'Portefólio e moda','Portfolio & fashion'), ['muse','editorial','tipo']],
    [tr(l,'Beleza e bem-estar','Beauty & wellness'), ['aura','sereno','forma']],
    [tr(l,'Serviços e precisão','Services & precision'), ['studio','linha']],
    [tr(l,'Contraste forte','High contrast'), ['noir','future']],
  ] as [string, Family[]][]).map(([label, group]) => html`<details class="ds-group"><summary>${label} · ${group.length}</summary>
    <ul class="th-list">${group.map((f) => card(ctx, f, { current: d?.family === f, trying: trying === f }))}</ul></details>`)}
  <p class="mc-hint">${tr(l, 'Mudar de tema não apaga nada: textos, serviços, equipa e fotos ficam como estão.', 'Changing theme deletes nothing: texts, services, team and photos stay as they are.')}</p>
</section>
</div>`;
}

/** POST /admin/site/family: change theme, or the colours and letters of the current one. One undo step. */
export async function familyApply(ctx: Ctx): Promise<Reply> {
  if (!config.siteFamiliesEnabled) throw new HttpError(404, 'Not found');
  const body = await readBody(ctx);
  const family = String(body.family ?? '');
  if (!isFamily(family)) throw new HttpError(400, 'Unknown theme');
  const logo = typeof body.logo_file === 'string' ? body.logo_file : undefined;
  if (logo && !(await ownFiles(ctx.tenant!.id, [logo])).has(logo)) throw new HttpError(400, 'Unknown logo');
  const shape = (key: string) => SHAPES.find(v => v === body[key]);
  const accent = body.own_accent === '1' && /^#[0-9a-f]{6}$/i.test(String(body.accent ?? '')) ? String(body.accent).toLowerCase() : undefined;
  const density = (DENSITIES as readonly string[]).includes(String(body.density)) ? (String(body.density) as FamilyDesign['density']) : undefined;
  try {
    await saveDraft(ctx.tenant!.id, (cur) => {
      const same = cur.site.design.family === family;
      const site = switchFamily(cur.site, family, {
        scheme: SCHEMES.includes(String(body.scheme)) ? String(body.scheme) : undefined,
        fontPair: PAIRS.includes(String(body.fontPair)) ? String(body.fontPair) : undefined,
        density, buttons: shape('buttons'), corners: shape('corners'),
      });
      // The colours-and-letters form states the brand colour either way; a plain theme change keeps it.
      const design = site.design as FamilyDesign;
      if (same && body.scheme !== undefined) { if (accent) design.accent = accent; else delete design.accent; }
      return { ...cur, theme: { ...cur.theme, ...familyTheme(design), ...(same && logo !== undefined ? {logo_file: logo} : {}) }, site };
    }, ctx.session!.name, null, { expect: await draftExpect(ctx), source: 'theme' });
  } catch (err) {
    if (err instanceof StaleDraftError) return redirect('/admin/site/editor?tab=style&ok=stale');
    if (err instanceof SiteError) throw new HttpError(400, err.problems.join('; '));
    throw err;
  }
  return redirect(`/admin/site/editor?tab=style&ok=${body.scheme !== undefined ? 'look' : 'theme'}`);
}

/** POST /admin/site/undo and /redo: one step back or forward in the draft's history. */
export async function draftStep(ctx: Ctx, dir: -1 | 1): Promise<Reply> {
  const body = await readBody(ctx);
  const back = /^[a-z]+$/.test(String(body.tab ?? '')) ? `tab=${String(body.tab)}&` : '';
  try {
    const v = await stepDraft(ctx.tenant!.id, dir, ctx.session!.name, await draftExpect(ctx));
    return redirect(`/admin/site/editor?${back}ok=${v ? (dir < 0 ? 'step_back' : 'step_forward') : 'nothing'}`);
  } catch (err) {
    if (err instanceof StaleDraftError) return redirect(`/admin/site/editor?${back}ok=stale`);
    throw err;
  }
}

/** The two buttons in the editor's top bar. */
export function historyButtons(ctx: Ctx, steps: DraftToken & { undo: boolean; redo: boolean }, tab: string): SafeHtml {
  const l = ctx.locale;
  const one = (action: string, label: string, on: boolean, glyph: string) => html`<form method="post" action="/admin/site/${action}" class="ed-step">${csrfField(ctx)}<input type="hidden" name="tab" value="${tab}">
    <button type="submit" class="mc-btn mc-btn-quiet mc-btn-sm" ${on ? '' : raw('disabled')} aria-label="${label}" title="${label}"><span aria-hidden="true">${glyph}</span><span class="ed-step-text">${label}</span></button></form>`;
  return html`${one('undo', tr(l, 'Anular', 'Undo'), steps.undo, '↶')}${one('redo', tr(l, 'Refazer', 'Redo'), steps.redo, '↷')}`;
}

