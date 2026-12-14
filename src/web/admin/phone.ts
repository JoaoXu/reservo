// «No telemóvel» (/admin/telemovel): what puts the business on the owner's
// phone. Private calendar links (the agenda in the iPhone or Google calendar)
// and, on the same page, booking alerts (Web Push, see push.ts).
import { html, type SafeHtml } from '../../lib/html.ts';
import { HttpError, htmlReply, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import { FeedError, createFeed, feedCalendar, listFeeds, revokeFeed } from '../../domain/calendar-feed.ts';
import { listStaff } from '../../domain/bookings.ts';
import { tenantBaseUrl } from '../../domain/tenants.ts';
import { isUuid } from '../../lib/validate.ts';
import { adminPage, csrfField, flashFrom, tr } from './layout.ts';
import { pushSection } from './push.ts';

const dateFmt = (d: Date, l: string, tz: string) => new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : 'pt-PT', { day: 'numeric', month: 'short', timeZone: tz }).format(d);

async function calendarSection(ctx: Ctx, fresh: { token: string; staff: string | null } | null): Promise<SafeHtml> {
  const l = ctx.locale;
  const t = ctx.tenant!;
  const owner = ctx.session!.role === 'owner';
  const [feeds, staff] = await Promise.all([listFeeds(t.id), listStaff(t.id)]);
  const base = tenantBaseUrl(t);
  const freshUrl = fresh ? `${base}/calendario/${fresh.token}.ics` : '';
  return html`<section class="panel phone-section" aria-labelledby="cal-title">
    <h2 id="cal-title">${tr(l, 'Agenda no calendário do telemóvel', 'Your agenda in your phone’s calendar')}</h2>
    <p class="muted">${tr(l, 'As marcações aparecem sozinhas no calendário do iPhone, do Google ou do Outlook, e atualizam-se a cada 15 minutos. Cada evento mostra o serviço, o nome do cliente e quem o faz; sem telefones nem emails.', 'Bookings show up by themselves in the iPhone, Google or Outlook calendar and refresh every 15 minutes. Each event shows the service, the customer’s name and who does it; no phone numbers or emails.')}</p>
    ${fresh ? html`<div class="flash flash-ok new-feed" role="status">
      <p><strong>${tr(l, 'Link criado. Copie-o ou abra-o já: por segurança, não o voltamos a mostrar.', 'Link created. Copy it or open it now: for safety, we won’t show it again.')}</strong></p>
      <p class="feed-url"><code>${freshUrl}</code></p>
      <p class="actions">
        <a class="btn" href="${freshUrl.replace(/^https?:/, 'webcal:')}">${tr(l, 'Abrir no calendário do iPhone ou Mac', 'Open in the iPhone or Mac calendar')}</a>
        <a class="btn btn-quiet" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(freshUrl.replace(/^https?:/, 'webcal:'))}" rel="noopener" target="_blank">${tr(l, 'Juntar ao Google Calendar', 'Add to Google Calendar')}</a>
        <button type="button" class="btn btn-quiet js-copy" data-copy="${freshUrl}" data-done="${tr(l, 'Copiado', 'Copied')}" hidden>${tr(l, 'Copiar o link', 'Copy the link')}</button>
      </p>
    </div>` : ''}
    ${feeds.length ? html`<ul class="feed-list">${feeds.map((f) => html`<li>
      <span><strong>${f.staff_name ?? tr(l, 'Toda a agenda', 'The whole agenda')}</strong>
        <small class="muted">${tr(l, `Criado a ${dateFmt(f.created_at, l, t.timezone)}`, `Made on ${dateFmt(f.created_at, l, t.timezone)}`)}${f.last_used_at ? tr(l, `, lido a ${dateFmt(f.last_used_at, l, t.timezone)}`, `, read on ${dateFmt(f.last_used_at, l, t.timezone)}`) : tr(l, ', ainda não lido', ', not read yet')}</small></span>
      ${owner ? html`<form method="post" action="/admin/telemovel/calendario/${f.id}/apagar" data-confirm="${tr(l, 'Desligar este link? O calendário onde foi juntado deixa de receber marcações.', 'Turn this link off? The calendar it was added to stops getting bookings.')}">${csrfField(ctx)}
        <button class="linklike danger" type="submit">${tr(l, 'Desligar', 'Turn off')}</button></form>` : ''}
    </li>`)}</ul>` : ''}
    ${owner ? html`<form method="post" action="/admin/telemovel/calendario" class="form inline-form">${csrfField(ctx)}
      <label>${tr(l, 'Novo link para', 'New link for')}<select name="staff_id">
        <option value="">${tr(l, 'Toda a agenda', 'The whole agenda')}</option>
        ${staff.map((s) => html`<option value="${s.id}">${s.name}</option>`)}
      </select></label>
      <button class="btn" type="submit">${tr(l, 'Criar link', 'Create link')}</button>
    </form>` : html`<p class="muted">${tr(l, 'Só o responsável cria links de calendário.', 'Only the owner creates calendar links.')}</p>`}
  </section>`;
}

/** GET /admin/telemovel */
export async function phonePage(ctx: Ctx, fresh: { token: string; staff: string | null } | null = null): Promise<Reply> {
  const l = ctx.locale;
  const body = html`<h1>${tr(l, 'No telemóvel', 'On your phone')}</h1>
  <p class="muted">${tr(l, 'Avisos das marcações e a agenda no calendário, para não depender do email.', 'Booking alerts and your agenda in your calendar, so you don’t depend on email.')}</p>
  ${await pushSection(ctx)}
  ${await calendarSection(ctx, fresh)}`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'No telemóvel', 'On your phone'), body, flash: fresh ? null : flashFrom(ctx), scripts: ['/static/js/phone.js'] }), 200, { 'cache-control': 'private, no-store' });
}

/** POST /admin/telemovel/calendario: makes a link and shows it once (a page, not a redirect: the token isn't kept). */
export async function feedCreate(ctx: Ctx): Promise<Reply> {
  const body = await readBody(ctx);
  const staffId = String(body.staff_id ?? '') || null;
  if (staffId && !isUuid(staffId)) throw new HttpError(400, 'Bad request');
  try {
    const token = await createFeed(ctx.tenant!.id, staffId, ctx.session!.userId);
    return phonePage(ctx, { token, staff: staffId });
  } catch (err) {
    if (err instanceof FeedError) return redirect('/admin/telemovel?ok=feed_limit');
    throw err;
  }
}

/** POST /admin/telemovel/calendario/:id/apagar */
export async function feedRevoke(ctx: Ctx): Promise<Reply> {
  if (!isUuid(ctx.params.id) || !(await revokeFeed(ctx.tenant!.id, ctx.params.id))) throw new HttpError(404, 'Not found');
  return redirect('/admin/telemovel?ok=feed_revoked');
}

/** GET /calendario/:token(.ics) on the business's own host: the calendar itself. */
export async function feedIcs(ctx: Ctx): Promise<Reply> {
  const token = ctx.params.token.replace(/\.ics$/, '');
  const ics = await feedCalendar(ctx.tenant!.id, token);
  if (ics === null) throw new HttpError(404, 'Not found');
  return { status: 200, headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=300', 'x-robots-tag': 'noindex' }, body: ics };
}
