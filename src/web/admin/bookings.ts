import { sql } from '../../db.ts';
import { html, raw, type SafeHtml } from '../../lib/html.ts';
import { loc, t, refundFailureText, tb, type Locale } from '../../lib/i18n.ts';
import { addDays, formatDateLong, formatDayMonth, formatMoney, formatTime, hhmmToMinutes, isDateStr, localDateStr, minutesToHHMM, toLocalParts, weekdayOf, zonedToUtc } from '../../lib/time.ts';
import { FieldErrors, bool, email as emailField, euros, isUuid, oneOf, phone as phoneField, str, uuid } from '../../lib/validate.ts';
import { HttpError, htmlReply, jsonReply, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import {
  BookingError, bookingView, createBooking, getSlots, listServices, listStaff, manageTokenFor, manageUrl,
  paymentsForBooking, setBookingStatus, type BookingView,
} from '../../domain/bookings.ts';
import { onlinePaymentsOn } from '../../domain/payments/index.ts';
import { tenantBaseUrl } from '../../domain/tenants.ts';
import { afterBookingCreated, cancelAndRefund, settleAtDesk } from '../../domain/events.ts';
import { RefundError, refundableCents, refundsForBooking, requestRefund, type RefundRow } from '../../domain/payments/refunds.ts';
import { notifyConfirmed } from '../../domain/notify.ts';
import { whatsappLink } from '../layout.ts';
import { adminPage, csrfField, fieldError, flashFrom, staffWord, tr } from './layout.ts';
import { studioHours } from '../site.ts';
import { draftReminder } from './site.ts';
import { onboardingChecklist } from './onboarding.ts';

const STATUS: Record<string, [string, string]> = {
  pending_payment: ['A aguardar pagamento', 'Awaiting payment'],
  confirmed: ['Confirmada', 'Confirmed'],
  cancelled: ['Cancelada', 'Cancelled'],
  completed: ['Concluída', 'Completed'],
  no_show: ['Faltou', 'No-show'],
};
export const METHOD: Record<string, [string, string]> = {
  online: ['Pagamento online', 'Online payment'], mbway: ['MB WAY', 'MB WAY'], multibanco: ['Multibanco', 'Multibanco'], card: ['Cartão online', 'Card online'],
  cash: ['Numerário', 'Cash'], card_terminal: ['Terminal (TPA)', 'Card terminal'], transfer: ['Transferência', 'Bank transfer'],
};
const PSTATUS: Record<string, [string, string]> = {
  pending: ['Pendente', 'Pending'], paid: ['Pago', 'Paid'], failed: ['Falhou', 'Failed'], expired: ['Expirou', 'Expired'], refunded: ['Devolvido', 'Refunded'],
};

export function statusBadge(status: string, l: Locale): SafeHtml {
  const s = STATUS[status] ?? [status, status];
  return html`<span class="badge badge-${status}">${tr(l, s[0], s[1])}</span>`;
}

export function serviceName(b: { service_name_pt: string; service_name_en: string }, l: Locale): string {
  return loc({ name_pt: b.service_name_pt, name_en: b.service_name_en }, 'name', l);
}

// --- Agenda (day view) -----------------------------------------------------
export async function agenda(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const tz = tenant.timezone;
  const today = localDateStr(new Date(), tz);
  const date = isDateStr(ctx.query.get('date')) ? ctx.query.get('date')! : today;
  const from = zonedToUtc(date, 0, tz), to = zonedToUtc(date, 1440, tz);
  const wd = weekdayOf(date);
  const monday = addDays(date, -((wd + 6) % 7));
  const grid = ctx.query.get('view') === 'grid';
  const dateLink = (day: string) => `/admin?date=${day}${grid ? '&view=grid' : ''}`;
  const [staff, rows, hours, counts] = await Promise.all([
    listStaff(tenant.id),
    sql<BookingView[]>`
      select b.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email, st.name as staff_name,
             sv.name_pt as service_name_pt, sv.name_en as service_name_en, sv.duration_min
      from bookings b join customers c on c.id = b.customer_id join staff st on st.id = b.staff_id join services sv on sv.id = b.service_id
      where b.tenant_id = ${tenant.id} and b.starts_at >= ${from} and b.starts_at < ${to}
        and b.status in ('pending_payment','confirmed','completed','no_show')
      order by b.starts_at`,
    studioHours(tenant.id),
    sql<{ day: string; n: number }[]>`
      select (starts_at at time zone ${tz})::date::text as day, count(*)::int as n
      from bookings where tenant_id = ${tenant.id} and status <> 'cancelled'
      and starts_at >= ${zonedToUtc(monday, 0, tz)} and starts_at < ${zonedToUtc(addDays(monday, 7), 0, tz)}
      group by 1`,
  ]);

  // Visible range: studio hours for the day, stretched to fit any booking.
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    const n = counts.find(c => c.day === day)?.n ?? 0;
    const label = formatDateLong(zonedToUtc(day, 12 * 60, tz), tz, l);
    const count = tr(l, n === 1 ? 'marcação' : 'marcações', n === 1 ? 'booking' : 'bookings');
    return html`<a href="${dateLink(day)}" aria-label="${label}, ${n} ${count}" ${day === date ? html`aria-current="date"` : ''}
      class="${day === today ? 'is-today' : ''}"><span>${label.slice(0, 3)}</span><strong>${Number(day.slice(-2))}</strong>
      <small>${n || '–'}</small></a>`;
  });
  const h = hours.get(wd) ?? { start: 9 * 60, end: 20 * 60 };
  let startMin = Math.floor(h.start / 60) * 60, endMin = Math.ceil(h.end / 60) * 60;
  const minuteOf = (d: Date) => { const p = toLocalParts(d, tz); return p.hour * 60 + p.minute; };
  for (const b of rows) {
    startMin = Math.min(startMin, Math.floor(minuteOf(b.starts_at) / 60) * 60);
    endMin = Math.max(endMin, Math.ceil((minuteOf(b.starts_at) + b.duration_min) / 60) * 60);
  }
  const span = Math.max(60, endMin - startMin);
  const pxPerMin = 1.4;
  // Include inactive professionals with existing appointments.
  const columns = new Map(staff.map(s => [s.id, s.name]));
  for (const b of rows) columns.set(b.staff_id, b.staff_name);

  // Positions go in a nonce'd style block, since the CSP forbids inline style attributes.
  const rules: string[] = [`.desk-grid .agenda{grid-template-columns:48px repeat(${columns.size || 1},minmax(166px,1fr))}`,`.agenda-col .agenda-track{height:${Math.round(span * pxPerMin)}px}`];
  rows.forEach((b, i) => {
    rules.push(`#ag-${i}{top:${Math.round((minuteOf(b.starts_at) - startMin) * pxPerMin)}px;height:${Math.max(28, Math.round(b.duration_min * pxPerMin) - 2)}px}`);
  });
  const hourMarks: SafeHtml[] = [];
  for (let m = startMin; m <= endMin; m += 60) {
    const i = hourMarks.length;
    rules.push(`#hr-${i}{top:${Math.round((m - startMin) * pxPerMin)}px}`);
    hourMarks.push(html`<span class="agenda-hour" id="hr-${i}">${minutesToHHMM(m)}</span>`);
  }

  const dayTotal = rows.filter((b) => b.status !== 'no_show').reduce((s, b) => s + b.price_cents, 0);
  const [reminder, checklist, next] = await Promise.all([draftReminder(ctx), onboardingChecklist(ctx),
    // An empty day points to the next one with bookings.
    rows.length ? Promise.resolve([]) : sql<{ starts_at: Date; customer_name: string; service_name_pt: string; service_name_en: string }[]>`
      select b.starts_at, c.name as customer_name, sv.name_pt as service_name_pt, sv.name_en as service_name_en
      from bookings b join customers c on c.id = b.customer_id join services sv on sv.id = b.service_id
      where b.tenant_id = ${tenant.id} and b.starts_at >= ${to} and b.status in ('pending_payment','confirmed') order by b.starts_at limit 1`]);
  const now = new Date();
  const upcoming = date === today ? rows.find((b) => b.ends_at > now && b.status === 'confirmed') : undefined;
  const digits = (p: string) => p.replace(/\D/g, '');
  // Phones: the day as a list in time order, with a call or a WhatsApp message one tap away.
  const dayList = html`<ol class="day-list" aria-label="${tr(l, 'Marcações do dia', 'The day’s bookings')}">${rows.length ? rows.map((b) => html`<li class="${b === upcoming ? 'is-next' : b.ends_at <= now ? 'is-past' : ''}">
      <span class="day-time"><strong>${formatTime(b.starts_at, tz, l)}</strong><span>${b.duration_min} min</span></span>
      <span class="day-main">
        <a class="day-who" href="/admin/bookings/${b.id}">${b.customer_name}</a>
        <span class="day-what">${serviceName(b, l)}${columns.size > 1 ? `, ${b.staff_name}` : ''}</span>
        <span class="day-meta">${statusBadge(b.status, l)} <strong>${formatMoney(b.price_cents, l)}</strong></span>
        <span class="day-actions"><a href="tel:${b.customer_phone}">${tr(l, 'Ligar', 'Call')}</a><a href="https://wa.me/${digits(b.customer_phone)}" rel="noopener" target="_blank">WhatsApp</a><a href="/admin/bookings/${b.id}">${tr(l, 'Abrir', 'Open')}</a></span>
      </span></li>`)
    : html`<li class="day-empty"><span class="day-main">
        <p><strong>${hours.has(wd) ? tr(l, 'Sem marcações neste dia.', 'No bookings this day.') : tr(l, 'Fechado neste dia.', 'Closed this day.')}</strong></p>
        ${next[0] ? html`<p class="muted">${tr(l, 'A seguir:', 'Next:')} <a href="/admin?date=${localDateStr(next[0].starts_at, tz)}">${formatDateLong(next[0].starts_at, tz, l)}, ${formatTime(next[0].starts_at, tz, l)}</a>, ${next[0].customer_name} (${serviceName(next[0], l)})</p>` : ''}
      </span></li>`}</ol>`;
  const body = html`${reminder}${checklist}
<header class="adm-head">
  <h1>${tr(l, 'Agenda', 'Schedule')}</h1>
  ${ctx.bookingsPaused ? '' : html`<a class="btn" href="/admin/bookings/new?date=${date}"><span aria-hidden="true">＋</span> ${tr(l, 'Nova marcação', 'New booking')}</a>`}
</header>
<section class="desk-week">
  <form class="day-nav" method="get" action="/admin">
    ${grid ? html`<input type="hidden" name="view" value="grid">` : ''}
    <a class="week-arrow" href="${dateLink(addDays(date, -7))}" aria-label="${tr(l, 'Semana anterior', 'Previous week')}">‹</a>
    <a class="week-arrow" href="${dateLink(addDays(date, 7))}" aria-label="${tr(l, 'Semana seguinte', 'Next week')}">›</a>
    <a class="week-today" href="${dateLink(today)}">${tr(l, 'Hoje', 'Today')}</a>
    <input type="date" name="date" value="${date}" aria-label="${tr(l, 'Escolher dia', 'Pick a day')}" class="js-autosubmit">
    <noscript><button type="submit">${tr(l, 'Ir', 'Go')}</button></noscript>
  </form>
  <nav class="week-days" aria-label="${tr(l, 'Semana', 'Week')}">${week}</nav>
</section>
<div class="desk-line">
  <div><h2>${formatDateLong(from, tz, l)}</h2>
  <p>${rows.length} ${tr(l, rows.length === 1 ? 'marcação' : 'marcações', rows.length === 1 ? 'booking' : 'bookings')} · ${tr(l, 'Valor previsto', 'Expected value')} ${formatMoney(dayTotal, l)}</p></div>
  <nav class="desk-switch" aria-label="${tr(l, 'Vista', 'View')}">
    <a href="/admin?date=${date}" ${!grid ? html`aria-current="page"` : ''}>${tr(l, 'Lista', 'List')}</a>
    <a href="/admin?date=${date}&view=grid" ${grid ? html`aria-current="page"` : ''}>${tr(l, 'Equipa', 'Team')}</a>
  </nav>
</div>
${raw(`<style nonce="${ctx.nonce}">${rules.join('')}</style>`)}
${columns.size && (!grid || !rows.length) ? dayList : ''}
${columns.size ? grid && rows.length ? html`<div class="desk-grid"><div class="agenda">
  <div class="agenda-hours" aria-hidden="true"><div class="agenda-track">${hourMarks}</div></div>
  ${[...columns].map(([id, name]) => html`<section class="agenda-col" aria-label="${name}">
    <h2>${name}</h2>
    <div class="agenda-track">
      ${rows.map((b, i) => b.staff_id !== id ? '' : html`<a class="agenda-item status-${b.status}" id="ag-${i}" href="/admin/bookings/${b.id}">
        <span class="agenda-time">${formatTime(b.starts_at, tz, l)}–${formatTime(b.ends_at, tz, l)}</span>
        <span class="agenda-who">${b.customer_name}</span>
        <span class="agenda-what">${serviceName(b, l)}</span>
        ${b.status !== 'confirmed' ? statusBadge(b.status, l) : ''}
      </a>`)}
    </div>
  </section>`)}
</div></div>` : '' : html`<p class="empty">${tr(l, 'Adicione a equipa e o horário de trabalho para começar a receber marcações.', 'Add your team and their working hours to start taking bookings.')} <a href="/admin/team/new">${tr(l, 'Adicionar', 'Add')} ${staffWord(ctx).toLowerCase()}</a></p>`}`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Agenda', 'Agenda'), body, flash: flashFrom(ctx) }));
}

// --- Booking list ------------------------------------------------------------
export async function bookingList(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const tz = tenant.timezone;
  const view = oneOf({ v: ctx.query.get('v') ?? '' }, 'v', ['upcoming', 'pending', 'past', 'cancelled', 'all'] as const, new FieldErrors(), 'upcoming');
  const q = (ctx.query.get('q') ?? '').trim().slice(0, 60);
  const client = ctx.session!.role === 'owner' ? ctx.query.get('client') : null;
  const byClient = isUuid(client) ? sql`and b.customer_id = ${client}` : sql``;
  const page = Math.max(1, Math.min(100000, parseInt(ctx.query.get('p') ?? '', 10) || 1));
  const listUrl = (v: string, p = 1) => {
    const params = new URLSearchParams({ v });
    if (q) params.set('q', q);
    if (isUuid(client)) params.set('client', client);
    if (p > 1) params.set('p', String(p));
    return '/admin/bookings?' + params;
  };
  const filter = {
    all: sql`true`,
    upcoming: sql`b.starts_at >= now() and b.status = 'confirmed'`,
    pending: sql`b.status = 'pending_payment'`,
    past: sql`b.starts_at < now() and b.status in ('confirmed','completed','no_show')`,
    cancelled: sql`b.status = 'cancelled'`,
  }[view];
  const digits = /^[+()\d .-]+$/.test(q) ? q.replace(/\D/g, '') : '';
  const phone = digits ? sql`or c.phone like ${'%' + digits + '%'}` : sql``;
  const search = q ? sql`and (c.name ilike ${'%' + q.replace(/[%_\\]/g, '\\$&') + '%'} ${phone} or b.ref = ${q.toUpperCase()})` : sql``;
  const order = view === 'upcoming' || view === 'pending' ? sql`b.starts_at asc` : sql`b.starts_at desc`;
  const rows = await sql<BookingView[]>`
    select b.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email, st.name as staff_name,
           sv.name_pt as service_name_pt, sv.name_en as service_name_en, sv.duration_min
    from bookings b join customers c on c.id = b.customer_id join staff st on st.id = b.staff_id join services sv on sv.id = b.service_id
    where b.tenant_id = ${tenant.id} and ${filter} ${byClient} ${search}
    order by ${order}, b.id limit 51 offset ${(page - 1) * 50}`;

  const tabs: [typeof view, string, string][] = [
    ['upcoming', 'Próximas', 'Upcoming'], ['pending', 'Pendentes', 'Pending'],
    ['past', 'Passadas', 'Past'], ['cancelled', 'Canceladas', 'Cancelled'], ['all', 'Todas', 'All'],
  ];
  const body = html`
<header class="adm-head"><h1>${tr(l, 'Marcações', 'Bookings')}</h1>
  ${ctx.session!.role === 'owner' && !ctx.session!.impersonatedBy ? html`<a class="btn btn-quiet" href="/admin/faturacao">${tr(l, 'Faturação externa', 'External invoicing')}</a>` : ''}
  ${ctx.bookingsPaused ? '' : html`<a class="btn" href="/admin/bookings/new">${tr(l, 'Nova marcação', 'New booking')}</a>`}</header>
<nav class="tabs booking-tabs" aria-label="${tr(l, 'Filtro', 'Filter')}">
  ${tabs.map(([k, pt, en]) => html`<a href="${listUrl(k)}" ${view === k ? html`aria-current="page"` : ''}>${tr(l, pt, en)}</a>`)}
</nav>
<form class="search" method="get" action="/admin/bookings">
  <input type="hidden" name="v" value="${view}">
  ${isUuid(client) ? html`<input type="hidden" name="client" value="${client}">` : ''}
  <input type="search" name="q" value="${q}" placeholder="${tr(l, 'Nome, telemóvel ou código', 'Name, phone or code')}" aria-label="${tr(l, 'Procurar', 'Search')}">
  <button class="btn btn-quiet" type="submit">${tr(l, 'Procurar', 'Search')}</button>
</form>
${isUuid(client) ? html`<p><a href="/admin/customers?client=${client}">${tr(l, 'Perfil do cliente', 'Client profile')}</a> · <a href="/admin/bookings?v=${view}">${tr(l, 'Todos os clientes', 'All clients')}</a></p>` : ''}
${rows.length ? html`<ol class="desk-bookings">${rows.slice(0, 50).map(b => html`<li>
    <a href="/admin/bookings/${b.id}">
      <span><strong>${formatTime(b.starts_at, tz, l)}</strong><small>${formatDayMonth(b.starts_at, tz, l)} ${toLocalParts(b.starts_at, tz).year}</small></span>
      <span><strong>${b.customer_name}</strong><small>${b.customer_phone}</small></span>
      <span>${serviceName(b, l)}<small>${b.staff_name}</small></span>
      ${statusBadge(b.status, l)}
      <strong>${formatMoney(b.price_cents, l)}</strong>
    </a></li>`)}</ol>` : html`<p class="empty">${q ? tr(l, 'Nenhuma marcação encontrada.', 'No bookings found.') : tr(l, 'Ainda não há marcações aqui.', 'No bookings here yet.')}</p>`}
${page > 1 || rows.length > 50 ? html`<p class="actions-row">
  ${page > 1 ? html`<a class="btn btn-quiet" href="${listUrl(view, page - 1)}" rel="prev">${tr(l,'Anterior','Previous')}</a>` : ''}
  ${rows.length > 50 ? html`<a class="btn btn-quiet" href="${listUrl(view, page + 1)}" rel="next">${tr(l,'Seguinte','Next')}</a>` : ''}
</p>` : ''}`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Marcações', 'Bookings'), body, flash: flashFrom(ctx) }));
}

// --- Booking detail -------------------------------------------------------------
export async function bookingDetail(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const tz = tenant.timezone;
  if (!isUuid(ctx.params.id)) throw new HttpError(404, 'Not found');
  const b = await bookingView(tenant.id, { id: ctx.params.id });
  if (!b) throw new HttpError(404, tr(l, 'Marcação não encontrada.', 'Booking not found.'));
  const messages = await sql<{ template: string; channel: string; status: string; created_at: Date }[]>`
    select template, channel, status, created_at from notifications
    where tenant_id = ${tenant.id} and booking_id = ${b.id}
      and template in ('confirmed', 'reminder', 'moved', 'cancelled')
      and status in ('accepted','failed','skipped','unconfirmed')
    order by created_at desc limit 8`;
  const messageLabels: Record<string, string> = {
    confirmed: tr(l, 'Confirmação', 'Confirmation'), reminder: tr(l, 'Lembrete', 'Reminder'),
    moved: tr(l, 'Alteração', 'Reschedule'), cancelled: tr(l, 'Cancelamento', 'Cancellation'),
  };
  const payments = await paymentsForBooking(b.id);
  const refunds = await refundsForBooking(b.id);
  // Refunds move the business's money: the owner only, never the platform team logged in as them.
  const canRefund = ctx.session!.role === 'owner' && !ctx.session!.impersonatedBy;
  const refundable = payments.reduce((sum, p) => sum + refundableCents(p, refunds), 0);
  const inPerson = payments.filter((p) => p.provider === 'manual' && p.status === 'paid').reduce((sum, p) => sum + p.amount_cents, 0);
  const payLink = `${tenantBaseUrl(tenant)}/reserva/${b.ref}/pagamento?t=${manageTokenFor(b.id)}`;
  const remaining = Math.max(0, b.price_cents - b.paid_cents);
  const when = `${formatDateLong(b.starts_at, tz, b.locale)}, ${formatTime(b.starts_at, tz, b.locale)}`;
  const link = manageUrl(tenant, b.ref, manageTokenFor(b.id));
  const waText = b.locale === 'en'
    ? `Hi ${b.customer_name.split(' ')[0]}, this is ${tenant.name} about your ${serviceName(b, 'en')} on ${when}. `
    : `Olá ${b.customer_name.split(' ')[0]}, fala o ${tenant.name} sobre a sua marcação de ${serviceName(b, 'pt')} em ${when}. `;
  const active = b.status === 'confirmed' || b.status === 'pending_payment';

  const body = html`
<p class="detail-links"><a href="/admin?date=${localDateStr(b.starts_at, tz)}">‹ ${tr(l, 'Agenda do dia', 'Day schedule')}</a>
  ${ctx.session!.role === 'owner' && !b.customer_phone.startsWith('anon-') ? html`<a href="/admin/customers?client=${b.customer_id}">${tr(l, 'Perfil do cliente', 'Client profile')} ›</a>` : ''}</p>
<header class="adm-head"><h1>${b.customer_name}</h1>${statusBadge(b.status, l)}</header>
<div class="detail-grid">
  <section class="panel">
    <dl class="facts">
      <div><dt>${tr(l, 'Quando', 'When')}</dt><dd>${formatDateLong(b.starts_at, tz, l)}, ${formatTime(b.starts_at, tz, l)}–${formatTime(b.ends_at, tz, l)}</dd></div>
      <div><dt>${tr(l, 'Tratamento', 'Treatment')}</dt><dd>${serviceName(b, l)}, ${b.duration_min} min</dd></div>
      <div><dt>${staffWord(ctx)}</dt><dd>${b.staff_name}</dd></div>
      <div><dt>${tr(l, 'Telemóvel', 'Phone')}</dt><dd><a href="tel:${b.customer_phone}">${b.customer_phone}</a></dd></div>
      ${b.customer_email ? html`<div><dt>Email</dt><dd><a href="mailto:${b.customer_email}">${b.customer_email}</a></dd></div>` : ''}
      ${b.customer_note ? html`<div><dt>${tr(l, 'Nota do cliente', 'Customer note')}</dt><dd>${b.customer_note}${b.health_consent_at ? html`<br><small class="muted">${tr(l, 'Consentiu o uso de informações de saúde', 'Consented to the use of health details')}, ${formatDateLong(b.health_consent_at, tz, l)}</small>` : ''}</dd></div>` : ''}
      <div><dt>${tr(l, 'Preço', 'Price')}</dt><dd>${formatMoney(b.price_cents, l)}</dd></div>
      <div><dt>${tr(l, 'Pago', 'Paid')}</dt><dd>${formatMoney(b.paid_cents, l)}${remaining > 0 && b.status !== 'cancelled' ? html` <span class="muted">(${tr(l, 'falta', 'remaining')} ${formatMoney(remaining, l)})</span>` : ''}</dd></div>
      <div><dt>${tr(l, 'Código', 'Code')}</dt><dd>${b.ref}, ${b.source === 'online' ? tr(l, 'marcada online', 'booked online') : tr(l, 'marcada pela equipa', 'booked by staff')}</dd></div>
      ${b.cancel_reason === 'paid_after_slot_taken' ? html`<div class="warn"><dt>${tr(l, 'Atenção', 'Action needed')}</dt><dd>${tr(l, 'O cliente pagou depois do prazo e o horário já estava ocupado. Contacte-o para remarcar, ou devolva o pagamento em Pagamentos.', 'The customer paid after the deadline and the slot was already taken. Contact them to rebook, or refund the payment under Payments.')}</dd></div>` : ''}
    </dl>
    <p class="actions-row">
      <a class="btn btn-quiet" href="${whatsappLink(b.customer_phone, waText)}" target="_blank" rel="noopener">WhatsApp</a>
      <a class="btn btn-quiet" href="${link}" target="_blank" rel="noopener">${tr(l, 'Página do cliente', 'Customer page')}</a>
    </p>
  </section>

  <section class="panel">
    <h2>${tr(l, 'Ações', 'Actions')}</h2>
    ${remaining > 0 && (active || b.status === 'completed') ? html`<form method="post" action="/admin/bookings/${b.id}/pay" class="form form-inline">${csrfField(ctx)}
      <input type="hidden" name="expectedPaid" value="${b.paid_cents}">
      <label>${tr(l, 'Registar pagamento', 'Record payment')}
        <select name="method">
          <option value="cash">${tr(l, 'Numerário', 'Cash')}</option>
          <option value="card_terminal">${tr(l, 'Terminal (TPA)', 'Card terminal')}</option>
          <option value="transfer">${tr(l, 'Transferência / MB WAY direto', 'Transfer / direct MB WAY')}</option>
        </select></label>
      <label>${tr(l, 'Valor (€)', 'Amount (€)')}<input name="amount" inputmode="decimal" value="${(remaining / 100).toFixed(2).replace('.', l === 'pt' ? ',' : '.')}" required></label>
      <button class="btn" type="submit">${tr(l, 'Registar', 'Record')}</button>
    </form>` : ''}
    ${active ? html`<div class="actions-row">
      ${b.status === 'pending_payment' ? actionButton(ctx, b.id, 'confirm', tr(l, 'Confirmar sem pagamento', 'Confirm without payment')) : ''}
      ${b.status === 'confirmed' && b.starts_at.getTime() < Date.now() ? actionButton(ctx, b.id, 'complete', tr(l, 'Marcar como concluída', 'Mark completed')) : ''}
      ${b.status === 'confirmed' && b.starts_at.getTime() < Date.now() ? actionButton(ctx, b.id, 'no_show', tr(l, 'Faltou', 'No-show')) : ''}
      ${b.status === 'confirmed' ? actionButton(ctx, b.id, 'resend', tr(l, 'Reenviar confirmação', 'Resend confirmation')) : ''}
    </div>
    <form method="post" action="/admin/bookings/${b.id}/action" class="form danger-zone" data-confirm="${tr(l, 'Cancelar esta marcação e avisar o cliente?', 'Cancel this booking and tell the customer?')}">${csrfField(ctx)}
      <input type="hidden" name="action" value="cancel">
      ${refundable > 0 && canRefund ? html`<fieldset>
        <legend>${tr(l, `Pagamento online de ${formatMoney(refundable, l)}`, `Online payment of ${formatMoney(refundable, l)}`)}</legend>
        <label class="check"><input type="radio" name="refund" value="yes" checked> <span>${tr(l, `Devolver ${formatMoney(refundable, l)} ao cliente`, `Refund ${formatMoney(refundable, l)} to the customer`)}</span></label>
        <label class="check"><input type="radio" name="refund" value="no"> <span>${tr(l, 'Não devolver (por exemplo, cancelamento fora do prazo)', 'Don’t refund (for example, a late cancellation)')}</span></label>
      </fieldset>` : ''}
      ${refundable > 0 && !canRefund ? html`<input type="hidden" name="refund" value="no"><p class="muted">${tr(l, 'O pagamento online não é devolvido: só o responsável pode fazer devoluções, depois, em Pagamentos.', 'The online payment isn’t refunded: only the owner can make refunds, later, under Payments.')}</p>` : ''}
      <button class="btn btn-danger" type="submit">${tr(l, 'Cancelar marcação', 'Cancel booking')}</button>
      ${inPerson > 0 ? html`<p class="muted">${tr(l, `Os ${formatMoney(inPerson, l)} recebidos em mão devolvem-se em mão.`, `The ${formatMoney(inPerson, l)} taken in person is refunded in person.`)}</p>` : ''}
    </form>` : b.status === 'completed' && remaining > 0 ? '' : html`<p class="muted">${tr(l, 'Sem ações disponíveis.', 'No actions available.')}</p>`}
  </section>

  <section class="panel">
    <h2>${tr(l, 'Pagamentos', 'Payments')}</h2>
    ${payments.length ? html`<ul class="plain">${payments.map((p) => html`<li>
      <strong>${tr(l, (METHOD[p.method] ?? [p.method, p.method])[0], (METHOD[p.method] ?? [p.method, p.method])[1])}</strong>,
      ${formatMoney(p.amount_cents, l)}, ${tr(l, (PSTATUS[p.status] ?? [p.status, p.status])[0], (PSTATUS[p.status] ?? [p.status, p.status])[1])}
      ${p.status === 'pending' && b.status === 'pending_payment' ? html`<br><span class="muted">${tr(l, 'Link de pagamento para enviar ao cliente:', 'Payment link to send the customer:')}</span> <code class="copy">${payLink}</code>` : ''}
      ${refunds.filter((r) => r.payment_id === p.id).map((r) => html`<br><span class="${r.status === 'failed' ? 'refund-failed' : 'muted'}">${refundLine(r, l, tz)}</span>`)}
      ${canRefund && refundableCents(p, refunds) > 0 ? html`<form method="post" action="/admin/bookings/${b.id}/refund" class="form form-inline refund-form"
          data-confirm="${tr(l, 'Devolver este valor ao cliente, da sua conta Stripe?', 'Refund this amount to the customer from your Stripe account?')}">${csrfField(ctx)}
        <input type="hidden" name="payment" value="${p.id}">
        <label>${tr(l, 'Devolver (€)', 'Refund (€)')}<input name="amount" inputmode="decimal" value="${(refundableCents(p, refunds) / 100).toFixed(2).replace('.', l === 'pt' ? ',' : '.')}" required></label>
        <button class="btn btn-quiet" type="submit">${tr(l, 'Devolver', 'Refund')}</button>
      </form>` : ''}
    </li>`)}</ul>` : html`<p class="muted">${tr(l, 'Ainda sem pagamentos.', 'No payments yet.')}</p>`}
    ${ctx.session!.role === 'owner' && !ctx.session!.impersonatedBy ? html`<p class="actions-row"><a class="btn btn-quiet" href="/admin/faturacao?booking=${b.id}">${tr(l, 'Faturação externa desta marcação', 'External invoicing for this booking')}</a></p>` : ''}
  </section>
  ${messages.length ? html`<section class="panel">
    <h2>${tr(l, 'Mensagens ao cliente', 'Customer messages')}</h2>
    <dl class="facts">${messages.map(m => html`<div>
      <dt>${messageLabels[m.template]} · ${m.channel === 'email' ? 'Email' : m.channel === 'sms' ? 'SMS' : 'WhatsApp'}</dt>
      <dd>${m.status === 'accepted' ? tr(l, 'Aceite pelo serviço de envio', 'Accepted by provider')
        : m.status === 'skipped' ? tr(l, 'Não enviada', 'Not sent') : tr(l, 'Envio não confirmado', 'Send unconfirmed')}
      <br><small class="muted">${formatDayMonth(m.created_at, tz, l)}, ${formatTime(m.created_at, tz, l)}</small></dd>
    </div>`)}</dl>
  </section>` : ''}
</div>`;
  return htmlReply(adminPage(ctx, { title: b.customer_name, body, flash: flashFrom(ctx) }));
}

const REFUND_WHO: Record<RefundRow['reason'], [string, string]> = {
  customer_cancelled: ['o cliente cancelou dentro do prazo', 'the customer cancelled in time'],
  owner_cancelled: ['ao cancelar a marcação', 'when the booking was cancelled'],
  owner: ['pedida no painel', 'made in the dashboard'],
  stripe_dashboard: ['feita no painel da Stripe', 'made in the Stripe Dashboard'],
};

function refundLine(r: RefundRow, l: Locale, tz: string): string {
  const who = tr(l, REFUND_WHO[r.reason][0], REFUND_WHO[r.reason][1]);
  const amount = formatMoney(r.amount_cents, l);
  switch (r.status) {
    case 'succeeded': return tr(l, `Devolução de ${amount} concluída a ${formatDayMonth(r.updated_at, tz, l)} (${who}).`, `${amount} refunded on ${formatDayMonth(r.updated_at, tz, l)} (${who}).`);
    case 'failed': return tr(l, `Devolução de ${amount} falhou: ${refundFailureText(l, r.failure_reason)}`, `Refund of ${amount} failed: ${refundFailureText(l, r.failure_reason)}`);
    case 'canceled': return tr(l, `Devolução de ${amount} cancelada na Stripe.`, `Refund of ${amount} cancelled in Stripe.`);
    default: return r.failure_reason === 'requires_action'
      ? tr(l, `Devolução de ${amount} em curso: a Stripe pediu ao cliente os dados para a receber.`, `Refund of ${amount} on its way: Stripe asked the customer for details to receive it.`)
      : tr(l, `Devolução de ${amount} em curso (${who}).`, `Refund of ${amount} on its way (${who}).`);
  }
}

/** The owner refunds part or all of an online payment. */
export async function bookingRefund(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const id = ctx.params.id;
  if (!isUuid(id)) throw new HttpError(404, 'Not found');
  if (ctx.session!.impersonatedBy) throw new HttpError(403, tr(l, 'A equipa da plataforma não faz devoluções em nome do negócio.', 'The platform team doesn’t make refunds on the business’s behalf.'));
  const body = await readBody(ctx);
  const errs = new FieldErrors();
  const paymentId = uuid(body, 'payment', errs);
  const cents = euros(body, 'amount', errs);
  if (!errs.ok || !paymentId || cents <= 0) return redirect(`/admin/bookings/${id}?ok=refund_bad_amount`);
  const [p] = await sql`select id from payments where tenant_id = ${tenant.id} and id = ${paymentId} and booking_id = ${id}`;
  if (!p) throw new HttpError(404, tr(l, 'Pagamento não encontrado.', 'Payment not found.'));
  try {
    const r = await requestRefund(tenant, paymentId, 'owner', { amountCents: cents, userId: ctx.session!.userId });
    const ok = r?.status === 'succeeded' ? 'refunded' : r?.status === 'failed' || r?.status === 'canceled' ? 'refund_failed' : 'refund_pending';
    return redirect(`/admin/bookings/${id}?ok=${ok}`);
  } catch (err) {
    if (err instanceof RefundError) return redirect(`/admin/bookings/${id}?ok=refund_bad_amount`);
    throw err;
  }
}

function actionButton(ctx: Ctx, id: string, action: string, label: string): SafeHtml {
  return html`<form method="post" action="/admin/bookings/${id}/action">${csrfField(ctx)}<input type="hidden" name="action" value="${action}"><button class="btn btn-quiet" type="submit">${label}</button></form>`;
}

export async function bookingAction(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  if (!isUuid(ctx.params.id)) throw new HttpError(404, 'Not found');
  const body = await readBody(ctx);
  const id = ctx.params.id;
  const userId = ctx.session!.userId;
  const stale = () => redirect(`/admin/bookings/${id}?ok=booking_changed`);
  switch (body.action) {
    case 'cancel': {
      // Refunding needs the owner (see bookingDetail); anyone else cancels without it.
      const refund = body.refund !== 'no' && ctx.session!.role === 'owner' && !ctx.session!.impersonatedBy;
      if (!await cancelAndRefund(tenant, id, 'owner', { refund, userId })) return stale();
      const mine = (refund ? await refundsForBooking(id) : []).filter((r) => r.reason === 'owner_cancelled');
      const ok = !mine.length ? 'cancelled' : mine.some((r) => r.status === 'failed') ? 'cancelled_refund_failed' : 'cancelled_refund';
      return redirect(`/admin/bookings/${id}?ok=${ok}`);
    }
    case 'complete':
    case 'no_show':
      if (!await setBookingStatus(tenant.id, id, body.action === 'complete' ? 'completed' : 'no_show', userId)) return stale();
      break;
    case 'confirm':
      if (!await settleAtDesk(tenant, id, userId)) return stale();
      if (!await notifyConfirmed(tenant.id, id)) return stale();
      break;
    case 'resend': {
      const result = await notifyConfirmed(tenant.id, id, true);
      if (!result) return stale();
      const code = result === 'accepted' ? 'sent' : 'message_' + result;
      return redirect(`/admin/bookings/${id}?ok=${code}`);
    }
    default: throw new HttpError(400, 'Unknown action');
  }
  return redirect(`/admin/bookings/${id}?ok=updated`);
}

export async function bookingPay(ctx: Ctx): Promise<Reply> {
  const tenant = ctx.tenant!;
  if (!isUuid(ctx.params.id)) throw new HttpError(404, 'Not found');
  const body = await readBody(ctx);
  const errs = new FieldErrors();
  const method = oneOf(body, 'method', ['cash', 'card_terminal', 'transfer'] as const, errs);
  const cents = euros(body, 'amount', errs);
  if (!errs.ok || cents <= 0) throw new HttpError(422, tr(ctx.locale, 'Valor inválido.', 'Invalid amount.'));
  const recorded = await settleAtDesk(tenant, ctx.params.id, ctx.session!.userId,
    { method, amountCents: cents, expectedPaid: Number(body.expectedPaid) });
  if (!recorded) return redirect(`/admin/bookings/${ctx.params.id}?ok=balance_changed`);
  return redirect(`/admin/bookings/${ctx.params.id}?ok=paid`);
}

// --- New booking (phone / WhatsApp / walk-in) ----------------------------------
export async function newBookingForm(ctx: Ctx, errors: Record<string, string> = {}, values: Record<string, unknown> = {}, message = ''): Promise<Reply> {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  if (ctx.bookingsPaused) {
    const title = tr(l,'Nova marcação','New booking');
    return htmlReply(adminPage(ctx,{title,body:html`<h1>${title}</h1>
      <a class="btn" href="/admin">${tr(l,'Voltar à agenda','Return to schedule')}</a>`}),409);
  }
  const [services, staff] = await Promise.all([listServices(tenant.id), listStaff(tenant.id)]);
  const v = (k: string) => (typeof values[k] === 'string' ? (values[k] as string) : '');
  const date = v('date') || (isDateStr(ctx.query.get('date')) ? ctx.query.get('date')! : localDateStr(new Date(), tenant.timezone));
  const online = onlinePaymentsOn(tenant);

  const body = html`
<h1>${tr(l, 'Nova marcação', 'New booking')}</h1>
<p class="muted">${tr(l, 'Para marcações por telefone, WhatsApp ou ao balcão. Fica na mesma agenda que as marcações online.', 'For bookings by phone, WhatsApp or in person. They go in the same calendar as online bookings.')}</p>
${message ? html`<p class="flash flash-error" role="alert">${message}</p>` : ''}
<form method="post" action="/admin/bookings/new" class="form js-new-booking">${csrfField(ctx)}
  <fieldset><legend>${tr(l, 'Marcação', 'Appointment')}</legend>
    <label>${tr(l, 'Tratamento', 'Treatment')}
      <select name="service" required class="js-slot-input">
        ${services.map((s) => html`<option value="${s.id}" ${v('service') === s.id ? 'selected' : ''}>${loc(s as unknown as Record<string, unknown>, 'name', l)} (${s.duration_min} min, ${formatMoney(s.price_cents, l)})</option>`)}
      </select>${fieldError(errors, 'service', l)}</label>
    <label>${staffWord(ctx)}
      <select name="staff" class="js-slot-input">
        <option value="">${tr(l, 'Quem estiver livre', 'Whoever is free')}</option>
        ${staff.map((s) => html`<option value="${s.id}" ${v('staff') === s.id ? 'selected' : ''}>${s.name}</option>`)}
      </select></label>
    <div class="row">
      <label>${tr(l, 'Dia', 'Day')}<input type="date" name="date" value="${date}" required class="js-slot-input">${fieldError(errors, 'date', l)}</label>
      <label>${tr(l, 'Hora', 'Time')}<input type="time" name="time" value="${v('time')}" required step="300">${fieldError(errors, 'time', l)}</label>
    </div>
    <div class="slot-suggest" aria-live="polite" data-loading="${t(l, 'book.loading')}" data-error="${t(l, 'book.slots_failed')}" data-retry="${t(l, 'book.retry')}" data-empty="${tr(l, 'Sem horários livres neste dia.', 'No free times this day.')}" data-label="${tr(l, 'Horários livres:', 'Free times:')}"></div>
    <label class="check"><input type="checkbox" name="override" ${values.override ? 'checked' : ''}> ${tr(l, 'Permitir fora do horário de trabalho', 'Allow outside working hours')}</label>
  </fieldset>
  <fieldset><legend>${tr(l, 'Cliente', 'Customer')}</legend>
    <label>${tr(l, 'Nome', 'Name')}<input name="name" value="${v('name')}" required maxlength="80">${fieldError(errors, 'name', l)}</label>
    <label>${tr(l, 'Telemóvel', 'Phone')}<input name="phone" type="tel" value="${v('phone')}" required>${fieldError(errors, 'phone', l)}</label>
    <label>Email<input name="email" type="email" value="${v('email')}">${fieldError(errors, 'email', l)}</label>
    <label>${tr(l, 'Nota', 'Note')}<textarea name="note" rows="2" maxlength="600">${v('note')}</textarea></label>
    <label>${tr(l, 'Idioma das mensagens', 'Message language')}<select name="locale"><option value="pt">Português</option><option value="en" ${v('locale') === 'en' ? 'selected' : ''}>English</option></select></label>
  </fieldset>
  <fieldset><legend>${tr(l, 'Pagamento', 'Payment')}</legend>
    <label class="check"><input type="radio" name="payment" value="studio" ${!v('payment') || v('payment') === 'studio' ? 'checked' : ''}> ${tr(l, 'Paga no dia', 'Pays on the day')}</label>
    ${online ? html`<label class="check"><input type="radio" name="payment" value="online" ${v('payment') === 'online' ? 'checked' : ''}> ${tr(l, 'Pedir o pagamento online (recebe um link para enviar ao cliente)', 'Ask for online payment (you get a link to send the customer)')}</label>` : ''}
    <label class="check"><input type="checkbox" name="notify" ${values.notify === undefined || values.notify ? 'checked' : ''}> ${tr(l, 'Enviar confirmação ao cliente', 'Send the customer a confirmation')}</label>
  </fieldset>
  <button class="btn" type="submit">${tr(l, 'Criar marcação', 'Create booking')}</button>
</form>`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Nova marcação', 'New booking'), body, scripts: ['/static/js/admin-booking.js'] }), Object.keys(errors).length || message ? 422 : 200);
}

export async function newBookingSubmit(ctx: Ctx): Promise<Reply> {
  if (ctx.bookingsPaused) return newBookingForm(ctx);
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const body = await readBody(ctx);
  const errs = new FieldErrors();
  const serviceId = uuid(body, 'service', errs);
  const staffId = uuid(body, 'staff', errs, false);
  const date = String(body.date ?? '');
  if (!isDateStr(date)) errs.add('date', 'invalid');
  const minutes = hhmmToMinutes(String(body.time ?? ''));
  if (minutes === null) errs.add('time', 'invalid');
  const name = str(body, 'name', errs, { min: 2, max: 80 });
  const phone = phoneField(body, 'phone', errs);
  const email = emailField(body, 'email', errs, false);
  const note = str(body, 'note', errs, { max: 600, required: false });
  const locale = body.locale === 'en' ? 'en' : 'pt';
  const payment = oneOf(body, 'payment', ['studio', 'online'] as const, errs, 'studio');
  const values = { ...body, override: bool(body, 'override'), notify: bool(body, 'notify') };
  if (!errs.ok || !serviceId || minutes === null) return newBookingForm(ctx, errs.errors, values);

  try {
    const created = await createBooking(tenant, {
      serviceId, staffId, start: zonedToUtc(date, minutes, tenant.timezone),
      customer: { name, phone, email, locale, note, marketingConsent: false },
      source: 'admin', payment, ignoreRules: bool(body, 'override'),
    });
    if (bool(body, 'notify') || payment !== 'studio') afterBookingCreated(tenant.id, created);
    return redirect(`/admin/bookings/${created.booking.id}?ok=created`);
  } catch (err) {
    if (err instanceof BookingError) {
      if (err.code==='bookings_paused') { ctx.bookingsPaused=true; return newBookingForm(ctx); }
      const msg = err.code === 'slot_unavailable'
        ? tr(l, 'Este horário não está livre. Escolha outra hora ou outra pessoa, ou permita fora do horário.', 'That time isn’t free. Pick another time or person, or allow outside working hours.')
        : err.code.startsWith('payment_')
          ? tr(l, 'Não foi possível criar o pedido de pagamento. Tente de novo ou escolha “Paga no dia”.', 'The payment request couldn’t be created. Try again or choose “Pays on the day”.')
          : tr(l, 'Não foi possível criar a marcação.', 'The booking couldn’t be created.');
      return newBookingForm(ctx, {}, values, msg);
    }
    throw err;
  }
}

/** Free times for the owner's booking form (ignores the online lead time). */
export async function adminSlots(ctx: Ctx): Promise<Reply> {
  if (ctx.bookingsPaused) return jsonReply({error:'bookings_paused'},409);
  const tenant = ctx.tenant!;
  const serviceId = ctx.query.get('service');
  const date = ctx.query.get('date');
  const staffId = ctx.query.get('staff');
  if (!isUuid(serviceId) || !isDateStr(date) || (staffId && !isUuid(staffId))) throw new HttpError(400, 'Invalid query');
  const r = await getSlots(tenant, serviceId, date, staffId || null, { ignoreRules: true });
  const now = Date.now();
  return jsonReply({ slots: (r?.slots ?? []).filter((s) => s.start.getTime() > now - 3_600_000).map((s) => ({ time: formatTime(s.start, tenant.timezone, 'pt') })) });
}
