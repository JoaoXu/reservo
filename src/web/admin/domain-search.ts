import { config } from '../../config.ts';
import { domainLabel, type inspectDomains } from '../../domain/openprovider.ts';
import { HttpError, htmlReply, readBody, type Ctx } from '../../http/core.ts';
import { rateLimit } from '../../http/guards.ts';
import { html, type SafeHtml } from '../../lib/html.ts';
import { adminPage, csrfField, tr } from './layout.ts';

// Only the local preview launcher installs a lookup. No credentials in forms or cookies.
let lookup: ((label:string)=>ReturnType<typeof inspectDomains>) | undefined;
export function setSandboxLookup(search: typeof lookup) {
  if (config.isProd) throw Error('Sandbox disabled');
  lookup = search;
}

export function canSearch(ctx: Ctx) {
  return !config.isProd && ctx.tenant?.status === 'demo' && !!lookup && ctx.session?.role === 'owner' && !ctx.session.impersonatedBy;
}

export async function domainSearch(ctx: Ctx, nav: SafeHtml) {
  if (!canSearch(ctx) || !lookup) throw new HttpError(404,'Not found');
  const t = (pt:string,en:string)=>tr(ctx.locale,pt,en);
  const title = t('Domínios','Domains');
  let value = '', message = '', status = 200;
  let rows: Awaited<ReturnType<typeof inspectDomains>> = [];
  if (ctx.method === 'POST') {
    const {name} = await readBody(ctx);
    value = typeof name === 'string' ? name.trim().slice(0,128) : '';
    let label = '';
    try {
      label = domainLabel(value.replace(/\.(pt|com)$/i,''));
    } catch {
      status = 422;
      message = t('Use entre 3 e 63 letras sem acentos, algarismos ou hífenes. Comece e termine com uma letra ou um algarismo.',
        'Use 3 to 63 unaccented letters, digits or hyphens. Start and end with a letter or digit.');
    }
    if (label) {
      if (!await rateLimit('domain-search:'+ctx.tenant!.id, 10, 60)) {
        status = 429;
        message = t('Aguarde um minuto antes de voltar a pesquisar.', 'Wait a minute before searching again.');
      } else {
        try { rows = await lookup(label); }
        catch {
          status = 503;
          message = t('Não foi possível consultar os domínios. Tente novamente.', 'Domain search is temporarily unavailable. Try again.');
        }
      }
    }
  }
  const body = html`<h1>${t('Definições','Settings')}</h1>${nav}
    <form class="form panel" action="/admin/settings?s=domains" method="post">
      ${csrfField(ctx)}
      <h2>${t('Encontre um domínio para o seu site','Find a domain for your website')}</h2>
      <small>${t('Modo de teste · Resultados simulados pela Openprovider. Esta pesquisa não reserva nem compra domínios.',
        'Test mode · Openprovider sandbox results. Searching won’t reserve or buy a domain.')}</small>
      <label>${t('Nome a pesquisar','Domain name')}
        <input name="name" required maxlength="67" autocapitalize="none" spellcheck="false" placeholder="estudiomare" value="${value}"
          aria-describedby="hint${message ? ' notice' : ''}" ${status===422 ? html`aria-invalid="true"` : ''}>
      </label>
      <small id="hint">${t('Pesquisamos .pt e .com em simultâneo.','We check .pt and .com together.')}</small>
      ${message ? html`<div id="notice" role="alert">${message}</div>` : ''}
      <button class="btn" type="submit">${t('Ver disponibilidade','Check availability')}</button>
      ${rows.map(row=>html`<div class="page-card"><strong>${row.domain.match(/.{1,16}/g)?.map(part=>html`${part}<wbr>`)}</strong>
        <span class="badge ${row.status==='sandbox-free' ? 'badge-confirmed' : ''}">
        ${row.status==='sandbox-free' ? t('Disponível','Available')
          : row.status==='taken' ? t('Já registado','Taken')
          : t('Por confirmar','Unconfirmed')}</span></div>`)}
    </form>`;
  return htmlReply(adminPage(ctx,{title,body}),status);
}
