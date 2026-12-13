// Stripe REST client, written against the HTTP API directly (no SDK: the
// project keeps one runtime dependency). Businesses are Stripe Connect
// accounts with their own full Stripe Dashboard: customers pay the business
// directly ("direct charges", the Stripe-Account header), the business pays
// Stripe's fees, and the platform never holds customer money.
//
// API: https://docs.stripe.com/api. Webhook signatures:
// https://docs.stripe.com/webhooks#verify-manually
import { config } from '../../config.ts';
import { hmacSha256Hex, safeEqual } from '../../lib/crypto.ts';

export class StripeError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function stripeConfigured(): boolean {
  return config.stripe.secretKey !== '';
}

/** Stripe's form encoding: nested objects and arrays as a[b][0][c]=v. */
export function formEncode(params: Record<string, unknown>): string {
  const out: string[] = [];
  const walk = (value: unknown, key: string) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${key}[${i}]`));
    else if (typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, key ? `${key}[${k}]` : k);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  };
  walk(params, '');
  return out.join('&');
}

/** Accounts v2 (/v2/...) takes JSON and needs an explicit API version. */
const V2_VERSION = '2026-10-28.endive';

export async function stripeApi<T>(
  method: 'GET' | 'POST', path: string, params: Record<string, unknown> = {},
  opts: { account?: string; idempotencyKey?: string } = {},
): Promise<T> {
  if (!stripeConfigured()) throw new StripeError('Stripe is not configured', 0, 'not_configured');
  const v2 = path.startsWith('/v2/');
  const query = v2 ? '' : formEncode(params);
  const url = `${config.stripe.apiBase}${path}${method === 'GET' && query ? `?${query}` : ''}`;
  const headers: Record<string, string> = { authorization: `Bearer ${config.stripe.secretKey}` };
  if (v2) headers['stripe-version'] = V2_VERSION;
  if (opts.account) headers['stripe-account'] = opts.account;
  if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
  if (method === 'POST') headers['content-type'] = v2 ? 'application/json' : 'application/x-www-form-urlencoded';
  let res: Response;
  try {
    const body = method === 'POST' ? (v2 ? JSON.stringify(params) : query) : undefined;
    res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(config.stripe.timeoutMs) });
  } catch (err) {
    throw new StripeError(`Stripe unreachable: ${(err as Error).message}`, 0, 'network');
  }
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: string; type?: string } };
  if (!res.ok) throw new StripeError(body.error?.message ?? `HTTP ${res.status}`, res.status, body.error?.code ?? body.error?.type ?? 'api_error');
  return body as T;
}

// --- Connect accounts ------------------------------------------------------
export interface StripeAccount { id: string; charges_enabled: boolean; details_submitted: boolean }

/**
 * A Standard-style account (Accounts v2; new platforms can't create v1
 * accounts): the business's own full Dashboard, Stripe's fees and risk terms
 * on them. MB WAY isn't a v2 capability: see requestMbWay.
 */
export function createAccount(p: { email: string | null; name: string; tenantId: string }): Promise<{ id: string }> {
  return stripeApi('POST', '/v2/core/accounts', {
    display_name: p.name,
    contact_email: p.email ?? undefined,
    identity: { country: 'pt' },
    dashboard: 'full',
    configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
    defaults: { currency: 'eur', locales: ['pt-PT'], responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
    metadata: { tenant_id: p.tenantId },
  }, { idempotencyKey: `account-${p.tenantId}` });
}

/**
 * Asks Stripe to approve MB WAY on the account. Accounts v2 has no such
 * capability (it rejects mb_way_payments), but the v1 Capabilities API accepts
 * v2 account ids. Once approved, MB WAY shows at checkout through the
 * platform's Connect payment method defaults, so the business doesn't have to
 * find the setting. Safe to repeat.
 */
export function requestMbWay(account: string): Promise<{ status: string }> {
  return stripeApi('POST', `/v1/accounts/${encodeURIComponent(account)}/capabilities/mb_way_payments`, { requested: true });
}

/** Read through v1, which accepts v2 account ids and has the simple charges_enabled flag. */
export function retrieveAccount(id: string): Promise<StripeAccount> {
  return stripeApi('GET', `/v1/accounts/${encodeURIComponent(id)}`);
}

/** One-time onboarding link (Stripe-hosted). Expires after a few minutes; refresh_url makes a new one. */
export async function onboardingLink(account: string, refreshUrl: string, returnUrl: string): Promise<string> {
  const r = await stripeApi<{ url: string }>('POST', '/v2/core/account_links', {
    account, use_case: { type: 'account_onboarding', account_onboarding: { refresh_url: refreshUrl, return_url: returnUrl } },
  });
  return r.url;
}

// --- Checkout ----------------------------------------------------------------
export interface CheckoutSession {
  id: string;
  url: string | null;
  status: 'open' | 'complete' | 'expired';
  payment_status: 'paid' | 'unpaid' | 'no_payment_required';
  amount_total: number | null;
  payment_intent: string | PaymentIntent | null;
}

export interface PaymentIntent {
  id: string;
  status: 'requires_payment_method' | 'requires_confirmation' | 'requires_action' | 'processing' | 'requires_capture' | 'canceled' | 'succeeded';
  amount: number;
  payment_method: string | { type: string } | null;
  payment_method_types?: string[];
}

export interface CheckoutInput {
  account: string;
  paymentId: string;
  amountCents: number;
  name: string;
  description: string;
  email: string | null;
  locale: 'pt' | 'en';
  successUrl: string;
  cancelUrl: string;
  expiresAt: Date;
}

/**
 * Methods whose payment is only confirmed hours or days later. A slot can't
 * wait that long (Stripe's Multibanco voucher says 7 days, and bank
 * confirmations can arrive after our hold has released the slot), so they are
 * never offered, whatever the business switched on.
 */
export const DELAYED_METHODS = ['multibanco', 'sepa_debit', 'customer_balance', 'pay_by_bank'];

/**
 * Payment methods are the business's own Dashboard choices (MB WAY, cards,
 * wallets), minus the delayed ones.
 */
export function createCheckoutSession(p: CheckoutInput): Promise<CheckoutSession> {
  return stripeApi('POST', '/v1/checkout/sessions', {
    mode: 'payment',
    line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: p.amountCents, product_data: { name: p.name, description: p.description } } }],
    success_url: p.successUrl,
    cancel_url: p.cancelUrl,
    expires_at: Math.floor(p.expiresAt.getTime() / 1000),
    client_reference_id: p.paymentId,
    customer_email: p.email ?? undefined,
    locale: p.locale,
    excluded_payment_method_types: DELAYED_METHODS,
    metadata: { payment_id: p.paymentId },
    payment_intent_data: { description: p.description, metadata: { payment_id: p.paymentId } },
  }, { account: p.account, idempotencyKey: `checkout-${p.paymentId}` });
}

export function retrieveCheckoutSession(account: string, id: string): Promise<CheckoutSession> {
  return stripeApi('GET', `/v1/checkout/sessions/${encodeURIComponent(id)}`, { expand: ['payment_intent.payment_method'] }, { account });
}

export function expireCheckoutSession(account: string, id: string): Promise<CheckoutSession> {
  return stripeApi('POST', `/v1/checkout/sessions/${encodeURIComponent(id)}/expire`, {}, { account });
}

export type CheckoutState =
  | { state: 'open' }
  | { state: 'expired' }
  | { state: 'paid'; method: string; intent: string | null }
  | { state: 'waiting'; intent: string } // submitted, Stripe still waiting for the bank
  | { state: 'failed'; intent: string | null; reason: string };

/** What a Checkout Session (with payment_intent.payment_method expanded) means for the booking. */
export function readCheckout(s: CheckoutSession): CheckoutState {
  if (s.status === 'expired') return { state: 'expired' };
  if (s.status === 'open') return { state: 'open' };
  const pi = s.payment_intent && typeof s.payment_intent === 'object' ? s.payment_intent : null;
  const intent = pi?.id ?? (typeof s.payment_intent === 'string' ? s.payment_intent : null);
  const method = pi?.payment_method && typeof pi.payment_method === 'object' ? pi.payment_method.type : (pi?.payment_method_types?.[0] ?? 'card');
  if (s.payment_status === 'paid' || pi?.status === 'succeeded') return { state: 'paid', method, intent };
  if (!pi) return { state: 'failed', intent, reason: 'no payment intent' };
  if (pi.status === 'processing') return { state: 'waiting', intent: pi.id };
  return { state: 'failed', intent: pi.id, reason: pi.status };
}

/** Our method names for Stripe's payment method types. */
export function methodFromStripe(type: string): 'mbway' | 'card' | 'online' {
  if (type === 'mb_way') return 'mbway';
  if (type === 'card' || type === 'link') return 'card';
  return 'online';
}

// --- Refunds -------------------------------------------------------------------
// Made on the business's account (the charge is theirs): the money comes out of
// its Stripe balance and goes back to the customer's card or MB WAY.

export interface StripeRefund {
  id: string;
  amount: number;
  status: 'pending' | 'requires_action' | 'succeeded' | 'failed' | 'canceled';
  payment_intent: string | null;
  failure_reason?: string | null;
  metadata?: Record<string, string>;
}

/** The idempotency key is our refund row's id, so a retry can never refund twice. */
export function createRefund(account: string, p: { paymentIntent: string; amountCents: number; refundId: string; paymentId: string }): Promise<StripeRefund> {
  return stripeApi('POST', '/v1/refunds', {
    payment_intent: p.paymentIntent,
    amount: p.amountCents,
    reason: 'requested_by_customer',
    metadata: { refund_id: p.refundId, payment_id: p.paymentId },
  }, { account, idempotencyKey: `refund-${p.refundId}` });
}

/** Every refund of a payment, whoever made it (us or the business in its Dashboard). */
export async function listRefunds(account: string, paymentIntent: string): Promise<StripeRefund[]> {
  const r = await stripeApi<{ data: StripeRefund[] }>('GET', '/v1/refunds', { payment_intent: paymentIntent, limit: 100 }, { account });
  return r.data;
}

// --- Webhooks ------------------------------------------------------------------
export interface StripeEvent {
  id: string;
  type: string;
  account?: string;
  data: { object: Record<string, unknown> & { id: string } };
}

export class SignatureError extends Error {}

/**
 * Checks the Stripe-Signature header (t=…,v1=…) against the raw body: an
 * HMAC-SHA256 of "<t>.<body>" with the endpoint's signing secret, and a
 * timestamp no older than `toleranceSec` (replay protection).
 */
export function verifyWebhook(rawBody: string, header: string, secret: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): StripeEvent {
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!secret || !t || !signatures.length) throw new SignatureError('missing signature');
  if (Math.abs(nowSec - t) > toleranceSec) throw new SignatureError('timestamp outside tolerance');
  const expected = hmacSha256Hex(secret, `${t}.${rawBody}`);
  if (!signatures.some((s) => safeEqual(s, expected))) throw new SignatureError('bad signature');
  return JSON.parse(rawBody) as StripeEvent;
}

/** Builds a Stripe-Signature header (tests and local tooling). */
export function signWebhook(rawBody: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${hmacSha256Hex(secret, `${t}.${rawBody}`)}`;
}
