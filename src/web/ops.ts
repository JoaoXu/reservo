// The founder admin on the platform host (app.<domain>/ops): sign-in with
// password and a code from an authenticator app, the list of every business,
// and per business: suspend, reactivate, extend the trial, log in as the
// owner. Also starts the sign-up wizard in assisted mode.
import { sql } from '../db.ts';
import { html, type SafeHtml } from '../lib/html.ts';
import { config } from '../config.ts';
import { HttpError, checkSameOrigin, readBody, redirect, type Ctx, type Handler, type Reply } from '../http/core.ts';
import { enforceRateLimit, rateLimit } from '../http/guards.ts';
import qrcode from 'qrcode-generator';
import { otpauthUrl } from '../lib/totp.ts';
import { formatDateShort, formatMoney, formatTime } from '../lib/time.ts';
import {
  IMPERSONATE_MIN, businessDetail, completeSetup, createFounderSession, destroyFounderSession, extendTrial, founderLogin, impersonationUrl,
  confirmFiscalDelivery, contactRequests, listBusinesses, loadFounder, markContactHandled, opsHistory, reactivateBusiness, setupFor, suspendBusiness, type BusinessRow, type Founder,
} from '../domain/ops.ts';
import { DIRECTION_INFO, directionOf } from '../domain/design.ts';
import { tenantBaseUrl } from '../domain/tenants.ts';
import { platformPage, startAssisted } from './signup.ts';
import { tr } from './admin/layout.ts';

const TZ = 'Europe/Lisbon';
type OpsHandler = (ctx: Ctx, f: Founder) => Promise<Reply> | Reply;

/** Requires a founder session; POSTs must come from this site and carry its form token. */
export function requireFounder(h: OpsHandler): Handler {
  return async (ctx) => {
    const f = await loadFounder(ctx);
    if (!f) return redirect('/ops/entrar');
    if (ctx.method === 'POST') {
      checkSameOrigin(ctx);
      if ((await readBody(ctx))._csrf !== f.csrf) throw new HttpError(403, 'Invalid form token. Reload the page and try again.');
    }
    return h(ctx, f);
  };
}

const csrf = (f: Founder) => html`<input type="hidden" name="_csrf" value="${f.csrf}">`;

function opsPage(ctx: Ctx, f: Founder | null, o: { title: string; body: SafeHtml; status?: number }): Reply {
  const l = ctx.locale;
  const nav = f
    ? html`<a href="/ops">${tr(l, 'Negócios', 'Businesses')}</a> <a href="/ops/contactos">${tr(l, 'Contactos', 'Contacts')}</a>
      <form method="post" action="/ops/sair" class="inline">${csrf(f)}<button class="linklike" type="submit" title="${f.email}">${tr(l, 'Sair', 'Sign out')}</button></form>`
    : html``;
  return platformPage(ctx, { ...o, nav, noindex: true, home: '/ops' });
}

const FLASH: Record<string, [string, string]> = {
  suspended: ['Negócio suspenso: o site e o painel estão offline.', 'Business suspended: the site and dashboard are offline.'],
  reactivated: ['Negócio reativado.', 'Business reactivated.'],
  extended: ['Experiência prolongada.', 'Trial extended.'],
  delivered: ['Envio registado. Não foi enviado outro email.', 'Delivery recorded. No further email was sent.'],
  configured: ['Conta configurada. Aguarde o próximo código na app e entre com a palavra-passe.', 'Account set up. Wait for the next code in your app, then sign in with your password.'],
};

function flash(ctx: Ctx): SafeHtml | '' {
  const f = FLASH[ctx.query.get('ok') ?? ''];
  return f ? html`<p class="flash flash-ok" role="status">${tr(ctx.locale, f[0], f[1])}</p>` : '';
}

// --- Sign in, set up, sign out ------------------------------------------------------
export async function opsLoginPage(ctx: Ctx, error = ''): Promise<Reply> {
  const l = ctx.locale;
  if (!error && (await loadFounder(ctx))) return redirect('/ops');
  return opsPage(ctx, null, { title: tr(l, 'Equipa', 'Team'), status: error ? 401 : 200, body: html`<section class="login">
    <h1>${tr(l, `Equipa ${config.platformName}`, `${config.platformName} team`)}</h1>
    ${flash(ctx)}
    ${!config.founderEmails.length ? html`<p class="flash flash-error">${tr(l, 'O painel da equipa está desligado (FOUNDER_EMAILS vazio).', 'The team admin is off (FOUNDER_EMAILS is empty).')}</p>` : ''}
    ${error ? html`<p class="flash flash-error" role="alert">${error}</p>` : ''}
    <form method="post" action="/ops/entrar" class="form">
      <label>Email<input type="email" name="email" autocomplete="username" required></label>
      <label>${tr(l, 'Palavra-passe', 'Password')}<input type="password" name="password" autocomplete="current-password" required></label>
      <label>${tr(l, 'Código da app de autenticação', 'Code from the authenticator app')}<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required></label>
      <button class="btn" type="submit">${tr(l, 'Entrar', 'Sign in')}</button>
    </form></section>` });
}

export async function opsLoginSubmit(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const l = ctx.locale;
  const body = await readBody(ctx);
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 254);
  const okIp = await rateLimit(`ops-ip:${ctx.ip}`, 10, 900);
  const okAcct = await rateLimit(`ops:${email}`, 5, 900);
  if (!okIp || !okAcct) return opsLoginPage(ctx, tr(l, 'Demasiadas tentativas. Tente daqui a 15 minutos.', 'Too many attempts. Try again in 15 minutes.'));
  const id = await founderLogin(email, String(body.password ?? '').slice(0, 200), String(body.code ?? ''));
  if (!id) return opsLoginPage(ctx, tr(l, 'Email, palavra-passe ou código errados.', 'Wrong email, password or code.'));
  return redirect('/ops', 303, { 'set-cookie': await createFounderSession(ctx, id) });
}

export async function opsLogout(ctx: Ctx): Promise<Reply> {
  return redirect('/ops/entrar', 303, { 'set-cookie': await destroyFounderSession(ctx) });
}

function setupExpired(ctx: Ctx): Reply {
  const l = ctx.locale;
  return opsPage(ctx, null, { status: 404, title: tr(l, 'Link inválido', 'Invalid link'), body: html`<section class="login">
    <h1>${tr(l, 'Este link já foi usado ou expirou', 'This link was used already or has expired')}</h1>
    <p>${tr(l, 'Peça uma nova ligação de configuração.', 'Request a new setup link.')}</p></section>` });
}

/** /ops/configurar/<token>: choose a password and add the two-factor key to an authenticator app. */
export async function opsSetupPage(ctx: Ctx, error = ''): Promise<Reply> {
  const l = ctx.locale;
  const s = await setupFor(ctx.params.token);
  if (!s) return setupExpired(ctx);
  const grouped = s.secret.replace(/(.{4})/g, '$1 ').trim();
  // The QR and the app link are the same credential. Never send it to an
  // image service or put it in a request URL, including on validation errors.
  const uri = otpauthUrl(config.platformName, s.email, s.secret);
  const qr = qrcode(0, 'M');
  qr.addData(uri, 'Byte');
  qr.make();
  const svg = qr.createSvgTag({cellSize:4, margin:16});
  const image = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  return opsPage(ctx, null, { title: tr(l, 'Configurar conta', 'Set up account'), status: error ? 422 : 200, body: html`<section class="ops-setup">
    <h1>${tr(l, 'Configurar a conta', 'Set up your account')}</h1>
    <p class="muted">${s.email}</p>
    <div class="ops-enrol">
      <section>
        <h2>${tr(l, '1. Ligar a aplicação', '1. Connect your app')}</h2>
        <p>${tr(l, 'Leia o código QR com a sua aplicação de autenticação, como o Google Authenticator.', 'Scan this QR code with your authenticator app, such as Google Authenticator.')}</p>
        <img class="ops-qr" width="228" height="228" src="${image}" alt="${tr(l, 'Código QR para configurar a autenticação', 'Authenticator setup QR code')}">
        <a class="btn btn-quiet ops-open" href="${uri}">${tr(l, 'Abrir na app neste telemóvel', 'Open in app on this phone')}</a>
        <details><summary>${tr(l, 'Introduzir chave manualmente', 'Enter key manually')}</summary>
          <code class="ops-key">${grouped}</code>
        </details>
      </section>
      <section>
        <h2>${tr(l, '2. Proteger a conta', '2. Secure your account')}</h2>
        <p>${tr(l, 'Escolha uma palavra-passe e introduza o código de seis algarismos que aparece na app.', 'Choose a password and enter the six-digit code shown in your app.')}</p>
        ${error ? html`<p class="flash flash-error" role="alert">${error}</p>` : ''}
        <form method="post" action="/ops/configurar/${ctx.params.token}" class="form">
          <label>${tr(l, 'Palavra-passe (mín. 12 caracteres)', 'Password (at least 12 characters)')}<input type="password" name="password" autocomplete="new-password" minlength="12" maxlength="200" required></label>
          <label>${tr(l, 'Código da app', 'Code from the app')}<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" placeholder="000 000" required></label>
          <button class="btn" type="submit">${tr(l, 'Concluir configuração', 'Finish setup')}</button>
        </form>
      </section>
    </div>
  </section>` });
}

export async function opsSetupSubmit(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const l = ctx.locale;
  await enforceRateLimit(`ops-setup:${ctx.ip}`, 10, 900);
  const body = await readBody(ctx);
  const password = String(body.password ?? '');
  if (password.length < 12 || password.length > 200) return opsSetupPage(ctx, tr(l, 'A palavra-passe precisa de pelo menos 12 caracteres.', 'The password needs at least 12 characters.'));
  const r = await completeSetup(ctx.params.token, password, String(body.code ?? ''));
  if (r === 'expired') return setupExpired(ctx);
  if (r === 'code') return opsSetupPage(ctx, tr(l, 'O código não está certo. Confirme que a chave foi bem copiada e que a hora do telemóvel está certa.', 'That code isn’t right. Check the key was copied correctly and the phone’s clock is right.'));
  return redirect('/ops/entrar?ok=configured');
}

// --- Businesses ------------------------------------------------------------------------
const TRADE: Record<string, [string, string]> = {
  massage: ['Massagem', 'Massage'], salon: ['Cabeleireiro', 'Hair salon'], barber: ['Barbearia', 'Barbershop'], nails: ['Unhas', 'Nails'], beauty: ['Estética', 'Beauty'],
};
const STATUS: Record<string, [string, string]> = {
  demo: ['Demonstração', 'Demo'], trial: ['Experiência', 'Trial'], active: ['Ativo', 'Active'], suspended: ['Suspenso', 'Suspended'],
};
const VIA: Record<string, [string, string]> = { file: ['Ficheiro', 'Client file'], self: ['Pelo próprio', 'Self-serve'], assisted: ['Assistido', 'Assisted'] };

const label = (ctx: Ctx, map: Record<string, [string, string]>, key: string | null) => (key && map[key] ? tr(ctx.locale, map[key][0], map[key][1]) : key ?? '');
const day = (ctx: Ctx, d: Date | null) => (d ? formatDateShort(d, TZ, ctx.locale) : '');
const themeName = (ctx: Ctx, t: string | null) => { if (!t) return ''; const d = DIRECTION_INFO[directionOf(t)]; return tr(ctx.locale, d.pt, d.en); };

function statusBadge(ctx: Ctx, b: Pick<BusinessRow, 'status' | 'trial_ends_at'>): SafeHtml {
  const l = ctx.locale;
  const ended = b.status === 'trial' && b.trial_ends_at && b.trial_ends_at < new Date();
  return html`<span class="badge badge-${b.status}">${label(ctx, STATUS, b.status)}</span>${b.status === 'trial' && b.trial_ends_at
    ? html` <small class="${ended ? 'field-error' : 'muted'}">${ended ? tr(l, 'terminou', 'ended') : tr(l, 'até', 'until')} ${day(ctx, b.trial_ends_at)}</small>` : ''}`;
}

export async function opsDelivery(ctx: Ctx, f: Founder): Promise<Reply> {
  const body = await readBody(ctx);
  if (body.confirm!=='yes') throw new HttpError(400,tr(ctx.locale,'Confirme o envio.','Confirm delivery.'));
  if (!await confirmFiscalDelivery(f,String(body.source??''),String(body.document??''))) {
    throw new HttpError(409,tr(ctx.locale,'O estado mudou. Atualize a página.','Status changed. Refresh the page.'));
  }
  return redirect('/ops?ok=delivered');
}

export async function opsHome(ctx: Ctx, f: Founder): Promise<Reply> {
  const l = ctx.locale;
  const q = String(ctx.query.get('q') ?? '');
  const status = String(ctx.query.get('estado') ?? '');
  const page = Math.max(1,Math.min(100000,Math.floor(Number(ctx.query.get('page'))||1)));
  const exceptions = await sql<{kind:string;created_at:Date;amount_cents:number|null;state:string;document_id:string|null;source_id:string;issue:string;tenant_id:string|null;name:string|null}[]>`
    select d.kind,d.created_at,d.amount_cents,d.state,d.document_id,d.source_id,d.issue,p.tenant_id,t.name from fiscal_documents d
    left join billing_profiles p on p.attempt=d.attempt left join tenants t on p.tenant_id=t.id
    where d.state='review' or d.issue in ('provider_access','manual_issue','awaiting_receipt') or (d.state='sending' and d.created_at<now()-interval '10 minutes')
    order by case when d.issue in ('provider_access','manual_access') then 0 when d.issue='check_delivery' then 2 else 1 end,d.created_at,d.source_id limit 21 offset ${(page-1)*20}`;
  const rows = await listBusinesses(q, status in STATUS ? status : '');
  return opsPage(ctx, f, { title: tr(l, 'Negócios', 'Businesses'), body: html`
    <div class="ops-head">
      <h1>${tr(l, 'Negócios', 'Businesses')} <small class="muted">${rows.length}</small></h1>
      <form method="post" action="/ops/criar" class="inline">${csrf(f)}<button class="btn" type="submit">${tr(l, 'Criar com o responsável', 'Create with the owner')}</button></form>
    </div>
    ${flash(ctx)}
    ${exceptions.length || page>1 ? html`<section id="billing" class="panel ops-fiscal"><h2>${tr(l,'Faturação a verificar','Billing needs review')}</h2>
      ${exceptions.some(e=>['provider_access','manual_access'].includes(e.issue)) ? html`<p class="flash flash-error">${tr(l,'O InvoiceXpress recusou o acesso e a emissão está parada. Verifique a conta e a chave de API. A fila tenta de novo automaticamente a cada 15 minutos.','InvoiceXpress refused access and issuing is on hold. Check the account and the API key. The queue retries automatically every 15 minutes.')}</p>` : ''}
      <p>${tr(l,'Confira a referência na Stripe e no InvoiceXpress antes de emitir ou reenviar documentos.','Check Stripe and InvoiceXpress before issuing or resending documents.')}</p>
      <ul>${exceptions.slice(0,20).map(e=>html`<li>
        <strong>${e.kind==='credit_note'?tr(l,'Nota de crédito','Credit note'):tr(l,'Fatura-recibo','Invoice-receipt')}${e.amount_cents!==null?' · '+formatMoney(e.amount_cents,l):''}</strong> · ${day(ctx,e.created_at)}<br>${e.tenant_id ? html`<a href="/ops/negocios/${e.tenant_id}">${e.name}</a> · ` : ''}<code>${e.source_id}</code> · ${e.issue==='manual_issue'
        ? tr(l,'Reveja, emita e envie o documento no InvoiceXpress.','Review, issue and send the document in InvoiceXpress.')
        : e.issue==='awaiting_receipt' ? tr(l,'A nota de crédito aguarda a emissão da fatura-recibo.','The credit note is waiting for the receipt.')
        : e.issue==='check_delivery' ? tr(l,'Documento emitido. Confirme o envio antes de reenviar.','Issued. Check delivery before resending.') : e.issue}
        ${e.issue==='check_delivery' && e.state==='review' && e.document_id && e.tenant_id ? html`
          <form method="post" action="/ops/faturacao/envio" class="form">${csrf(f)}
            <input type="hidden" name="source" value="${e.source_id}">
            <input type="hidden" name="document" value="${e.document_id}">
            <label class="check"><input type="checkbox" name="confirm" value="yes" required> ${tr(l,'Verifiquei que este documento foi enviado ao cliente.','I verified that this document was sent to the customer.')}</label>
            <button type="submit" class="btn btn-quiet">${tr(l,'Registar envio','Record delivery')}</button>
          </form>` : ''}
      </li>`)}</ul>
      ${page>1 ? html`<a class="btn btn-quiet" href="/ops?page=${page-1}#billing">${tr(l,'Anterior','Previous')}</a>` : ''}
      ${exceptions.length>20 ? html`<a class="btn btn-quiet" href="/ops?page=${page+1}#billing">${tr(l,'Seguinte','Next')}</a>` : ''}
    </section>` : ''}
    <form method="get" action="/ops" class="form form-inline ops-filter" role="search">
      <label>${tr(l, 'Procurar', 'Search')}<input type="search" name="q" value="${q}" placeholder="${tr(l, 'nome, endereço ou email', 'name, address or email')}"></label>
      <label>${tr(l, 'Estado', 'Status')}<select name="estado"><option value="">${tr(l, 'Todos', 'All')}</option>
        ${Object.keys(STATUS).map((s) => html`<option value="${s}" ${s === status ? 'selected' : ''}>${label(ctx, STATUS, s)}</option>`)}</select></label>
      <button class="btn btn-quiet" type="submit">${tr(l, 'Filtrar', 'Filter')}</button>
    </form>
    ${rows.length ? html`<table class="table ops-table">
      <thead><tr><th>${tr(l, 'Negócio', 'Business')}</th><th>${tr(l, 'Ramo e tema', 'Trade and theme')}</th><th>${tr(l, 'Estado', 'Status')}</th>
        <th>Email</th><th>${tr(l, 'Origem', 'Origin')}</th><th>${tr(l, 'Marcações (30 dias)', 'Bookings (30 days)')}</th></tr></thead>
      <tbody>${rows.map((b) => html`<tr>
        <td><a href="/ops/negocios/${b.id}"><strong>${b.name}</strong></a><br><small class="muted">${b.primary_domain ?? `${b.slug}.${config.platformDomain}`}</small></td>
        <td>${label(ctx, TRADE, b.business_type)}${b.theme ? html`, <span class="muted">${tr(l, 'tema', 'theme')} ${themeName(ctx, b.theme)}</span>` : ''}</td>
        <td>${statusBadge(ctx, b)}</td>
        <td>${b.email_verified_at ? tr(l, 'Email confirmado', 'Email confirmed') : html`<span class="field-error">${tr(l, 'Email por confirmar', 'Email not confirmed')}</span>`}<br><small class="muted">${b.owner_email ?? ''}</small></td>
        <td>${label(ctx, VIA, b.created_via)}, <span class="muted">${day(ctx, b.created_at)}</span></td>
        <td class="num" data-label="${tr(l, 'Marcações (30 dias)', 'Bookings (30 days)')}">${b.bookings_30d}</td>
      </tr>`)}</tbody></table>`
      : html`<p class="muted">${q || status ? tr(l, 'Nenhum negócio corresponde à procura.', 'No business matches the search.') : tr(l, 'Ainda não há negócios.', 'There are no businesses yet.')}</p>`}` });
}

const ACTION: Record<string, [string, string]> = {
  'ops.confirm_fiscal_delivery': ['Confirmou o envio do documento', 'Confirmed document delivery'],
  'ops.suspend': ['Suspendeu', 'Suspended'], 'ops.reactivate': ['Reativou', 'Reactivated'], 'ops.extend_trial': ['Prolongou a experiência', 'Extended the trial'],
  'ops.impersonate': ['Entrou como responsável', 'Logged in as owner'], 'signup.assisted': ['Criou com o responsável', 'Created with the owner'],
};

export async function opsBusiness(ctx: Ctx, f: Founder): Promise<Reply> {
  const l = ctx.locale;
  const b = await businessDetail(ctx.params.id);
  if (!b) throw new HttpError(404, tr(l, 'Este negócio não existe.', 'This business doesn’t exist.'));
  const history = await opsHistory(b.id);
  const site = tenantBaseUrl(b);
  const canExtend = b.status === 'trial' || (b.status === 'suspended' && b.suspended_from === 'trial');
  const reason = b.suspended_reason === 'ops' ? tr(l, 'pela equipa', 'by the team') : b.suspended_reason === 'unverified' ? tr(l, 'por não confirmar o email', 'for not confirming the email') : '';
  const row = (k: string, v: SafeHtml | string) => html`<div><dt>${k}</dt><dd>${v || '—'}</dd></div>`;
  return opsPage(ctx, f, { title: b.name, body: html`
    <p><a href="/ops">← ${tr(l, 'Negócios', 'Businesses')}</a></p>
    <div class="ops-head"><h1>${b.name}</h1>${statusBadge(ctx, b)}</div>
    ${flash(ctx)}
    <p><a href="${site}/" target="_blank" rel="noopener">${site.replace(/^https?:\/\//, '')}</a></p>
    <dl class="ops-facts">
      ${row(tr(l, 'Responsável', 'Owner'), html`${b.owner_name ?? ''}<br><small>${b.owner_email ?? ''}</small>`)}
      ${row(tr(l, 'Telefone', 'Phone'), b.phone ?? '')}
      ${row(tr(l, 'Localidade', 'Town'), b.city ?? '')}
      ${row(tr(l, 'Ramo e tema', 'Trade and theme'), `${label(ctx, TRADE, b.business_type)}, ${themeName(ctx, b.theme)}`)}
      ${row(tr(l, 'Estado', 'Status'), html`${label(ctx, STATUS, b.status)}${reason ? html` <small class="muted">${reason}</small>` : ''}`)}
      ${row(tr(l, 'Experiência até', 'Trial until'), day(ctx, b.trial_ends_at))}
      ${row(tr(l, 'Email confirmado', 'Email confirmed'), b.email_verified_at ? day(ctx, b.email_verified_at)
        : html`<span class="field-error">${tr(l, 'não', 'no')}</span>${b.verify_grace_until ? html` <small class="muted">${tr(l, 'prazo até', 'grace until')} ${day(ctx, b.verify_grace_until)}</small>` : ''}`)}
      ${row(tr(l, 'Origem', 'Origin'), `${label(ctx, VIA, b.created_via)}, ${day(ctx, b.created_at)}`)}
      ${row(tr(l, 'Termos aceites', 'Terms accepted'), b.terms_version ? `${b.terms_version}, ${day(ctx, b.terms_accepted_at)}` : '')}
      ${row(tr(l, 'Acordo de dados aceite', 'DPA accepted'), b.dpa_accepted_at ? `${b.dpa_version}, ${day(ctx, b.dpa_accepted_at)}` : html`<span class="field-error">${tr(l, 'não', 'no')}</span>`)}
      ${row(tr(l, 'Pagamentos online', 'Online payments'), b.stripe_charges_enabled ? tr(l, 'Stripe ligada', 'Stripe connected') : tr(l, 'não', 'no'))}
      ${row(tr(l, 'Último acesso do responsável', 'Owner’s last sign-in'), day(ctx, b.owner_last_login))}
      ${row(tr(l, 'Serviços, equipa, fotos', 'Services, team, photos'), `${b.services}, ${b.staff}, ${b.photos}`)}
      ${row(tr(l, 'Marcações (30 dias / próximas)', 'Bookings (30 days / upcoming)'), `${b.bookings_30d} / ${b.upcoming}`)}
    </dl>

    <h2>${tr(l, 'Ações', 'Actions')}</h2>
    <div class="ops-actions">
      <form method="post" action="/ops/negocios/${b.id}/entrar-como" class="panel form">${csrf(f)}
        <h3>${tr(l, 'Entrar como responsável', 'Log in as owner')}</h3>
        <p class="muted">${tr(l, `Abre o painel do negócio durante ${IMPERSONATE_MIN} minutos, com um aviso no topo. Fica registado.`, `Opens the business’s dashboard for ${IMPERSONATE_MIN} minutes, with a notice at the top. It’s logged.`)}</p>
        ${b.status === 'suspended' ? html`<p class="muted">${tr(l, 'Reative o negócio primeiro: o painel de um negócio suspenso está offline.', 'Reactivate the business first: a suspended business’s dashboard is offline.')}</p>`
          : html`<button class="btn" type="submit">${tr(l, 'Entrar como responsável', 'Log in as owner')}</button>`}
      </form>
      ${canExtend ? html`<form method="post" action="/ops/negocios/${b.id}/prolongar" class="panel form">${csrf(f)}
        <h3>${tr(l, 'Prolongar a experiência', 'Extend the trial')}</h3>
        <label>${tr(l, 'Dias a acrescentar', 'Days to add')}<input type="number" name="days" min="1" max="90" value="14" required></label>
        <button class="btn btn-quiet" type="submit">${tr(l, 'Prolongar', 'Extend')}</button>
      </form>` : ''}
      ${b.status === 'suspended' ? html`<form method="post" action="/ops/negocios/${b.id}/reativar" class="panel form">${csrf(f)}
        <h3>${tr(l, 'Reativar', 'Reactivate')}</h3>
        <p class="muted">${b.suspended_reason === 'unverified' || (!b.email_verified_at && b.created_via !== 'file')
          ? tr(l, 'O site volta a estar online. O email continua por confirmar: o negócio tem mais 14 dias antes de ser suspenso outra vez.', 'The site comes back online. The email is still unconfirmed: the business gets 14 more days before it’s suspended again.')
          : tr(l, 'O site e o painel voltam a estar online.', 'The site and dashboard come back online.')}</p>
        <button class="btn" type="submit">${tr(l, 'Reativar', 'Reactivate')}</button>
      </form>` : ''}
      ${b.status !== 'suspended' || b.suspended_reason !== 'ops' ? html`<form method="post" action="/ops/negocios/${b.id}/suspender" class="panel form panel-danger">${csrf(f)}
        <h3>${tr(l, 'Suspender', 'Suspend')}</h3>
        <label class="check"><input type="checkbox" name="confirm" required> ${tr(l, 'O site, as marcações online e o painel deixam de funcionar até ser reativado.', 'The site, online booking and dashboard stop working until it’s reactivated.')}</label>
        <button class="btn btn-danger" type="submit">${tr(l, 'Suspender', 'Suspend')}</button>
      </form>` : ''}
    </div>

    <h2>${tr(l, 'Histórico da equipa', 'Team history')}</h2>
    ${history.length ? html`<ul class="ops-history">${history.map((h) => html`<li><time>${day(ctx, h.created_at)} ${formatTime(h.created_at, TZ, l)}</time>
      ${label(ctx, ACTION, h.action)}${h.action==='ops.confirm_fiscal_delivery' ? html` #${String(h.details.document)} · <code>${String(h.details.source)}</code>` : ''}${h.action === 'ops.extend_trial' ? ` (+${h.details.days})` : ''} <small class="muted">${String(h.details.founder ?? '')}</small></li>`)}</ul>`
      : html`<p class="muted">${tr(l, 'Nada ainda.', 'Nothing yet.')}</p>`}` });
}

export async function opsSuspend(ctx: Ctx, f: Founder): Promise<Reply> {
  if ((await readBody(ctx)).confirm !== 'on') return redirect(`/ops/negocios/${ctx.params.id}`);
  await suspendBusiness(f, ctx.params.id);
  return redirect(`/ops/negocios/${ctx.params.id}?ok=suspended`);
}

export async function opsReactivate(ctx: Ctx, f: Founder): Promise<Reply> {
  await reactivateBusiness(f, ctx.params.id);
  return redirect(`/ops/negocios/${ctx.params.id}?ok=reactivated`);
}

export async function opsExtend(ctx: Ctx, f: Founder): Promise<Reply> {
  const days = Number((await readBody(ctx)).days);
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new HttpError(422, tr(ctx.locale, 'Escolha entre 1 e 90 dias.', 'Choose between 1 and 90 days.'));
  if (!(await extendTrial(f, ctx.params.id, days))) throw new HttpError(409, tr(ctx.locale, 'Só pode prolongar uma experiência antes de iniciar a subscrição.', 'You can only extend a trial before checkout starts.'));
  return redirect(`/ops/negocios/${ctx.params.id}?ok=extended`);
}

/**
 * The owner's dashboard is another site (its own host), so this shows a link
 * rather than redirecting: the CSP's form-action 'self' blocks a form from
 * landing elsewhere.
 */
export async function opsImpersonate(ctx: Ctx, f: Founder): Promise<Reply> {
  const l = ctx.locale;
  const b = await businessDetail(ctx.params.id);
  const url = b && (await impersonationUrl(f, b.id));
  if (!b || !url) throw new HttpError(409, tr(l, 'Este negócio está suspenso ou não tem responsável.', 'This business is suspended or has no owner.'));
  return opsPage(ctx, f, { title: tr(l, 'Entrar como responsável', 'Log in as owner'), body: html`<section class="login">
    <h1>${b.name}</h1>
    <p>${tr(l, `O link é válido 2 minutos e só uma vez. A sessão dura ${IMPERSONATE_MIN} minutos e fica registada no histórico do negócio.`, `The link works once, for 2 minutes. The session lasts ${IMPERSONATE_MIN} minutes and is logged in the business’s history.`)}</p>
    <p><a class="btn" href="${url}" target="_blank" rel="noopener">${tr(l, 'Abrir o painel como responsável', 'Open the dashboard as owner')}</a></p>
    <p><a href="/ops/negocios/${b.id}">${tr(l, 'Voltar', 'Back')}</a></p></section>` });
}

export async function opsAssisted(ctx: Ctx, f: Founder): Promise<Reply> {
  return startAssisted(ctx, f.email);
}

/** Requests from the home page's contact form, open ones first. */
export async function opsContacts(ctx: Ctx, f: Founder): Promise<Reply> {
  const l = ctx.locale;
  const rows = await contactRequests();
  const open = rows.filter((r) => !r.handled_at).length;
  return opsPage(ctx, f, { title: tr(l, 'Contactos', 'Contacts'), body: html`
    <h1>${tr(l, 'Pedidos de contacto', 'Contact requests')} <small class="muted">${tr(l, `${open} por tratar`, `${open} open`)}</small></h1>
    ${rows.length ? html`<ul class="ops-contacts">${rows.map((r) => html`<li class="panel ${r.handled_at ? 'is-handled' : ''}">
      <p><strong>${r.name}</strong>${r.business ? html`, ${r.business}` : ''} <small class="muted">${day(ctx, r.created_at)} ${formatTime(r.created_at, TZ, l)}${r.locale === 'en' ? ' (EN)' : ''}</small></p>
      <p>${/@/.test(r.contact) ? html`<a href="mailto:${r.contact}">${r.contact}</a>` : html`<a href="tel:${r.contact.replace(/[^\d+]/g, '')}">${r.contact}</a>`}</p>
      ${r.message ? html`<p class="msg">${r.message}</p>` : ''}
      ${r.handled_at ? html`<p class="muted">${tr(l, 'Tratado', 'Handled')} ${day(ctx, r.handled_at)}, ${r.handled_by ?? ''}</p>`
        : html`<form method="post" action="/ops/contactos/${r.id}/tratado" class="inline">${csrf(f)}<button class="btn btn-quiet" type="submit">${tr(l, 'Marcar como tratado', 'Mark as handled')}</button></form>`}
    </li>`)}</ul>` : html`<p class="muted">${tr(l, 'Ainda não há pedidos.', 'No requests yet.')}</p>`}` });
}

export async function opsContactHandled(ctx: Ctx, f: Founder): Promise<Reply> {
  await markContactHandled(f, ctx.params.id);
  return redirect('/ops/contactos');
}
