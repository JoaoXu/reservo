// Customer and owner messages. Channels: WhatsApp (Meta Cloud API, with
// pre-approved templates), SMS and email (Brevo). In development every
// channel just logs. A failure on one channel never breaks a booking.
import { sql, type Tx } from '../db.ts';
import { config } from '../config.ts';
import { log } from '../lib/log.ts';
import { refundFailureText, t, type Locale, type MsgKey } from '../lib/i18n.ts';
import { formatDateLong, formatMoney, formatTime } from '../lib/time.ts';
import { escapeHtml } from '../lib/html.ts';
import { bookingView, manageTokenFor, manageUrl, type BookingView } from './bookings.ts';
import { homeVisitText } from './booking-location.ts';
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
  action?: { url: string; label: string };
  reminderStart?: Date;
  // WhatsApp template parameters (body variables in order)
  waTemplate?: string;
  waParams?: string[];
}

type Delivery = 'accepted' | 'failed' | 'skipped';

async function deliver(m: Outgoing, reservation?: { id: string; deadline?: Date }): Promise<Delivery> {
  const offline = m.channel === 'email' ? config.notify.emailProvider === 'log'
    : m.channel === 'sms' ? config.notify.smsProvider === 'log' : config.notify.whatsappProvider === 'log' || !m.waTemplate;
  // Persist the attempt before dispatch. If the provider accepts and the
  // worker stops before recording its reply, the next pass must not replay it.
  const current = m.reminderStart ? sql`where exists (
    select 1 from bookings where tenant_id = ${m.tenant.id} and id = ${m.bookingId}
      and status = 'confirmed' and starts_at = ${m.reminderStart} and reminder_sent_at is null
  )` : sql``;
  const [attempt] = reservation ? [reservation] : await sql<{ id: string }[]>`
    insert into notifications (tenant_id, booking_id, channel, template, recipient, status)
    select ${m.tenant.id}, ${m.bookingId}, ${m.channel}, ${m.template}, ${maskRecipient(m.to)}, 'unconfirmed'
    ${current} returning id`;
  if (!attempt) return 'skipped';
  let noticeAcknowledged = false;
  let status: Delivery = 'skipped', error: string | null = null;
  if (!offline && m.tenant.status !== 'demo' && m.tenant.status !== 'suspended') {
    try {
      if (m.channel === 'email') {
        const response = await sendEmail(m);
        if (m.template.startsWith('terms_notice:') && response) {
          noticeAcknowledged = true;
          const receipt = await response.json() as { messageId?: unknown };
          if (typeof receipt.messageId !== 'string' || !receipt.messageId || receipt.messageId.length>300)
            throw new Error('Missing notice reference');
          await sql`insert into audit_log(tenant_id,action,details)
            values (${m.tenant.id},'terms.submitted',${sql.json({attempt:attempt.id,messageId:receipt.messageId})})`;
        }
      }
      else if (m.channel === 'sms') await sendSms(m);
      else await sendWhatsapp(m);
      status = 'accepted';
    } catch (err) {
      if (noticeAcknowledged) {
        // Keep the reservation unconfirmed. No automatic replay after a 2xx.
        log.warn('Notice accepted without a recorded reference', { attempt: attempt.id });
        return 'failed';
      }
      status = 'failed';
      error = String((err as Error).message).slice(0, 300);
      log.warn('notification failed', { tenant: m.tenant.slug, channel: m.channel, template: m.template, err });
    }
  } else if (!config.isProd && offline) {
    log.info('notification (not sent)', { channel: m.channel, to: maskRecipient(m.to), text: m.text });
  }
  if (reservation?.deadline && status === 'accepted') {
    // Commit both markers together. An interrupted write leaves an uncertain attempt on hold.
    await sql.begin(async tx => {
      await tx`update tenants set verify_warned_at=now(),
        verify_grace_until=greatest(verify_grace_until,${reservation.deadline!})
        where id=${m.tenant.id} and email_verified_at is null and verify_warned_at is null`;
      await tx`update notifications set status='accepted' where id=${attempt.id}`;
    });
  } else {
    await sql`update notifications set status = ${status}, error = ${error} where id = ${attempt.id}`;
  }
  return status;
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
export async function emailAccount(t: { id: string }, to: string, template: string, subject: string, text: string): Promise<Delivery> {
  return deliver({ tenant: platformSender(t.id), bookingId: null, template, channel: 'email', to, subject, text });
}

export function deliverTermsNotice(id: string, attempt: string, template: string, to: string, subject: string, text: string) {
  return deliver({ tenant: platformSender(id), bookingId: null, channel: 'email', template, to, subject, text }, { id: attempt });
}

// Reserve under the tenant row lock, then release it before the network call.
// Unknown outcomes (including a crash after dispatch) require reconciliation.
export async function verificationReminder(id: string, prepare: (owner: {
  email:string; user_id:string; locale:string; name:string; deadline:Date
}, tx: Tx) => Promise<{subject:string; text:string}>,
  retry?: { attempt: string; founder: string }): Promise<Delivery | null> {
  const claim = await sql.begin(async tx => {
    const [owner] = await tx<{email:string;user_id:string;locale:string;name:string;deadline:Date}[]>`
      select u.email,u.id as user_id,u.locale,t.name,
        greatest(t.created_at + interval '14 days',t.verify_grace_until,now()+interval '96 hours') as deadline
      from tenants t join users u on u.tenant_id=t.id and u.role='owner'
      where t.id=${id} and t.created_via<>'file' and t.status<>'suspended'
        and t.created_at<now()-interval '10 days' and t.email_verified_at is null
        and (t.verify_warned_at is null or ${!!retry})
      order by u.id limit 1 for update of t skip locked`;
    if (!owner) return null;
    const history = await tx`select id,status,error,created_at<now()-interval '1 hour' as cooled
      from notifications where tenant_id=${id} and template='verify_reminder'
      order by created_at desc limit 3`;
    if (history.length && !history[0].cooled) return null;
    if (retry) {
      if (history[0]?.id !== retry.attempt || history.some(n => n.status === 'accepted')) return null;
      await tx`insert into audit_log (tenant_id,action,details)
        values (${id},'ops.retry_verification',${tx.json(retry)})`;
      await tx`update tenants set verify_warned_at=null where id=${id}`;
    } else if (history.length >= 3 || history.some(n => n.status !== 'failed' || n.error !== 'HTTP 429')) {
      return null;
    }
    const message = await prepare(owner, tx);
    const [attempt]=await tx`insert into notifications (tenant_id,channel,template,recipient,status)
      values (${id},'email','verify_reminder',${maskRecipient(owner.email)},'unconfirmed') returning id`;
    return {owner,attempt,message};
  });
  if (!claim) return null;
  const {owner,attempt,message}=claim;
  return deliver({ tenant: platformSender(id), bookingId: null, template: 'verify_reminder',
    channel: 'email', to: owner.email, ...message }, { id: attempt.id, deadline: owner.deadline });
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

async function postJson(url: string, headers: Record<string, string>, body: unknown, retryTransient = true): Promise<Response> {
  // Retry explicit transient rejections only. A timeout may already have
  // reached the provider, so replaying it risks a duplicate notification.
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    if (res.ok) return res;
    await res.body?.cancel();
    const delay = res.headers.get('retry-after');
    const ms = delay === null ? 300 * 2 ** attempt : Number(delay) * 1000;
    if (!retryTransient || attempt >= 2 || (res.status !== 429 && res.status < 500) || !Number.isFinite(ms) || ms > 2000 || ms < 0)
      throw new Error(`HTTP ${res.status}`);
    await new Promise(resolve => setTimeout(resolve, ms));
  }
}

async function sendEmail(m: Outgoing): Promise<Response | undefined> {
  if (config.notify.emailProvider === 'log') {
    // The text can hold sign-in links: production logs leave it out.
    log.info('email (not sent)', { to: maskRecipient(m.to), subject: m.subject, ...(config.isProd ? {} : { text: m.text }) });
    return;
  }
  if (!config.notify.brevoApiKey) throw new Error('BREVO_API_KEY is not set');
  // A malformed key (spaces, line breaks) would make fetch reject the header
  // with the key's value in the error, which ends up in logs: refuse it first.
  if (!/^[\x21-\x7e]+$/.test(config.notify.brevoApiKey)) throw new Error('BREVO_API_KEY is malformed (check the secret value)');
  // The text alternative always keeps the complete link. Only a URL
  // generated by the app can become the button in the HTML email.
  const action = m.action && m.text.endsWith(m.action.url) && m.text.includes('\n') ? m.action : null;
  const text = action ? m.text.slice(0, m.text.lastIndexOf('\n')) : m.text;
  const body = escapeHtml(text).replace(/\n/g, '<br>');
  const htmlBody = action ? `<div style="max-width:540px;margin:auto;padding:28px 20px;font:16px/1.6 system-ui,sans-serif;color:#1b2622">
    <strong style="font-size:21px">${escapeHtml(m.tenant.name)}</strong>
    <p style="border-top:1px solid #dedfd8;padding-top:20px">${body}</p>
    <a style="display:inline-block;background:#194e40;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px" href="${escapeHtml(action.url)}">${escapeHtml(action.label)}</a>
  </div>` : `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#1e2b2a">${body}</div>`;
  return postJson('https://api.brevo.com/v3/smtp/email', { 'api-key': config.notify.brevoApiKey }, {
    sender: { name: m.tenant.name, email: config.notify.emailFrom },
    replyTo: m.tenant.content.email ? { email: m.tenant.content.email, name: m.tenant.name } : undefined,
    to: [{ email: m.to }],
    subject: m.subject,
    textContent: m.text,
    htmlContent: htmlBody,
  }, m.template !== 'verify_reminder' && !m.template.startsWith('terms_notice:'));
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

interface Vars extends Record<string, string> { name: string; service: string; staff: string; when: string; time: string; ref: string; studio: string; address: string; link: string; site: string }

function varsFor(tenant: Tenant, b: BookingView, link: string, l = b.locale): Vars {
  const visit = homeVisitText(tenant.content, l);
  return {
    name: b.customer_name.split(' ')[0],
    service: l === 'en' && b.service_name_en ? b.service_name_en : b.service_name_pt,
    staff: b.staff_name,
    when: `${formatDateLong(b.starts_at, tenant.timezone, l)}, ${formatTime(b.starts_at, tenant.timezone, l)}`,
    time: formatTime(b.starts_at, tenant.timezone, l),
    ref: b.ref,
    studio: tenant.name,
    // The messages say «{studio}, {address}», so the home-visit sentence goes on in lower case.
    address: visit ? visit[0].toLowerCase() + visit.slice(1) : [tenant.content.address, tenant.content.city].filter(Boolean).join(', '),
    link,
    site: tenantBaseUrl(tenant),
  };
}

async function toCustomer(tenant: Tenant, b: BookingView, template: string, subjectKey: MsgKey, bodyKey: MsgKey, vars: Record<string, string>, wa?: { template: string; params: string[] }): Promise<Delivery> {
  const l: Locale = b.locale;
  const subject = t(l, subjectKey, vars);
  const text = t(l, bodyKey, vars);
  const jobs: Promise<Delivery>[] = [];
  const reminderStart = template === 'reminder' ? b.starts_at : undefined;
  const ch = config.notify.whatsappProvider !== 'log' && wa?.template ? 'whatsapp' : 'sms';
  if (ch === 'whatsapp' || config.notify.smsProvider !== 'log' || !b.customer_email)
    jobs.push(deliver({ tenant, bookingId: b.id, reminderStart, template, channel: ch, to: b.customer_phone, subject, text, waTemplate: wa?.template, waParams: wa?.params }));
  if (b.customer_email) {
    const action = template === 'cancelled'
      ? { url: vars.site, label: l === 'en' ? 'Book again' : 'Marcar de novo' }
      : { url: vars.link, label: l === 'en' ? 'Manage booking' : 'Gerir marcação' };
    jobs.push(deliver({ tenant, bookingId: b.id, reminderStart, template, channel: 'email', to: b.customer_email, subject, text, action }));
  }
  const outcomes = await Promise.all(jobs);
  return outcomes.includes('accepted') ? 'accepted' : outcomes.includes('failed') ? 'failed' : 'skipped';
}

async function toOwner(tenant: Tenant, b: BookingView, template: string, subjectKey: MsgKey, bodyKey: MsgKey, vars: Record<string, string>): Promise<void> {
  const l = tenant.default_locale;
  // Format the service and appointment in the owner's language too.
  vars = { ...vars, ...varsFor(tenant, b, vars.link ?? '', l), name: b.customer_name };
  // On the owner's phones first (best effort), then the email.
  if (PUSHED.has(template) && tenant.status !== 'suspended' && !(tenant.status === 'demo' && config.isProd)) {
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

export async function notifyConfirmed(tenantId: string, bookingId: string, resend = false): Promise<Delivery | false> {
  const ctx = await load(tenantId, bookingId);
  if (!ctx || ctx.b.status !== 'confirmed') return false;
  const { tenant, b } = ctx;
  const link = linkFor(tenant, b);
  const v = varsFor(tenant, b, link);
  const outcome = await toCustomer(tenant, b, 'confirmed', 'msg.confirm_subject', 'msg.confirm_body', v,
    { template: config.notify.waTemplateConfirm, params: [v.name, v.service, v.when, v.ref, v.link] });
  if (!resend) await toOwner(tenant, b, 'owner_new', 'msg.owner_new_subject', 'msg.owner_new_body', {
    ...v, name: b.customer_name, phone: b.customer_phone, paid: formatMoney(b.paid_cents, tenant.default_locale),
    admin: `${tenantBaseUrl(tenant)}/admin/bookings/${b.id}`,
  });
  return outcome;
}

export async function notifyReminder(tenantId: string, bookingId: string, start: Date): Promise<Delivery> {
  const ctx = await load(tenantId, bookingId);
  if (!ctx || ctx.b.status !== 'confirmed' || ctx.b.starts_at.getTime() !== start.getTime()) return 'skipped';
  const { tenant, b } = ctx;
  const link = linkFor(tenant, b);
  const v = varsFor(tenant, b, link);
  return toCustomer(tenant, b, 'reminder', 'msg.reminder_subject', 'msg.reminder_body', v,
    { template: config.notify.waTemplateReminder, params: [v.name, v.service, v.when, v.link] });
}

/**
 * A cancelled booking: the customer always gets a message (with the refund, if
 * one is on its way); the owner too when the customer cancelled.
 */
export async function notifyCancelled(tenantId: string, bookingId: string, by: 'customer' | 'owner'): Promise<void> {
  const ctx = await load(tenantId, bookingId);
  if (!ctx || ctx.b.status !== 'cancelled') return;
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
  if (!ctx || ctx.b.status !== 'confirmed') return;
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

