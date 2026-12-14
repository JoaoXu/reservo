// «Mais» (/admin/mais): on phones the bottom bar holds five items; this page
// holds the rest of the dashboard, the account and signing out.
import { html } from '../../lib/html.ts';
import { htmlReply, type Ctx, type Reply } from '../../http/core.ts';
import { tb } from '../../lib/i18n.ts';
import { NAV, adminPage, csrfField, tr } from './layout.ts';

const icon = (d: string) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const EXTRA = {
  customers: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3 3-5 6-5s6 2 6 5',
  share: 'M12 3v12M8 7l4-4 4 4M5 13v6h14v-6',
  phone: 'M8 3h8v18H8zM11 18h2',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  site: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  out: 'M15 4h5v16h-5M10 8l-4 4 4 4M6 12h10',
};

export function morePage(ctx: Ctx): Reply {
  const l = ctx.locale;
  const t = ctx.tenant!;
  const owner = ctx.session!.role === 'owner';
  const desk = NAV.filter((n) => n.desk && (owner || n.href === '/admin/team'));
  const body = html`<h1>${tr(l, 'Mais', 'More')}</h1>
  <ul class="more-list">
    ${desk.map((n) => html`<li><a href="${n.href}">${icon(n.icon)}${n.href === '/admin/services' ? tb(l, t.business_type, 'nav.services') : tr(l, n.pt, n.en)}</a></li>`)}
    ${owner ? html`<li><a href="/admin/customers">${icon(EXTRA.customers)}${tr(l, 'Clientes', 'Customers')}</a></li>` : ''}
  </ul>
  <ul class="more-list">
    <li><a href="/admin/partilhar">${icon(EXTRA.share)}${tr(l, 'Partilhar o site', 'Share the site')}</a></li>
    <li><a href="/admin/telemovel">${icon(EXTRA.phone)}${tr(l, 'No telemóvel: avisos e calendário', 'On your phone: alerts and calendar')}</a></li>
    <li><a href="/" target="_blank" rel="noopener">${icon(EXTRA.site)}${tr(l, 'Ver o site', 'View the site')}</a></li>
  </ul>
  <ul class="more-list">
    <li><a href="/admin/account">${icon(EXTRA.account)}${tr(l, 'A sua conta', 'Your account')}: ${ctx.session!.name}</a></li>
    <li><form method="post" action="/admin/logout">${csrfField(ctx)}<button type="submit">${icon(EXTRA.out)}${tr(l, 'Sair', 'Sign out')}</button></form></li>
  </ul>`;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Mais', 'More'), body }));
}
