// Platform subscriptions never use a salon's Connect account. Only a fresh
// Stripe read can activate a plan. The browser return URL carries no authority.
import { sql, type Tx } from '../db.ts';
import { config } from '../config.ts';
import { acceptedPlan, EXEMPT_NOTICE, PLAN, type Plan } from './plans.ts';
import { stripeApi, stripeConfigured } from './payments/stripe.ts';
import { invalidateTenantCache, tenantBaseUrl, tenantById, type Tenant } from './tenants.ts';
import { emailAccount } from './notify.ts';
import { fiscalReady, queueReceipt, validNif } from './fiscal.ts';
import { formatMoney } from '../lib/time.ts';
import { log } from '../lib/log.ts';

export const billingEnabled = () => config.billingEnabled && (!config.isProd || fiscalReady()) && ['automatic', 'pt_article_53'].includes(config.billingVatMode) && stripeConfigured() && /^bpc_[a-zA-Z0-9]+$/.test(config.billingPortalConfig);
const hour = 3600_000;
// Allow headroom above Stripe's minimum when the trial is nearly over.
export function firstChargeAt(end: Date, accepted: Date) {
  return new Date(Math.ceil(Math.max(+end, +accepted + 72 * hour) / 1000) * 1000);
}

interface Row {
  vat_mode: string;
  tenant_id: string; plan_id: Plan['id']; price_cents: number; attempt: string;
  state: 'pending' | 'trialing' | 'processing' | 'active' | 'past_due' | 'canceled';
  checkout_id: string | null; subscription_id: string | null; customer_id: string | null;
  accepted_at: Date; trial_end: Date | null; cancel_at: Date | null;
}
interface Session {
  id: string; status: 'open' | 'complete' | 'expired'; url: string;
  customer: string; subscription: string; client_reference_id: string;
  metadata: { attempt: string };
}
interface Subscription {
  id: string; customer: string; status: string; metadata: { tenant_id: string; attempt: string };
  cancellation_details?: { reason?: string | null } | null;
  cancel_at: number | null; cancel_at_period_end: boolean; current_period_end?: number;
  trial_end: number | null;
  latest_invoice: { id: string; amount_paid: number; status: string; customer: string; currency: string } | null;
  items: { data: { quantity: number; current_period_end?: number; price: {
    currency: string; unit_amount: number; recurring: { interval: string; interval_count: number };
  } }[] };
}

export async function planDetails(t: Tenant, tx: Tx = sql) {
  const [row] = await tx<Row[]>`select * from platform_subscriptions where tenant_id=${t.id}`;
  // Accepted terms never change, even before checkout is finished.
  const fixed = row && row.state !== 'canceled';
  const plan = fixed ? acceptedPlan(row.plan_id, row.price_cents) : PLAN;
  const state = t.status === 'demo' ? 'demo' : row?.state ?? (t.status !== 'trial' || !t.trial_ends_at ? 'unmanaged'
    : t.trial_ends_at.getTime() <= Date.now() ? 'expired' : 'trial');
  return { vatMode: fixed ? row.vat_mode : config.billingVatMode, state, plan, trialEnd: fixed ? row.trial_end : t.trial_ends_at, cancelAt: row?.cancel_at ?? null } as const;
}

// Persist acceptance before network I/O. A timeout uses the same Stripe key
// and absolute expiry on retry, even if another replica handles the request.
export async function startCheckout(id: string, user: string, email: string, form: Record<string, unknown>) {
  if (config.checkoutPaused || !billingEnabled() || form.accept !== 'yes') throw Error('Consent required');
  const { row, t, plan } = await sql.begin(async tx => {
    await tx`select id from tenants where id=${id} for update`;
    const t = await tenantById(id, tx);
    if (!t?.email_verified_at || !['active','trial'].includes(t.status)) throw Error('Unavailable');
    const { state, plan, trialEnd, vatMode } = await planDetails(t, tx);
    if (vatMode !== config.billingVatMode || form.vatMode !== vatMode ||
        (vatMode === 'pt_article_53' && form.domestic !== 'yes')) throw Error('Refresh VAT terms');
    if (!['trial','expired','pending','canceled'].includes(state) || form.plan !== plan.id ||
        form.price !== String(plan.price_cents) || form.trialEnd !== (trialEnd?.toISOString() ?? '') ||
        (state !== 'pending' && form.offer !== state)) throw Error('Refresh offer');
    const nif = String(form.nif ?? '').trim();
    const name = String(form.fiscalName ?? '').trim();
    if (vatMode === 'pt_article_53' && (!validNif(nif) || !name || name.length > 150)) throw Error('Invalid fiscal identity');
    if (state !== 'pending') {
      const [prior] = await tx`delete from platform_subscriptions where tenant_id=${id} and state='canceled' returning overdue_since`;
      await tx`insert into platform_subscriptions (tenant_id,accepted_by,plan_id,price_cents,trial_end,state,vat_mode,overdue_since)
        values (${id},${user},${plan.id},${plan.price_cents},${trialEnd},'pending',${vatMode},${prior?.overdue_since ?? null})`;
      await tx`insert into audit_log (tenant_id,user_id,action,details)
        values (${id},${user},'billing.accept',${tx.json({vatMode,plan:plan.id, cents:plan.price_cents, trialEnd:trialEnd?.toISOString() ?? null})})`;
    }
    const [row] = await tx<Row[]>`select * from platform_subscriptions where tenant_id=${id} and state='pending'`;
    if (vatMode === 'pt_article_53') {
      if (state !== 'pending') {
        await tx`insert into billing_profiles (attempt,tenant_id,fiscal_name,nif,price_cents)
          values (${row.attempt},${id},${name},${nif},${plan.price_cents})`;
      } else {
        const [profile] = await tx`select 1 from billing_profiles where attempt=${row.attempt} and nif=${nif} and fiscal_name=${name}`;
        if (!profile) throw Error('Different billing identity');
      }
    }
    return { row, t, plan };
  });
  if (row.checkout_id) return refreshBilling(id);
  const url = tenantBaseUrl(t) + '/admin/billing';
  const exempt = row.vat_mode === 'pt_article_53';
  const metadata = { tenant_id: id, attempt: row.attempt, vat_mode: row.vat_mode };
  const trial = row.trial_end && row.trial_end > row.accepted_at
    ? firstChargeAt(row.trial_end, row.accepted_at).getTime() / 1000 : undefined;
  // Keep the legacy names exact: a retry must repeat the request Stripe saw.
  const product = plan.id === PLAN.id ? plan.name : 'Marca-me · ' + plan.name;
  const session = await stripeApi<Session>('POST', '/v1/checkout/sessions', {
    mode: 'subscription', customer_email: email, client_reference_id: id, metadata,
    expires_at: Math.floor((+row.accepted_at + hour) / 1000),
    subscription_data: { metadata, trial_end: trial },
    automatic_tax: { enabled: !exempt }, billing_address_collection: 'required', tax_id_collection: { enabled: !exempt },
    line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: plan.price_cents,
      tax_behavior: 'exclusive', recurring: { interval: 'month' }, product_data: { name: product + (exempt ? ' · ' + EXEMPT_NOTICE : '') } } }],
    success_url: url, cancel_url: url,
  }, { idempotencyKey: 'platform-' + row.attempt });
  const result = await sql`update platform_subscriptions set checkout_id=${session.id},
    trial_end=${trial ? new Date(trial * 1000) : row.trial_end}
    where tenant_id=${id} and attempt=${row.attempt} and state='pending'`;
  return result.count && session.status === 'open' ? session.url : null;
}

// A paid business remains an active tenant after its subscription ends so
// the owner can recover. Never turn it into an unmanaged site on abandonment.
async function expireCheckout(id: string, attempt: string, checkout: string | null) {
  await sql.begin(async tx => {
    const [tenant] = await tx`select status,suspended_from from tenants where id=${id} for update`;
    if (!tenant) return;
    const pending = tx`tenant_id=${id} and attempt=${attempt} and state='pending'
      and checkout_id is not distinct from ${checkout}::text`;
    const [row] = await tx`select overdue_since from platform_subscriptions where ${pending}`;
    if (!row) return;
    await tx`delete from billing_profiles where attempt=${attempt} and subscription_id is null
      and not exists (select 1 from fiscal_documents where attempt=${attempt})`;
    const trial = tenant.status==='trial' || (tenant.status==='suspended' && tenant.suspended_from==='trial');
    if (trial && !row.overdue_since) {
      await tx`delete from platform_subscriptions where ${pending}`;
    } else {
      await tx`update platform_subscriptions set state='canceled',checkout_id=null where ${pending}`;
    }
  });
}

export async function refreshBilling(id: string): Promise<string | null> {
  if (!billingEnabled()) return null;
  const [r] = await sql<Row[]>`select * from platform_subscriptions where tenant_id=${id} and state <> 'canceled'`;
  if (!r?.checkout_id) return null;
  let sub = r.subscription_id, customer = r.customer_id;
  if (!sub) {
    const s = await stripeApi<Session>('GET', '/v1/checkout/sessions/' + encodeURIComponent(r.checkout_id));
    if (s.id !== r.checkout_id || s.client_reference_id !== id || s.metadata.attempt !== r.attempt) throw Error('Wrong session');
    if (s.status === 'expired') {
      await expireCheckout(id,r.attempt,r.checkout_id);
      return null;
    }
    if (s.status === 'open') return s.url;
    if (s.status !== 'complete' || !s.subscription || !s.customer) throw Error('Incomplete session');
    sub = s.subscription;
    customer = s.customer;
  }
  const s = await stripeApi<Subscription>('GET', '/v1/subscriptions/' + encodeURIComponent(sub), { expand: ['latest_invoice'] });
  const [item] = s.items.data;
  if (s.id !== sub || s.customer !== customer || s.metadata.tenant_id !== id || s.metadata.attempt !== r.attempt ||
      s.items.data.length !== 1 || item.quantity !== 1 || item.price.currency !== 'eur' ||
      item.price.unit_amount !== r.price_cents || item.price.recurring.interval !== 'month' ||
      item.price.recurring.interval_count !== 1) throw Error('Subscription mismatch');
  const invoice = s.latest_invoice;
  if (invoice && (invoice.customer !== customer || invoice.currency !== 'eur')) throw Error('Invoice mismatch');
  // During a test-clock rollover Stripe is already active before it attempts
  // payment. Never grant paid status or send a failure notice on a draft.
  let state: Row['state'];
  switch (s.status) {
    case 'canceled': case 'incomplete_expired': state = 'canceled'; break;
    case 'trialing': state = 'trialing'; break;
    case 'active': state = invoice?.status === 'paid' ? 'active' : 'processing'; break;
    case 'past_due': case 'unpaid': state = 'past_due'; break;
    case 'incomplete': state = 'processing'; break;
    default: throw Error('Unsupported subscription state');
  }
  // The provider may end a subscription after failed collection. Keep the
  // original notice clock and leave access decisions to manual review.
  const arrears = state==='past_due' || (s.status==='canceled' && (r.state==='past_due' ||
    ['payment_failed','payment_disputed'].includes(s.cancellation_details?.reason ?? '') ||
    invoice?.status==='open' || invoice?.status==='uncollectible'));
  const end = s.cancel_at || (s.cancel_at_period_end && (item.current_period_end || s.current_period_end));
  await sql.begin(async tx => {
    await tx`select id from tenants where id=${id} for update`;
    const updated = await tx`update platform_subscriptions set state=${state}, customer_id=${customer},
      subscription_id=${sub}, checked_at=now(), cancel_at=${end ? new Date(end*1000) : null},
      overdue_since=case when ${arrears} then coalesce(overdue_since,now()) else null end
      where attempt=${r.attempt} and state=${r.state}`;
    if (updated.count && r.vat_mode === 'pt_article_53') {
      await tx`update billing_profiles set customer_id=${customer}, subscription_id=${sub} where attempt=${r.attempt}`;
      if (invoice?.status === 'paid' && invoice.amount_paid > 0) await queueReceipt(invoice.id, r.attempt, tx);
    }
    if (updated.count && state === 'active') await tx`update tenants set status='active' where id=${id} and status='trial'`;
  });
  invalidateTenantCache();
  return null;
}

export async function openPortal(t: Tenant) {
  if (!billingEnabled()) return null;
  const [r] = await sql<Row[]>`select * from platform_subscriptions where tenant_id=${t.id}
    and state in ('trialing','processing','active','past_due')`;
  if (!r?.customer_id) return null;
  const session = await stripeApi<{url:string}>('POST','/v1/billing_portal/sessions',{
    configuration:config.billingPortalConfig, customer:r.customer_id, return_url:tenantBaseUrl(t) + '/admin/billing',
  });
  return session.url;
}

function trialOffer(en: boolean): string {
  const price = formatMoney(PLAN.price_cents, en ? 'en' : 'pt');
  const exempt = config.billingVatMode === 'pt_article_53';
  const terms = en
    ? `${PLAN.name} costs ${price} per month per business, ${exempt ? 'VAT exempt under Article 53' : 'plus any applicable VAT'}.`
    : `O plano ${PLAN.name} custa ${price} por mês por negócio${exempt ? ' (IVA isento ao abrigo do artigo 53.º do CIVA)' : ', mais IVA quando aplicável'}.`;
  const action = config.checkoutPaused
    ? (en ? 'New subscriptions are paused. You will not be charged.' : 'As novas subscrições estão em pausa. Não será feita qualquer cobrança.')
    : en
      ? 'To subscribe, open Plan in your dashboard and choose a payment method on Stripe. Review the first payment date before confirming. The plan renews monthly until you cancel. Nothing is charged without your confirmation.'
      : 'Para subscrever, abra Plano no painel e escolha a forma de pagamento na Stripe. Confira a data da primeira cobrança antes de confirmar. O plano renova-se mensalmente até cancelar. Sem a sua confirmação, não há cobrança.';
  const warning = en
    ? 'Without a subscription, new bookings pause when your trial ends. You can still manage existing appointments and subscribe in the dashboard. Your account may be suspended later.'
    : 'Sem subscrição, as novas marcações ficam em pausa no fim do período experimental. Pode continuar a gerir as marcações existentes e subscrever no painel. Mais tarde, a conta pode ser suspensa.';
  return [terms, action, warning].join('\n\n');
}

// Called under runJobs' advisory lock. No automatic suspension or data deletion.
export async function jobBilling() {
  if (!billingEnabled()) return;
  const failed: string[] = [];
  const due = await sql<{tenant_id:string}[]>`update platform_subscriptions set checked_at=now()
    where tenant_id in (select tenant_id from platform_subscriptions where state <> 'canceled'
      and checkout_id is not null and checked_at < now() - interval '10 minutes'
      order by checked_at limit 10) returning tenant_id`;
  for (const r of due) {
    try { await refreshBilling(r.tenant_id); }
    catch { failed.push(r.tenant_id); log.warn('subscription refresh failed', { tenantId:r.tenant_id }); }
  }
  await sql`delete from billing_profiles p where p.subscription_id is null and p.created_at < now()-interval '2 hours'
    and not exists (select 1 from platform_subscriptions s where s.attempt=p.attempt)
    and not exists (select 1 from fiscal_documents d where d.attempt=p.attempt)`;
  // An unrecorded session URL was never sent to the browser. Wait until
  // Stripe's fixed checkout expiry before accepting a new attempt.
  const abandoned = await sql`select tenant_id,attempt from platform_subscriptions
    where state='pending' and checkout_id is null and accepted_at < now() - interval '61 minutes'`;
  for (const r of abandoned) await expireCheckout(r.tenant_id,r.attempt,null);
  const notices = await sql<{id:string; email:string; locale:string; kind:string; event_at:Date}[]>`
    with due as (
      select t.id, u.email, u.locale,
        case when b.state='past_due' then 'billing_due'
          when t.trial_ends_at <= now() then 'trial_ended' else 'trial_ending' end kind,
        date_trunc('milliseconds', coalesce(b.overdue_since,t.trial_ends_at)) event_at
      from tenants t left join platform_subscriptions b on b.tenant_id=t.id
      join lateral (select email,locale from users where tenant_id=t.id and role='owner' order by created_at limit 1) u on true
      where t.status in ('trial','active') and t.email_verified_at is not null and
        ((t.status='trial' and b.overdue_since is null and (b.tenant_id is null or b.state='canceled') and t.trial_ends_at between now()-interval '1 day' and now()+interval '3 days')
        or (b.state='past_due' and b.checked_at > now()-interval '10 minutes'))
    ) select d.* from due d left join billing_notices n on n.tenant_id=d.id and n.kind=d.kind and n.event_at=d.event_at
      where n.sent_at is null and (n.attempts is null or (n.attempts<3 and n.last_attempt < now()-interval '1 hour'))
      order by d.event_at limit 10`;
  for (const n of notices) {
    if (failed.includes(n.id)) continue;
    const t = await tenantById(n.id);
    if (!t || t.status === 'suspended') continue;
    const en = n.locale === 'en';
    const date = n.event_at.toLocaleDateString(en ? 'en-GB' : 'pt-PT', { timeZone:t.timezone });
    const text = n.kind === 'billing_due'
      ? (en ? 'Check your subscription payment' : 'Verifique o pagamento da subscrição')
      : n.kind === 'trial_ended'
        ? (en ? 'Your trial has ended. Nothing has been charged.' : 'O período experimental terminou. Não foi feita qualquer cobrança.')
        : (en ? 'Your free trial ends on ' : 'O período experimental termina a ') + date;
    // Recheck the offer at claim time. A trial extension, payment or a
    // competing worker may have changed it while an earlier email was sent.
    const claimed = await sql`insert into billing_notices (tenant_id,kind,event_at)
      select t.id,${n.kind},${n.event_at} from tenants t
      left join platform_subscriptions b on b.tenant_id=t.id
      where t.id=${n.id} and t.status in ('trial','active') and t.email_verified_at is not null
      and exists (select 1 from users where tenant_id=t.id and role='owner' and email=${n.email})
      and ((${n.kind}='billing_due' and b.state='past_due' and date_trunc('milliseconds',b.overdue_since)=${n.event_at})
        or (${n.kind}<>'billing_due' and t.status='trial' and (b.tenant_id is null or b.state='canceled')
          and date_trunc('milliseconds',t.trial_ends_at)=${n.event_at}
          and (t.trial_ends_at>now())=${n.kind==='trial_ending'}))
      on conflict (tenant_id,kind,event_at) do update set attempts=billing_notices.attempts+1,last_attempt=now()
      where billing_notices.sent_at is null and billing_notices.attempts<3
        and billing_notices.last_attempt<now()-interval '1 hour' returning tenant_id`;
    if (!claimed.length) continue;
    const body = n.kind === 'billing_due' ? text : text + '\n\n' + trialOffer(en);
    const result = await emailAccount(t,n.email,n.kind,text,body + '\n\n' + tenantBaseUrl(t) + '/admin/billing');
    if (result === 'accepted') await sql`update billing_notices set sent_at=now()
      where tenant_id=${n.id} and kind=${n.kind} and event_at=${n.event_at}`;
  }
}
