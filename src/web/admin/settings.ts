// Studio settings: business type, booking rules, payments, alerts.
// Site texts and look are versioned and live in ./site.ts.
import { sql } from '../../db.ts';
import { config } from '../../config.ts';
import { html, type SafeHtml } from '../../lib/html.ts';
import { FieldErrors, email as emailField, int, oneOf, phone as phoneField, str, bool } from '../../lib/validate.ts';
import { HttpError, htmlReply, isSecureRequest, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import { BUSINESS_TYPES, invalidateTenantCache, type BusinessType } from '../../domain/tenants.ts';
import { createAccount, onboardingLink, requestMbWay, retrieveAccount, stripeConfigured } from '../../domain/payments/stripe.ts';
import { log } from '../../lib/log.ts';
import { adminPage, csrfField, fieldError, flashFrom, tr } from './layout.ts';

const SECTIONS = ['booking', 'payments', 'alerts'] as const;
type Section = (typeof SECTIONS)[number];

function sectionNav(ctx: Ctx, current: Section): SafeHtml {
  const l = ctx.locale;
  const names: Record<Section, [string, string]> = {
    booking: ['Negócio e marcações', 'Business and bookings'],
    payments: ['Pagamentos', 'Payments'], alerts: ['Avisos', 'Alerts'],
  };
  return html`<nav class="tabs" aria-label="${tr(l, 'Secções', 'Sections')}">${SECTIONS.map((s) => html`<a href="/admin/settings?s=${s}" ${s === current ? html`aria-current="page"` : ''}>${tr(l, names[s][0], names[s][1])}</a>`)}</nav>`;
}

const BUSINESS_NAMES: Record<BusinessType, [string, string]> = {
  massage: ['Massagem e bem-estar', 'Massage and wellness'], salon: ['Cabeleireiro', 'Hair salon'],
  barber: ['Barbearia', 'Barbershop'], nails: ['Unhas', 'Nail salon'], beauty: ['Estética', 'Beauty'],
};

export async function settingsPage(ctx: Ctx, errors: Record<string, string> = {}): Promise<Reply> {
  const t = ctx.tenant!;
  const l = ctx.locale;
  // Texts and look moved to the Website page; keep old links working.
  const asked = ctx.query.get('s');
  if (asked === 'studio' || asked === 'look') return redirect(`/admin/site?s=${asked === 'studio' ? 'texts' : 'look'}`);
  const section = (SECTIONS as readonly string[]).includes(asked ?? '') ? (asked as Section) : 'booking';
  let form: SafeHtml;

  if (section === 'booking') {
    form = html`
    <label>${tr(l, 'Tipo de negócio', 'Type of business')}<select name="business_type">${BUSINESS_TYPES.map((b) => html`<option value="${b}" ${t.business_type === b ? 'selected' : ''}>${tr(l, BUSINESS_NAMES[b][0], BUSINESS_NAMES[b][1])}</option>`)}</select>
      <small>${tr(l, 'Define as palavras usadas no site e na marcação (por exemplo “Terapeuta” ou “Barbeiro”).', 'Sets the words used on the site and in booking (for example “Therapist” or “Barber”).')}</small></label>
    <div class="row">
      <label>${tr(l, 'Intervalo entre horários (min)', 'Time between start options (min)')}<select name="slot_interval_min">${[10, 15, 20, 30, 60].map((n) => html`<option value="${n}" ${t.slot_interval_min === n ? 'selected' : ''}>${n}</option>`)}</select></label>
      <label>${tr(l, 'Antecedência mínima (horas)', 'Minimum notice (hours)')}<input type="number" name="min_lead_hours" min="0" max="72" value="${Math.round(t.min_lead_min / 60)}"></label>
      <label>${tr(l, 'Marcar até (dias)', 'Book up to (days ahead)')}<input type="number" name="max_advance_days" min="1" max="365" value="${t.max_advance_days}"></label>
      <label>${tr(l, 'Cancelamento grátis até (horas antes)', 'Free cancellation until (hours before)')}<input type="number" name="cancel_window_hours" min="0" max="168" value="${t.cancel_window_hours}"></label>
    </div>
    <label>${tr(l, 'Idioma principal do site', 'Main site language')}<select name="default_locale"><option value="pt" ${t.default_locale === 'pt' ? 'selected' : ''}>Português</option><option value="en" ${t.default_locale === 'en' ? 'selected' : ''}>English</option></select></label>`;
  } else if (section === 'payments') {
    form = html`
    <fieldset><legend>Stripe</legend>${stripePanel(ctx)}</fieldset>
    <label>${tr(l, 'Pagamento online', 'Online payment')}
      <select name="payment_mode">
        <option value="none" ${t.payment_mode === 'none' ? 'selected' : ''}>${tr(l, 'Não pedir pagamento online', 'Don’t ask for online payment')}</option>
        <option value="deposit" ${t.payment_mode === 'deposit' ? 'selected' : ''}>${tr(l, 'Pedir um sinal', 'Ask for a deposit')}</option>
        <option value="full" ${t.payment_mode === 'full' ? 'selected' : ''}>${tr(l, 'Pagamento total ao marcar', 'Full payment when booking')}</option>
      </select></label>
    <label>${tr(l, 'Sinal (%)', 'Deposit (%)')}<input type="number" name="deposit_percent" min="1" max="100" value="${t.deposit_percent}"></label>
    <label class="check"><input type="checkbox" name="pay_at_studio_allowed" ${t.pay_at_studio_allowed ? 'checked' : ''}> ${tr(l, 'Deixar os clientes escolher pagar no dia', 'Let customers choose to pay on the day')}</label>
    ${t.status === 'demo' || config.allowMockPayments ? html`<label>${tr(l, 'Fornecedor', 'Provider')}<select name="payment_provider">
        <option value="none" ${t.payment_provider === 'none' ? 'selected' : ''}>${tr(l, 'Nenhum', 'None')}</option>
        <option value="stripe" ${t.payment_provider === 'stripe' ? 'selected' : ''}>Stripe</option>
        <option value="mock" ${t.payment_provider === 'mock' ? 'selected' : ''}>${tr(l, 'Simulado (demonstração)', 'Simulated (demo)')}</option>
      </select></label>` : ''}`;
  } else {
    form = html`
    <p class="muted">${tr(l, 'Recebe um email a cada nova marcação e cancelamento.', 'Get an email for every new booking and cancellation.')}</p>
    <label>${tr(l, 'Email para avisos', 'Email for alerts')}<input type="email" name="notify_owner_email" value="${t.notify_owner_email ?? ''}">${fieldError(errors, 'notify_owner_email', l)}</label>
    <label>${tr(l, 'Telemóvel para avisos (opcional)', 'Mobile for alerts (optional)')}<input name="notify_owner_phone" value="${t.notify_owner_phone ?? ''}">${fieldError(errors, 'notify_owner_phone', l)}</label>`;
  }

  const body = html`<h1>${tr(l, 'Definições', 'Settings')}</h1>
  <nav class="settings-more" aria-label="${tr(l, 'Mais', 'More')}">
    <a href="/admin/partilhar">${tr(l, 'Partilhar o site', 'Share the site')}</a>
    <a href="/admin/telemovel">${tr(l, 'No telemóvel: avisos e calendário', 'On your phone: alerts and calendar')}</a>
    <a href="/admin/account">${tr(l, 'A sua conta', 'Your account')}</a>
    <a href="/admin/customers">${tr(l, 'Clientes', 'Customers')}</a>
    <a href="/" target="_blank" rel="noopener">${tr(l, 'Ver o site', 'View the site')}</a>
  </nav>
  ${sectionNav(ctx, section)}
  <form method="post" action="/admin/settings?s=${section}" class="form">${csrfField(ctx)}
    ${form}
    <button class="btn" type="submit">${tr(l, 'Guardar', 'Save')}</button>
  </form>
  ${section === 'booking' ? html`<p class="muted"><a href="/admin/site">${tr(l, 'Textos e aspeto do site', 'Website texts and look')}</a> · <a href="/admin/customers">${tr(l, 'Clientes e dados pessoais', 'Customers and personal data')}</a> · <a href="/admin/account">${tr(l, 'A sua conta', 'Your account')}</a></p>` : ''}`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Definições', 'Settings'), body, flash: flashFrom(ctx) }), Object.keys(errors).length ? 422 : 200);
}

export async function settingsSave(ctx: Ctx): Promise<Reply> {
  const t = ctx.tenant!;
  const section = ctx.query.get('s') as Section;
  if (!(SECTIONS as readonly string[]).includes(section)) throw new HttpError(400, 'Unknown section');
  const body = await readBody(ctx);
  const errs = new FieldErrors();

  if (section === 'booking') {
    const v = {
      business_type: oneOf(body, 'business_type', BUSINESS_TYPES, errs, t.business_type),
      slot_interval_min: int(body, 'slot_interval_min', errs, { min: 5, max: 120 }),
      min_lead_min: int(body, 'min_lead_hours', errs, { min: 0, max: 72 }) * 60,
      max_advance_days: int(body, 'max_advance_days', errs, { min: 1, max: 365 }),
      cancel_window_hours: int(body, 'cancel_window_hours', errs, { min: 0, max: 168 }),
      default_locale: oneOf(body, 'default_locale', ['pt', 'en'] as const, errs, 'pt'),
    };
    if (!errs.ok) return settingsPage(ctx, errs.errors);
    await sql`update tenants set ${sql(v)}, updated_at = now() where id = ${t.id}`;
  } else if (section === 'payments') {
    // The provider follows the Stripe connection; only demos can pick the simulated one.
    const canMock = t.status === 'demo' || config.allowMockPayments;
    const v = {
      payment_mode: oneOf(body, 'payment_mode', ['none', 'deposit', 'full'] as const, errs),
      deposit_percent: int(body, 'deposit_percent', errs, { min: 1, max: 100 }),
      pay_at_studio_allowed: bool(body, 'pay_at_studio_allowed'),
      payment_provider: canMock ? oneOf(body, 'payment_provider', ['none', 'stripe', 'mock'] as const, errs, t.payment_provider) : t.payment_provider,
    };
    if (!errs.ok) return settingsPage(ctx, errs.errors);
    await sql`update tenants set ${sql(v)}, updated_at = now() where id = ${t.id}`;
    await sql`insert into audit_log (tenant_id, user_id, action, details) values (${t.id}, ${ctx.session!.userId}, 'settings.payments', ${sql.json({ provider: v.payment_provider, mode: v.payment_mode })})`;
  } else {
    const ownerEmail = emailField(body, 'notify_owner_email', errs, false);
    const ownerPhone = str(body, 'notify_owner_phone', errs, { max: 30, required: false }) ? phoneField(body, 'notify_owner_phone', errs, false) : null;
    if (!errs.ok) return settingsPage(ctx, errs.errors);
    await sql`update tenants set notify_owner_email = ${ownerEmail}, notify_owner_phone = ${ownerPhone || null}, updated_at = now() where id = ${t.id}`;
  }
  invalidateTenantCache();
  return redirect(`/admin/settings?s=${section}&ok=saved`);
}

function stripePanel(ctx: Ctx): SafeHtml {
  const t = ctx.tenant!;
  const l = ctx.locale;
  if (!stripeConfigured()) return html`<p class="muted">${tr(l, 'Os pagamentos online ainda não estão configurados nesta plataforma.', 'Online payments aren’t set up on this platform yet.')}</p>`;
  const intro = html`<p class="muted">${tr(l, 'Os clientes pagam com MB WAY ou cartão numa página segura da Stripe. O dinheiro vai diretamente para a conta Stripe do negócio; a Stripe cobra as suas comissões ao negócio e nós não ficamos com nada.', 'Customers pay with MB WAY or card on a secure Stripe page. The money goes straight to the business’s own Stripe account; Stripe charges its fees to the business and we take nothing.')}</p>`;
  if (!t.stripe_account_id) {
    return html`${intro}<p><a class="btn" href="/admin/settings/stripe">${tr(l, 'Ligar conta Stripe', 'Connect a Stripe account')}</a></p>`;
  }
  if (!t.stripe_charges_enabled) {
    return html`${intro}<p>${tr(l, 'Registo na Stripe por terminar: os pagamentos online ficam desligados até a Stripe aprovar a conta.', 'Stripe sign-up not finished: online payments stay off until Stripe approves the account.')}</p>
      <p><a class="btn" href="/admin/settings/stripe">${tr(l, 'Continuar registo na Stripe', 'Continue the Stripe sign-up')}</a></p>`;
  }
  return html`${intro}<p>✓ ${tr(l, 'Conta Stripe ligada e ativa', 'Stripe account connected and active')} <small class="muted">(${t.stripe_account_id})</small></p>
    <p class="muted">${tr(l, 'Cartão, MB WAY, Apple Pay e Google Pay ficam ligados ao ligar a conta (o MB WAY pode demorar uns minutos a ser aprovado pela Stripe). Pode mudá-los no painel da Stripe, em Definições › Métodos de pagamento. Métodos que demoram dias a confirmar (Multibanco, débito direto, transferência) nunca são oferecidos: o horário não pode esperar tanto. Quando um cliente cancela dentro do prazo, o pagamento é devolvido automaticamente; outras devoluções fazem-se na página da marcação.', 'Card, MB WAY, Apple Pay and Google Pay are on once the account is connected (Stripe may take a few minutes to approve MB WAY). You can change them in the Stripe Dashboard under Settings › Payment methods. Methods that take days to confirm (Multibanco, direct debit, bank transfer) are never offered: the time can’t be held that long. When a customer cancels in time, the payment is refunded automatically; other refunds are made on the booking’s page.')}
      <a href="https://dashboard.stripe.com/" rel="noopener" target="_blank">${tr(l, 'Abrir painel da Stripe', 'Open the Stripe Dashboard')}</a></p>`;
}

/** redirect() only allows relative paths; this one only allows Stripe's own https pages. */
function toStripe(url: string): Reply {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !/(^|\.)stripe\.com$/.test(u.hostname)) throw new HttpError(502, 'Unexpected Stripe link');
  return { status: 303, headers: { location: u.href, 'cache-control': 'no-store' } };
}

/** Where Stripe sends the owner back: the host they are signed in on (session cookies are per host). */
function adminOrigin(ctx: Ctx): string {
  return `${isSecureRequest(ctx.req) ? 'https' : 'http'}://${String(ctx.req.headers.host ?? ctx.host)}`;
}

/**
 * Starts or continues Stripe's hosted sign-up. A GET (it is also Stripe's
 * refresh_url, which must make a fresh link): the worst a forged visit can do
 * is send the owner to their own sign-up page.
 */
export async function stripeOnboard(ctx: Ctx): Promise<Reply> {
  const t = ctx.tenant!;
  if (!stripeConfigured()) return redirect('/admin/settings?s=payments&ok=stripe_off');
  try {
    let account = t.stripe_account_id;
    if (!account) {
      const created = await createAccount({ email: ctx.session!.email || t.notify_owner_email, name: t.name, tenantId: t.id });
      await sql`update tenants set stripe_account_id = ${created.id}, updated_at = now() where id = ${t.id} and stripe_account_id is null`;
      await sql`insert into audit_log (tenant_id, user_id, action, details) values (${t.id}, ${ctx.session!.userId}, 'stripe.account_created', ${sql.json({ account: created.id })})`;
      invalidateTenantCache();
      account = created.id;
      await askForMbWay(t.slug, account);
    }
    const origin = adminOrigin(ctx);
    return toStripe(await onboardingLink(account, `${origin}/admin/settings/stripe`, `${origin}/admin/settings/stripe/return`));
  } catch (err) {
    log.warn('stripe onboarding failed', { tenant: t.slug, err });
    return redirect('/admin/settings?s=payments&ok=stripe_error');
  }
}

/** MB WAY on the business's account (see requestMbWay). A failure only logs: cards still work, and the owner can turn MB WAY on in Stripe. */
async function askForMbWay(slug: string, account: string): Promise<void> {
  try {
    await requestMbWay(account);
  } catch (err) {
    log.warn('stripe mb way request failed', { tenant: slug, account, err });
  }
}

/** Back from Stripe's sign-up: read the account's state (webhooks keep it current afterwards). */
export async function stripeReturn(ctx: Ctx): Promise<Reply> {
  const t = ctx.tenant!;
  if (!t.stripe_account_id) return redirect('/admin/settings?s=payments');
  try {
    // Also covers businesses connected before MB WAY was requested automatically.
    const [a] = await Promise.all([retrieveAccount(t.stripe_account_id), askForMbWay(t.slug, t.stripe_account_id)]);
    await sql`
      update tenants set stripe_charges_enabled = ${a.charges_enabled}, stripe_details_submitted = ${a.details_submitted},
        payment_provider = case when ${a.charges_enabled} and payment_provider = 'none' then 'stripe' else payment_provider end,
        updated_at = now()
      where id = ${t.id}`;
    invalidateTenantCache();
    return redirect(`/admin/settings?s=payments&ok=${a.charges_enabled ? 'stripe_ready' : 'stripe_pending'}`);
  } catch (err) {
    log.warn('stripe account check failed', { tenant: t.slug, err });
    return redirect('/admin/settings?s=payments&ok=stripe_error');
  }
}
