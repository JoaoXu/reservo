// «Faturação externa» (owner only): which document of the salon's own invoicing
// software covers each payment and refund. References only; nothing is issued,
// sent or checked here, and no customer details are shown.
import { config } from '../../config.ts';
import { html, raw, type SafeHtml } from '../../lib/html.ts';
import type { Locale } from '../../lib/i18n.ts';
import { formatDayMonth, formatMoney, formatTime, toLocalParts } from '../../lib/time.ts';
import { FieldErrors, int, isUuid, oneOf } from '../../lib/validate.ts';
import { HttpError, htmlReply, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import { bookingView } from '../../domain/bookings.ts';
import {
  invoiceCounts, invoiceItems, parseReference, saveReference, unpaidBookings,
  type InvoiceEvent, type InvoiceItem, type ReferenceError, type SaveResult, type SourceKind, type UnpaidBooking,
} from '../../domain/salon-invoicing.ts';
import { METHOD, serviceName, statusBadge } from './bookings.ts';
import { adminPage, csrfField, tr } from './layout.ts';

const PATH = '/admin/faturacao';

const STYLE = `
.inv{max-width:860px}
.inv-note{margin:0 0 18px}
.inv-note p,.inv-item p,.inv-list h2{margin:0}
.inv-note details{margin-top:10px}
.inv-note details p{color:var(--mc-ink-2);font-size:14px}
.inv-list{list-style:none;margin:0 0 16px;padding:0;display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.inv-item{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;scroll-margin-top:16px}
.inv-item strong,.inv-history li{overflow-wrap:anywhere}
.inv-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 12px}
.inv-list h2{font-variant-numeric:tabular-nums}
.inv-sub{color:var(--mc-ink-2);font-size:14px}
.inv-item .inv-warn{background:var(--mc-warning-soft);border-radius:8px;padding:8px 12px;font-size:14px}
.inv .form-inline{max-width:none}
.inv .form-inline label{flex:1 1 220px}
.inv details{border-top:1px solid var(--mc-line)}
.inv summary{cursor:pointer;padding:12px 0 8px;font-size:14px;font-weight:600}
.inv details form+form{margin-top:12px}
.inv-history{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;font-size:14px}
.inv-history time{color:var(--mc-ink-2)}
.inv-pages{align-items:center}
@media (max-width:520px){.inv .form-inline .btn{width:100%}.inv .booking-tabs a{white-space:normal}}`;

interface Place { view: 'pending' | 'recorded' | 'unpaid' | 'booking'; booking: string; page: number }
/** A refused reference, shown next to its field with what was typed. */
interface Refused { id: string; value: string; error: ReferenceError }

/** The owner in person: not staff (requireOwner), and not the platform team signed in as them. */
function owner(ctx: Ctx): { id: string; name: string } {
  const s = ctx.session!;
  if (s.role !== 'owner' || s.impersonatedBy) throw new HttpError(403, tr(ctx.locale, 'Apenas para o responsável do negócio.', 'Only for the business owner.'));
  return { id: s.userId, name: s.name };
}

function placeOf(ctx: Ctx): Place {
  const page = Math.max(1, Math.min(100000, parseInt(ctx.query.get('p') ?? '', 10) || 1));
  const booking = ctx.query.get('booking');
  if (booking !== null) {
    if (!isUuid(booking)) throw new HttpError(404, tr(ctx.locale, 'Marcação não encontrada.', 'Booking not found.'));
    return { view: 'booking', booking: booking.toLowerCase(), page };
  }
  const view = oneOf({ v: ctx.query.get('v') ?? '' }, 'v', ['pending', 'recorded', 'unpaid'] as const, new FieldErrors(), 'pending');
  return { view, booking: '', page };
}

/** Same view and page; `path` is the form being sent, when it isn't the page itself. */
function href(p: Place, opts: { path?: string; ok?: string } = {}): string {
  const q = new URLSearchParams(p.view === 'booking' ? { booking: p.booking } : { v: p.view });
  if (p.page > 1) q.set('p', String(p.page));
  if (opts.ok) q.set('ok', opts.ok);
  return `${opts.path ?? PATH}?${q}`;
}

const FLASH: Record<string, [string, string, 'ok' | 'error']> = {
  saved: ['Referência guardada. Está em «Registados».', 'Reference saved. It’s under “Recorded”.', 'ok'],
  reopened: ['Reaberto. Se ainda precisar de documento, está em «Por rever».', 'Reopened. If it still needs a document, it’s under “To review”.', 'ok'],
  unchanged: ['Já estava assim. Nada mudou.', 'It was already like this. Nothing changed.', 'ok'],
  stale: ['Este registo mudou entretanto noutro separador ou aparelho. Nada foi alterado: veja o estado atual e tente de novo.', 'This record changed in the meantime in another tab or device. Nothing was changed: check its current state and try again.', 'error'],
  ineligible: ['Este pagamento ou devolução não está concluído, por isso a referência não foi guardada.', 'This payment or refund isn’t completed, so the reference wasn’t saved.', 'error'],
};

const REFUSED: Record<ReferenceError, [string, string]> = {
  required: ['Escreva a referência do documento.', 'Enter the document reference.'],
  too_long: ['A referência tem no máximo 60 caracteres.', 'The reference can have at most 60 characters.'],
  invalid: ['Use a referência tal como está no documento, com o número: por exemplo, FR 2026/123.', 'Use the reference as printed on the document, with its number: for example, FR 2026/123.'],
  personal_number: ['Isto parece um NIF ou um telefone. Escreva a referência do documento.', 'This looks like a tax or phone number. Enter the document reference.'],
  credit_note: ['Uma nota de crédito (NC) regista-se na devolução, não no pagamento.', 'A credit note (NC) goes on the refund, not on the payment.'],
};

const ACTION: Record<InvoiceEvent['action'], [string, string]> = {
  recorded: ['Registada', 'Recorded'], corrected: ['Corrigida para', 'Corrected to'], reopened: ['Reaberta, sem referência', 'Reopened, no reference'],
};

function when(d: Date, tz: string, l: Locale): string {
  return `${formatDayMonth(d, tz, l)}${l === 'en' ? ' ' : ' de '}${toLocalParts(d, tz).year}, ${formatTime(d, tz, l)}`;
}

function origin(i: InvoiceItem, l: Locale): string {
  const m = METHOD[i.method] ?? [i.method, i.method];
  const by = i.provider === 'stripe' ? ' (Stripe)' : i.provider === 'manual' ? tr(l, ' (registado no painel)', ' (recorded in the dashboard)') : i.provider === 'mock' ? tr(l, ' (simulado)', ' (simulated)') : '';
  return tr(l, m[0], m[1]) + by;
}

function amountContext(i: InvoiceItem, l: Locale): string {
  if (i.kind === 'refund') {
    const of = formatMoney(i.payment_cents, l);
    return i.amount_cents < i.payment_cents ? tr(l, `Devolução parcial de um pagamento de ${of}`, `Partial refund of a ${of} payment`)
      : tr(l, `Devolução total do pagamento de ${of}`, `Full refund of the ${of} payment`);
  }
  const price = formatMoney(i.price_cents, l);
  if (i.amount_cents >= i.price_cents) return tr(l, 'Valor total da marcação', 'Full booking price');
  return i.provider !== 'manual' && i.amount_cents === i.amount_due_cents
    ? tr(l, `Sinal de uma marcação de ${price}`, `Deposit for a ${price} booking`)
    : tr(l, `Pagamento parcial de uma marcação de ${price}`, `Partial payment for a ${price} booking`);
}

function referenceForm(ctx: Ctx, place: Place, i: InvoiceItem, refused: Refused | null): SafeHtml {
  const l = ctx.locale;
  const example = i.kind === 'refund' ? 'NC 2026/12' : 'FR 2026/123';
  return html`<form method="post" action="${href(place, { path: `${PATH}/${i.kind}/${i.id}` })}" class="form form-inline">${csrfField(ctx)}
    <input type="hidden" name="action" value="save"><input type="hidden" name="revision" value="${i.revision}">
    <label>${tr(l, 'Referência do documento', 'Document reference')}
      <input name="reference" value="${refused?.value ?? i.document_ref ?? ''}" placeholder="${tr(l, 'ex.:', 'e.g.')} ${example}" required maxlength="60" autocomplete="off" autocapitalize="characters" spellcheck="false"${refused ? html` aria-invalid="true" aria-describedby="erro-${i.id}"` : ''}>
      ${refused ? html`<span class="field-error" role="alert" id="erro-${i.id}">${tr(l, REFUSED[refused.error][0], REFUSED[refused.error][1])}</span>` : ''}</label>
    <button class="btn" type="submit">${i.document_ref ? tr(l, 'Corrigir', 'Correct') : tr(l, 'Registar', 'Record')}</button>
  </form>`;
}

function itemCard(ctx: Ctx, place: Place, i: InvoiceItem, refused: Refused | null): SafeHtml {
  const l = ctx.locale;
  const tz = ctx.tenant!.timezone;
  const amount = formatMoney(i.amount_cents, l);
  const date = when(i.happened_at, tz, l);
  return html`<li class="panel inv-item" id="${i.kind}-${i.id}">
  <div class="inv-top">
    <h2>${i.kind === 'refund' ? tr(l, `Devolução de ${amount}`, `${amount} refund`) : tr(l, `Pagamento de ${amount}`, `${amount} payment`)}</h2>
    ${i.document_ref ? html`<span class="badge badge-confirmed">${tr(l, 'Referência registada', 'Reference recorded')}</span>`
    : i.eligible ? html`<span class="badge badge-pending_payment">${tr(l, 'Por rever', 'To review')}</span>`
      : html`<span class="badge">${tr(l, 'Sem efeito', 'No longer applies')}</span>`}
  </div>
  <p class="inv-sub">${amountContext(i, l)}. ${origin(i, l)}.<br>
    ${i.kind === 'refund' ? tr(l, `Devolução registada a ${date}.`, `Refund recorded on ${date}.`) : tr(l, `Pago a ${date}.`, `Paid on ${date}.`)}</p>
  <p><a href="/admin/bookings/${i.booking_id}">${tr(l, 'Marcação', 'Booking')} ${i.ref}</a>, ${serviceName(i, l)}, ${when(i.starts_at, tz, l)} ${statusBadge(i.booking_status, l)}</p>
  ${i.kind === 'refund' ? html`<p class="inv-sub">${i.payment_document
    ? html`${tr(l, 'Documento do pagamento:', 'Payment’s document:')} <strong>${i.payment_document}</strong>`
    : tr(l, 'O pagamento ainda não tem uma referência registada.', 'The payment has no reference recorded yet.')}</p>` : ''}
  ${i.untracked_refund_cents > 0 ? html`<p class="inv-warn">${tr(l, `Deste pagamento foram devolvidos ${formatMoney(i.untracked_refund_cents, l)} sem registo individual aqui. Reveja essa devolução no seu programa.`, `${formatMoney(i.untracked_refund_cents, l)} of this payment was refunded without its own record here. Review that refund in your software.`)}</p>` : ''}
  ${!i.eligible ? html`<p class="inv-warn">${tr(l, 'Esta devolução deixou de constar como concluída.', 'This refund is no longer shown as completed.')}${i.document_ref ? ' ' + tr(l, 'Reveja o documento no seu programa e reabra este registo se a referência não se aplicar.', 'Review the document in your software, and reopen this record if the reference doesn’t apply.') : ''}</p>` : ''}
  ${i.document_ref ? html`<p>${tr(l, 'Documento externo:', 'External document:')} <strong>${i.document_ref}</strong></p>
  <details${refused ? html` open` : ''}><summary>${i.eligible ? tr(l, 'Corrigir ou reabrir', 'Correct or reopen') : tr(l, 'Reabrir', 'Reopen')}</summary>
    ${i.eligible ? referenceForm(ctx, place, i, refused) : ''}
    <form method="post" action="${href(place, { path: `${PATH}/${i.kind}/${i.id}` })}" data-confirm="${tr(l, 'Retirar esta referência? O documento no seu programa não muda e o histórico fica guardado.', 'Remove this reference? The document in your software doesn’t change and the history is kept.')}">${csrfField(ctx)}
      <input type="hidden" name="action" value="reopen"><input type="hidden" name="revision" value="${i.revision}">
      <button class="btn btn-quiet" type="submit">${tr(l, 'Retirar referência e reabrir', 'Remove reference and reopen')}</button>
    </form>
  </details>` : i.eligible ? referenceForm(ctx, place, i, refused) : ''}
  ${i.history.length ? html`<details><summary>${tr(l, 'Histórico', 'History')} (${i.history.length})</summary>
    <ol class="inv-history">${i.history.map((e) => html`<li>${tr(l, ACTION[e.action][0], ACTION[e.action][1])}${e.document_ref ? html` <strong>${e.document_ref}</strong>` : ''}<br>
      <time datetime="${e.created_at.toISOString()}">${when(e.created_at, tz, l)}, ${e.actor_name}</time></li>`)}</ol></details>` : ''}
</li>`;
}

function unpaidCard(ctx: Ctx, b: UnpaidBooking): SafeHtml {
  const l = ctx.locale;
  return html`<li class="panel inv-item" id="unpaid-${b.id}">
  <div class="inv-top"><h2>${tr(l, 'Saldo por conferir:', 'Balance to check:')} ${formatMoney(b.unpaid_cents, l)}</h2><span class="badge">${tr(l, 'Só informação', 'Information only')}</span></div>
  <p class="inv-sub">${tr(l, 'Preço:', 'Price:')} ${formatMoney(b.price_cents, l)}<br>
    ${b.refunded_cents > 0 ? tr(l, 'Recebido antes de devoluções:', 'Received before refunds:') : tr(l, 'Recebido:', 'Received:')} ${formatMoney(b.received_cents, l)}${b.refunded_cents > 0 ? html`<br>
    ${tr(l, 'Devolvido:', 'Refunded:')} ${formatMoney(b.refunded_cents, l)}` : ''}</p>
  <p><a href="/admin/bookings/${b.id}">${tr(l, 'Marcação', 'Booking')} ${b.ref}</a>, ${serviceName(b, l)}, ${when(b.starts_at, ctx.tenant!.timezone, l)}</p>
</li>`;
}

function unpaidHelp(l: Locale): SafeHtml {
  return html`<p class="muted">${tr(l, 'Marcações concluídas em que o valor recebido, antes de devoluções, é inferior ao preço. Se o cliente já pagou, registe o pagamento na marcação.', 'Completed bookings where the amount received, before refunds, is below the price. If the customer has paid, record the payment on the booking.')}</p>`;
}

function pager(place: Place, page: number, pages: number, l: Locale): SafeHtml | '' {
  if (pages < 2) return '';
  return html`<nav class="actions-row inv-pages" aria-label="${tr(l, 'Páginas', 'Pages')}">
  ${page > 1 ? html`<a class="btn btn-quiet" href="${href({ ...place, page: page - 1 })}" rel="prev">${tr(l, 'Anterior', 'Previous')}</a>` : ''}
  <span class="muted">${tr(l, `Página ${page} de ${pages}`, `Page ${page} of ${pages}`)}</span>
  ${page < pages ? html`<a class="btn btn-quiet" href="${href({ ...place, page: page + 1 })}" rel="next">${tr(l, 'Seguinte', 'Next')}</a>` : ''}
</nav>`;
}

async function bookingSection(ctx: Ctx, wanted: Place, refused: Refused | null): Promise<SafeHtml> {
  const l = ctx.locale;
  const tenantId = ctx.tenant!.id;
  const b = await bookingView(tenantId, { id: wanted.booking });
  if (!b) throw new HttpError(404, tr(l, 'Marcação não encontrada.', 'Booking not found.'));
  const [items, unpaid] = await Promise.all([invoiceItems(tenantId, { bookingId: b.id }, wanted.page), unpaidBookings(tenantId, 1, b.id)]);
  const place = { ...wanted, page: items.page };
  return html`<p><strong>${tr(l, 'Marcação', 'Booking')} ${b.ref}</strong>, ${serviceName(b, l)}, ${when(b.starts_at, ctx.tenant!.timezone, l)} ${statusBadge(b.status, l)}</p>
${unpaid.rows.length ? html`${unpaidHelp(l)}<ul class="inv-list">${unpaid.rows.map((u) => unpaidCard(ctx, u))}</ul>` : ''}
${items.rows.length ? html`<ul class="inv-list">${items.rows.map((i) => itemCard(ctx, place, i, refused?.id === i.id ? refused : null))}</ul>`
    : html`<p class="empty">${tr(l, 'Esta marcação não tem pagamentos nem devoluções concluídos.', 'This booking has no completed payments or refunds.')}</p>`}
${pager(place, items.page, items.pages, l)}`;
}

async function listSection(ctx: Ctx, wanted: Place, refused: Refused | null): Promise<SafeHtml> {
  const l = ctx.locale;
  const tenantId = ctx.tenant!.id;
  const view = wanted.view === 'recorded' ? 'recorded' : 'pending';
  const [counts, unpaid, items] = await Promise.all([
    invoiceCounts(tenantId),
    wanted.view === 'unpaid' ? unpaidBookings(tenantId, wanted.page) : null,
    wanted.view === 'unpaid' ? null : invoiceItems(tenantId, view, wanted.page),
  ]);
  const tabs: [Place['view'], string, string, number][] = [
    ['pending', 'Por rever', 'To review', counts.pending], ['recorded', 'Registados', 'Recorded', counts.recorded], ['unpaid', 'Saldo', 'Balance', counts.unpaid],
  ];
  const { page, pages } = unpaid ?? items!;
  const place = { ...wanted, page };
  return html`<nav class="tabs booking-tabs" aria-label="${tr(l, 'Filtro', 'Filter')}">
  ${tabs.map(([v, pt, en, n]) => html`<a href="${href({ view: v, booking: '', page: 1 })}" ${wanted.view === v ? html`aria-current="page"` : ''}>${tr(l, pt, en)} (${n})</a>`)}
</nav>
${wanted.view === 'pending' && counts.unpaid > 0 ? html`<p class="flash">${counts.unpaid === 1
    ? tr(l, 'Há 1 marcação concluída com saldo por conferir.', 'There is 1 completed booking with a balance to check.')
    : tr(l, `Há ${counts.unpaid} marcações concluídas com saldo por conferir.`, `There are ${counts.unpaid} completed bookings with a balance to check.`)}
    <a href="${href({ view: 'unpaid', booking: '', page: 1 })}">${tr(l, 'Ver', 'View')}</a></p>` : ''}
${unpaid ? html`${unpaidHelp(l)}
  ${unpaid.rows.length ? html`<ul class="inv-list">${unpaid.rows.map((b) => unpaidCard(ctx, b))}</ul>`
      : html`<p class="empty">${tr(l, 'Nenhuma marcação concluída tem saldo por conferir. As marcações passadas que não marcou como concluídas não contam para esta lista.', 'No completed booking has a balance to check. Past bookings you haven’t marked as completed aren’t counted in this list.')}</p>`}`
    : items!.rows.length ? html`<ul class="inv-list">${items!.rows.map((i) => itemCard(ctx, place, i, refused?.id === i.id ? refused : null))}</ul>`
      : html`<p class="empty">${view === 'pending'
        ? tr(l, 'Nada por rever nos pagamentos e devoluções registados aqui. Isto não confirma que está tudo faturado: o que recebeu sem registar na marcação não aparece.', 'Nothing to review among the payments and refunds recorded here. This doesn’t confirm that everything is invoiced: money you took without recording it on the booking doesn’t appear.')
        : tr(l, 'Ainda não registou nenhuma referência.', 'You haven’t recorded any references yet.')}</p>`}
${pager(place, page, pages, l)}`;
}

export async function invoicingPage(ctx: Ctx, refused: Refused | null = null): Promise<Reply> {
  owner(ctx);
  const l = ctx.locale;
  const place = placeOf(ctx);
  const section = place.view === 'booking' ? await bookingSection(ctx, place, refused) : await listSection(ctx, place, refused);
  const body = html`${raw(`<style nonce="${ctx.nonce}">${STYLE}</style>`)}
<div class="inv">
<p class="detail-links">${place.view === 'booking'
    ? html`<a href="/admin/bookings/${place.booking}">‹ ${tr(l, 'Voltar à marcação', 'Back to the booking')}</a> <a href="${PATH}">${tr(l, 'Toda a faturação', 'All invoicing')} ›</a>`
    : html`<a href="/admin/bookings">‹ ${tr(l, 'Marcações', 'Bookings')}</a>`}</p>
<header class="adm-head"><h1>${tr(l, 'Faturação externa', 'External invoicing')}</h1></header>
<div class="panel inv-note">
  <p>${tr(l, `Emita no seu programa de faturação e registe aqui a referência. A ${config.platformName} não emite documentos.`, `Issue documents in your invoicing software and record the reference here. ${config.platformName} doesn’t issue documents.`)}</p>
  <details><summary>${tr(l, 'Sinais e devoluções', 'Deposits and refunds')}</summary>
    <p>${tr(l, 'O comprovativo de pagamento da Stripe não é uma fatura. Um sinal é um adiantamento: trate-o no seu programa quando o recebe. Reveja lá também cada devolução, total ou parcial.', 'A Stripe payment receipt is not a fiscal invoice. A deposit is an advance payment: handle it in your software when you receive it. Review each refund there too, full or partial.')}</p>
  </details>
</div>
${section}
</div>`;
  const ok = ctx.query.get('ok') ?? '';
  const f = Object.hasOwn(FLASH, ok) ? FLASH[ok] : null;
  const flash = refused ? { kind: 'error' as const, text: tr(l, 'Referência não guardada. ', 'Reference not saved. ') + tr(l, REFUSED[refused.error][0], REFUSED[refused.error][1]) }
    : f ? { kind: f[2], text: tr(l, f[0], f[1]) } : null;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Faturação externa', 'External invoicing'), body, flash }), refused ? 422 : 200);
}

export async function invoicingSave(ctx: Ctx): Promise<Reply> {
  const actor = owner(ctx);
  const l = ctx.locale;
  const place = placeOf(ctx);
  const kind: SourceKind | null = ctx.params.kind === 'payment' ? 'payment' : ctx.params.kind === 'refund' ? 'refund' : null;
  const notFound = () => new HttpError(404, tr(l, 'Pagamento ou devolução não encontrado.', 'Payment or refund not found.'));
  if (!kind || !isUuid(ctx.params.id)) throw notFound();
  const id = ctx.params.id.toLowerCase();
  const body = await readBody(ctx);
  const errs = new FieldErrors();
  const action = oneOf(body, 'action', ['save', 'reopen'] as const, errs);
  const revision = int(body, 'revision', errs, { min: 0, max: 1_000_000 });
  if (!errs.ok) throw new HttpError(400, tr(l, 'Pedido inválido. Volte à página e tente de novo.', 'Invalid request. Go back to the page and try again.'));
  let reference: string | null = null;
  if (action === 'save') {
    const parsed = parseReference(kind, body.reference);
    if ('error' in parsed) return invoicingPage(ctx, { id, value: String(body.reference ?? '').slice(0, 200), error: parsed.error });
    reference = parsed.value;
  }
  const result: SaveResult = await saveReference(ctx.tenant!.id, { kind, id, bookingId: place.booking || undefined }, { reference, revision }, actor);
  if (result === 'not_found') throw notFound();
  return redirect(href(place, { ok: result === 'saved' && action === 'reopen' ? 'reopened' : result }));
}
