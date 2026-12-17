// The platform's home page (PLATFORM_DOMAIN/, also www. and app.): one salon
// in three designs, the demos to visit and book on, a look at the dashboard
// (booking-story.ts), prices, questions, contact. /como-funciona has the full
// tour, the editor and how sign-up goes.
// On platform.css with its own home.css; the same CSP as everything else.
// Nothing in this file needs JavaScript: public/js/home-nav.js only floats the
// bar on scroll and closes the phone menu. Every picture is a capture of the real
// product (public/img/home); every claim is a shipped feature.
import { html, type SafeHtml } from '../lib/html.ts';
import { config } from '../config.ts';
import { sql } from '../db.ts';
import { checkSameOrigin, htmlReply, readBody, redirect, type Ctx, type Reply } from '../http/core.ts';
import { rateLimit } from '../http/guards.ts';
import { formatMoney } from '../lib/time.ts';
import { billingEnabled } from '../domain/billing.ts';
import { PLAN, TRIAL_DAYS } from '../domain/plans.ts';
import { tenantBaseUrl } from '../domain/tenants.ts';
import { emailFounders } from '../domain/notify.ts';
import { tr } from './admin/layout.ts';
import type { Locale } from '../lib/i18n.ts';
import { inTown } from '../lib/i18n.ts';
import { ASSET_VERSION } from './layout.ts';
import { wordmark } from './brand.ts';
import { bookingStory } from './booking-story.ts';
import { platformHomeUrl } from '../domain/legal.ts';

/** The demo businesses, in the order shown; each has a -wide and a -phone screenshot. */
const DEMOS = ['esmalte', 'navalha', 'mare'] as const;
const TRADE: Record<string, [string, string]> = {
  barber: ['barbearia', 'barbershop'], salon: ['cabeleireiro', 'hair salon'], nails: ['salão de unhas', 'nail salon'], massage: ['estúdio de massagem', 'massage studio'],
};
interface Demo { slug: string; name: string; business_type: string; city: string; url: string }

/** Only the demos that exist here: a link is never shown to a business that isn't there. */
async function demos(): Promise<Demo[]> {
  const rows = await sql<{ slug: string; name: string; business_type: string; city: string | null; primary_domain: string | null }[]>`
    select slug, name, business_type, content->>'city' as city,
      (select domain from tenant_domains p where p.tenant_id = t.id and p.is_primary and p.status = 'active') as primary_domain
    from tenants t where status = 'demo' and slug in ${sql([...DEMOS])}`;
  return DEMOS.flatMap((slug) => {
    const r = rows.find((x) => x.slug === slug);
    return r ? [{ slug, name: r.name, business_type: r.business_type, city: r.city ?? '', url: tenantBaseUrl(r) }] : [];
  });
}

interface ContactForm { name: string; business: string; contact: string; message: string }

const vatExempt = () => config.billingVatMode === 'pt_article_53';

/** The shell of the home page and the tour (/como-funciona), whose section links lead back to the home page. */
function page(ctx: Ctx, body: SafeHtml, hasDemos: boolean, { status = 200, tour = false }: { status?: number; tour?: boolean } = {}): Reply {
  const l = ctx.locale;
  const path = tour ? '/como-funciona' : '/';
  const home = tour ? '/' : '';
  const other = l === 'pt' ? 'en' : 'pt';
  const families = config.siteFamiliesEnabled;
  const salvia = families && !tour;
  const title = tour ? `${tr(l, 'Como funciona', 'How it works')} · ${config.platformName}`
    : `${config.platformName}: ${tr(l, 'site e marcações online para o seu negócio', 'website and online booking for your business')}`;
  const description = tour ? tr(l, 'Veja como uma marcação passa do site para a agenda, como receber o pagamento online e como mudar o seu site.', 'See how a booking goes from the website to the calendar, how to take online payments and how to change your site.')
    : tr(l, `Site com marcações online para cabeleireiros, barbearias, salões de unhas e estúdios de massagem. ${TRIAL_DAYS} dias grátis, sem cartão e sem comissão.`,
    `A website with online booking for hair salons, barbershops, nail salons and massage studios. ${TRIAL_DAYS} days free, no card and no commission.`);
  const base = `${platformHomeUrl()}${path}`;
  const url = `${base}${l === 'en' ? '?lang=en' : ''}`;
  const share = tour ? { file: `tour-list-${l}-wide`, w: 1800, h: 1200, alt: tr(l, 'Agenda do estúdio de demonstração Maré', 'Schedule for the Maré demo studio') } : families
    ? { file: `casa-noir-${l}-wide`, w: 1200, h: 750, alt: tr(l, 'O site de um salão de demonstração, com o botão para marcar', 'A demo salon’s website, with its booking button') }
    : { file: 'editor', w: 1280, h: 800, alt: tr(l, 'O editor do site, com um estúdio de demonstração', 'The site editor, with a demo studio') };
  /** The bar's links, also in the phone menu. */
  const sections: [string, string][] = [
    ...(hasDemos ? [[`${home}#exemplos`, tr(l, 'Exemplos', 'Examples')] as [string, string]] : []),
    ['/como-funciona', tr(l, 'Como funciona', 'How it works')],
    [`${home}#precos`, tr(l, 'Preços', 'Prices')],
  ];
  const current = (href: string) => (href === path ? html`aria-current="page"` : '');
  return htmlReply(html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}" class="mc">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="theme-color" content="${salvia ? '#f8faf8' : families ? '#09090b' : '#f7f3ea'}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${config.platformName}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="${l === 'en' ? 'en_GB' : 'pt_PT'}">
<meta property="og:locale:alternate" content="${l === 'en' ? 'pt_PT' : 'en_GB'}">
<meta property="og:image" content="${platformHomeUrl()}/static/img/home/${share.file}.webp?v=${ASSET_VERSION}">
<meta property="og:image:width" content="${share.w}">
<meta property="og:image:height" content="${share.h}">
<meta property="og:image:alt" content="${share.alt}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="pt-PT" href="${base}?lang=pt"><link rel="alternate" hreflang="en" href="${base}?lang=en"><link rel="alternate" hreflang="x-default" href="${base}">
<link rel="preload" href="/static/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/static/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/platform.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/home.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/booking-story.css?v=${ASSET_VERSION}">
${salvia ? html`<link rel="stylesheet" href="/static/css/salvia.css?v=${ASSET_VERSION}">` : ''}
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
<script src="/static/js/home-nav.js?v=${ASSET_VERSION}" defer></script>
</head>
<body class="home${families ? ' home-families' : ''}">
<a class="skip" href="#main">${tr(l, 'Saltar para o conteúdo', 'Skip to content')}</a>
<header class="bar${families ? ' night' : ''}">
  ${wordmark('/')}
  <nav aria-label="${tr(l, 'Principal', 'Main')}">
    ${sections.map(([href, label]) => html`<a class="bar-more" href="${href}" ${current(href)}>${label}</a>`)}
    <a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a>
    <a class="bar-more" href="${path}?lang=${other}" hreflang="${other}" lang="${other === 'en' ? 'en' : 'pt-PT'}" aria-label="${other === 'en' ? 'EN, English' : 'PT, Português'}">${other === 'en' ? 'EN' : 'PT'}</a>
    <a class="mc-btn mc-btn-sm" href="/criar">${tr(l, 'Criar site', 'Create site')}</a>
    <details class="menu">
      <summary class="menu-btn" aria-label="Menu"><span aria-hidden="true"></span></summary>
      <ul class="menu-list">
        ${sections.map(([href, label]) => html`<li><a href="${href}" ${current(href)}>${label}</a></li>`)}
        <li><a href="${home}#contacto">${tr(l, 'Contacto', 'Contact')}</a></li>
        <li class="menu-lang"><a href="${path}?lang=${other}" hreflang="${other}" lang="${other === 'en' ? 'en' : 'pt-PT'}">${other === 'en' ? 'English' : 'Português'}</a></li>
      </ul>
    </details>
  </nav>
</header>
<main id="main" tabindex="-1">${body}</main>
<footer class="foot night">
  ${wordmark('/')}
  <nav aria-label="${tr(l, 'Rodapé', 'Footer')}"><a href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a> <a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a>
    ${tour ? sections.filter(([href]) => href !== path).map(([href, label]) => html`<a href="${href}">${label}</a> `) : ''}<a href="${home}#contacto">${tr(l, 'Contacto', 'Contact')}</a> <a href="/privacidade">${tr(l, 'Privacidade', 'Privacy')}</a> <a href="/termos">${tr(l, 'Termos', 'Terms')}</a> <a href="/dpa">${tr(l, 'Tratamento de dados', 'Data processing')}</a></nav>
</footer>
</body>
</html>`, status, { 'cache-control': 'private, no-store' });
}

/**
 * The reminder channels customers actually get: only those switched on in
 * config (email always; SMS and WhatsApp once their providers are live), so
 * the page never advertises a channel that doesn't send.
 */
function reminderClaim(l: Locale): string {
  const pt = ['email'], en = ['email'];
  if (config.notify.smsProvider !== 'log') { pt.push('SMS'); en.push('text'); }
  if (config.notify.whatsappProvider !== 'log') { pt.push('WhatsApp'); en.push('WhatsApp'); }
  const list = (xs: string[], and: string) => xs.length > 1 ? `${xs.slice(0, -1).join(', ')} ${and} ${xs.at(-1)}` : xs[0];
  return tr(l, `Lembrete aos clientes por ${list(pt, 'ou')} na véspera, com o link para mudar a hora ou cancelar.`, `A reminder to customers by ${list(en, 'or')} the day before, with the link to change the time or cancel.`);
}

const img = (name: string, w: number, h: number, alt: string, eager = false) =>
  html`<img src="/static/img/home/${name}.webp?v=${ASSET_VERSION}" width="${w}" height="${h}" alt="${alt}" ${eager ? html`fetchpriority="high"` : html`loading="lazy"`} decoding="async">`;

/** What it costs, under the first button. */
function offer(l: Locale): SafeHtml {
  const price = formatMoney(PLAN.price_cents, l);
  return html`<ul class="offer">
    <li>${tr(l, `${TRIAL_DAYS} dias grátis, sem cartão`, `${TRIAL_DAYS} days free, no card`)}</li>
    <li><a href="#precos">${tr(l, `${price}/mês`, `${price}/month`)}</a>${vatExempt() ? '' : tr(l, ' + IVA se aplicável', ' + VAT if applicable')}</li>
    <li class="offer-more">${tr(l, 'Sem comissão sobre marcações', 'No commission on bookings')}</li>
  </ul>`;
}

/** Two lines on a phone, so the preview shows before any scrolling. */
const lede = (l: Locale) => tr(l, 'Para salões, barbearias e estúdios de bem-estar. O cliente escolhe a hora e a marcação entra na sua agenda.', 'For salons, barbershops and wellness studios. Clients pick a time and it goes straight into your calendar.');

/** Beside the prices' button: the trial, and whether a plan can be paid for yet. */
function trialTerms(l: Locale): string {
  if (billingEnabled() && !config.checkoutPaused) return tr(l, `${TRIAL_DAYS} dias grátis, sem cartão. Cancele quando quiser.`, `${TRIAL_DAYS} days free, no card needed. Cancel whenever you like.`);
  return tr(l, `Os ${TRIAL_DAYS} dias grátis começam ao publicar. Não precisa de cartão e no fim não há cobrança automática. As subscrições pagas ainda não estão disponíveis.`,
    `Your ${TRIAL_DAYS}-day trial starts when you publish. No card needed. You won’t be charged when it ends. Paid subscriptions aren’t available yet.`);
}

/** The quiet second action. The demos are only linked when there are some. */
const second = (l: Locale, hasDemos: boolean) => hasDemos
  ? html`<a class="quiet" href="#exemplos">${tr(l, 'Ver exemplos', 'See examples')}</a>`
  : html`<a class="quiet" href="#contacto">${tr(l, 'Prefiro ajuda na criação', 'Get help with setup')}</a>`;

function familyHero(l: Locale, hasDemos: boolean): SafeHtml {
  const designs = [['noir', 'Noir'], ['editorial', 'Éditorial'], ['aura', 'Aura']] as const;
  return html`<section class="family-hero night" aria-labelledby="hero-title">
    <div class="family-intro">
      <h1 id="hero-title">${tr(l, 'O seu site, já com marcações online.', 'Your website, with booking built in.')}</h1>
      <p class="lede">${lede(l)}</p>
      <form class="family-start" id="family-start" method="post" action="/criar/inicio">
        <div class="actions"><button class="mc-btn mc-btn-lg" type="submit">${tr(l, 'Criar o meu site', 'Create my site')}</button> ${second(l, hasDemos)}</div>
      </form>
      ${offer(l)}
    </div>
    <fieldset class="family-demo"><legend class="mc-sr">${tr(l, 'Comparar três designs do mesmo salão', 'Compare three designs of the same salon')}</legend>
      ${designs.map(([id, name], i) => html`<input type="radio" name="show-design" id="demo-${id}" ${i === 0 ? 'checked' : ''}><label for="demo-${id}">${name}</label>`)}
      ${designs.map(([id, name], i) => html`<picture class="demo-view view-${id}">
        <source media="(max-width: 600px)" srcset="/static/img/home/casa-${id}-${l}-phone.webp?v=${ASSET_VERSION}" width="390" height="580">
        ${img(`casa-${id}-${l}-wide`, 1200, 750, tr(l, `O site do salão Casa Lume no design ${name}, com o botão para marcar`, `The Casa Lume salon website in the ${name} design, with its booking button`), i === 0)}
      </picture>`)}
      <p class="demo-note">${tr(l, 'Casa Lume é um salão fictício.', 'Casa Lume is a fictional salon.')}</p>
    </fieldset>
    <details class="brief"><summary>${tr(l, 'Juntar uma frase de apresentação (opcional)', 'Add a line about your business (optional)')}</summary>
      <label for="business-intro">${tr(l, 'Como apresentaria o seu negócio?', 'How would you introduce your business?')}</label>
      <textarea id="business-intro" name="brief" form="family-start" maxlength="300" rows="3" aria-describedby="business-intro-hint" placeholder="${tr(l, 'Somos um salão de cabeleireiro em Lisboa, especializado em caracóis…', 'We’re a hair salon in Lisbon specialising in curls…')}"></textarea>
      <p id="business-intro-hint">${tr(l, 'Aparece no topo do seu site. Pode mudá-la depois.', 'It shows at the top of your site. You can change it later.')}</p>
      <button class="mc-btn mc-btn-secondary" type="submit" form="family-start">${tr(l, 'Continuar com esta frase', 'Continue with this line')}</button>
    </details>
  </section>`;
}

/** The first screen while the design families are switched off: the three proposals that sign-up makes. */
function classicHero(l: Locale, hasDemos: boolean): SafeHtml {
  return html`<section class="hero" aria-labelledby="hero-title">
    <div class="hero-text">
      <h1 id="hero-title">${tr(l, 'O seu site, já com marcações online.', 'Your website, with booking built in.')}</h1>
      <p class="lede">${lede(l)}</p>
      <p class="actions"><a class="mc-btn mc-btn-accent mc-btn-lg" href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a> ${second(l, hasDemos)}</p>
      ${offer(l)}
    </div>
    <figure class="trio">
      <ul>
        <li>${img('proposal-organic', 390, 780, tr(l, 'O site de Maré no estilo orgânico, num telemóvel', 'Maré’s site in the organic style, on a phone'), true)}<span>${tr(l, 'Orgânico', 'Organic')}</span></li>
        <li>${img('proposal-editorial', 390, 780, tr(l, 'O mesmo site no estilo editorial', 'The same site in the editorial style'), true)}<span>${tr(l, 'Editorial', 'Editorial')}</span></li>
        <li>${img('proposal-minimal', 390, 780, tr(l, 'O mesmo site no estilo minimalista', 'The same site in the minimal style'), true)}<span>${tr(l, 'Minimalista', 'Minimal')}</span></li>
      </ul>
      <figcaption>${tr(l, 'O mesmo estúdio fictício em três estilos.', 'The same fictional studio in three styles.')}</figcaption>
    </figure>
  </section>`;
}

/**
 * The demos, one large preview at a time. Radios choose it, so it works with
 * the keyboard and without JavaScript; only the selected business shows its links.
 */
function demoStage(l: Locale, list: Demo[]): SafeHtml {
  // Always explicit: a language chosen on an earlier visit to the demo must not win.
  const lang = `?lang=${l}`;
  return html`<section class="band showcase night" id="exemplos" aria-labelledby="demos-title">
    <div class="head">
      <h2 id="demos-title">${tr(l, 'Entre no site. Marque como um cliente.', 'Step inside. Book as a customer would.')}</h2>
      <div>
        <p>${tr(l, 'São negócios fictícios com sites a funcionar. Faça uma marcação do princípio ao fim: os pagamentos são simulados.', 'These are fictional businesses with working sites. Make a booking from start to finish: payments are simulated.')}</p>
        ${l === 'en' ? html`<p class="small">The previews are in Portuguese. The links open each site in English.</p>` : ''}
      </div>
    </div>
    <fieldset><legend class="mc-sr">${tr(l, 'Escolher o negócio a mostrar', 'Choose which business to show')}</legend>
      <div class="stage">${list.map((d, i) => {
        const trade = TRADE[d.business_type] ?? [d.business_type, d.business_type];
        const kind = tr(l, trade[0], trade[1]);
        const what = `${kind}${d.city ? ` ${inTown(d.city, l)}` : ''}`;
        const where = html`<span class="mc-sr">: ${d.name} (${tr(l, 'abre num separador novo', 'opens in a new tab')})</span>`;
        return html`<div class="biz">
          <input type="radio" name="show-business" id="biz-${d.slug}" ${i === 0 ? 'checked' : ''}>
          <label for="biz-${d.slug}"><strong>${d.name}</strong> <span>${kind.charAt(0).toUpperCase() + kind.slice(1)}</span> <span>${d.city}</span></label>
          <p class="demo-links">
            <a href="${d.url}/${lang}" target="_blank" rel="noopener">${tr(l, 'Ver o site', 'View website')}${where}</a>
            <a class="book" href="${d.url}/marcar${lang}" target="_blank" rel="noopener">${tr(l, 'Experimentar marcar', 'Try booking')}<span class="booking-name" aria-hidden="true"> · ${d.name}</span>${where}</a></p>
          <a class="biz-view" href="${d.url}/${lang}" target="_blank" rel="noopener" aria-label="${tr(l, `Ver o site de ${d.name} (abre num separador novo)`, `View ${d.name}’s site (opens in a new tab)`)}">
            <div class="biz-bar" aria-hidden="true"><span>${new URL(d.url).host}</span></div>
            <picture>
              <source media="(max-width: 600px)" srcset="/static/img/home/${d.slug}-phone.webp?v=${ASSET_VERSION}" width="390" height="800">
              ${img(`${d.slug}-wide`, 1280, 968, tr(l, `O site de ${d.name}, ${what}`, `${d.name}’s website, a ${what}`))}
            </picture>
          </a>
        </div>`;
      })}</div>
    </fieldset>
  </section>`;
}

/** What happens around a booking: a full payment, the team's hours and the reminder, drawn with sample data. */
function dailyProof(l: Locale): SafeHtml {
  const days = l === 'en' ? ['M', 'T', 'W', 'T', 'F', 'S'] : ['S', 'T', 'Q', 'Q', 'S', 'S'];
  const team: [string, string, string][] = [['Inês', '111110', '10:00–18:00'], ['Rafael', '011111', '12:00–20:00'], ['Mariana', '101011', '09:00–15:00']];
  return html`<section class="band proof" aria-labelledby="proof-title">
    <div class="proof-head">
      <h2 id="proof-title">${tr(l, 'Mais do que uma agenda', 'More than a calendar')}</h2>
      <p class="sample">${tr(l, 'Exemplo com dados fictícios', 'Example with fictional data')}</p>
    </div>
    <ul class="proof-panel">
      <li>
        <h3>${tr(l, 'Pagamento online', 'Online payment')}</h3>
        <p>${tr(l, 'O cliente já pagou a massagem ao marcar. No dia, não há nada a cobrar.', 'The client paid in full when booking. There’s nothing to collect on the day.')}</p>
        <dl class="proof-art receipt">
          <div><dt>${tr(l, 'Massagem de relaxamento', 'Relaxing massage')}</dt><dd>${formatMoney(5500, l)}</dd></div>
          <div class="paid"><dt>${tr(l, 'Pago online', 'Paid online')}</dt><dd>${formatMoney(5500, l)}</dd></div>
          <div><dt>${tr(l, 'A pagar no dia', 'To pay on the day')}</dt><dd>${formatMoney(0, l)}</dd></div>
        </dl>
      </li>
      <li>
        <h3>${tr(l, 'O horário de cada pessoa', 'Hours for each person')}</h3>
        <p>${tr(l, 'Cada um com os seus dias e horas. O site só mostra o que está livre.', 'Everyone has their own days and times. The site only shows what’s free.')}</p>
        <ul class="proof-art rota">${team.map(([name, on, hours]) => html`<li><strong>${name}</strong>
          <span class="days" aria-hidden="true">${days.map((d, i) => html`<span class="${on[i] === '1' ? 'on' : 'off'}">${d}</span>`)}</span>
          <span>${hours}</span></li>`)}</ul>
      </li>
      <li>
        <h3>${tr(l, 'Lembretes automáticos', 'Automatic reminders')}</h3>
        <p>${reminderClaim(l)}</p>
        <div class="proof-art note">
          <strong>${tr(l, 'Amanhã às 14:30', 'Tomorrow at 14:30')}</strong>
          <span>${tr(l, 'Massagem de relaxamento com Inês', 'Relaxing massage with Inês')}</span>
          <span class="note-detail">${tr(l, 'Inclui ligação para alterar ou cancelar', 'Includes a link to reschedule or cancel')}</span>
        </div>
      </li>
    </ul>
  </section>`;
}

export async function homePage(ctx: Ctx, form?: { values: ContactForm; errors: Record<string, string> }): Promise<Reply> {
  const l = ctx.locale;
  const list = await demos();
  const body = html`
  ${config.siteFamiliesEnabled ? familyHero(l, list.length > 0) : classicHero(l, list.length > 0)}

  ${list.length ? demoStage(l, list) : ''}

  ${bookingStory(l, false)}

  ${homeEnd(ctx, form)}`;
  return page(ctx, body, list.length > 0, { status: form ? 422 : 200 });
}

/** GET /como-funciona: the product tour, then the editor, sign-up and what happens around a booking. */
export async function tourPage(ctx: Ctx): Promise<Reply> {
  const l = ctx.locale;
  const list = await demos();
  return page(ctx, html`
  ${bookingStory(l, true, list.find((d) => d.slug === 'mare')?.url)}

  ${editorAndSteps(l)}

  ${dailyProof(l)}

  <section class="band tour-end night" aria-labelledby="tour-end-title">
    <h2 id="tour-end-title">${tr(l, 'Comece pelo seu site.', 'Start with your website.')}</h2>
    <p class="actions"><a class="mc-btn mc-btn-lg" href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a> <a class="quiet" href="/#precos">${tr(l, 'Ver preços', 'See prices')}</a></p>
  </section>`, list.length > 0, { tour: true });
}

/** On the tour: changing the site, then signing up step by step. */
function editorAndSteps(l: Locale): SafeHtml {
  return html`<section class="band edit" id="editor" aria-labelledby="edit-title">
    <div class="head">
      <h2 id="edit-title">${tr(l, 'Para mudar o site, basta tocar.', 'Change the site by tapping it.')}</h2>
      <div>
        <p>${tr(l, 'Toque numa parte e mude o texto, a foto, a disposição ou a cor, no telemóvel ou no computador. Os clientes só veem a mudança quando carregar em Publicar.', 'Tap a part and change the text, the photo, the layout or the colour, on your phone or computer. Customers only see the change when you press Publish.')}</p>
        ${l === 'en' ? html`<p class="small">Shown in Portuguese. The editor is also in English.</p>` : ''}
      </div>
    </div>
    <fieldset class="edit-tour">
      <legend class="mc-sr">${tr(l, 'Vistas do editor', 'Editor previews')}</legend>
      <input id="see-style" type="radio" name="see-editor" checked><label for="see-style">${tr(l, 'Estilo', 'Style')}</label>
      <input id="see-edit" type="radio" name="see-editor"><label for="see-edit">${tr(l, 'Conteúdo', 'Content')}</label>
      <div class="edit-frame">${['style','edit'].map(mode=>html`<picture class="show-${mode}">
        <source media="(max-width: 700px)" srcset="/static/img/home/${mode}-phone.webp?v=${ASSET_VERSION}" width="390" height="794">
        ${img(mode + '-wide', 1280, 800, mode === 'style'
          ? tr(l, 'Paletas de cores no editor do site da Maré', 'Colour options in the Maré website editor')
          : tr(l, 'Página inicial da Maré no editor de conteúdo', 'Maré’s homepage in the content editor'))}
      </picture>`)}</div>
    </fieldset>
  </section>

  <section class="band steps" aria-labelledby="steps-title">
    <div class="head">
      <h2 id="steps-title">${tr(l, 'Do email ao site publicado', 'From your email to a published site')}</h2>
      <p>${tr(l, 'Prefere fazer isto com alguém?', 'Rather do this with someone?')} <a href="/#contacto">${tr(l, 'Peça-nos ajuda', 'Ask us for help')}</a>.</p>
    </div>
    <ol>
      <li><h3>${tr(l, 'Confirme o seu email', 'Verify your email')}</h3><p>${tr(l, 'O seu rascunho fica guardado durante 7 dias. Pode continuar noutro dispositivo.', 'Your draft is saved for 7 days. You can pick it up on another device.')}</p></li>
      <li><h3>${tr(l, 'Fale-nos do seu negócio', 'Tell us about your business')}</h3><p>${tr(l, 'Sugerimos os serviços mais comuns na sua área.', 'We suggest the usual services for your trade.')}</p></li>
      <li><h3>${tr(l, 'Escolha um estilo', 'Choose a style')}</h3><p>${tr(l, 'Compare-os já com o seu nome e os seus serviços.', 'Compare them with your own name and services.')}</p></li>
      <li><h3>${tr(l, 'Reveja e publique', 'Check it and publish')}</h3><p>${tr(l, 'Confirme preços, equipa e horário. As fotos são opcionais.', 'Check prices, team and hours. Photos are optional.')}</p></li>
    </ol>
  </section>`;
}

/** The home page from the prices down: prices, questions, contact and the last word. */
function homeEnd(ctx: Ctx, form?: { values: ContactForm; errors: Record<string, string> }): SafeHtml {
  const l = ctx.locale;
  const sent = ctx.query.get('enviado') === '1';
  const errors = form?.errors ?? {};
  const v = form?.values ?? { name: '', business: '', contact: '', message: '' };
  const err = (k: string) => (errors[k] ? html`<span class="err" role="alert">${errors[k]}</span>` : '');
  const invalid = (k: string) => (errors[k] ? html`aria-invalid="true"` : '');
  const wa = config.contactWhatsapp.replace(/[^\d]/g, '');
  return html`<section class="band prices" id="precos" aria-labelledby="prices-title">
    <div class="prices-lead">
      <h2 id="prices-title">${tr(l, 'Um preço por negócio.', 'One price per business.')}</h2>
      <p class="price"><span class="amount">${formatMoney(PLAN.price_cents, l)}</span> <span>${tr(l, 'por mês', 'per month')}</span></p>
      <p>${tr(l, 'O mesmo preço para quem trabalha a solo ou em equipa. Adicione profissionais sem pagar mais.', 'Pay the same whether you work solo or with a team. Add staff at no extra cost.')}</p>
    </div>
    <div class="prices-start">
      <ul class="plan-benefits">
        <li>${tr(l, 'Site personalizável com marcações ilimitadas', 'Customisable website with unlimited bookings')}</li>
        <li>${tr(l, 'Agenda e horários de toda a equipa', 'Calendar and availability for every team member')}</li>
        <li>${tr(l, 'Pagamentos online e lembretes automáticos', 'Online payments and automatic reminders')}</li>
      </ul>
      <a class="mc-btn mc-btn-accent mc-btn-lg" href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a>
      <p class="trial">${trialTerms(l)}${!billingEnabled() || config.checkoutPaused ? html` <a href="#contacto">${tr(l, 'Fale connosco para continuar depois do período experimental.', 'Contact us about continuing after your trial.')}</a>` : ''}</p>
      <p>${tr(l, 'Não cobramos comissão sobre marcações ou pagamentos. A Stripe cobra uma taxa por cada pagamento online.', 'We take no commission on bookings or payments. If you accept online payments, Stripe charges you its own fees on each one.')}
        ${vatExempt() ? tr(l, 'Em Portugal, IVA isento ao abrigo do artigo 53.º do CIVA.', 'VAT exempt in Portugal under Article 53.') : tr(l, 'Ao preço acresce IVA, quando devido.', 'VAT is added where due.')}</p>
    </div>
    <details class="included">
      <summary>${tr(l, 'Ver tudo o que está incluído', 'See everything included')}</summary>
      <ul>
        <li><h4>${tr(l, 'Endereço próprio', 'Your own address')}</h4><p>${tr(l, `Começa em nome.${config.platformDomain}. Se já tiver um domínio, ou quiser um, ajudamos a ligá-lo.`, `You start at name.${config.platformDomain}. If you have a domain, or want one, we help you connect it.`)}</p></li>
        <li><h4>${tr(l, 'Lembretes', 'Reminders')}</h4><p>${reminderClaim(l)}</p></li>
        <li><h4>${tr(l, 'A agenda no telemóvel', 'Your calendar on your phone')}</h4><p>${tr(l, 'Pode receber um aviso no telemóvel e ver as marcações no calendário do iPhone ou do Google.', 'You can get an alert on your phone and see bookings in your iPhone or Google calendar.')}</p></li>
        <li><h4>${tr(l, 'Português e inglês', 'Portuguese and English')}</h4><p>${tr(l, 'O site e a página de marcação funcionam nas duas línguas. Os textos que não traduzir aparecem em português.', 'The site and the booking page work in both languages. Anything you don’t translate shows in Portuguese.')}</p></li>
        <li><h4>${tr(l, 'Sinal ou pagamento, se quiser', 'Deposits or payments, if you want them')}</h4><p>${tr(l, 'Por cartão e, depois de a Stripe o ativar na sua conta, por MB WAY. Se preferir, os clientes pagam no dia.', 'By card and, once Stripe activates it on your account, by MB WAY. Or customers can pay on the day.')}</p></li>
        <li><h4>${tr(l, 'Mudanças e reembolsos', 'Changes and refunds')}</h4><p>${tr(l, 'Se o cliente mudar a hora, o pagamento acompanha a marcação. Se cancelar dentro do prazo, os pagamentos online elegíveis são reembolsados automaticamente.', 'If a customer changes the time, the payment stays with the booking. If they cancel in time, eligible online payments are refunded automatically.')}</p></li>
        <li><h4>${tr(l, 'Para partilhar', 'Ready to share')}</h4><p>${tr(l, 'Imagem para as histórias do Instagram e cartaz com código QR, no estilo do seu site.', 'An image for Instagram stories and a QR code poster, in your site’s style.')}</p></li>
        <li><h4>${tr(l, 'Dados dos clientes', 'Customer data')}</h4><p>${tr(l, 'Pode exportá-los ou apagá-los.', 'You can export or erase it.')} <a href="/dpa">${tr(l, 'Como e por quem são tratados', 'How it’s processed, and by whom')}</a>.</p></li>
      </ul>
    </details>
  </section>

  <section class="band faq night" aria-labelledby="faq-title">
    <h2 id="faq-title">${tr(l, 'Perguntas', 'Questions')}</h2>
    <div>
      <details><summary>${tr(l, 'Preciso de perceber de sites?', 'Do I need to know about websites?')}</summary><p>${tr(l, 'Não. Indique o nome e o que faz. O resto já vem preenchido com o habitual na sua área e, para mudar alguma coisa, basta tocar nela.', 'No. You write your name and what you do; the rest comes filled in with what’s usual in your trade, and you change things by tapping them.')}</p></details>
      <details><summary>${tr(l, 'E se não tiver fotos?', 'What if I have no photos?')}</summary><p>${tr(l, 'Os estilos também funcionam só com texto e cor. Quando tiver, junte as melhores do Instagram: guarde-as no telemóvel e escolha-as no painel.', 'The styles also work with type and colour alone. When you have some, add your best from Instagram: save them to your phone and pick them in the dashboard.')}</p></details>
      <details><summary>${tr(l, 'E se trabalhar em casa ou ao domicílio?', 'What if I work from home, or go to customers’ homes?')}</summary><p>${tr(l, 'Se trabalha em casa, a morada só fica fora do site se escolher mostrá-la apenas a quem marca. Nesse caso, segue com a confirmação. Se atende ao domicílio, o site diz que vai a casa dos clientes.', 'If you work from home, your address is kept off the site only if you choose to share it just with customers who book. It then comes with their confirmation. If you go to customers’ homes, the site says you come to them.')}</p></details>
      <details><summary>${tr(l, 'Como recebo os pagamentos?', 'How do I get paid?')}</summary><p>${tr(l, 'Os pagamentos online vão diretamente para a sua conta Stripe, sem passar por nós. Os que forem feitos no dia, recebe-os como já faz hoje.', 'Online payments go straight into your own Stripe account, without going through us. Payments on the day reach you as they do now.')}</p></details>
      <details><summary>${tr(l, `A ${config.platformName} passa faturas aos meus clientes?`, `Does ${config.platformName} invoice my customers?`)}</summary><p>${tr(l, 'Não. Continua a emitir as faturas como habitualmente. No painel, regista a referência de cada documento e vê os pagamentos que ainda não têm uma.', 'No. You keep issuing invoices the way you usually do. In the dashboard you record each document’s reference and see which payments don’t have one yet.')}</p></details>
      <details><summary>${tr(l, 'Posso usar o meu próprio domínio?', 'Can I use my own domain?')}</summary><p>${tr(l, `Sim. Começa em nome.${config.platformDomain} e, quando quiser, ligamos o seu domínio.`, `Yes. You start at name.${config.platformDomain} and, whenever you like, we connect your domain.`)}</p></details>
    </div>
  </section>

  <section class="band contact night" id="contacto" aria-labelledby="contact-title">
    <div>
      <h2 id="contact-title">${tr(l, 'Prefere ajuda?', 'Rather have help?')}</h2>
      <p>${tr(l, 'Criamos o site consigo, por telefone ou no seu espaço. Deixe o seu contacto e nós ligamos.', 'We’ll make the site with you, over the phone or at your place. Leave your details and we’ll call.')}</p>
      ${wa || config.contactEmail ? html`<ul class="direct">
        ${wa ? html`<li>WhatsApp: <a href="https://wa.me/${wa}" rel="noopener">${config.contactWhatsapp}</a></li>` : ''}
        ${config.contactEmail ? html`<li>Email: <a href="mailto:${config.contactEmail}">${config.contactEmail}</a></li>` : ''}
      </ul>` : ''}
    </div>
    ${sent ? html`<p class="sent" role="status">${tr(l, 'Pedido enviado. Entramos em contacto em breve.', 'Request sent. We’ll be in touch soon.')}</p>`
      : html`<form method="post" action="/contacto#contacto" class="contact-form" novalidate>
      ${Object.keys(errors).length ? html`<p class="err" role="alert">${tr(l, 'Verifique os campos assinalados.', 'Check the fields marked below.')}</p>` : ''}
      <label>${tr(l, 'O seu nome', 'Your name')}<input name="name" autocomplete="name" required maxlength="100" value="${v.name}" ${invalid('name')}>${err('name')}</label>
      <label>${tr(l, 'Nome do negócio (opcional)', 'Business name (optional)')}<input name="business" autocomplete="organization" maxlength="120" value="${v.business}"></label>
      <label class="wide">${tr(l, 'Telefone ou email', 'Phone or email')}<input name="contact" required maxlength="200" value="${v.contact}" ${invalid('contact')}>${err('contact')}</label>
      <label class="wide">${tr(l, 'Mensagem (opcional)', 'Message (optional)')}<textarea name="message" rows="2" maxlength="2000">${v.message}</textarea></label>
      <p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
      <button class="mc-btn mc-btn-secondary" type="submit">${tr(l, 'Pedir contacto', 'Ask us to call')}</button>
    </form>`}
  </section>

  <section class="band finale night" aria-labelledby="finale-title">
    <h2 id="finale-title">${tr(l, 'Crie o site. Publique quando quiser.', 'Create your site. Publish when you’re ready.')}</h2>
    <p class="actions"><a class="mc-btn mc-btn-lg" href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a>
      <span>${tr(l, `${TRIAL_DAYS} dias grátis, sem cartão`, `${TRIAL_DAYS} days free, no card`)}</span></p>
  </section>`;
}

/** POST /contacto: stored for /ops and emailed to the founders. */
export async function contactSubmit(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const l = ctx.locale;
  const body = await readBody(ctx);
  const s = (k: string, max: number) => String(body[k] ?? '').trim().slice(0, max);
  const values: ContactForm = { name: s('name', 100), business: s('business', 120), contact: s('contact', 200), message: s('message', 2000) };
  if (String(body.website ?? '')) return redirect('/?enviado=1#contacto'); // the honeypot
  const errors: Record<string, string> = {};
  if (!values.name) errors.name = tr(l, 'Diga-nos o seu nome.', 'Tell us your name.');
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.contact);
  if (!isEmail && values.contact.replace(/\D/g, '').length < 9) errors.contact = tr(l, 'Escreva um telefone ou um email.', 'Write a phone number or an email.');
  if (Object.keys(errors).length) return homePage(ctx, { values, errors });
  if (!(await rateLimit(`contact:${ctx.ip}`, 5, 3600))) return homePage(ctx, { values, errors: { name: tr(l, 'Demasiados pedidos. Tente mais tarde ou use o WhatsApp.', 'Too many requests. Try later or use WhatsApp.') } });
  await sql`insert into contact_requests ${sql({ ...values, locale: l, ip: ctx.ip.slice(0, 60) })}`;
  await emailFounders('contact_request', `${config.platformName}: pedido de contacto de ${values.name}`,
    [`Nome: ${values.name}`, `Negócio: ${values.business || '—'}`, `Contacto: ${values.contact}`, '', values.message || '(sem mensagem)', '', `Ver todos: /ops/contactos`].join('\n'));
  return redirect('/?enviado=1#contacto');
}

