// Customer and owner messages. Channels: WhatsApp (Meta Cloud API, with
// pre-approved templates), SMS and email (Brevo). In development every
// channel just logs. A failure on one channel never breaks a booking.
import { sql } from '../db.ts';
import { config } from '../config.ts';
import { log } from '../lib/log.ts';
import { refundFailureText, t, type Locale, type MsgKey } from '../lib/i18n.ts';
import { formatDateLong, formatMoney, formatTime } from '../lib/time.ts';
import { escapeHtml } from '../lib/html.ts';
import { bookingView, manageTokenFor, manageUrl, type BookingView } from './bookings.ts';
import { tenantBaseUrl, tenantById, type Tenant } from './tenants.ts';
import { refundsForBooking } from './payments/refunds.ts';

type Channel = 'email' | 'sms' | 'whatsapp';

interface Outgoing {
  tenant: Tenant;
  bookingId: string | null;
  template: string;
  channel: Channel;
  to: string;
  subject: string;
  text: string;
  // WhatsApp template parameters (body variables in order)
  waTemplate?: string;
  waParams?: string[];
}

async function deliver(m: Outgoing): Promise<void> {
  let status = 'sent', error: string | null = null;
  try {
    if (m.channel === 'email') await sendEmail(m);
    else if (m.channel === 'sms') await sendSms(m);
    else await sendWhatsapp(m);
  } catch (err) {
    status = 'failed';
    error = String((err as Error).message).slice(0, 300);
    log.warn('notification failed', { tenant: m.tenant.slug, channel: m.channel, template: m.template, err });
  }
  await sql`insert into notifications (tenant_id, booking_id, channel, template, recipient, status, error)
            values (${m.tenant.id}, ${m.bookingId}, ${m.channel}, ${m.template}, ${maskRecipient(m.to)}, ${status}, ${error})`;
}

/** The platform as a sender: its name, and replies go to CONTACT_EMAIL (the From address has no mailbox). */
function platformSender(id: string): Tenant {
  return { id, slug: '', name: config.platformName, content: { email: config.contactEmail } } as unknown as Tenant;
}

/**
 * Emails about the owner's account rather than a booking (welcome, confirm
 * your email, sign-in links): sent in the platform's name, logged against the
 * business like every other message.
 */
export async function emailAccount(t: { id: string }, to: string, template: string, subject: string, text: string): Promise<void> {
  await deliver({ tenant: platformSender(t.id), bookingId: null, template, channel: 'email', to, subject, text });
}

/**
 * Emails to someone who has no business yet (the sign-up's «continue where you
 * left off» link). Nothing to log it against, so it isn't in `notifications`.
 * Returns false if sending failed.
 */
export async function emailPlatform(to: string, template: string, subject: string, text: string): Promise<boolean> {
  try {
    await sendEmail({ tenant: platformSender(''), bookingId: null, template, channel: 'email', to, subject, text });
    return true;
  } catch (err) {
    log.warn('platform email failed', { template, err });
    return false;
  }
}

/**
 * Emails to the founders (contact requests from the home page). Not about a
 * business, so they aren't in `notifications`; the request itself is stored.
 * Returns false if sending failed.
 */
export async function emailFounders(template: string, subject: string, text: string): Promise<boolean> {
  let ok = true;
  for (const to of config.founderEmails) {
    try { await sendEmail({ tenant: platformSender(''), bookingId: null, template, channel: 'email', to, subject, text }); } catch (err) {
      ok = false;
      log.warn('founder email failed', { template, err });
    }
  }
  return ok;
}

function maskRecipient(to: string): string {
  if (to.includes('@')) return to.replace(/^(.).*(@.*)$/, '$1***$2');
  return to.replace(/^(\+\d{3})\d+(\d{3})$/, '$1•••$2');
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  } finally {
    clearTimeout(timer);
  }
}

async function sendEmail(m: Outgoing): Promise<void> {
  if (config.notify.emailProvider === 'log') {
    // The text can hold sign-in links: production logs leave it out.
    log.info('email (not sent)', { to: maskRecipient(m.to), subject: m.subject, ...(config.isProd ? {} : { text: m.text }) });
    return;
  }
  if (!config.notify.brevoApiKey) throw new Error('BREVO_API_KEY is not set');
  // A malformed key (spaces, line breaks) would make fetch reject the header
  // with the key's value in the error, which ends up in logs: refuse it first.
  if (!/^[\x21-\x7e]+$/.test(config.notify.brevoApiKey)) throw new Error('BREVO_API_KEY is malformed (check the secret value)');
  const htmlBody = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#1e2b2a">${escapeHtml(m.text).replace(/\n/g, '<br>')}</div>`;
  await postJson('https://api.brevo.com/v3/smtp/email', { 'api-key': config.notify.brevoApiKey }, {
    sender: { name: m.tenant.name, email: config.notify.emailFrom },
    replyTo: m.tenant.content.email ? { email: m.tenant.content.email, name: m.tenant.name } : undefined,
    to: [{ email: m.to }],
    subject: m.subject,
    textContent: m.text,
    htmlContent: htmlBody,
  });
}

async function sendSms(m: Outgoing): Promise<void> {
  if (config.notify.smsProvider === 'log') { log.info('sms (not sent)', { to: maskRecipient(m.to), ...(config.isProd ? {} : { text: m.text }) }); return; }
  await postJson('https://api.brevo.com/v3/transactionalSMS/sms', { 'api-key': config.notify.brevoApiKey }, {
    sender: config.notify.smsSender.slice(0, 11),
    recipient: m.to.replace(/^\+/, ''),
    content: m.text.slice(0, 600),
    type: 'transactional',
  });
}

async function sendWhatsapp(m: Outgoing): Promise<void> {
  if (config.notify.whatsappProvider === 'log' || !m.waTemplate) { log.info('whatsapp (not sent)', { to: maskRecipient(m.to), ...(config.isProd ? {} : { text: m.text }) }); return; }
  await postJson(`https://graph.facebook.com/v21.0/${config.notify.metaWhatsappPhoneId}/messages`, { authorization: `Bearer ${config.notify.metaWhatsappToken}` }, {
    messaging_product: 'whatsapp',
    to: m.to.replace(/^\+/, ''),
    type: 'template',
    template: {
      name: m.waTemplate,
      language: { code: config.notify.waTemplateLang },
      components: [{ type: 'body', parameters: (m.waParams ?? []).map((text) => ({ type: 'text', text })) }],
    },
  });
}

/** Phone channel: WhatsApp when configured, otherwise SMS. */
function phoneChannel(): Channel {
  return config.notify.whatsappProvider !== 'log' ? 'whatsapp' : 'sms';
}

interface Vars extends Record<string, string> { name: string; service: string; staff: string; when: string; time: string; ref: string; studio: string; address: string; link: string; site: string }

function varsFor(tenant: Tenant, b: BookingView, link: string): Vars {
  const l = b.locale;
  return {
    name: b.customer_name.split(' ')[0],
    service: l === 'en' && b.service_name_en ? b.service_name_en : b.service_name_pt,
    staff: b.staff_name,
    when: `${formatDateLong(b.starts_at, tenant.timezone, l)}, ${formatTime(b.starts_at, tenant.timezone, l)}`,
    time: formatTime(b.starts_at, tenant.timezone, l),
    ref: b.ref,
    studio: tenant.name,
    address: [tenant.content.address, tenant.content.city].filter(Boolean).join(', '),
    link,
    site: tenantBaseUrl(tenant),
  };
}

async function toCustomer(tenant: Tenant, b: BookingView, template: string, subjectKey: MsgKey, bodyKey: MsgKey, vars: Record<string, string>, wa?: { template: string; params: string[] }): Promise<void> {
  const l: Locale = b.locale;
  const subject = t(l, subjectKey, vars);
  const text = t(l, bodyKey, vars);
  const jobs: Promise<void>[] = [];
  const ch = phoneChannel();
  jobs.push(deliver({ tenant, bookingId: b.id, template, channel: ch, to: b.customer_phone, subject, text, waTemplate: wa?.template, waParams: wa?.params }));
  if (b.customer_email) jobs.push(deliver({ tenant, bookingId: b.id, template, channel: 'email', to: b.customer_email, subject, text }));
  await Promise.all(jobs);
}

async function toOwner(tenant: Tenant, b: BookingView, template: string, subjectKey: MsgKey, bodyKey: MsgKey, vars: Record<string, string>): Promise<void> {
  const l = tenant.default_locale;
  // On the owner's phones first (best effort), then the email.
  if (PUSHED.has(template)) {
    const { pushToBusiness } = await import('./push.ts');
    await pushToBusiness(tenant.id, { title: t(l, subjectKey, vars), body: `${b.customer_name}, ${vars.service}, ${vars.when}`, url: `/admin/bookings/${b.id}`, tag: `booking-${b.id}` })
      .catch((err) => log.warn('push failed', { tenant: tenant.slug, err }));
  }
  if (!tenant.notify_owner_email) return;
  await deliver({ tenant, bookingId: b.id, template, channel: 'email', to: tenant.notify_owner_email, subject: t(l, subjectKey, vars), text: t(l, bodyKey, vars) });
}

/** Owner messages that also go to their phones as push notifications. */
const PUSHED = new Set(['owner_new', 'owner_cancel', 'owner_moved']);

async function load(tenantId: string, bookingId: string): Promise<{ tenant: Tenant; b: BookingView } | null> {
  const tenant = await tenantById(tenantId);
  const b = tenant && (await bookingView(tenantId, { id: bookingId }));
  return tenant && b ? { tenant, b } : null;
}

function linkFor(tenant: Tenant, b: BookingView): string {
  return manageUrl(tenant, b.ref, manageTokenFor(b.id));
}

export async function notifyConfirmed(tenantId: string, bookingId: string, resend = false): Promise<boolean> {
  const ctx = await load(tenantId, bookingId);
  if (!ctx || ctx.b.status !== 'confirmed') return false;
  const { tenant, b } = ctx;
  const link = linkFor(tenant, b);
  const v = varsFor(tenant, b, link);
  await toCustomer(tenant, b, 'confirmed', 'msg.confirm_subject', 'msg.confirm_body', v,
    { template: config.notify.waTemplateConfirm, params: [v.name, v.service, v.when, v.ref, v.link] });
  if (!resend) await toOwner(tenant, b, 'owner_new', 'msg.owner_new_subject', 'msg.owner_new_body', {
    ...v, name: b.customer_name, phone: b.customer_phone, paid: formatMoney(b.paid_cents, tenant.default_locale),
    admin: `${tenantBaseUrl(tenant)}/admin/bookings/${b.id}`,
  });
  return true;
}

export async function notifyReminder(tenantId: string, bookingId: string): Promise<void> {
  const ctx = await load(tenantId, bookingId);
  if (!ctx) return;
  const { tenant, b } = ctx;
  const link = linkFor(tenant, b);
  const v = varsFor(tenant, b, link);
  await toCustomer(tenant, b, 'reminder', 'msg.reminder_subject', 'msg.reminder_body', v,
    { template: config.notify.waTemplateReminder, params: [v.name, v.service, v.when, v.link] });
}

/**
 * A cancelled booking: the customer always gets a message (with the refund, if
 * one is on its way); the owner too when the customer cancelled.
 */
export async function notifyCancelled(tenantId: string, bookingId: string, by: 'customer' | 'owner'): Promise<void> {
  const ctx = await load(tenantId, bookingId);
  if (!ctx) return;
  const { tenant, b } = ctx;
  const refunded = (await refundsForBooking(b.id))
    .filter((r) => (r.reason === 'customer_cancelled' || r.reason === 'owner_cancelled') && r.status !== 'failed' && r.status !== 'canceled')
    .reduce((sum, r) => sum + r.amount_cents, 0);
  const v = varsFor(tenant, b, '');
  await toCustomer(tenant, b, 'cancelled', 'msg.cancel_subject', 'msg.cancel_body', {
    ...v, refund: refunded ? t(b.locale, 'msg.refund_line', { amount: formatMoney(refunded, b.locale) }) : '',
  });
  if (by === 'customer') await toOwner(tenant, b, 'owner_cancel', 'msg.owner_cancel_subject', 'msg.owner_cancel_body', {
    ...v, name: b.customer_name, admin: `${tenantBaseUrl(tenant)}/admin/bookings/${b.id}`,
    refund: refunded ? t(tenant.default_locale, 'msg.owner_refund_line', { amount: formatMoney(refunded, tenant.default_locale) }) : '',
  });
}

/**
 * A booking moved to another time: the customer is told (same link, new
 * time); the owner too, by email and push, when the customer moved it.
 */
export async function notifyMoved(tenantId: string, bookingId: string, from: Date, by: 'customer' | 'owner'): Promise<void> {
  const ctx = await load(tenantId, bookingId);
  if (!ctx) return;
  const { tenant, b } = ctx;
  const v = varsFor(tenant, b, linkFor(tenant, b));
  const before = `${formatDateLong(from, tenant.timezone, b.locale)}, ${formatTime(from, tenant.timezone, b.locale)}`;
  await toCustomer(tenant, b, 'moved', 'msg.moved_subject', 'msg.moved_body', { ...v, before });
  if (by === 'customer') {
    const lo = tenant.default_locale;
    await toOwner(tenant, b, 'owner_moved', 'msg.owner_moved_subject', 'msg.owner_moved_body', {
      ...v, name: b.customer_name, before: `${formatDateLong(from, tenant.timezone, lo)}, ${formatTime(from, tenant.timezone, lo)}`,
      admin: `${tenantBaseUrl(tenant)}/admin/bookings/${b.id}`,
    });
  }
}

/** A refund the platform asked for and Stripe refused: the owner has to sort it out. */
export async function notifyRefundFailed(tenantId: string, bookingId: string, amountCents: number, reason: string | null): Promise<void> {
  const ctx = await load(tenantId, bookingId);
  if (!ctx) return;
  const { tenant, b } = ctx;
  const l = tenant.default_locale;
  await toOwner(tenant, b, 'owner_refund_failed', 'msg.owner_refund_failed_subject', 'msg.owner_refund_failed_body', {
    ...varsFor(tenant, b, ''), name: b.customer_name, amount: formatMoney(amountCents, l),
    reason: refundFailureText(l, reason), admin: `${tenantBaseUrl(tenant)}/admin/bookings/${b.id}`,
  });
}

export async function notifyLatePayment(tenantId: string, bookingId: string, amountCents: number): Promise<void> {
  const ctx = await load(tenantId, bookingId);
  if (!ctx) return;
  const { tenant, b } = ctx;
  const v = varsFor(tenant, b, '');
  await toOwner(tenant, b, 'owner_late', 'msg.owner_late_subject', 'msg.owner_late_body', {
    ...v, name: b.customer_name, amount: formatMoney(amountCents, tenant.default_locale),
    admin: `${tenantBaseUrl(tenant)}/admin/bookings/${b.id}`,
  });
}

