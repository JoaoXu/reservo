// The platform's home page (PLATFORM_DOMAIN/, also www. and app.): one salon
// in three designs, the demos to book on, what customers and owners see, how
// sign-up goes, prices, questions, contact. On platform.css with its own
// home.css; the same CSP as everything else, and no JavaScript. Every picture
// is a capture of the real product (public/img/home, retaken with
// scripts/home-images.ts); every claim is a shipped feature.
import { html, type SafeHtml } from '../lib/html.ts';
import { config } from '../config.ts';
import { sql } from '../db.ts';
import { checkSameOrigin, htmlReply, readBody, redirect, type Ctx, type Reply } from '../http/core.ts';
import { rateLimit } from '../http/guards.ts';
import { formatMoney } from '../lib/time.ts';
import { billingEnabled } from '../domain/billing.ts';
import { PLANS, TRIAL_DAYS, type Plan } from '../domain/plans.ts';
import { tenantBaseUrl } from '../domain/tenants.ts';
import { emailFounders } from '../domain/notify.ts';
import { tr } from './admin/layout.ts';
import type { Locale } from '../lib/i18n.ts';
import { inTown } from '../lib/i18n.ts';
import { ASSET_VERSION } from './layout.ts';
import { wordmark } from './brand.ts';
import { platformHomeUrl } from '../domain/legal.ts';

/** The demo businesses, in the order shown; each has a screenshot. */
const DEMOS = ['navalha', 'esmalte', 'mare'] as const;
const TRADE: Record<string, [string, string]> = {
  barber: ['barbearia', 'barbershop'], salon: ['cabeleireiro', 'hair salon'], nails: ['salão de unhas', 'nail salon'], massage: ['estúdio de massagem', 'massage studio'],
};
/** Who each plan is for, in the same brackets as planForTeam. */
const TEAM: Record<Plan['id'], [string, string]> = {
  solo: ['1 pessoa na agenda', '1 person on the calendar'],
  equipa: ['2 a 4 pessoas na agenda', '2 to 4 people on the calendar'],
  salao: ['5 ou mais pessoas na agenda', '5 or more people on the calendar'],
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

function page(ctx: Ctx, body: SafeHtml, status = 200): Reply {
  const l = ctx.locale;
  const other = l === 'pt' ? 'en' : 'pt';
  const families = config.siteFamiliesEnabled;
  const title = `${config.platformName}: ${tr(l, 'site e marcações online para o seu negócio', 'website and online booking for your business')}`;
  const description = tr(l, `Site com marcações online para cabeleireiros, barbearias, salões de unhas e estúdios de massagem. ${TRIAL_DAYS} dias grátis, sem cartão e sem comissão.`,
    `A website with online booking for hair salons, barbershops, nail salons and massage studios. ${TRIAL_DAYS} days free, no card and no commission.`);
  const url = `${platformHomeUrl()}/${l === 'en' ? '?lang=en' : ''}`;
  const share = families
    ? { file: `casa-noir-${l}-wide`, w: 1200, h: 750, alt: tr(l, 'O site de um salão de demonstração, com o botão para marcar', 'A demo salon’s website, with its booking button') }
    : { file: 'editor', w: 1280, h: 800, alt: tr(l, 'O editor do site, com um estúdio de demonstração', 'The site editor, with a demo studio') };
  return htmlReply(html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}" class="mc">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="theme-color" content="${families ? '#09090b' : '#f7f3ea'}">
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
<link rel="alternate" hreflang="pt-PT" href="${platformHomeUrl()}/?lang=pt"><link rel="alternate" hreflang="en" href="${platformHomeUrl()}/?lang=en"><link rel="alternate" hreflang="x-default" href="${platformHomeUrl()}/">
<link rel="preload" href="/static/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/static/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/platform.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/home.css?v=${ASSET_VERSION}">
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
</head>
<body class="home${families ? ' home-families' : ''}">
<a class="skip" href="#main">${tr(l, 'Saltar para o conteúdo', 'Skip to content')}</a>
<header class="bar">
  ${wordmark('/')}
  <nav aria-label="${tr(l, 'Principal', 'Main')}">
    <a class="bar-more" href="#como">${tr(l, 'Como funciona', 'How it works')}</a>
    <a href="#precos">${tr(l, 'Preços', 'Prices')}</a>
    <a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a>
    <a href="/?lang=${other}" hreflang="${other}" lang="${other === 'en' ? 'en' : 'pt-PT'}" aria-label="${other === 'en' ? 'EN, English' : 'PT, Português'}">${other === 'en' ? 'EN' : 'PT'}</a>
  </nav>
</header>
<main id="main" tabindex="-1">${body}</main>
<footer class="foot">
  ${wordmark('/')}
  <nav aria-label="${tr(l, 'Rodapé', 'Footer')}"><a href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a> <a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a>
    <a href="#contacto">${tr(l, 'Contacto', 'Contact')}</a> <a href="/termos">${tr(l, 'Termos', 'Terms')}</a> <a href="/dpa">${tr(l, 'Tratamento de dados', 'Data processing')}</a></nav>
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
  const from = formatMoney(PLANS[0].price_cents, l);
  return html`<ul class="offer">
    <li>${tr(l, `${TRIAL_DAYS} dias grátis, sem cartão`, `${TRIAL_DAYS} days free, no card`)}</li>
    <li>${tr(l, `Planos desde ${from}/mês`, `Plans from ${from}/month`)}${vatExempt() ? '' : tr(l, ' + IVA se aplicável', ' + VAT if applicable')}</li>
    <li>${tr(l, 'Sem comissão sobre marcações', 'No commission on bookings')}</li>
  </ul>`;
}

/** Beside the prices' button: the trial, and whether a plan can be paid for yet. */
function trialTerms(l: Locale): string {
  if (billingEnabled() && !config.checkoutPaused) return tr(l, `${TRIAL_DAYS} dias grátis, sem cartão. Cancele quando quiser.`, `${TRIAL_DAYS} days free, no card needed. Cancel whenever you like.`);
  return tr(l, `Experimente grátis durante ${TRIAL_DAYS} dias, sem cartão nem cobrança automática. As subscrições pagas ainda não estão disponíveis.`,
    `Try it free for ${TRIAL_DAYS} days, with no card or automatic charge. Paid subscriptions aren’t available yet.`);
}

/** The quiet second action. The demos are only linked when there are some. */
const second = (l: Locale, hasDemos: boolean) => hasDemos
  ? html`<a class="quiet" href="#exemplos">${tr(l, 'Ver exemplos', 'See examples')}</a>`
  : html`<a class="quiet" href="#contacto">${tr(l, 'Prefiro ajuda na criação', 'Get help with setup')}</a>`;

function familyHero(l: Locale, hasDemos: boolean): SafeHtml {
  const designs = [['noir', 'Noir'], ['editorial', 'Éditorial'], ['aura', 'Aura']] as const;
  return html`<section class="family-hero" aria-labelledby="hero-title">
    <div class="family-intro">
      <h1 id="hero-title">${tr(l, 'O seu site, já com marcações online.', 'Your website, with booking built in.')}</h1>
      <p class="lede">${tr(l, 'Para cabeleireiros, barbearias, unhas e massagem. O cliente escolhe a hora e a marcação aparece na sua agenda.', 'For hair salons, barbershops, nails and massage. Customers pick a time and the booking shows up in your calendar.')}</p>
      <form class="family-start" method="post" action="/criar/inicio">
        <div class="actions"><button class="mc-btn mc-btn-lg" type="submit">${tr(l, 'Criar o meu site', 'Create my site')}</button> ${second(l, hasDemos)}</div>
        <details class="brief"><summary>${tr(l, 'Juntar uma frase de apresentação (opcional)', 'Add a line about your business (optional)')}</summary>
          <label for="business-intro">${tr(l, 'Como apresentaria o seu negócio?', 'How would you introduce your business?')}</label>
          <textarea id="business-intro" name="brief" maxlength="300" rows="3" aria-describedby="business-intro-hint" placeholder="${tr(l, 'Somos um salão de cabeleireiro em Lisboa, especializado em caracóis…', 'We’re a hair salon in Lisbon specialising in curls…')}"></textarea>
          <p id="business-intro-hint">${tr(l, 'Aparece no topo do seu site. Pode mudá-la depois.', 'It shows at the top of your site. You can change it later.')}</p>
        </details>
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
  </section>`;
}

/** The first screen while the design families are switched off: the three proposals that sign-up makes. */
function classicHero(l: Locale, hasDemos: boolean): SafeHtml {
  return html`<section class="hero" aria-labelledby="hero-title">
    <div class="hero-text">
      <h1 id="hero-title">${tr(l, 'O seu site, já com marcações online.', 'Your website, with booking built in.')}</h1>
      <p class="lede">${tr(l, 'Para cabeleireiros, barbearias, unhas e massagem. O cliente escolhe a hora e a marcação aparece na sua agenda.', 'For hair salons, barbershops, nails and massage. Customers pick a time and the booking shows up in your calendar.')}</p>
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

function demoList(l: Locale, list: Demo[]): SafeHtml {
  const lang = l === 'en' ? '?lang=en' : '';
  return html`<section class="band demos" id="exemplos" aria-labelledby="demos-title">
    <div class="head">
      <h2 id="demos-title">${tr(l, 'Experimente marcar, como um cliente.', 'Try booking, as a customer would.')}</h2>
      <p>${tr(l, 'São negócios fictícios com sites a funcionar. Faça uma marcação do princípio ao fim: os pagamentos são simulados.', 'These are fictional businesses with working sites. Make a booking from start to finish: payments are simulated.')}</p>
    </div>
    <ul>${list.map((d) => {
      const trade = TRADE[d.business_type] ?? [d.business_type, d.business_type];
      const what = `${tr(l, trade[0], trade[1])}${d.city ? ` ${inTown(d.city, l)}` : ''}`;
      const where = html`<span class="mc-sr">: ${d.name} (${tr(l, 'abre num separador novo', 'opens in a new tab')})</span>`;
      return html`<li>
        ${img(d.slug, 390, 760, tr(l, `O site de ${d.name}, ${what}, num telemóvel`, `${d.name}’s website, a ${what}, on a phone`))}
        <div>
          <h3><strong>${d.name}</strong></h3>
          <p>${tr(l, 'Exemplo fictício:', 'Fictional example:')} ${what}</p>
          <p class="demo-links"><a class="mc-btn mc-btn-accent" href="${d.url}/marcar${lang}" target="_blank" rel="noopener">${tr(l, 'Experimentar marcar', 'Try booking')}${where}</a>
            <a class="quiet" href="${d.url}/${lang}" target="_blank" rel="noopener">${tr(l, 'Ver o site', 'View website')}${where}</a></p>
        </div>
      </li>`;
    })}</ul>
  </section>`;
}

export async function homePage(ctx: Ctx, form?: { values: ContactForm; errors: Record<string, string> }): Promise<Reply> {
  const l = ctx.locale;
  const list = await demos();
  const sent = ctx.query.get('enviado') === '1';
  const errors = form?.errors ?? {};
  const v = form?.values ?? { name: '', business: '', contact: '', message: '' };
  const err = (k: string) => (errors[k] ? html`<span class="err" role="alert">${errors[k]}</span>` : '');
  const invalid = (k: string) => (errors[k] ? html`aria-invalid="true"` : '');
  const wa = config.contactWhatsapp.replace(/[^\d]/g, '');

  const body = html`
  ${config.siteFamiliesEnabled ? familyHero(l, list.length > 0) : classicHero(l, list.length > 0)}

  ${list.length ? demoList(l, list) : ''}

  <section class="band story" aria-labelledby="story-title">
    <div class="story-text">
      <h2 id="story-title">${tr(l, 'O cliente marca. A equipa vê.', 'The customer books. The team sees it.')}</h2>
      <p>${tr(l, 'A hora escolhida deixa logo de estar disponível. Ninguém da equipa fica com duas marcações ao mesmo tempo.', 'The chosen time leaves the list of free times straight away. Nobody on the team gets two bookings at once.')}</p>
      ${l === 'en' ? html`<p class="small">The screens here are in Portuguese. The booking pages and the dashboard are also in English.</p>` : ''}
    </div>
    <article class="view">
      <div class="shot">${img('booking', 390, 780, tr(l, 'A página de marcação de um estúdio de demonstração, num telemóvel', 'A demo studio’s booking page, on a phone'))}</div>
      <h3>${tr(l, 'Para quem marca', 'For the customer')}</h3>
      <p>${tr(l, 'Escolhe o serviço, a pessoa e uma hora livre, de dia ou de noite. Com o link da confirmação, muda a hora ou cancela até ao prazo que definir.', 'They choose the service, the person and a free time, at any hour. With the link in their confirmation they change the time or cancel, up to the deadline you set.')}</p>
    </article>
    <article class="view">
      <div class="shot">${img('agenda', 390, 780, tr(l, 'A agenda do dia de um estúdio de demonstração, num telemóvel', 'A demo studio’s agenda for the day, on a phone'))}</div>
      <h3>${tr(l, 'Para quem atende', 'For you and your team')}</h3>
      <p>${tr(l, 'O dia por ordem, com cada cliente a um toque: ligar ou WhatsApp. Pode receber um aviso no telemóvel e ver as marcações no calendário do iPhone ou do Google.', 'The day in order, with each customer one tap away: call or WhatsApp. You can get an alert on your phone and see bookings in your iPhone or Google calendar.')}</p>
    </article>
  </section>

  <section class="band edit" aria-labelledby="edit-title">
    <div>
      <h2 id="edit-title">${tr(l, 'Para mudar o site, basta tocar.', 'Change the site by tapping it.')}</h2>
      <p>${tr(l, 'Toque numa parte e mude o texto, a foto, a disposição ou a cor, no telemóvel ou no computador. Os clientes só veem a mudança quando carregar em Publicar.', 'Tap a part and change the text, the photo, the layout or the colour, on your phone or computer. Customers only see the change when you press Publish.')}</p>
    </div>
    <div class="shot">${img('editor', 1280, 800, tr(l, 'O editor: à esquerda as opções da secção, à direita o site de um estúdio de demonstração', 'The editor: the section’s options on the left, a demo studio’s site on the right'))}</div>
  </section>

  <section class="band included" aria-labelledby="included-title">
    <h2 id="included-title">${tr(l, 'Incluído em todos os planos', 'Included in every plan')}</h2>
    <ul>
      <li><h3>${tr(l, 'Endereço próprio', 'Your own address')}</h3><p>${tr(l, `Começa em nome.${config.platformDomain}. Se já tiver um domínio, ou quiser um, ajudamos a ligá-lo.`, `You start at name.${config.platformDomain}. If you have a domain, or want one, we help you connect it.`)}</p></li>
      <li><h3>${tr(l, 'Lembretes', 'Reminders')}</h3><p>${reminderClaim(l)}</p></li>
      <li><h3>${tr(l, 'Sinal ou pagamento, se quiser', 'Deposits or payments, if you want them')}</h3><p>${tr(l, 'Por cartão e, depois de a Stripe o ativar na sua conta, por MB WAY. Se preferir, os clientes pagam no dia.', 'By card and, once Stripe activates it on your account, by MB WAY. Or customers can pay on the day.')}</p></li>
      <li><h3>${tr(l, 'Mudanças e reembolsos', 'Changes and refunds')}</h3><p>${tr(l, 'Se o cliente mudar a hora, o pagamento acompanha a marcação. Se cancelar dentro do prazo, os pagamentos online elegíveis são reembolsados automaticamente.', 'If a customer changes the time, the payment stays with the booking. If they cancel in time, eligible online payments are refunded automatically.')}</p></li>
      <li><h3>${tr(l, 'Para partilhar', 'Ready to share')}</h3><p>${tr(l, 'Imagem para as histórias do Instagram e cartaz com código QR, no estilo do seu site.', 'An image for Instagram stories and a QR code poster, in your site’s style.')}</p></li>
      <li><h3>${tr(l, 'Dados dos clientes', 'Customer data')}</h3><p>${tr(l, 'Pode exportá-los ou apagá-los.', 'You can export or erase it.')} <a href="/dpa">${tr(l, 'Como e por quem são tratados', 'How it’s processed, and by whom')}</a>.</p></li>
    </ul>
  </section>

  <section class="band steps" id="como" aria-labelledby="steps-title">
    <div class="head">
      <h2 id="steps-title">${tr(l, 'Do email ao site publicado', 'From your email to a published site')}</h2>
      <p>${tr(l, 'Prefere fazer isto com alguém?', 'Rather do this with someone?')} <a href="#contacto">${tr(l, 'Peça-nos ajuda', 'Ask us for help')}</a>.</p>
    </div>
    <ol>
      <li><h3>${tr(l, 'Deixe o seu email', 'Leave your email')}</h3><p>${tr(l, 'Enviamos-lhe um link para continuar quando e onde quiser, durante 7 dias.', 'We send you a link to continue on any device, for 7 days.')}</p></li>
      <li><h3>${tr(l, 'Fale-nos do seu negócio', 'Tell us about your business')}</h3><p>${tr(l, 'Nome, atividade, localidade e contactos. Sugerimos os serviços mais comuns na sua área.', 'Name, trade, town and contact details. We suggest the usual services for your trade.')}</p></li>
      <li><h3>${tr(l, 'Escolha um estilo', 'Choose a style')}</h3><p>${tr(l, 'Compare estilos e cores já com o nome e os serviços do seu negócio.', 'Compare styles and colours with your own name and services in place.')}</p></li>
      <li><h3>${tr(l, 'Reveja e publique', 'Check it and publish')}</h3><p>${tr(l, 'Confirme serviços, preços, equipa e horário. As fotos são opcionais.', 'Check your services, prices, team and hours. Photos are optional.')}</p></li>
    </ol>
  </section>

  <section class="band prices" id="precos" aria-labelledby="prices-title">
    <div class="head">
      <h2 id="prices-title">${tr(l, 'O preço depende só da equipa', 'The price depends only on your team')}</h2>
      <p>${tr(l, 'Conte as pessoas que recebem marcações: 1 é Solo, 2 a 4 é Equipa, 5 ou mais é Salão. Tudo o resto é igual.', 'Count the people who take bookings: 1 is Solo, 2 to 4 is Equipa, 5 or more is Salão. Everything else is the same.')}</p>
    </div>
    <ul class="plans">${PLANS.map((p) => html`<li>
      <h3>${p.name}</h3>
      <p class="team">${tr(l, TEAM[p.id][0], TEAM[p.id][1])}</p>
      <p class="price"><span class="amount">${formatMoney(p.price_cents, l)}</span> <span>${tr(l, 'por mês', 'a month')}</span></p>
    </li>`)}</ul>
    <div class="terms">
      <p class="start"><a class="mc-btn mc-btn-accent mc-btn-lg" href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a>
        <span>${trialTerms(l)}</span></p>
      <p>${tr(l, 'Não cobramos comissão sobre marcações ou pagamentos. Se aceitar pagamentos online, a Stripe cobra-lhe as taxas dela por cada um.', 'We take no commission on bookings or payments. If you accept online payments, Stripe charges you its own fees on each one.')}
        ${vatExempt() ? tr(l, 'Em Portugal, IVA isento ao abrigo do artigo 53.º do CIVA.', 'VAT exempt in Portugal under Article 53.') : tr(l, 'Aos preços acresce IVA, quando devido.', 'VAT is added where due.')}</p>
    </div>
  </section>

  <section class="band faq" aria-labelledby="faq-title">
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

  <section class="band contact" id="contacto" aria-labelledby="contact-title">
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
      <label>${tr(l, 'Telefone ou email', 'Phone or email')}<input name="contact" required maxlength="200" value="${v.contact}" ${invalid('contact')}>${err('contact')}</label>
      <label>${tr(l, 'Mensagem (opcional)', 'Message (optional)')}<textarea name="message" rows="3" maxlength="2000">${v.message}</textarea></label>
      <p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
      <button class="mc-btn" type="submit">${tr(l, 'Pedir contacto', 'Ask us to call')}</button>
    </form>`}
  </section>`;
  return page(ctx, body, form ? 422 : 200);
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

