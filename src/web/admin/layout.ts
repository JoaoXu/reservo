import { noticeCopy } from '../../domain/terms-notice.ts';
import { html, type SafeHtml } from '../../lib/html.ts';
import { tb, type Locale } from '../../lib/i18n.ts';
import type { Ctx } from '../../http/core.ts';
import { ASSET_VERSION } from '../layout.ts';
import { mark } from '../brand.ts';
import { config } from '../../config.ts';
import { formatTime } from '../../lib/time.ts';
import { DPA_VERSION, TERMS_VERSION, needsAcceptance, platformBaseUrl } from '../../domain/legal.ts';

/** Inline bilingual text for the owner dashboard. */
export function tr(l: Locale, pt: string, en: string): string {
  return l === 'en' ? en : pt;
}

/**
 * The hidden fields of every dashboard form: the CSRF token and, on the site
 * editor's pages, the state of the draft the form was made from. A form sent
 * after the draft changed elsewhere is refused instead of overwriting it.
 */
export function csrfField(ctx: Ctx): SafeHtml {
  const d = ctx.draftToken;
  return html`<input type="hidden" name="_csrf" value="${ctx.session?.csrf ?? ''}">${d ? html`<input type="hidden" name="draft" value="${d.draftId}"><input type="hidden" name="rev" value="${d.rev}">` : ''}`;
}

/** `desk`: only in the computer sidebar; on phones it is under «Mais» (/admin/mais). */
export const NAV: { href: string; pt: string; en: string; icon: string; desk?: boolean }[] = [
  { href: '/admin', pt: 'Agenda', en: 'Agenda', icon: 'M4 5h16v15H4zM4 9h16M9 3v4M15 3v4' },
  { href: '/admin/bookings', pt: 'Marcações', en: 'Bookings', icon: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5' },
  { href: '/admin/bookings/new', pt: 'Nova', en: 'New', icon: 'M12 5v14M5 12h14' },
  { href: '/admin/customers', pt: 'Clientes', en: 'Clients', icon: 'M6 4h13v16H6zM4 8h3M4 16h3M10 15q2.5-4 5 0M14 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0', desk: true },
  { href: '/admin/services', pt: 'Tratamentos', en: 'Treatments', icon: 'M6 4h12v16H6zM9 8h6M9 12h6', desk: true },
  { href: '/admin/team', pt: 'Equipa', en: 'Team', icon: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 15c2 .5 3 2.5 3 5', desk: true },
  { href: '/admin/site/editor', pt: 'Site', en: 'Website', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18' },
  { href: '/admin/media', pt: 'Fotos', en: 'Photos', icon: 'M4 6h16v13H4zM4 15l5-5 4 4 3-3 4 4M15.5 9.5h.01', desk: true },
  { href: '/admin/billing', pt: 'Plano', en: 'Plan', icon: 'M3 5h18v14H3zM3 10h18M7 15h3', desk: true },
  { href: '/admin/settings', pt: 'Definições', en: 'Settings', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4', desk: true },
  { href: '/admin/mais', pt: 'Mais', en: 'More', icon: 'M5 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM12 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM19 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z' },
];

function isActive(ctx: Ctx, href: string): boolean {
  if (href === '/admin') return ctx.path === '/admin';
  if (href === '/admin/bookings') return ctx.path === '/admin/bookings' || /^\/admin\/bookings\/[0-9a-f-]{36}/.test(ctx.path);
  // The site menu item covers the editor and the older site pages (pages, history).
  if (href === '/admin/site/editor') return ctx.path === '/admin/site' || ctx.path.startsWith('/admin/site/');
  return ctx.path === href || ctx.path.startsWith(href + '/');
}

export interface AdminPageOpts {
  title: string;
  body: SafeHtml;
  flash?: { kind: 'ok' | 'error'; text: string } | null;
  scripts?: string[];
}

export function adminPage(ctx: Ctx, opts: AdminPageOpts): SafeHtml {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const s = ctx.session;
  return html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}" class="mc">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>${opts.title} | ${tenant.name}</title>
<link rel="preload" href="/static/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/admin.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/platform.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/dashboard.css?v=${ASSET_VERSION}">
${ctx.path === '/admin/customers' ? html`<link rel="stylesheet" href="/static/css/clients.css?v=${ASSET_VERSION}">` : ''}
${ctx.path === '/admin/billing' ? html`<link rel="stylesheet" href="/static/css/billing.css?v=${ASSET_VERSION}">` : ''}
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
<link rel="manifest" href="/admin/manifest.webmanifest">
<link rel="apple-touch-icon" href="/admin/icon/180">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${tenant.name.slice(0, 24)}">
</head>
<body class="admin${s ? ' signed-in' : ''}">
${s ? html`<nav class="adm-nav" aria-label="${tr(l, 'Painel', 'Dashboard')}">
  <a class="adm-brand" href="/admin">${mark()}<span>${tenant.name}</span></a>
  <ul>
    ${NAV.filter(n => !ctx.bookingsPaused || n.href !== '/admin/bookings/new').filter(n => !s.impersonatedBy || n.href !== '/admin/billing').filter(n => s.role === 'owner' || !['/admin/billing','/admin/customers','/admin/settings','/admin/media','/admin/site/editor'].includes(n.href)).map((n) => html`<li class="${n.desk ? 'nav-desk' : n.href === '/admin/mais' ? 'nav-more' : ''}"><a href="${n.href}" ${isActive(ctx, n.href) ? html`aria-current="page"` : ''}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${n.icon}"/></svg><span>${n.href === '/admin/services' ? tb(l, tenant.business_type, 'nav.services') : tr(l, n.pt, n.en)}</span></a></li>`)}
  </ul>
  <div class="adm-user">
    <a href="/" target="_blank" rel="noopener">${tr(l, 'Ver site', 'View site')}</a>
    <a href="/admin/partilhar">${tr(l, 'Partilhar o site', 'Share the site')}</a>
    <a href="/admin/telemovel">${tr(l, 'No telemóvel', 'On your phone')}</a>
    <a href="/admin/account">${s.name}</a>
    <form method="post" action="/admin/logout">${csrfField(ctx)}<button type="submit" class="linklike">${tr(l, 'Sair', 'Sign out')}</button></form>
  </div>
</nav>` : ''}
<main class="adm-main" id="main">
  ${s?.impersonatedBy ? html`<div class="adm-impersonating" role="status"><p>${tr(l, `Está no painel como ${s.name}, pela equipa ${config.platformName} (${s.impersonatedBy}). Termina às ${formatTime(s.expiresAt, tenant.timezone, l)}.`, `You’re in the dashboard as ${s.name}, on behalf of the ${config.platformName} team (${s.impersonatedBy}). Ends at ${formatTime(s.expiresAt, tenant.timezone, l)}.`)}</p>
    <form method="post" action="/admin/logout">${csrfField(ctx)}<button type="submit" class="btn btn-quiet">${tr(l, 'Terminar agora', 'End now')}</button></form></div>` : ''}
  ${ctx.bookingsPaused && s ? html`<div class="adm-demo adm-dpa" role="status"><p>
    <strong>${tr(l,'Novas marcações em pausa.','New bookings are paused.')}</strong>
    ${tr(l,'Pode continuar a gerir as marcações existentes.','You can still manage existing appointments.')}
    ${s.role==='owner' && !s.impersonatedBy
      ? ctx.path==='/admin/billing' ? tr(l,'Após a confirmação da subscrição, as marcações reabrem automaticamente.','New bookings resume automatically once your subscription is confirmed.')
        : html`<a href="/admin/billing">${tr(l,'Ver plano e reativar','Review plan and reactivate')}</a>`
      : tr(l,'Contacte o responsável pelo negócio.','Contact the business owner.')}
  </p></div>` : ''}
  ${ctx.termsNoticeDate && s?.role==='owner' && !s.impersonatedBy ? advanceNotice(ctx.termsNoticeDate,l) : ''}
  ${s ? legalNotice(ctx, tenant, s) : ''}
  ${tenant.status === 'demo' ? html`<p class="adm-demo">${tr(l, 'Modo demonstração: os pagamentos são simulados e não são enviadas mensagens reais.', 'Demo mode: payments are simulated and no real messages are sent.')}</p>` : ''}
  ${opts.flash ? html`<p class="flash flash-${opts.flash.kind}" role="status">${opts.flash.text}</p>` : ''}
  ${opts.body}
</main>
<script src="/static/js/admin.js?v=${ASSET_VERSION}" defer></script>
${(opts.scripts ?? []).map((src) => html`<script src="${src}?v=${ASSET_VERSION}" defer></script>`)}
</body>
</html>`;
}

/** Flash messages travel in the redirect URL as a short code. */
const FLASH: Record<string, [string, string, 'ok' | 'error']> = {
  saved: ['Guardado.', 'Saved.', 'ok'],
  theme: ['Tema aplicado ao rascunho. Os seus textos, serviços e fotos ficaram como estavam.', 'Theme applied to the draft. Your texts, services and photos are as they were.', 'ok'],
  look: ['Guardado no rascunho.', 'Saved to the draft.', 'ok'],
  step_back: ['Alteração anulada.', 'Change undone.', 'ok'],
  ai_applied: ['Aplicado ao rascunho. Veja o resultado; «Anular» desfaz. Nada foi publicado.', 'Applied to the draft. Check the result; “Undo” takes it back. Nothing was published.', 'ok'],
  ai_gone: ['Esse resultado já não está disponível. Peça de novo.', 'That result is no longer available. Ask again.', 'error'],
  step_forward: ['Alteração refeita.', 'Change redone.', 'ok'],
  nothing: ['Não há mais nada para anular.', 'There is nothing more to undo.', 'error'],
  stale: ['O rascunho mudou entretanto (noutro separador ou aparelho). Nada foi alterado: veja o estado atual e tente de novo.', 'The draft changed in the meantime (another tab or device). Nothing was changed: check the current state and try again.', 'error'],
  push_on: ['Avisos ligados neste aparelho.', 'Alerts are on for this device.', 'ok'],
  push_off: ['Avisos desligados nesse aparelho.', 'Alerts are off for that device.', 'ok'],
  push_test: ['Aviso de teste enviado. Deve aparecer dentro de segundos.', 'Test alert sent. It should show within seconds.', 'ok'],
  push_test_failed: ['O aviso de teste não seguiu. Desligue e volte a ligar os avisos neste aparelho.', 'The test alert didn’t go out. Turn alerts off and on again on this device.', 'error'],
  feed_revoked: ['Link de calendário desligado.', 'Calendar link turned off.', 'ok'],
  feed_limit: ['Já tem 20 links de calendário. Desligue um antes de criar outro.', 'You already have 20 calendar links. Turn one off before making another.', 'error'],
  created: ['Marcação criada.', 'Booking created.', 'ok'],
  cancelled: ['Marcação cancelada.', 'Booking cancelled.', 'ok'],
  cancelled_refund: ['Marcação cancelada e pagamento devolvido.', 'Booking cancelled and payment refunded.', 'ok'],
  cancelled_refund_failed: ['Marcação cancelada, mas a devolução falhou. O motivo está em Pagamentos.', 'Booking cancelled, but the refund failed. The reason is under Payments.', 'error'],
  refunded: ['Devolvido. O cliente recebe o dinheiro em alguns dias úteis.', 'Refunded. The customer gets the money within a few working days.', 'ok'],
  refund_pending: ['Devolução pedida à Stripe. Fica concluída quando a Stripe a confirmar.', 'Refund sent to Stripe. It completes once Stripe confirms it.', 'ok'],
  refund_failed: ['A devolução falhou. O motivo está em Pagamentos.', 'The refund failed. The reason is under Payments.', 'error'],
  refund_bad_amount: ['Indique um valor até ao que falta devolver.', 'Enter an amount up to what is left to refund.', 'error'],
  booking_changed: ['A marcação mudou. Verifique os dados antes de tentar novamente.', 'This booking changed. Check its details before trying again.', 'error'],
  balance_changed: ['Pagamento não registado. Verifique o estado da marcação e o valor em falta.', 'Payment not recorded. Check the booking status and outstanding amount.', 'error'],
  updated: ['Marcação atualizada.', 'Booking updated.', 'ok'],
  paid: ['Pagamento registado.', 'Payment recorded.', 'ok'],
  deleted: ['Removido.', 'Removed.', 'ok'],
  uploaded: ['Fotos carregadas.', 'Photos uploaded.', 'ok'],
  welcome: ['O seu site está online. Veja abaixo os primeiros passos.', 'Your site is online. See the first steps below.', 'ok'],
  page_added: ['Página criada no rascunho. Adicione-lhe secções.', 'Page added to the draft. Now add sections to it.', 'ok'],
  section_added: ['Secção adicionada ao rascunho. Preencha o conteúdo e guarde.', 'Section added to the draft. Fill in the content and save.', 'ok'],
  undone: ['Desfeito: a secção voltou ao que era antes.', 'Undone: the section is back to how it was.', 'ok'],
  nothing_to_undo: ['Não há nada para desfazer nesta secção.', 'There’s nothing to undo for this section.', 'error'],
  password: ['Palavra-passe alterada.', 'Password changed.', 'ok'],
  anonymized: ['Dados do cliente apagados.', 'Customer data erased.', 'ok'],
  sent: ['O serviço de envio aceitou a mensagem.', 'The provider accepted the message.', 'ok'],
  message_failed: ['Não foi possível confirmar o envio. Verifique os contactos antes de tentar novamente.', 'Sending could not be confirmed. Check the contact details before retrying.', 'error'],
  message_skipped: ['Mensagem não enviada. Verifique se há um contacto com envio ativo.', 'Message not sent. Check that a delivery channel is available for this contact.', 'error'],
  draft: ['Guardado no rascunho. Pré-visualize e publique quando estiver pronto.', 'Saved to the draft. Preview it and publish when ready.', 'ok'],
  published: ['Publicado. O site já mostra as alterações.', 'Published. The site now shows your changes.', 'ok'],
  nodraft: ['Não há rascunho para publicar.', 'There is no draft to publish.', 'error'],
  discarded: ['Rascunho descartado.', 'Draft discarded.', 'ok'],
  restored: ['Versão reposta e publicada.', 'Version restored and published.', 'ok'],
  stripe_ready: ['Stripe ligada. Os clientes já podem pagar online.', 'Stripe connected. Customers can now pay online.', 'ok'],
  stripe_pending: ['A Stripe ainda precisa de alguns dados. Pode continuar o registo quando quiser.', 'Stripe still needs a few details. You can continue the sign-up any time.', 'error'],
  stripe_off: ['Os pagamentos online ainda não estão configurados nesta plataforma.', 'Online payments aren’t set up on this platform yet.', 'error'],
  stripe_error: ['Não foi possível falar com a Stripe. Tente de novo dentro de momentos.', 'Couldn’t reach Stripe. Try again in a moment.', 'error'],
};

/** The business type's word for a staff member ("Terapeuta", "Barbeiro"...). */
export function staffWord(ctx: Ctx): string {
  return tb(ctx.locale, ctx.tenant!.business_type, 'book.step_staff');
}

export function flashFrom(ctx: Ctx): AdminPageOpts['flash'] {
  const code = ctx.query.get('ok');
  const f = code ? FLASH[code] : undefined;
  return f ? { kind: f[2], text: tr(ctx.locale, f[0], f[1]) } : null;
}

export function fieldError(errors: Record<string, string>, field: string, l: Locale): SafeHtml | '' {
  const e = errors[field];
  if (!e) return '';
  const text = e === 'required' ? tr(l, 'Preencha este campo.', 'Fill in this field.') : tr(l, 'Verifique este valor.', 'Check this value.');
  return html`<span class="field-error" role="alert">${text}</span>`;
}

/**
 * Asks the owner to accept the current terms of service and/or data
 * processing agreement when the business accepted an older version (or none,
 * for businesses set up from client files). Demos never see it.
 */
function legalNotice(ctx: Ctx, tenant: NonNullable<Ctx['tenant']>, s: NonNullable<Ctx['session']>): SafeHtml | '' {
  if (tenant.status === 'demo') return '';
  const terms = needsAcceptance(tenant.terms_version, TERMS_VERSION);
  const dpa = needsAcceptance(tenant.dpa_version, DPA_VERSION);
  if (!terms && !dpa) return '';
  const l = ctx.locale;
  const base = platformBaseUrl();
  const text = terms && dpa && !tenant.terms_version && !tenant.dpa_version
    ? tr(l, 'Leia e aceite os termos de serviço e o acordo de tratamento dos dados dos seus clientes.', 'Review and accept the terms of service and the agreement on processing your customers’ data.')
    : terms && dpa
    ? tr(l, 'Há novas versões dos termos de serviço da plataforma e do acordo de tratamento dos dados dos seus clientes.', 'There are new versions of the platform’s terms of service and of the agreement on how we process your customers’ data.')
    : terms
      ? tr(l, 'Há uma nova versão dos termos de serviço da plataforma.', 'There is a new version of the platform’s terms of service.')
      : tr(l, 'Há uma nova versão do acordo de tratamento de dados dos seus clientes (cláusulas-tipo da Comissão Europeia).', 'There is a new version of the agreement on how we process your customers’ data (the European Commission’s standard clauses).');
  const button = terms && dpa ? tr(l, 'Aceito os termos e o acordo', 'I accept the terms and the agreement')
    : terms ? tr(l, 'Aceito os termos', 'I accept the terms') : tr(l, 'Aceito o acordo', 'I accept the agreement');
  return html`<div class="adm-demo adm-dpa" role="status">
    <p>${text}
      ${terms ? html`<a href="${base}/termos" target="_blank" rel="noopener">${tr(l, 'Ler os termos', 'Read the terms')}</a>` : ''}
      ${dpa ? html`<a href="${base}/dpa" target="_blank" rel="noopener">${tr(l, 'Ler o acordo', 'Read the agreement')}</a>` : ''}</p>
    ${s.role === 'owner' && !s.impersonatedBy
      ? html`<form method="post" action="/admin/legal">${csrfField(ctx)}
          ${terms ? html`<input type="hidden" name="terms" value="${TERMS_VERSION}">` : ''}
          ${dpa ? html`<input type="hidden" name="dpa" value="${DPA_VERSION}">` : ''}
          <button type="submit" class="btn">${button}</button></form>`
      : html`<p class="muted">${tr(l, 'Só o responsável pode aceitá-los.', 'Only the owner can accept them.')}</p>`}</div>`;
}

function advanceNotice(date:string,l:Locale) {
  const c = noticeCopy(date,l==='en');
  return html`<div class="adm-demo adm-dpa">
    <details><summary><strong>${c.subject}</strong></summary>
      <p>${c.summary}</p><p><a href="${c.current}">${tr(l,'Termos em vigor','Current terms')}</a>
      · <a href="${c.proposed}">${tr(l,'Ler a proposta','Read proposed terms')}</a></p>
      <p>${c.cancel} <a href="mailto:${c.contact}">${c.contact}</a>.</p>
    </details></div>`;
}
