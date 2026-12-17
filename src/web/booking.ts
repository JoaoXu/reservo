import { bookingsPaused } from '../domain/booking-access.ts';
import { config } from '../config.ts';
// Public booking flow: the booking page, its JSON API, the payment page and
// the customer's "manage booking" page.
import { sql } from '../db.ts';
import { html, jsonForScript } from '../lib/html.ts';
import { t, tb, loc, type Locale, type MsgKey } from '../lib/i18n.ts';
import { formatDateLong, formatDayMonth, formatMoney, formatTime, isDateStr, localDateStr, addDays } from '../lib/time.ts';
import { FieldErrors, bool, email as emailField, isUuid, oneOf, phone as phoneField, str } from '../lib/validate.ts';
import { HttpError, checkSameOrigin, htmlReply, jsonReply, readBody, redirect, type Ctx, type Reply } from '../http/core.ts';
import { enforceRateLimit } from '../http/guards.ts';
import {
  BookingError, bookingView, canCustomerCancel, checkManageToken, createBooking, getSlots,
  listServices, listStaff, paymentsForBooking, serviceStaffMap, type BookingView,
} from '../domain/bookings.ts';
import { homeVisitText } from '../domain/booking-location.ts';
import { amountDue, onlinePaymentsOn, type PaymentRow } from '../domain/payments/index.ts';
import { abandonCheckout, afterBookingCreated, cancelAndRefund, refreshPayment } from '../domain/events.ts';
import { refundableCents, refundsForBooking, type RefundRow } from '../domain/payments/refunds.ts';
import { log } from '../lib/log.ts';
import { displayPhone, sitePage, whatsappLink } from './layout.ts';

const lget = (o: unknown, f: string, l: Locale) => loc(o as Record<string, unknown>, f, l);

// --- Booking page ---------------------------------------------------------
export async function bookingPage(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  if (await bookingsPaused(tenant.id)) {
    ctx.bookingsPaused = true;
    const c = tenant.content;
    const title = t(l,'book.err.paused');
    const body = html`<section class="section ticket-wrap"><article class="ticket">
      <h1>${title}</h1>
      <p>${l==='en' ? 'Already booked? Use the link in your confirmation to manage your appointment.'
        : 'Já tem uma marcação? Use a ligação na mensagem de confirmação para a consultar ou alterar.'}</p>
      <p class="ticket-contact">${c.phone ? html`<a href="tel:${c.phone.replace(/\s/g,'')}">${displayPhone(c.phone)}</a>` : ''}
        <a href="/">${l==='en' ? 'Back to the website' : 'Voltar ao site'}</a></p>
    </article></section>`;
    return htmlReply(sitePage(ctx,{title,body,noindex:true}),200,{'cache-control':'no-store'});
  }
  const [services, staff, map] = await Promise.all([listServices(tenant.id), listStaff(tenant.id), serviceStaffMap(tenant.id)]);
  const today = localDateStr(new Date(), tenant.timezone);
  const data = {
    locale: l,
    tz: tenant.timezone,
    today,
    lastDay: addDays(today, tenant.max_advance_days),
    paymentMode: tenant.payment_mode,
    online: onlinePaymentsOn(tenant),
    depositPercent: tenant.deposit_percent,
    payAtStudio: tenant.pay_at_studio_allowed,
    cancelHours: tenant.cancel_window_hours,
    whatsapp: whatsappLink(tenant.content.whatsapp),
    services: services.map((s) => ({
      id: s.id, name: lget(s, 'name', l), description: lget(s, 'description', l), category: (l === 'en' && s.category_en) || s.category,
      duration: s.duration_min, price: s.price_cents, priceLabel: formatMoney(s.price_cents, l),
      due: amountDue(tenant, s.price_cents), dueLabel: formatMoney(amountDue(tenant, s.price_cents), l),
      staff: map[s.id] ?? [],
    })),
    staff: staff.map((s) => ({ id: s.id, name: s.name, title: lget(s, 'title', l) })),
    preset: {
      service: isUuid(ctx.query.get('servico')) ? ctx.query.get('servico') : null,
      staff: isUuid(ctx.query.get('terapeuta')) ? ctx.query.get('terapeuta') : null,
      date: isDateStr(ctx.query.get('data')) ? ctx.query.get('data') : null,
      time: ctx.query.get('hora') && !Number.isNaN(Date.parse(ctx.query.get('hora')!)) ? ctx.query.get('hora') : null,
    },
    text: Object.fromEntries((Object.keys(BOOKING_STRINGS) as MsgKey[]).map((k) => [k, tb(l, tenant.business_type, k, { hours: tenant.cancel_window_hours })])),
  };

  const body = html`
<section class="book" aria-labelledby="book-title">
  <h1 id="book-title" class="book-title">${tb(l, tenant.business_type, 'book.title')}</h1>
  <noscript><p class="notice">${l === 'en' ? 'Online booking needs JavaScript. You can also book by phone or WhatsApp.' : 'A marcação online precisa de JavaScript. Também pode marcar por telefone ou WhatsApp.'} ${tenant.content.phone ?? ''}</p></noscript>
  <div id="booking-app" class="book-app" aria-live="polite"></div>
  <script type="application/json" id="booking-data">${jsonForScript(data)}</script>
</section>`;
  return htmlReply(sitePage(ctx, { title: `${tb(l, tenant.business_type, 'book.title')} | ${tenant.name}`, body, bodyClass: 'booking', scripts: ['/static/js/booking.js'], noindex: false, seo: { path: '/marcar' } }));
}

// Strings the browser script needs.
const BOOKING_STRINGS: Partial<Record<MsgKey, true>> = Object.fromEntries(([
  'book.step_service', 'book.step_staff', 'book.step_time', 'book.step_details', 'book.step_pay', 'book.any_staff', 'book.any_staff_hint',
  'book.no_slots', 'book.loading', 'book.change', 'book.name', 'book.phone', 'book.phone_hint', 'book.email', 'book.email_hint', 'book.note', 'book.note_hint', 'book.health_consent',
  'book.privacy', 'book.marketing', 'book.continue', 'book.confirm', 'book.summary', 'book.total', 'book.deposit_now', 'book.full_now',
  'book.rest_at_studio', 'book.deposit_why', 'book.pay_online', 'book.pay_online_hint', 'book.pay_studio', 'book.pay_studio_hint', 'book.policy_short',
  'book.err.slot_unavailable', 'book.err.payment_required', 'book.err.payment_method_unavailable', 'book.err.payment_unavailable',
  'book.err.generic', 'book.err.too_many', 'field.required', 'field.health_required', 'field.invalid', 'field.too_long', 'field.too_short',
  'services.min', 'hero.today', 'hero.tomorrow', 'book.morning', 'book.afternoon', 'book.evening',
  'book.first_day', 'book.first_day_go', 'book.none_soon', 'book.slots_failed', 'book.retry',
] as MsgKey[]).map((k) => [k, true]));

// --- JSON API ---------------------------------------------------------------
function paused(ctx: Ctx): Reply {
  return jsonReply({error:'bookings_paused',message:t(ctx.locale,'book.err.paused')},409,{'cache-control':'no-store'});
}

export async function apiSlots(ctx: Ctx): Promise<Reply> {
  if (await bookingsPaused(ctx.tenant!.id)) return paused(ctx);
  const tenant = ctx.tenant!;
  const serviceId = ctx.query.get('service');
  const date = ctx.query.get('date');
  const staffId = ctx.query.get('staff');
  if (!isUuid(serviceId) || !isDateStr(date) || (staffId && !isUuid(staffId))) throw new HttpError(400, 'Invalid query');
  await enforceRateLimit(`slots:${ctx.ip}`, 120, 60);
  const r = await getSlots(tenant, serviceId, date, staffId || null);
  if (!r) throw new HttpError(404, 'Service not found');
  return jsonReply({
    date,
    slots: r.slots.map((s) => ({ start: s.start.toISOString(), label: formatTime(s.start, tenant.timezone, ctx.locale), staff: s.staffIds })),
  }, 200, { 'cache-control': 'no-store' });
}

/** How far ahead the booking page looks for the first day with a free time. */
const NEXT_DAY_SCAN = 62;

/** Days in a range that have at least one slot (calendar dots). */
export async function apiDays(ctx: Ctx): Promise<Reply> {
  if (await bookingsPaused(ctx.tenant!.id)) return paused(ctx);
  const tenant = ctx.tenant!;
  const serviceId = ctx.query.get('service');
  const from = ctx.query.get('from');
  const staffId = ctx.query.get('staff');
  if (!isUuid(serviceId) || !isDateStr(from) || (staffId && !isUuid(staffId))) throw new HttpError(400, 'Invalid query');
  await enforceRateLimit(`days:${ctx.ip}`, 60, 60);
  const days: string[] = [];
  const today = localDateStr(new Date(), tenant.timezone);
  const last = addDays(today, tenant.max_advance_days);
  let d = from < today ? today : from;
  // ?next=1: only the first day with a free time, from that date on (the
  // booking page opens on it, and offers it when the chosen day is full).
  if (ctx.query.get('next') === '1') {
    for (let i = 0; i < NEXT_DAY_SCAN && d <= last; i++, d = addDays(d, 1)) {
      const r = await getSlots(tenant, serviceId, d, staffId || null);
      if (!r) throw new HttpError(404, 'Service not found');
      if (r.slots.length) return jsonReply({ from, next: d }, 200, { 'cache-control': 'no-store' });
    }
    return jsonReply({ from, next: null }, 200, { 'cache-control': 'no-store' });
  }
  for (let i = 0; i < 14 && d <= last; i++, d = addDays(d, 1)) {
    const r = await getSlots(tenant, serviceId, d, staffId || null);
    if (r && r.slots.length) days.push(d);
  }
  return jsonReply({ from, days });
}

const ERROR_KEYS: Record<string, MsgKey> = {
  bookings_paused: 'book.err.paused',
  slot_unavailable: 'book.err.slot_unavailable',
  payment_required: 'book.err.payment_required',
  payment_method_unavailable: 'book.err.payment_method_unavailable',
  payment_gateway_error: 'book.err.payment_unavailable',
  payment_not_configured: 'book.err.payment_unavailable',
};

export async function apiCreateBooking(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  checkSameOrigin(ctx);
  await enforceRateLimit(`book:${ctx.ip}`, 8, 600).catch(() => { throw new HttpError(429, t(ctx.locale, 'book.err.too_many')); });
  if (await bookingsPaused(tenant.id)) return paused(ctx);
  const body = await readBody(ctx);
  // Bots fill every field; people never see this one.
  if (typeof body.website === 'string' && body.website !== '') return jsonReply({ error: 'generic', message: t(ctx.locale, 'book.err.generic') }, 400);

  const errs = new FieldErrors();
  const l = oneOf(body, 'locale', ['pt', 'en'] as const, errs, ctx.locale);
  const serviceId = typeof body.service === 'string' && isUuid(body.service) ? body.service : null;
  const staffId = typeof body.staff === 'string' && isUuid(body.staff) ? body.staff : null;
  const startStr = typeof body.start === 'string' ? body.start : '';
  const start = new Date(startStr);
  const name = str(body, 'name', errs, { min: 2, max: 80 });
  const phone = phoneField(body, 'phone', errs);
  const email = emailField(body, 'email', errs, true); // confirmations and reminders go by email
  const note = str(body, 'note', errs, { max: 600, required: false });
  if (!bool(body, 'privacy')) errs.add('privacy', 'required');
  // The note may hold health details: art. 9 GDPR needs explicit consent.
  const healthConsent = bool(body, 'health');
  if (note && !healthConsent) errs.add('health', 'health_required');
  const payment = oneOf(body, 'payment', ['online', 'studio', 'none'] as const, errs, 'none');
  if (!serviceId || Number.isNaN(start.getTime())) return jsonReply({ error: 'slot_unavailable', message: t(l, 'book.err.slot_unavailable') }, 400);
  if (!errs.ok) {
    return jsonReply({ error: 'fields', fields: Object.fromEntries(Object.entries(errs.errors).map(([k, v]) => [k, t(l, `field.${v}` as MsgKey)])) }, 422);
  }

  try {
    const created = await createBooking(tenant, {
      serviceId, staffId, start,
      customer: { name, phone, email, locale: l, note, marketingConsent: bool(body, 'marketing'), healthConsent },
      source: 'online',
      payment,
    });
    afterBookingCreated(tenant.id, created);
    const token = created.manageToken;
    const ref = created.booking.ref;
    const next = created.booking.status === 'confirmed'
      ? `/reserva/${ref}?t=${token}`
      : `/reserva/${ref}/pagamento?t=${token}${created.payment ? `&payment=${created.payment.id}` : ''}`;
    return jsonReply({ ref, status: created.booking.status, next, paymentUrl: created.payment?.payment_url ?? null }, 201);
  } catch (err) {
    if (err instanceof BookingError) {
      const key = ERROR_KEYS[err.code] ?? 'book.err.generic';
      return jsonReply({ error: err.code, message: t(l, key) }, 409);
    }
    throw err;
  }
}

// --- Payment page -----------------------------------------------------------
export async function bookingFromToken(ctx: Ctx): Promise<BookingView> {
  const ref = ctx.params.ref?.toUpperCase() ?? '';
  const token = ctx.query.get('t');
  if (!/^[A-Z0-9]{6}$/.test(ref)) throw new HttpError(404, t(ctx.locale, 'booking.not_found'));
  const b = await bookingView(ctx.tenant!.id, { ref });
  if (!b || !checkManageToken(b.id, token)) throw new HttpError(404, t(ctx.locale, 'booking.not_found'));
  return b;
}

export function whenLabel(ctx: Ctx, b: Pick<BookingView, 'starts_at'>): string {
  const tz = ctx.tenant!.timezone;
  return `${formatDateLong(b.starts_at, tz, ctx.locale)}, ${formatTime(b.starts_at, tz, ctx.locale)}`;
}

export async function paymentPage(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const tz = tenant.timezone;
  let b = await bookingFromToken(ctx);
  const token = ctx.query.get('t') ?? '';
  const result = ctx.query.get('result');
  const requested = ctx.query.get('payment');
  const pick = (list: PaymentRow[]) => list.find((x) => x.id === requested) ?? list.find((x) => x.status === 'pending') ?? list[0];
  let p = pick(await paymentsForBooking(b.id));

  // Back from the checkout page: act on it now instead of waiting for the webhook.
  // "Back"/cancel closes the checkout and frees the slot straight away.
  if (b.status === 'pending_payment' && p?.status === 'pending' && (result === 'cancel' || result === 'success')) {
    try {
      if (result === 'cancel') await abandonCheckout(tenant, p);
      else await refreshPayment(tenant, p);
    } catch (err) {
      log.warn('checkout return failed', { tenant: tenant.slug, payment: p.id, err });
    }
    b = (await bookingView(tenant.id, { id: b.id }))!;
    p = pick(await paymentsForBooking(b.id));
  }
  if (b.status === 'confirmed' || b.status === 'completed') return redirect(`/reserva/${b.ref}?t=${encodeURIComponent(token)}`);

  const again = `/marcar?servico=${b.service_id}&terapeuta=${b.staff_id}&data=${localDateStr(b.starts_at, tz)}&hora=${encodeURIComponent(b.starts_at.toISOString())}`;
  const until = (d: Date | null) => (d ? `${formatDateLong(d, tz, l)}, ${formatTime(d, tz, l)}` : '');
  let state: 'closed' | 'confirming' | 'open';
  let panel;
  if (b.status !== 'pending_payment') {
    state = 'closed';
    const left = b.cancel_reason === 'payment_cancelled';
    panel = html`<div class="pay-panel" data-state="closed">
      <h1>${t(l, left ? 'pay.cancelled_title' : 'pay.expired')}</h1>
      ${left ? html`<p>${t(l, 'pay.cancelled_body')}</p>` : ''}
      <p><a class="btn" href="${again}">${t(l, 'pay.choose_again')}</a></p>
    </div>`;
  } else if (result === 'success') {
    state = 'confirming';
    panel = html`<div class="pay-panel" data-state="confirming">
      <h1>${t(l, 'pay.confirming_title')}</h1>
      <p>${t(l, 'pay.confirming_body')}</p>
      <div class="spinner" aria-hidden="true"></div>
    </div>`;
  } else {
    state = 'open';
    panel = html`<div class="pay-panel" data-state="open">
      <h1>${t(l, 'pay.waiting_title')}</h1>
      <p>${t(l, 'pay.waiting_body', { until: until(b.hold_expires_at) })}</p>
      ${p?.checkout_url && p.status === 'pending' ? html`<p><a class="btn" href="${p.checkout_url}">${t(l, 'pay.continue')}</a></p>` : ''}
    </div>`;
  }

  const data = {
    state,
    statusUrl: `/api/reserva/${b.ref}/estado?t=${encodeURIComponent(token)}`,
    doneUrl: `/reserva/${b.ref}?t=${encodeURIComponent(token)}`,
  };
  const body = html`<section class="section pay" aria-live="polite">
    ${panel}
    <aside class="pay-summary">
      <p><strong>${lget({ name_pt: b.service_name_pt, name_en: b.service_name_en }, 'name', l)}</strong></p>
      <p>${whenLabel(ctx, b)}</p>
      <p>${t(l, 'booking.with')} ${b.staff_name}</p>
      <p class="muted">${t(l, 'booking.ref')} ${b.ref}</p>
    </aside>
    <script type="application/json" id="pay-data">${jsonForScript(data)}</script>
  </section>`;
  return htmlReply(sitePage(ctx, { title: `${t(l, 'book.step_pay')} | ${tenant.name}`, body, scripts: ['/static/js/payment.js'], noindex: true }));
}

/** Polled by the payment page. Also asks Stripe now and then, in case a webhook is late. */
export async function apiBookingStatus(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  const b = await bookingFromToken(ctx);
  await enforceRateLimit(`status:${ctx.ip}`, 120, 60);
  let payments = await paymentsForBooking(b.id);
  const pending = payments.find((p) => p.status === 'pending' && p.provider === 'stripe');
  if (pending && b.status === 'pending_payment') {
    const last = pending.last_checked_at ? new Date(pending.last_checked_at).getTime() : 0;
    if (Date.now() - last > 5_000) {
      try { await refreshPayment(tenant, pending); } catch { /* the webhook or the reconcile job will catch up */ }
      payments = await paymentsForBooking(b.id);
    }
  }
  const fresh = await bookingView(tenant.id, { id: b.id });
  const latest = payments[0];
  return jsonReply({
    booking: fresh?.status ?? b.status,
    payment: latest ? { id: latest.id, method: latest.method, status: latest.status } : null,
    holdExpiresAt: fresh?.hold_expires_at ?? null,
  });
}

// --- Manage booking page --------------------------------------------------
export async function manageBookingPage(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const b = await bookingFromToken(ctx);
  if (b.status === 'pending_payment') return redirect(`/reserva/${b.ref}/pagamento?t=${encodeURIComponent(ctx.query.get('t') ?? '')}`);
  const token = ctx.query.get('t') ?? '';
  const c = tenant.content;
  const where = homeVisitText(c, l) ?? (c.address ? `${tenant.name}, ${c.address}` : '');
  const titleKey: MsgKey = b.status === 'confirmed' ? 'booking.confirmed_title' : b.status === 'cancelled' ? 'booking.cancelled_title' : 'booking.completed_title';
  const canCancel = canCustomerCancel(tenant, b);
  const remaining = Math.max(0, b.price_cents - b.paid_cents);
  const wa = whatsappLink(c.whatsapp, `${l === 'en' ? 'Hello, about my booking' : 'Olá, sobre a minha marcação'} ${b.ref}`);
  const justCancelled = ctx.query.get('cancelado') === '1';
  const [payments, refunds] = await Promise.all([paymentsForBooking(b.id), refundsForBooking(b.id)]);
  // Cancelling online is only possible inside the window, and is always refunded.
  const refundOnCancel = payments.reduce((sum, p) => sum + refundableCents(p, refunds), 0);
  const refundText = (r: RefundRow): string => {
    const amount = formatMoney(r.amount_cents, l);
    if (r.status === 'succeeded') return t(l, 'booking.refund_done', { amount, date: formatDayMonth(r.updated_at, tenant.timezone, l) });
    if (r.status === 'failed') return t(l, 'booking.refund_failed', { amount });
    return t(l, 'booking.refund_pending', { amount });
  };

  const body = html`<section class="section ticket-wrap">
    <article class="ticket" data-status="${b.status}">
      <h1>${justCancelled ? t(l, 'booking.cancelled_ok') : ctx.query.get('alterado') === '1' && b.status === 'confirmed' ? t(l, 'booking.moved_ok') : t(l, titleKey)}</h1>
      <dl class="ticket-facts">
        <div><dt>${tb(l, tenant.business_type, 'book.step_service')}</dt><dd>${lget({ name_pt: b.service_name_pt, name_en: b.service_name_en }, 'name', l)}, ${b.duration_min} ${t(l, 'services.min')}</dd></div>
        <div><dt>${t(l, 'booking.when')}</dt><dd>${whenLabel(ctx, b)}</dd></div>
        <div><dt>${t(l, 'booking.with')}</dt><dd>${b.staff_name}</dd></div>
        ${where ? html`<div><dt>${t(l, 'booking.where')}</dt><dd>${where}</dd></div>` : ''}
        ${b.paid_cents > 0 ? html`<div><dt>${t(l, 'booking.paid')}</dt><dd>${formatMoney(b.paid_cents, l)}</dd></div>` : ''}
        ${refunds.filter((r) => r.status !== 'canceled').map((r) => html`<div><dt>${t(l, 'booking.refund')}</dt><dd>${refundText(r)}</dd></div>`)}
        ${b.status === 'confirmed' && remaining > 0 ? html`<div><dt>${t(l, 'booking.due_on_day')}</dt><dd>${formatMoney(remaining, l)}</dd></div>` : ''}
        <div><dt>${t(l, 'booking.ref')}</dt><dd class="ticket-ref">${b.ref}</dd></div>
      </dl>
      ${b.status === 'confirmed' ? html`<div class="ticket-actions">
        <a class="btn" href="/reserva/${b.ref}/calendario.ics?t=${token}">${t(l, 'booking.add_calendar')}</a>
        ${canCancel ? html`<a class="btn btn-quiet" href="/reserva/${b.ref}/alterar?t=${token}">${t(l, 'booking.move')}</a>` : ''}
        ${canCancel
          ? html`<form method="post" action="/reserva/${b.ref}/cancelar?t=${token}" class="cancel-form" data-confirm="${refundOnCancel > 0 ? t(l, 'booking.cancel_confirm_refund', { amount: formatMoney(refundOnCancel, l) }) : t(l, 'booking.cancel_confirm')}">
              <button class="btn btn-quiet" type="submit">${t(l, 'booking.cancel')}</button></form>`
          : html`<p class="muted">${t(l, 'booking.cancel_too_late', { hours: tenant.cancel_window_hours })}</p>`}
      </div>` : ''}
      ${b.status === 'cancelled' ? html`<p><a class="btn" href="/marcar">${t(l, 'pay.book_again')}</a></p>` : ''}
    </article>
    <p class="ticket-contact">${t(l, 'booking.contact')}: ${c.phone ? html`<a href="tel:${c.phone.replace(/\s/g, '')}">${displayPhone(c.phone)}</a>` : ''} ${wa ? html`<a href="${wa}" rel="noopener" target="_blank">WhatsApp</a>` : ''}</p>
  </section>`;
  return htmlReply(sitePage(ctx, { title: `${b.ref} | ${tenant.name}`, body, scripts: ['/static/js/manage.js'], noindex: true }));
}

export async function cancelByCustomer(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  checkSameOrigin(ctx);
  const b = await bookingFromToken(ctx);
  const token = ctx.query.get('t') ?? '';
  if (!canCustomerCancel(tenant, b)) return redirect(`/reserva/${b.ref}?t=${encodeURIComponent(token)}`);
  await cancelAndRefund(tenant, b.id, 'customer', { refund: true });
  return redirect(`/reserva/${b.ref}?t=${encodeURIComponent(token)}&cancelado=1`);
}

/** .ics file so the customer can add the appointment to any calendar app. */
export async function bookingIcs(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  const b = await bookingFromToken(ctx);
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s: string) => s.replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, '\\n');
  const title = `${lget({ name_pt: b.service_name_pt, name_en: b.service_name_en }, 'name', b.locale)} | ${tenant.name}`;
  // Home visits have no LOCATION: calendar apps would offer directions to the
  // business's address or the middle of the town. The description says it instead.
  const visit = homeVisitText(tenant.content, b.locale);
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${config.platformName}//PT`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${b.id}@reservo`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(b.starts_at)}`,
    `DTEND:${stamp(b.ends_at)}`,
    `SUMMARY:${esc(title)}`,
    ...(visit ? [] : [`LOCATION:${esc([tenant.content.address, tenant.content.city].filter(Boolean).join(', '))}`]),
    `DESCRIPTION:${esc(`${b.staff_name}. ${b.ref}${visit ? `\n${visit}` : ''}`)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', `DESCRIPTION:${esc(title)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
  return { status: 200, headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `attachment; filename="${b.ref}.ics"`, 'cache-control': 'no-store' }, body: ics };
}

export type { PaymentRow };
