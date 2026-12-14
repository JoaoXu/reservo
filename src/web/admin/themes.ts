// The editor's «Estilo» tab for the design families: three themes suggested
// for this business, the whole gallery, and the choices inside the current
// theme (colours, letters, spacing, the owner's own colour). Changing theme
// keeps every text, service and photo (domain/site-edit.ts switchFamily) and
// is one step in the draft's history, so «Anular» brings the old theme back.
// Every form carries the draft state it was made from; a stale one is refused.
import { config } from '../../config.ts';
import { html, raw, type SafeHtml } from '../../lib/html.ts';
import { HttpError, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import { sql } from '../../db.ts';
import type { SiteConfig, Tenant } from '../../domain/tenants.ts';
import { DENSITIES, FAMILIES, FAMILY_FONTS, FAMILY_INFO, FAMILY_PALETTES, familyTheme, isFamily, recommendFamilies, tokensFor, type Family, type FamilyDesign } from '../../domain/families.ts';
import { SiteError, StaleDraftError, saveDraft, stepDraft, type DraftToken } from '../../domain/sites.ts';
import { switchFamily } from '../../domain/site-edit.ts';
import { csrfField, tr } from './layout.ts';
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
  }).join('') + Object.entries(FAMILY_PALETTES).map(([k, p]) => `.sw-${k}{--a:${p.bg};--b:${p.text};--c:${p.accent}}`).join('');
}

function card(ctx: Ctx, f: Family, tk: DraftToken, o: { current: boolean; trying: boolean; why?: string }): SafeHtml {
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

/** The «Estilo» tab. `trying` is the theme being previewed in the canvas, if any. */
export function themesTab(ctx: Ctx, site: SiteConfig, tk: DraftToken, facts: { type: string; photos: number; services: number; staff: number }, trying: Family | null): SafeHtml {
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
${d && info ? html`<section class="th-look" aria-labelledby="th-look-h">
  <h3 id="th-look-h" class="mc-label">${tr(l, `Tema ${name(d.family)}: cores e letras`, `${name(d.family)} theme: colours and letters`)}</h3>
  <form method="post" action="/admin/site/family" class="th-form">${csrfField(ctx)}<input type="hidden" name="family" value="${d.family}">
    <fieldset class="th-swatches"><legend>${tr(l, 'Cores', 'Colours')}</legend>
      ${info.palettes.map((k) => html`<label class="th-swatch sw-${k}"><input type="radio" name="scheme" value="${k}" ${k === d.scheme ? raw('checked') : ''}><span aria-hidden="true"></span>${FAMILY_PALETTES[k][l === 'en' ? 'en' : 'pt']}</label>`)}
    </fieldset>
    <label class="mc-field"><span class="mc-label">${tr(l, 'Letras', 'Letters')}</span>
      <select name="fontPair">${info.fontPairs.map((k) => html`<option value="${k}" ${k === d.fontPair ? raw('selected') : ''}>${FAMILY_FONTS[k][l === 'en' ? 'en' : 'pt']}</option>`)}</select></label>
    <label class="mc-field"><span class="mc-label">${tr(l, 'Espaço entre secções', 'Space between sections')}</span>
      <select name="density">${DENSITIES.map((k) => html`<option value="${k}" ${k === d.density ? raw('selected') : ''}>${k === 'compact' ? tr(l, 'Compacto', 'Compact') : k === 'spacious' ? tr(l, 'Amplo', 'Spacious') : tr(l, 'Normal', 'Regular')}</option>`)}</select></label>
    <div class="mc-field"><label class="mc-label" for="th-accent">${tr(l, 'A cor da sua marca (opcional)', 'Your brand colour (optional)')}</label>
      <div class="th-accent"><input type="color" id="th-accent" name="accent" value="${d.accent ?? tokensFor(d).accent}">
        <label><input type="checkbox" name="own_accent" value="1" ${d.accent ? raw('checked') : ''}> ${tr(l, 'Usar esta cor em botões e destaques', 'Use this colour for buttons and highlights')}</label></div>
      <p class="mc-hint">${d.accent && tokensFor(d).accentAdjusted
        ? tr(l, 'Ajustámos ligeiramente a sua cor para se ler bem sobre o fundo.', 'We adjusted your colour slightly so it reads well on the background.')
        : tr(l, 'Se a cor não se ler bem sobre o fundo, ajustamo-la ligeiramente.', 'If the colour doesn’t read well on the background, we adjust it slightly.')}</p></div>
    <button type="submit" class="mc-btn mc-btn-block">${tr(l, 'Guardar cores e letras', 'Save colours and letters')}</button>
  </form>
</section>` : html`<p class="mc-notice">${tr(l, 'O seu site usa um dos designs anteriores. Pode experimentar qualquer tema novo com o seu conteúdo: nada muda até escolher «Usar este tema», e pode sempre anular.', 'Your site uses one of the earlier designs. You can try any new theme with your own content: nothing changes until you choose “Use this theme”, and you can always undo.')}</p>`}
<section aria-labelledby="th-pick-h">
  <h3 id="th-pick-h" class="mc-label">${tr(l, 'Sugestões para o seu negócio', 'Suggested for your business')}</h3>
  <ul class="th-list">${picks.map((p) => card(ctx, p.family, tk, { current: d?.family === p.family, trying: trying === p.family, why: l === 'en' ? p.en : p.pt }))}</ul>
</section>
<section aria-labelledby="th-all-h">
  <h3 id="th-all-h" class="mc-label">${tr(l, 'Todos os temas', 'All themes')}</h3>
  <ul class="th-list">${FAMILIES.filter((f) => !picks.some((p) => p.family === f)).map((f) => card(ctx, f, tk, { current: d?.family === f, trying: trying === f }))}</ul>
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
  const info = FAMILY_INFO[family];
  const accent = body.own_accent === '1' && /^#[0-9a-f]{6}$/i.test(String(body.accent ?? '')) ? String(body.accent).toLowerCase() : undefined;
  const density = (DENSITIES as readonly string[]).includes(String(body.density)) ? (String(body.density) as FamilyDesign['density']) : undefined;
  try {
    await saveDraft(ctx.tenant!.id, (cur) => {
      const same = cur.site.design.family === family;
      const site = switchFamily(cur.site, family, {
        scheme: info.palettes.includes(String(body.scheme)) ? String(body.scheme) : undefined,
        fontPair: info.fontPairs.includes(String(body.fontPair)) ? String(body.fontPair) : undefined,
        density,
      });
      // The colours-and-letters form states the brand colour either way; a plain theme change keeps it.
      const design = site.design as FamilyDesign;
      if (same && body.scheme !== undefined) { if (accent) design.accent = accent; else delete design.accent; }
      return { ...cur, theme: { ...cur.theme, ...familyTheme(design) }, site };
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

