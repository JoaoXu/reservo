// Client directory (owner only): search, a profile per client that opens in
// place (native <details>), visit history, CSV export and erasure (GDPR rights
// of access and erasure). Styles: public/css/clients.css, scoped to `.cl`.
import { sql } from '../../db.ts';
import { html, type SafeHtml } from '../../lib/html.ts';
import { formatDateLong, formatDateShort, formatTime, toLocalParts } from '../../lib/time.ts';
import { isUuid } from '../../lib/validate.ts';
import { HttpError, htmlReply, redirect, type Ctx, type Reply } from '../../http/core.ts';
import { adminPage, csrfField, flashFrom, tr } from './layout.ts';

type L = Ctx['locale'];

const PAGE_SIZE = 40;
/** Bookings listed per profile; the rest is one link away in Marcações. */
const HISTORY_SIZE = 8;

interface CustomerRow { id: string; name: string; phone: string; email: string | null; marketing_consent: boolean; created_at: Date; bookings: number; last_visit: Date | null }

interface DirectoryRow {
  id: string; name: string; phone: string; email: string | null; notes: string; marketing_consent: boolean; created_at: Date;
  /** Every booking, whatever its state. */
  total: number;
  /** Visits that happened: completed, or confirmed and already over. */
  visits: number;
  no_shows: number;
  last_visit: Date | null;
  /** Start of the earliest confirmed booking still ahead. */
  next_at: Date | null;
  /** Clients matching the search, before paging. */
  matched: number;
}

interface HistoryRow {
  id: string; customer_id: string; ref: string; starts_at: Date; status: string;
  service_name_pt: string; service_name_en: string; staff_name: string;
  /** Happened: counts as a visit. */
  visited: boolean;
  /** The client's next appointment. */
  is_next: boolean;
}

const STATUS: Record<string, [string, string]> = {
  pending_payment: ['A aguardar pagamento', 'Awaiting payment'],
  confirmed: ['Confirmada', 'Confirmed'],
  cancelled: ['Cancelada', 'Cancelled'],
  completed: ['Concluída', 'Completed'],
  no_show: ['Faltou', 'No-show'],
};

/** A visit that took place. Kept in one place so counts, dates and the history agree. */
const visitedSql = () => sql`(b.status = 'completed' or (b.status = 'confirmed' and b.ends_at <= now()))`;
const upcomingSql = () => sql`(b.status = 'confirmed' and b.starts_at > now())`;

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = Array.from(words[0] ?? '')[0] ?? '';
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] ?? '' : '';
  return (first + last).toUpperCase() || '·';
}

function when(d: Date, tz: string, l: L): string {
  return `${formatDateLong(d, tz, l)}, ${formatTime(d, tz, l)}`;
}

function visitsText(n: number, l: L): string {
  if (n === 0) return tr(l, 'Sem visitas', 'No visits yet');
  return n === 1 ? tr(l, '1 visita', '1 visit') : tr(l, `${n} visitas`, `${n} visits`);
}

function directoryHref(q: string, sort: string, page: number): string {
  const p = new URLSearchParams();
  if (q) p.set('q', q);
  if (sort === 'name') p.set('sort', 'name');
  if (page > 1) p.set('p', String(page));
  const s = p.toString();
  return s ? `/admin/customers?${s}` : '/admin/customers';
}

function bookingLine(b: HistoryRow, tz: string, l: L): SafeHtml {
  const st = STATUS[b.status] ?? [b.status, b.status];
  const service = l === 'en' && b.service_name_en ? b.service_name_en : b.service_name_pt;
  const tone = b.visited ? 'done' : b.is_next ? 'next' : b.status;
  return html`<li class="cl-visit">
    <a class="cl-visit-when" href="/admin/bookings/${b.id}">${formatDateShort(b.starts_at, tz, l)} ${toLocalParts(b.starts_at, tz).year}, ${formatTime(b.starts_at, tz, l)}</a>
    <span class="cl-visit-what">${service}<span class="cl-visit-who">${b.staff_name}</span></span>
    <span class="cl-status cl-status-${tone}">${tr(l, st[0], st[1])}</span>
  </li>`;
}

function profile(ctx: Ctx, c: DirectoryRow, history: HistoryRow[], open: boolean): SafeHtml {
  const l = ctx.locale;
  const tz = ctx.tenant!.timezone;
  const next = history.find((h) => h.is_next);
  const others = history.filter((h) => !h.is_next).slice(0, HISTORY_SIZE);
  const wa = c.phone.replace(/\D/g, '');
  const more = c.total > others.length + (next ? 1 : 0);
  return html`<details class="cl-item"${open ? html` open` : ''}>
  <summary class="cl-sum">
    <span class="cl-mono" aria-hidden="true">${initials(c.name)}</span>
    <span class="cl-id"><span class="cl-name">${c.name}</span><span class="cl-meta">${c.phone} · ${visitsText(c.visits, l)}</span></span>
    <span class="cl-when">${c.next_at
      ? html`<span class="cl-label">${tr(l, 'Próxima marcação', 'Next appointment')}</span><span class="cl-next">${when(c.next_at, tz, l)}</span>`
      : c.last_visit
        ? html`<span class="cl-label">${tr(l, 'Última visita', 'Last visit')}</span><span>${formatDateLong(c.last_visit, tz, l)} ${toLocalParts(c.last_visit, tz).year}</span>`
        : html`<span class="cl-label">${tr(l, 'Sem marcações futuras', 'Nothing booked ahead')}</span>`}</span>
    <span class="cl-chev" aria-hidden="true"></span>
  </summary>
  <div class="cl-body">
    <div class="cl-actions">
      <a class="cl-btn" href="tel:${c.phone}">${tr(l, 'Ligar', 'Call')}</a>
      ${wa ? html`<a class="cl-btn" href="https://wa.me/${wa}" rel="noopener" target="_blank">WhatsApp</a>` : ''}
      ${c.email ? html`<a class="cl-btn" href="mailto:${c.email}">${tr(l, 'Enviar email', 'Send email')}</a>` : ''}
    </div>
    <div class="cl-cols">
      <dl class="cl-facts">
        <div><dt>${tr(l, 'Telemóvel', 'Phone')}</dt><dd>${c.phone}</dd></div>
        ${c.email ? html`<div><dt>Email</dt><dd>${c.email}</dd></div>` : ''}
        <div><dt>${tr(l, 'Cliente desde', 'Client since')}</dt><dd>${formatDateLong(c.created_at, tz, l)} ${toLocalParts(c.created_at, tz).year}</dd></div>
        <div><dt>${tr(l, 'Visitas realizadas', 'Past visits')}</dt><dd>${c.visits}</dd></div>
        ${c.no_shows ? html`<div><dt>${tr(l, 'Faltas', 'No-shows')}</dt><dd>${c.no_shows}</dd></div>` : ''}
        <div><dt>${tr(l, 'Novidades', 'News and offers')}</dt><dd>${c.marketing_consent ? tr(l, 'Aceita receber', 'Opted in') : tr(l, 'Não aceita', 'Not opted in')}</dd></div>
        ${c.notes.trim() ? html`<div class="cl-notes"><dt>${tr(l, 'Notas', 'Notes')}</dt><dd>${c.notes}</dd></div>` : ''}
      </dl>
      <div class="cl-history">
        <h3 class="cl-label">${tr(l, 'Próxima marcação', 'Next appointment')}</h3>
        ${next ? html`<ul class="cl-visits">${bookingLine(next, tz, l)}</ul>` : html`<p class="cl-none">${tr(l, 'Nenhuma marcação futura.', 'Nothing booked ahead.')}</p>`}
        <h3 class="cl-label">${tr(l, 'Outras marcações', 'Other bookings')}</h3>
        ${others.length ? html`<ul class="cl-visits">${others.map((h) => bookingLine(h, tz, l))}</ul>` : html`<p class="cl-none">${tr(l, 'Sem outras marcações.', 'No other bookings.')}</p>`}
        ${more ? html`<p class="cl-more"><a href="/admin/bookings?v=all&amp;client=${c.id}">${tr(l, `Ver todas as ${c.total} marcações`, `See all ${c.total} bookings`)}</a></p>` : ''}
      </div>
    </div>
    <form class="cl-erase" method="post" action="/admin/customers/${c.id}/erase" data-confirm="${tr(l, 'Apagar os dados pessoais deste cliente? O histórico de marcações fica anónimo. Não pode ser desfeito.', 'Erase this customer’s personal data? Booking history stays, anonymised. This can’t be undone.')}">${csrfField(ctx)}
      <p>${tr(l, 'Direito ao apagamento (RGPD): remove o nome e os contactos; as marcações ficam anónimas.', 'Right to erasure (GDPR): removes the name and contact details; bookings stay, anonymised.')}</p>
      <button class="cl-btn cl-btn-danger" type="submit">${tr(l, 'Apagar dados', 'Erase data')}</button>
    </form>
  </div>
</details>`;
}

export async function customersPage(ctx: Ctx): Promise<Reply> {
  const t = ctx.tenant!;
  const l = ctx.locale;
  const client = ctx.query.get('client');
  const q = (ctx.query.get('q') ?? '').trim().slice(0, 60);
  const sort = ctx.query.get('sort') === 'name' ? 'name' : 'recent';
  const page = Math.min(Math.max(Number.parseInt(ctx.query.get('p') ?? '1', 10) || 1, 1), 500);
  const digits = /^[+()\d .-]+$/.test(q) ? q.replace(/\D/g, '') : '';
  const like = '%' + q.replace(/[%_\\]/g, '\\$&') + '%';
  const phone = digits ? sql`or c.phone like ${'%' + digits + '%'}` : sql``;
  const search = isUuid(client) ? sql`and c.id = ${client}` : q ? sql`and (c.name ilike ${like} or c.email ilike ${like} ${phone})` : sql``;
  const order = sort === 'name' ? sql`lower(c.name), c.id` : sql`s.last_at desc nulls last, lower(c.name), c.id`;

  // One pass over the business's bookings for every figure, then one page of clients.
  const rows = await sql<DirectoryRow[]>`
    select c.id, c.name, c.phone, c.email, c.notes, c.marketing_consent, c.created_at,
      coalesce(s.total, 0)::int as total, coalesce(s.visits, 0)::int as visits, coalesce(s.no_shows, 0)::int as no_shows,
      s.last_visit, s.next_at, (count(*) over ())::int as matched
    from customers c
    left join (
      select b.customer_id, count(*) as total,
        count(*) filter (where ${visitedSql()}) as visits,
        count(*) filter (where b.status = 'no_show') as no_shows,
        max(b.starts_at) filter (where ${visitedSql()}) as last_visit,
        min(b.starts_at) filter (where ${upcomingSql()}) as next_at,
        max(b.starts_at) as last_at
      from bookings b where b.tenant_id = ${t.id} group by b.customer_id
    ) s on s.customer_id = c.id
    where c.tenant_id = ${t.id} and c.anonymized_at is null ${search}
    order by ${order} limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;

  // History for this page only: the latest bookings of each client plus the next appointment.
  const byCustomer = new Map<string, HistoryRow[]>();
  if (rows.length) {
    const history = await sql<HistoryRow[]>`
      select h.id, h.customer_id, h.ref, h.starts_at, h.status, h.service_name_pt, h.service_name_en, h.staff_name, h.visited,
        (h.upcoming and h.soonest = 1) as is_next
      from (
        select b.id, b.customer_id, b.ref, b.starts_at, b.status, sv.name_pt as service_name_pt, sv.name_en as service_name_en, st.name as staff_name,
          ${visitedSql()} as visited, ${upcomingSql()} as upcoming,
          row_number() over (partition by b.customer_id order by b.starts_at desc) as recent,
          row_number() over (partition by b.customer_id, ${upcomingSql()} order by b.starts_at) as soonest
        from bookings b
        join services sv on sv.tenant_id = b.tenant_id and sv.id = b.service_id
        join staff st on st.tenant_id = b.tenant_id and st.id = b.staff_id
        where b.tenant_id = ${t.id} and b.customer_id in ${sql(rows.map((r) => r.id))}
      ) h
      where h.recent <= ${HISTORY_SIZE + 1} or (h.upcoming and h.soonest = 1)
      order by h.starts_at desc`;
    for (const h of history) {
      const list = byCustomer.get(h.customer_id);
      if (list) list.push(h); else byCustomer.set(h.customer_id, [h]);
    }
  }

  if (!rows.length && page > 1) return redirect(directoryHref(q, sort, 1));
  const matched = rows[0]?.matched ?? 0;
  const pages = Math.max(1, Math.ceil(matched / PAGE_SIZE));
  const countText = matched === 1 ? tr(l, '1 cliente', '1 client') : tr(l, `${matched} clientes`, `${matched} clients`);
  const body = html`<div class="cl">
<header class="cl-head">
  <div><h1>${tr(l, 'Clientes', 'Clients')}</h1>
    <p class="cl-count">${q ? tr(l, `${countText} para «${q}»`, `${countText} for “${q}”`) : countText}</p></div>
  ${isUuid(client) ? html`<a class="cl-btn" href="/admin/customers">${tr(l,'Todos os clientes','All clients')}</a>` : html`<a class="cl-btn" href="/admin/customers.csv">${tr(l, 'Exportar CSV', 'Export CSV')}</a>`}
</header>
<form class="cl-search" method="get" action="/admin/customers" role="search">
  ${sort === 'name' ? html`<input type="hidden" name="sort" value="name">` : ''}
  <input type="search" name="q" value="${q}" placeholder="${tr(l, 'Nome, telemóvel ou email', 'Name, phone or email')}" aria-label="${tr(l, 'Procurar clientes', 'Search clients')}">
  <button class="cl-btn cl-btn-solid" type="submit">${tr(l, 'Procurar', 'Search')}</button>
  ${q ? html`<a class="cl-clear" href="${directoryHref('', sort, 1)}">${tr(l, 'Limpar', 'Clear')}</a>` : ''}
</form>
${isUuid(client) ? '' : html`<nav class="cl-sort" aria-label="${tr(l, 'Ordenar', 'Sort')}">
  <a href="${directoryHref(q, 'recent', 1)}" ${sort === 'recent' ? html`aria-current="true"` : ''}>${tr(l, 'Mais recentes', 'Most recent')}</a>
  <a href="${directoryHref(q, 'name', 1)}" ${sort === 'name' ? html`aria-current="true"` : ''}>${tr(l, 'Nome A–Z', 'Name A–Z')}</a>
</nav>`}
${rows.length
    ? html`<div class="cl-list">${rows.map((r) => profile(ctx, r, byCustomer.get(r.id) ?? [], rows.length === 1))}</div>`
    : html`<p class="cl-empty">${q ? tr(l, 'Nenhum cliente encontrado.', 'No clients found.') : tr(l, 'Os clientes aparecem aqui depois da primeira marcação.', 'Clients appear here after their first booking.')}</p>`}
${pages > 1 ? html`<nav class="cl-pages" aria-label="${tr(l, 'Páginas', 'Pages')}">
  ${page > 1 ? html`<a class="cl-btn" href="${directoryHref(q, sort, page - 1)}" rel="prev">${tr(l, 'Anterior', 'Previous')}</a>` : html`<span></span>`}
  <span class="cl-page">${tr(l, `Página ${page} de ${pages}`, `Page ${page} of ${pages}`)}</span>
  ${page < pages ? html`<a class="cl-btn" href="${directoryHref(q, sort, page + 1)}" rel="next">${tr(l, 'Seguinte', 'Next')}</a>` : html`<span></span>`}
</nav>` : ''}
</div>`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Clientes', 'Clients'), body, flash: flashFrom(ctx) }));
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
  // Stop spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export async function customersCsv(ctx: Ctx): Promise<Reply> {
  const t = ctx.tenant!;
  const rows = await sql<CustomerRow[]>`
    select c.id, c.name, c.phone, c.email, c.marketing_consent, c.created_at, count(b.id)::int as bookings, max(b.starts_at) as last_visit
    from customers c left join bookings b on b.tenant_id = c.tenant_id and b.customer_id = c.id
    where c.tenant_id = ${t.id} and c.anonymized_at is null group by c.id order by c.name`;
  const header = ['name', 'phone', 'email', 'marketing_consent', 'created_at', 'bookings', 'last_booking'];
  const lines = [header.join(','), ...rows.map((r) => [r.name, r.phone, r.email, r.marketing_consent, r.created_at, r.bookings, r.last_visit].map(csvCell).join(','))];
  await sql`insert into audit_log (tenant_id, user_id, action) values (${t.id}, ${ctx.session!.userId}, 'customers.export')`;
  return { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="clientes-${t.slug}.csv"`, 'cache-control': 'no-store' }, body: '﻿' + lines.join('\r\n') };
}

export async function customerErase(ctx: Ctx): Promise<Reply> {
  if (!isUuid(ctx.params.id)) throw new HttpError(404, 'Not found');
  const t = ctx.tenant!;
  await sql`update customers set name = 'Cliente removido', phone = 'anon-' || id, email = null, notes = '', marketing_consent = false, anonymized_at = now()
            where tenant_id = ${t.id} and id = ${ctx.params.id}`;
  await sql`update bookings set customer_note = '' where tenant_id = ${t.id} and customer_id = ${ctx.params.id}`;
  await sql`insert into audit_log (tenant_id, user_id, action, details) values (${t.id}, ${ctx.session!.userId}, 'customer.erased', ${sql.json({ customer: ctx.params.id })})`;
  return redirect('/admin/customers?ok=anonymized');
}
