// The first-steps checklist a newly signed-up owner sees on the agenda, until
// they hide it: confirm the email, choose a password, review the starter
// texts, add photos, switch on online payments, share the link.
import { sql } from '../../db.ts';
import { html, type SafeHtml } from '../../lib/html.ts';
import { redirect, type Ctx, type Reply } from '../../http/core.ts';
import { invalidateTenantCache, tenantBaseUrl } from '../../domain/tenants.ts';
import { csrfField, tr } from './layout.ts';

export async function onboardingChecklist(ctx: Ctx): Promise<SafeHtml | ''> {
  const t = ctx.tenant!;
  if (ctx.session?.role !== 'owner' || t.created_via === 'file' || t.onboarding_hidden_at) return '';
  const l = ctx.locale;
  const [state] = await sql<{ photos: number; edited: boolean; password_set: boolean; alerts: boolean }[]>`
    select (select count(*)::int from media where tenant_id = ${t.id}) as photos,
      exists (select 1 from push_subscriptions where tenant_id = ${t.id}) or exists (select 1 from calendar_feeds where tenant_id = ${t.id} and revoked_at is null) as alerts,
      exists (select 1 from site_versions where tenant_id = ${t.id} and status in ('published', 'archived') and created_by <> 'tenant:apply') as edited,
      (select password_set from users where id = ${ctx.session.userId}) as password_set`;
  const url = tenantBaseUrl(t);
  const items: { done: boolean; title: string; action: SafeHtml }[] = [
    { done: !!t.email_verified_at, title: tr(l, 'Confirmar o seu email (o site só aparece no Google depois)', 'Confirm your email (the site only appears on Google after that)'),
      action: html`<form method="post" action="/admin/onboarding/verify" class="inline">${csrfField(ctx)}<button class="linklike" type="submit">${tr(l, 'Reenviar o email', 'Send the email again')}</button></form>` },
    { done: state.password_set, title: tr(l, 'Escolher uma palavra-passe (opcional)', 'Choose a password (optional)'), action: html`<a href="/admin/account">${tr(l, 'Escolher', 'Choose')}</a>` },
    { done: state.edited, title: tr(l, 'Rever os textos iniciais do site', 'Review the site’s starter texts'), action: html`<a href="/admin/site/editor">${tr(l, 'Abrir o editor', 'Open the editor')}</a>` },
    { done: state.alerts, title: tr(l, 'Receber as marcações no telemóvel (avisos ou calendário)', 'Get bookings on your phone (alerts or calendar)'), action: html`<a href="/admin/telemovel">${tr(l, 'Ligar', 'Turn on')}</a>` },
    { done: state.photos >= 4, title: tr(l, 'Juntar fotos do espaço e do trabalho', 'Add photos of the space and your work'), action: html`<a href="/admin/media">${tr(l, 'Carregar fotos', 'Upload photos')}</a>` },
    { done: t.stripe_charges_enabled, title: tr(l, 'Ligar os pagamentos online (opcional)', 'Switch on online payments (optional)'), action: html`<a href="/admin/settings?s=payments">${tr(l, 'Ver como', 'See how')}</a>` },
  ];
  const left = items.filter((i) => !i.done).length;
  return html`<section class="panel onboarding" aria-labelledby="onboarding-title">
    <h2 id="onboarding-title">${tr(l, 'Primeiros passos', 'First steps')} <small class="muted">${tr(l, `faltam ${left}`, `${left} to go`)}</small></h2>
    <ol class="checklist">${items.map((i) => html`<li class="${i.done ? 'done' : ''}"><span>${i.title}</span>${i.done ? html`<span class="badge">${tr(l, 'feito', 'done')}</span>` : i.action}</li>`)}
      <li><span>${tr(l, 'Partilhar o link no Instagram e no WhatsApp, e pôr o cartaz com o código QR no espaço', 'Share the link on Instagram and WhatsApp, and put the QR poster up at your place')}: <code class="copy">${url}</code></span><a href="/admin/partilhar">${tr(l, 'Partilhar', 'Share')}</a></li>
    </ol>
    <form method="post" action="/admin/onboarding/hide" class="inline">${csrfField(ctx)}<button class="linklike" type="submit">${tr(l, 'Esconder esta lista', 'Hide this list')}</button></form>
  </section>`;
}

export async function hideOnboarding(ctx: Ctx): Promise<Reply> {
  await sql`update tenants set onboarding_hidden_at = now() where id = ${ctx.tenant!.id}`;
  invalidateTenantCache();
  return redirect('/admin');
}
