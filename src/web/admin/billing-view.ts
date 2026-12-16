// The owner's subscription screen: body only. It states what we know and never
// more: Stripe's hosted page is where a subscription is finally accepted.
import { html, type SafeHtml } from '../../lib/html.ts';
import type { Locale } from '../../lib/i18n.ts';
import { formatMoney } from '../../lib/time.ts';
import { platformBaseUrl } from '../../domain/legal.ts';
import { firstChargeAt } from '../../domain/billing.ts';
import { config } from '../../config.ts';
import type { Ctx } from '../../http/core.ts';
import { EXEMPT_NOTICE, PLANS, type Plan } from '../../domain/plans.ts';
import { csrfField, tr } from './layout.ts';

export interface BillingView {
  vatMode: string;
  plan: Plan;
  staff: number;
  trialEnd: Date | null;
  enabled: boolean;
  state: 'trial' | 'expired' | 'pending' | 'trialing' | 'processing' | 'active' | 'past_due' | 'canceled' | 'unmanaged' | 'demo';
  cancelAt: Date | null;
  error: boolean;
  synced: boolean;
}

type State = BillingView['state'];

const TONE: Record<State, 'ok' | 'wait' | 'bad' | 'plain'> = {
  trial: 'plain', expired: 'wait', pending: 'wait', trialing: 'ok', processing: 'wait', active: 'ok', past_due: 'bad', canceled: 'plain', unmanaged: 'plain', demo: 'plain',
};

const fullDate = (d: Date, l: Locale, tz: string): string =>
  new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : 'pt-PT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz }).format(d);

function statusText(l: Locale, state: State): { label: string; text: string } {
  switch (state) {
    case 'trial': return {
      label: tr(l, 'Período experimental', 'Free trial'),
      text: tr(l, 'Ainda não tem uma subscrição. Nada é cobrado sem a sua confirmação.', 'You don’t have a subscription yet. Nothing is charged without your confirmation.'),
    };
    case 'expired': return {
      label: tr(l, 'Período experimental terminado', 'Trial ended'),
      text: tr(l, 'Não tem uma subscrição e nada foi cobrado. Para continuar, subscreva o plano abaixo.', 'You don’t have a subscription and nothing was charged. To continue, subscribe to the plan below.'),
    };
    case 'pending': return {
      label: tr(l, 'Por concluir', 'Not finished'),
      text: tr(l, 'Começou a subscrever, mas ainda não temos a confirmação da Stripe. Se não terminou, pode retomar abaixo.', 'You started subscribing, but we don’t have Stripe’s confirmation yet. If you didn’t finish, you can resume below.'),
    };
    case 'trialing': return {
      label: tr(l, 'Subscrição confirmada', 'Subscription confirmed'),
      text: tr(l, 'Continua no período experimental, sem cobranças até este terminar.', 'You’re still in your free trial, with no charges until it ends.'),
    };
    case 'processing': return {
      label: tr(l, 'Pagamento em processamento', 'Payment processing'),
      text: tr(l, 'Aguardamos a confirmação do pagamento pela Stripe. Não precisa de voltar a subscrever.', 'We’re waiting for Stripe to confirm payment. You don’t need to subscribe again.'),
    };
    case 'active': return {
      label: tr(l, 'Ativa', 'Active'),
      text: tr(l, 'A sua subscrição está ativa e renova-se todos os meses.', 'Your subscription is active and renews every month.'),
    };
    case 'past_due': return {
      label: tr(l, 'Pagamento em atraso', 'Payment overdue'),
      text: tr(l, 'A última cobrança não foi concluída. Verifique o método de pagamento na Stripe.', 'The last charge didn’t go through. Check your payment method on Stripe.'),
    };
    case 'canceled': return {
      label: tr(l, 'Terminada', 'Ended'),
      text: tr(l, 'A subscrição terminou e não se renova. Pode subscrever de novo quando quiser.', 'The subscription has ended and won’t renew. You can subscribe again whenever you like.'),
    };
    case 'unmanaged': return {
      label: tr(l, 'Gerida connosco', 'Managed with us'),
      text: tr(l, 'As condições da sua conta foram combinadas diretamente connosco e não são geridas nesta página.', 'Your account’s terms were agreed directly with us and aren’t managed on this page.'),
    };
    case 'demo': return {
      label: tr(l, 'Demonstração', 'Demo'),
      text: tr(l, 'Esta é uma conta de demonstração: não tem subscrição nem cobranças.', 'This is a demo account: it has no subscription and no charges.'),
    };
  }
}

function contact(l: Locale): SafeHtml {
  return config.contactEmail
    ? html`<a href="mailto:${config.contactEmail}">${config.contactEmail}</a>`
    : html`<a href="${platformBaseUrl()}/?lang=${l}#contacto">${tr(l, 'a nossa equipa', 'our team')}</a>`;
}

function checkoutForm(ctx: Ctx, data: BillingView, trialDate: string | null): SafeHtml {
  const l = ctx.locale;
  const { plan, state } = data;
  const exempt = data.vatMode === 'pt_article_53';
  const price = formatMoney(plan.price_cents, l);
  const title = state === 'pending' ? tr(l, 'Retomar a subscrição', 'Resume your subscription') : tr(l, `Subscrever o plano ${plan.name}`, `Subscribe to the ${plan.name} plan`);
  return html`<section class="panel bill-action" aria-labelledby="bill-action-title">
    <h2 id="bill-action-title">${title}</h2>
    <p class="muted">${trialDate
      ? tr(l, `Primeira cobrança prevista para ${trialDate}. Confirme a data exata na Stripe.`, `First payment expected on ${trialDate}. Check the exact date on Stripe.`)
      : tr(l, 'O primeiro mês é cobrado quando confirmar na Stripe.', 'The first month is charged when you confirm on Stripe.')}</p>
    <form method="post" action="/admin/billing/checkout">${csrfField(ctx)}
      <input type="hidden" name="vatMode" value="${data.vatMode}">
      ${exempt ? html`<div class="form bill-identity">
        <label>${tr(l,'Nome ou denominação fiscal','Legal name')}<input name="fiscalName" required maxlength="150" autocomplete="organization"></label>
        <label>NIF<input name="nif" type="text" inputmode="numeric" pattern="[0-9]{9}" maxlength="9" required aria-describedby="bill-nif"></label>
        <small id="bill-nif" class="muted">${tr(l,'Use os 9 dígitos do NIF para a fatura.','Enter the 9-digit Portuguese tax number for your invoice.')}</small>
      </div>
      <label class="bill-accept"><input type="checkbox" name="domestic" value="yes" required>
        <span>${tr(l, 'Confirmo que o meu negócio está estabelecido em Portugal.', 'I confirm my business is established in Portugal.')}</span></label>` : ''}
      <input type="hidden" name="offer" value="${state}">
      <input type="hidden" name="plan" value="${plan.id}">
      <input type="hidden" name="price" value="${plan.price_cents}">
      <input type="hidden" name="trialEnd" value="${data.trialEnd?.toISOString() ?? ''}">
      <label class="bill-accept"><input type="checkbox" name="accept" value="yes" required>
        <span>${tr(l, `Quero subscrever o plano ${plan.name} por ${price} por mês${exempt ? '' : ', mais IVA quando devido'}, com renovação mensal até eu cancelar.`, `I want to subscribe to the ${plan.name} plan for ${price} a month${exempt ? '' : ', plus VAT where due'}, renewing monthly until I cancel.`)}</span></label>
      <button type="submit" class="btn">${tr(l, 'Continuar para a Stripe', 'Continue to Stripe')}</button>
    </form>
    <p class="bill-note">${tr(l, 'Na página segura da Stripe revê tudo e dá a confirmação final. Até lá, nada fica subscrito.', 'You review everything and give final confirmation on Stripe’s secure page. Until then, you’re not subscribed.')}</p>
  </section>`;
}

function portalForm(ctx: Ctx, state: State): SafeHtml {
  const l = ctx.locale;
  return html`<section class="panel bill-action" aria-labelledby="bill-action-title">
    <h2 id="bill-action-title">${tr(l, 'Gerir a subscrição', 'Manage your subscription')}</h2>
    <p class="muted">${tr(l, 'O método de pagamento, as faturas e o cancelamento são tratados na página segura da Stripe.', 'Your payment method, invoices and cancellation are handled on Stripe’s secure page.')}</p>
    <form method="post" action="/admin/billing/portal">${csrfField(ctx)}
      <button type="submit" class="btn">${state === 'past_due' ? tr(l, 'Resolver o pagamento na Stripe', 'Fix the payment on Stripe') : tr(l, 'Abrir a Stripe', 'Open Stripe')}</button>
    </form>
  </section>`;
}

function action(ctx: Ctx, data: BillingView, trialDate: string | null): SafeHtml | '' {
  const l = ctx.locale;
  if (data.state === 'demo') return '';
  if (data.enabled && config.checkoutPaused && ['trial','expired','pending','canceled'].includes(data.state)) {
    return html`<p class="bill-notice" role="status">${tr(l,'Novas subscrições em pausa. Para ajuda, contacte','New subscriptions are paused. For help, contact')} ${contact(l)}.</p>`;
  }
  if (!data.enabled || data.state === 'unmanaged') {
    return html`<section class="panel bill-action" aria-labelledby="bill-action-title">
      <h2 id="bill-action-title">${tr(l, 'Fale connosco', 'Talk to us')}</h2>
      <p class="muted">${data.state === 'unmanaged'
        ? tr(l, 'Para dúvidas ou alterações à sua conta, contacte', 'For questions or changes to your account, contact')
        : tr(l, 'A gestão da subscrição ainda não está disponível nesta página. Para qualquer questão, contacte', 'Managing your subscription isn’t available on this page yet. For any question, contact')} ${contact(l)}.</p>
    </section>`;
  }
  // Only the owner commits the business to a payment, never our team on their behalf.
  if (ctx.session?.role !== 'owner' || ctx.session.impersonatedBy) {
    return html`<p class="bill-notice">${tr(l, 'Só o responsável pelo negócio pode subscrever ou gerir a subscrição.', 'Only the business owner can subscribe or manage the subscription.')}</p>`;
  }
  return data.state === 'processing' || data.state === 'trialing' || data.state === 'active' || data.state === 'past_due'
    ? portalForm(ctx, data.state)
    : checkoutForm(ctx, data, trialDate);
}

export function billingView(ctx: Ctx, data: BillingView): SafeHtml {
  const l = ctx.locale;
  const tz = ctx.tenant!.timezone;
  const { plan, state, staff, trialEnd, cancelAt } = data;
  const managed = state === 'processing' || state === 'trialing' || state === 'active' || state === 'past_due';
  const priced = state !== 'unmanaged' && state !== 'demo';
  const status = statusText(l, state);
  const ending = managed && cancelAt !== null;
  const text = !ending ? status.text
    : state === 'past_due' ? `${status.text} ${tr(l, 'O cancelamento já está marcado.', 'Cancellation is already scheduled.')}`
      : tr(l, 'O cancelamento está marcado: a subscrição não se renova depois da data indicada.', 'Cancellation is scheduled: the subscription won’t renew after the date shown.');
  const trialAhead = trialEnd !== null && trialEnd.getTime() > Date.now();
  const trialDate = trialAhead ? fullDate(trialEnd, l, tz) : null;
  const showTrial = trialEnd !== null && (state === 'trial' || state === 'expired' || state === 'pending' || state === 'trialing');
  const people = staff === 1 ? tr(l, '1 profissional ativo', '1 active professional') : tr(l, `${staff} profissionais ativos`, `${staff} active professionals`);

  return html`<div class="bill">
  <header class="adm-head"><h1>${tr(l, 'Subscrição', 'Subscription')}</h1></header>
  ${ctx.query.get('error') === 'nif' ? html`<p class="flash flash-error" role="alert">${tr(l,'O NIF não é válido. Verifique os nove dígitos.','Invalid Portuguese tax number. Check all nine digits.')}</p>` : data.error ? html`<p class="flash flash-error" role="alert">${tr(l, 'Não foi possível concluir o pedido. Verifique o estado abaixo antes de tentar de novo.', 'We couldn’t complete the request. Check the status below before trying again.')}</p>` : ''}
  ${!data.synced && (managed || state === 'pending') ? html`<p class="bill-notice" role="status">${tr(l, 'Não conseguimos confirmar o estado com a Stripe neste momento. O que vê pode estar desatualizado.', 'We couldn’t confirm the status with Stripe just now. What you see may be out of date.')}</p>` : ''}

  <section class="panel bill-now" aria-labelledby="bill-now-title">
    <p class="bill-status bill-${TONE[state]}">${status.label}</p>
    <div class="bill-top">
      <h2 id="bill-now-title">${priced ? tr(l, `Plano ${plan.name}`, `${plan.name} plan`) : tr(l, 'A sua conta', 'Your account')}</h2>
      ${priced ? html`<p class="bill-price"><strong>${formatMoney(plan.price_cents, l)}</strong> <span>${data.vatMode === 'pt_article_53' ? tr(l, 'por mês · IVA isento', 'a month · VAT exempt') : tr(l, 'por mês, mais IVA quando devido', 'a month, plus VAT where due')}</span></p>` : ''}
    </div>
    <p class="muted">${text}</p>
    <dl class="bill-facts">
      <div><dt>${tr(l, 'Equipa', 'Team')}</dt><dd>${people}</dd></div>
      ${showTrial ? html`<div><dt>${trialAhead ? tr(l, 'Período experimental até', 'Trial ends') : tr(l, 'Período experimental terminou a', 'Trial ended')}</dt><dd>${fullDate(trialEnd, l, tz)}</dd></div>` : ''}
      ${ending ? html`<div><dt>${tr(l, 'Subscrição termina a', 'Subscription ends')}</dt><dd>${fullDate(cancelAt, l, tz)}</dd></div>` : ''}
    </dl>
  </section>

  ${action(ctx, data, trialAhead && state !== 'pending' ? fullDate(firstChargeAt(trialEnd, new Date()), l, tz) : trialDate)}

  <section class="bill-compare" aria-labelledby="bill-plans-title">
    <h2 id="bill-plans-title">${tr(l, 'Comparar planos', 'Compare plans')}</h2>
    <ul class="bill-plans">${PLANS.map((p) => {
      const current = priced && p.id === plan.id;
      return html`<li class="${current ? 'is-current' : ''}">
        <div><strong>${p.name}</strong>${current ? html` <span class="bill-tag">${managed ? tr(l, 'O seu plano', 'Your plan') : tr(l, 'Para a sua equipa', 'For your team')}</span>` : ''}
          <p>${tr(l, p.who_pt, p.who_en)}</p></div>
        <p class="bill-plan-price"><strong>${formatMoney(p.price_cents, l)}</strong> <span>${tr(l, '/mês', '/month')}</span></p>
      </li>`;
    })}</ul>
    <p class="bill-note">${data.vatMode === 'pt_article_53' ? tr(l, EXEMPT_NOTICE + ' (art.º 53.º do CIVA).', 'VAT exempt under Article 53 of the Portuguese VAT Code.') : tr(l, 'Aos preços acresce IVA, quando devido.', 'VAT is added where due.')}${priced ? ` ${tr(l, 'Uma subscrição não muda de plano automaticamente se a equipa crescer.', 'A subscription doesn’t change plan automatically if your team grows.')}` : ''}</p>
  </section>
</div>`;
}
