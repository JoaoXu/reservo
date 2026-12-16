// The customer moves their booking (redesign phase 7), from the link in their
// confirmation: /reserva/:ref/alterar?t=<token>. Days with free times, then
// the times of the chosen day, then a confirmation («Mudar de … para …?»).
// Server-rendered, works without JavaScript. The move itself is
// rescheduleBooking (same rules as the booking page, payment kept).
import { html } from '../lib/html.ts';
import { t, loc } from '../lib/i18n.ts';
import { addDays, formatDateLong, formatMoney, formatTime, localDateStr } from '../lib/time.ts';
import { log } from '../lib/log.ts';
import { checkSameOrigin, htmlReply, readBody, redirect, type Ctx, type Reply } from '../http/core.ts';
import { canCustomerCancel, getSlots, type BookingView } from '../domain/bookings.ts';
import { RescheduleError, rescheduleBooking } from '../domain/reschedule.ts';
import { notifyMoved } from '../domain/notify.ts';
import { sitePage } from './layout.ts';
import { bookingFromToken } from './booking.ts';

/** «seg., 14 dez.»: short enough for a row of days on a phone. */
const shortDay = (date: string, l: string) => new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : 'pt-PT', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));

/** Days scanned for free times. */
const DAYS = 21;

/** The window of days shown: from `from`, never before today or after the booking horizon. */
async function freeDays(ctx: Ctx, b: BookingView, any: boolean, from: string): Promise<{ date: string; starts: Date[] }[]> {
  const tenant = ctx.tenant!;
  const last = addDays(localDateStr(new Date(), tenant.timezone), tenant.max_advance_days);
  const days = Array.from({ length: DAYS }, (_, i) => addDays(from, i)).filter((d) => d <= last);
  const found = await Promise.all(days.map(async (date) => {
    const r = await getSlots(tenant, b.service_id, date, any ? null : b.staff_id, { excludeBookingId: b.id });
    return { date, starts: (r?.slots ?? []).map((s) => s.start).filter((s) => s.getTime() !== b.starts_at.getTime()) };
  }));
  return found.filter((d) => d.starts.length);
}

function page(ctx: Ctx, b: BookingView, body: ReturnType<typeof html>, status = 200): Reply {
  return htmlReply(sitePage(ctx, { title: `${t(ctx.locale, 'booking.move')} | ${ctx.tenant!.name}`, body, noindex: true }), status);
}

/** GET /reserva/:ref/alterar?t=&dia=&hora=&qualquer= */
export async function reschedulePage(ctx: Ctx, error = ''): Promise<Reply> {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const b = await bookingFromToken(ctx);
  const token = ctx.query.get('t') ?? '';
  const q = (extra: string) => `/reserva/${b.ref}/alterar?t=${encodeURIComponent(token)}${extra}`;
  const back = `/reserva/${b.ref}?t=${encodeURIComponent(token)}`;
  const tz = tenant.timezone;
  const when = (d: Date) => `${formatDateLong(d, tz, l)}, ${formatTime(d, tz, l)}`;
  if (b.status !== 'confirmed' || !canCustomerCancel(tenant, b)) {
    return page(ctx, b, html`<section class="section ticket-wrap"><article class="ticket">
      <h1>${t(l, 'booking.move')}</h1><p>${t(l, 'booking.move_too_late', { hours: tenant.cancel_window_hours })}</p>
      <p><a class="btn btn-quiet" href="${back}">${t(l, 'booking.move_back')}</a></p></article></section>`, 409);
  }
  const any = ctx.query.get('qualquer') === '1';
  const anyQ = any ? '&qualquer=1' : '';
  const service = loc({ name_pt: b.service_name_pt, name_en: b.service_name_en }, 'name', l);

  const today = localDateStr(new Date(), tz);
  const horizon = addDays(today, tenant.max_advance_days);
  const isDay = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= today && v <= horizon;
  const asked = ctx.query.get('dia');
  const desde = ctx.query.get('desde');
  const from = isDay(desde) ? desde : isDay(asked) && asked > addDays(today, DAYS - 1) ? asked : today;
  const fromQ = from !== today ? `&desde=${from}` : '';

  // Step 3: confirm the chosen time.
  const hora = ctx.query.get('hora');
  const chosen = hora && !Number.isNaN(Date.parse(hora)) ? new Date(hora) : null;
  if (chosen && !error) {
    // Moving inside the cancellation window is allowed, but it's the last change they can make online: say so first.
    const locksOnline = !canCustomerCancel(tenant, { status: b.status, starts_at: chosen });
    const hours = tenant.cancel_window_hours;
    return page(ctx, b, html`<section class="section ticket-wrap"><article class="ticket">
      <h1>${t(l, 'booking.move')}</h1>
      <p class="move-confirm">${t(l, 'booking.move_confirm', { from: when(b.starts_at), to: when(chosen) })}</p>
      <p class="muted">${service}${b.paid_cents > 0 ? html`. ${t(l, 'booking.move_paid', { amount: formatMoney(b.paid_cents, l) })}` : ''}</p>
      ${locksOnline ? html`<p class="notice">${l === 'en'
        ? `Please note: the new time is less than ${hours} h away. Once you confirm, you won’t be able to change or cancel this booking online. If you need to, please contact us directly.`
        : `Atenção: o novo horário é daqui a menos de ${hours} h. Depois de confirmar, já não poderá alterar nem cancelar esta marcação online. Se precisar de o fazer, contacte-nos diretamente.`}</p>` : ''}
      <form method="post" action="${q(`&dia=${localDateStr(chosen, tz)}${anyQ}${fromQ}`)}" class="ticket-actions">
        <input type="hidden" name="start" value="${chosen.toISOString()}">${any ? html`<input type="hidden" name="qualquer" value="1">` : ''}
        <button class="btn" type="submit">${t(l, 'booking.move_do')}</button>
        <a class="btn btn-quiet" href="${q(`&dia=${localDateStr(chosen, tz)}${anyQ}${fromQ}`)}">${t(l, 'booking.move_other')}</a>
      </form></article></section>`);
  }

  // Steps 1 and 2: a free day, then a time. The window of days pages forward («Mais dias»);
  // a day asked for outside it opens its own window.
  const days = await freeDays(ctx, b, any, from);
  const day = days.find((d) => d.date === asked) ?? days[0];
  const selection = (day ? '&dia=' + day.date : '') + fromQ;
  const body = html`<section class="section ticket-wrap"><article class="ticket move">
    <h1>${t(l, 'booking.move_title')}</h1>
    <p class="muted">${t(l, 'booking.move_now', { service, when: when(b.starts_at) })} ${any ? '' : t(l, 'booking.move_with', { staff: b.staff_name })}</p>
    ${error ? html`<p class="notice notice-error" role="alert">${error}</p>` : ''}
    ${days.length ? html`
      <nav class="move-days" aria-label="${t(l, 'booking.move_title')}">${days.map((d) => html`<a href="${q(`&dia=${d.date}${anyQ}${fromQ}`)}" ${d === day ? html`aria-current="date"` : ''}>${shortDay(d.date, l)}</a>`)}</nav>
      <ul class="move-times">${day.starts.map((s) => html`<li><a href="${q(`&dia=${day.date}&hora=${encodeURIComponent(s.toISOString())}${anyQ}${fromQ}`)}">${formatTime(s, tz, l)}</a></li>`)}</ul>`
    : html`<p>${t(l, 'booking.move_none', { days: DAYS })}</p>`}
    <p class="move-pages">${from > today ? html`<a href="${q(`&desde=${addDays(from, -DAYS) < today ? today : addDays(from, -DAYS)}${anyQ}`)}">${t(l, 'booking.move_earlier')}</a>` : ''}
      ${addDays(from, DAYS) <= horizon ? html`<a href="${q(`&desde=${addDays(from, DAYS)}${anyQ}`)}">${t(l, 'booking.move_later')}</a>` : ''}</p>
    <p class="move-more">${any ? html`<a href="${q(selection)}">${t(l, 'booking.move_same', { staff: b.staff_name })}</a>` : html`<a href="${q('&qualquer=1' + selection)}">${t(l, 'booking.move_any')}</a>`}</p>
    <p><a class="btn btn-quiet" href="${back}">${t(l, 'booking.move_back')}</a></p>
  </article></section>`;
  return page(ctx, b, body, error ? 409 : 200);
}

/** POST /reserva/:ref/alterar?t= */
export async function rescheduleSubmit(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const b = await bookingFromToken(ctx);
  const token = ctx.query.get('t') ?? '';
  const body = await readBody(ctx);
  const start = new Date(String(body.start ?? ''));
  if (Number.isNaN(start.getTime())) return reschedulePage(ctx, t(l, 'booking.move_taken'));
  try {
    const moved = await rescheduleBooking(tenant, b.id, start, { by: 'customer', anyStaff: body.qualquer === '1' });
    await notifyMoved(tenant.id, b.id, moved.from, 'customer').catch((err) => log.warn('move messages failed', { tenant: tenant.slug, err }));
    return redirect(`/reserva/${b.ref}?t=${encodeURIComponent(token)}&alterado=1`);
  } catch (err) {
    if (!(err instanceof RescheduleError)) throw err;
    if (err.code === 'too_late' || err.code === 'not_movable') return reschedulePage(ctx);
    return reschedulePage(ctx, t(l, 'booking.move_taken'));
  }
}
