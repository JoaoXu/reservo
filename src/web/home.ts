// The platform's home page (PLATFORM_DOMAIN/, also www. and app.): the same
// business in three proposals, how sign-up goes, the editor, bookings on the
// owner's phone, what customers can do, the demos, prices, questions,
// contact. On platform.css with its own home.css; the same CSP as everything
// else. Every picture is a capture of the real product (public/img/home,
// retaken with scripts/home-images.ts); every claim is a shipped feature.
import { html, type SafeHtml } from '../lib/html.ts';
import { config } from '../config.ts';
import { sql } from '../db.ts';
import { checkSameOrigin, htmlReply, readBody, redirect, type Ctx, type Reply } from '../http/core.ts';
import { rateLimit } from '../http/guards.ts';
import { formatMoney } from '../lib/time.ts';
import { PLANS, TRIAL_DAYS } from '../domain/plans.ts';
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

interface Demo { slug: string; name: string; business_type: string; city: string; url: string | null }

async function demos(): Promise<Demo[]> {
  const rows = await sql<{ slug: string; name: string; business_type: string; city: string | null; primary_domain: string | null }[]>`
    select slug, name, business_type, content->>'city' as city,
      (select domain from tenant_domains p where p.tenant_id = t.id and p.is_primary and p.status = 'active') as primary_domain
    from tenants t where status = 'demo' and slug in ${sql([...DEMOS])}`;
  return DEMOS.flatMap((slug) => {
    const r = rows.find((x) => x.slug === slug);
    return r ? [{ slug, name: r.name, business_type: r.business_type, city: r.city ?? '', url: `${tenantBaseUrl(r)}/` }] : [];
  });
}

interface ContactForm { name: string; business: string; contact: string; message: string }

function page(ctx: Ctx, body: SafeHtml, status = 200): Reply {
  const l = ctx.locale;
  const other = l === 'pt' ? 'en' : 'pt';
  const description = tr(l, 'Site e marcações online para barbearias, cabeleireiros, salões de unhas e estúdios de massagem. Três propostas do seu site em minutos, 30 dias grátis, sem comissão.',
    'Website and online booking for barbershops, hair salons, nail salons and massage studios. Three proposals of your site in minutes, 30 days free, no commission.');
  return htmlReply(html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}" class="mc">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${config.platformName}: ${tr(l, 'site e marcações online para o seu negócio', 'website and online booking for your business')}</title>
<meta name="description" content="${description}">
<meta property="og:title" content="${config.platformName}">
<meta property="og:description" content="${description}">
<link rel="canonical" href="${platformHomeUrl()}/${l === 'en' ? '?lang=en' : ''}">
<link rel="alternate" hreflang="pt-PT" href="${platformHomeUrl()}/?lang=pt"><link rel="alternate" hreflang="en" href="${platformHomeUrl()}/?lang=en"><link rel="alternate" hreflang="x-default" href="${platformHomeUrl()}/">
<link rel="preload" href="/static/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/static/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/platform.css?v=${ASSET_VERSION}">
<link rel="stylesheet" href="/static/css/home.css?v=${ASSET_VERSION}">
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
</head>
<body class="home${config.siteFamiliesEnabled ? ' home-families' : ''}">
<a class="skip" href="#main">${tr(l, 'Saltar para o conteúdo', 'Skip to content')}</a>
<header class="bar">
  ${wordmark('/')}
  <nav aria-label="${tr(l, 'Principal', 'Main')}">
    <a href="#como">${tr(l, 'Como funciona', 'How it works')}</a>
    <a href="#precos">${tr(l, 'Preços', 'Prices')}</a>
    <a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a>
    <a href="?lang=${other}" hreflang="${other}" lang="${other === 'en' ? 'en' : 'pt-PT'}">${other === 'en' ? 'EN' : 'PT'}</a>
  </nav>
</header>
<main id="main">${body}</main>
<footer class="foot">
  ${wordmark('/')}
  <nav aria-label="${tr(l, 'Rodapé', 'Footer')}"><a href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a> <a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a>
    <a href="/termos">${tr(l, 'Termos', 'Terms')}</a> <a href="/dpa">${tr(l, 'Tratamento de dados', 'Data processing')}</a></nav>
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
  html`<img src="/static/img/home/${name}.webp?v=${ASSET_VERSION}" width="${w}" height="${h}" alt="${alt}" ${eager ? '' : html`loading="lazy"`} decoding="async">`;

function familyHero(l: Locale): SafeHtml {
  const designs = [['editorial', 'Éditorial'], ['noir', 'Noir'], ['aura', 'Aura']] as const;
  return html`<section class="family-hero" aria-labelledby="hero-title">
    <div class="family-intro">
      <h1 id="hero-title">${tr(l, 'Crie o seu site com marcações online.', 'Create your website with online booking.')}</h1>
      <p class="lede">${tr(l, 'Apresente o seu espaço, escolha um design e deixe os clientes marcar a qualquer hora.', 'Introduce your business, choose a design and let clients book at any time.')}</p>
      <form class="family-start" method="post" action="/criar/inicio">
        <label for="business-intro">${tr(l, 'Como apresentaria o seu negócio?', 'How would you introduce your business?')}</label>
        <textarea id="business-intro" name="brief" maxlength="300" rows="3" placeholder="${tr(l, 'Somos um salão de cabeleireiro em Lisboa, especializado em caracóis…', 'We’re a hair salon in Lisbon specialising in curls…')}"></textarea>
        <button class="mc-btn" type="submit">${tr(l, 'Criar o meu site', 'Create my website')} <span aria-hidden="true">→</span></button>
      </form>
      <p class="terms">${tr(l, `${TRIAL_DAYS} dias grátis, sem cartão. Sem comissão sobre marcações.`, `${TRIAL_DAYS} days free, no card needed. No commission on bookings.`)}</p>
      <a class="quiet" href="#contacto">${tr(l, 'Prefiro ajuda na criação', 'Get help with setup')}</a>
    </div>
    <fieldset class="family-demo"><legend>${tr(l, 'Casa Lume em três designs', 'Casa Lume in three designs')}</legend>
      ${designs.map(([id, name], i) => html`<input type="radio" name="show-design" id="demo-${id}" ${i === 0 ? 'checked' : ''}><label for="demo-${id}">${name}</label>`)}
      ${designs.map(([id, name], i) => html`<picture class="demo-view view-${id}">
        <source media="(max-width: 600px)" srcset="/static/img/home/casa-${id}-${l}-phone.webp?v=${ASSET_VERSION}">
        ${img(`casa-${id}-${l}-wide`, 1200, 750, tr(l, `O salão Casa Lume no design ${name}`, `Casa Lume salon in the ${name} design`), i === 0)}
      </picture>`)}
    </fieldset>
  </section>`;
}

export async function homePage(ctx: Ctx, form?: { values: ContactForm; errors: Record<string, string> }): Promise<Reply> {
  const l = ctx.locale;
  const list = await demos();
  const sent = ctx.query.get('enviado') === '1';
  const errors = form?.errors ?? {};
  const v = form?.values ?? { name: '', business: '', contact: '', message: '' };
  const err = (k: string) => (errors[k] ? html`<span class="err" role="alert">${errors[k]}</span>` : '');
  const wa = config.contactWhatsapp.replace(/[^\d]/g, '');
  const mare = list.find((d) => d.slug === 'mare');

  const body = html`
  ${config.siteFamiliesEnabled ? familyHero(l) : html`<section class="hero" aria-labelledby="hero-title">
    <div class="hero-text">
      <h1 id="hero-title" class="mc-display">${tr(l, 'O seu site, com marcações, feito no telemóvel.', 'Your website, with booking, made on your phone.')}</h1>
      <p class="lede">${tr(l, 'Para barbearias, cabeleireiros, unhas e massagem. Diga-nos o nome e o que faz: mostramos-lhe logo três propostas do seu próprio site, já com os seus serviços. Escolha uma, reveja e publique.',
        'For barbershops, hair salons, nails and massage. Tell us your name and what you do: we show you three proposals of your own site straight away, with your services already in. Pick one, check it and publish.')}</p>
      <p class="actions"><a class="mc-btn mc-btn-lg" href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a>
        <a class="quiet" href="#contacto">${tr(l, 'Prefiro que me ajudem', 'I’d rather have help')}</a></p>
      <p class="terms">${tr(l, `${TRIAL_DAYS} dias grátis, sem cartão. Sem comissão sobre marcações.`, `${TRIAL_DAYS} days free, no card. No commission on bookings.`)}</p>
    </div>
    <figure class="trio">
      <ul>
        <li>${img('proposal-organic', 390, 780, tr(l, 'O site de Maré no estilo orgânico, num telemóvel', 'Maré’s site in the organic style, on a phone'), true)}<span>${tr(l, 'Orgânico', 'Organic')}</span></li>
        <li>${img('proposal-editorial', 390, 780, tr(l, 'O mesmo site no estilo editorial', 'The same site in the editorial style'), true)}<span>${tr(l, 'Editorial', 'Editorial')}</span></li>
        <li>${img('proposal-minimal', 390, 780, tr(l, 'O mesmo site no estilo minimalista', 'The same site in the minimal style'), true)}<span>${tr(l, 'Minimalista', 'Minimal')}</span></li>
      </ul>
      <figcaption>${tr(l, 'O mesmo negócio, três propostas: é o que vê depois de nos dizer o nome.', 'One business, three proposals: what you see after telling us your name.')}${mare ? html` <a href="${mare.url}" target="_blank" rel="noopener">${tr(l, 'Abrir o site de Maré', 'Open Maré’s site')}</a>` : ''}</figcaption>
    </figure>
  </section>`}

  <section class="band steps" id="como" aria-labelledby="steps-title">
    <h2 id="steps-title" class="mc-h1">${tr(l, 'Do email ao site publicado', 'From your email to a published site')}</h2>
    <ol>
      <li><h3>${tr(l, 'O seu email', 'Your email')}</h3><p>${tr(l, 'Guardamos o que fizer e enviamos um link para continuar noutro telemóvel ou computador.', 'We keep what you do and email a link to carry on on another phone or computer.')}</p></li>
      <li><h3>${tr(l, 'O negócio, em cinco campos', 'Your business, in five fields')}</h3><p>${tr(l, 'Nome, o que faz, a localidade, o seu nome e o telefone. A morada pode ficar para depois, ou não aparecer.', 'Name, what you do, your town, your name and phone. The address can wait, or stay off the site.')}</p></li>
      <li><h3>${tr(l, 'Três propostas', 'Three proposals')}</h3><p>${tr(l, 'O seu site em três estilos. «Mais calmo», «mais forte», «mais claro» ou «mais escuro» trazem outras.', 'Your site in three styles. “Calmer”, “bolder”, “lighter” or “darker” bring others.')}</p></li>
      <li><h3>${tr(l, 'Reveja e publique', 'Check it and publish')}</h3><p>${tr(l, 'Serviços e preços (pode colar a lista que tem no Instagram), equipa, horário e fotos. Depois, publique.', 'Services and prices (you can paste the list you have on Instagram), team, hours and photos. Then publish.')}</p></li>
    </ol>
    <p><a class="mc-btn" href="/criar">${tr(l, 'Começar agora', 'Start now')}</a></p>
  </section>

  <section class="band feature" aria-labelledby="f-editor">
    <div class="feature-text">
      <h2 id="f-editor" class="mc-h1">${tr(l, 'Mude o site tocando no que quer mudar', 'Change the site by tapping what you want to change')}</h2>
      <p>${tr(l, 'O site aparece como os clientes o veem. Toque numa parte e mude o texto, a foto, a disposição ou a cor; vê o resultado logo ali. Nada muda para os clientes até carregar em Publicar.', 'The site shows as customers see it. Tap a part and change the text, the photo, the layout or the colour; you see the result right there. Nothing changes for customers until you press Publish.')}</p>
    </div>
    <div class="shot shot-wide">${img('editor', 1280, 800, tr(l, 'O editor do site: à esquerda o painel da secção, à direita o site', 'The site editor: the section panel on the left, the site on the right'))}</div>
  </section>

  <section class="band feature feature-flip" aria-labelledby="f-agenda">
    <div class="feature-text">
      <h2 id="f-agenda" class="mc-h1">${tr(l, 'As marcações chegam ao seu telemóvel', 'Bookings reach your phone')}</h2>
      <ul class="ticks">
        <li>${tr(l, 'Um aviso no telemóvel a cada marcação nova, alteração ou cancelamento, além do email.', 'An alert on your phone for every new booking, change or cancellation, besides the email.')}</li>
        <li>${tr(l, 'A agenda do dia por ordem, com o cliente a um toque: ligar ou WhatsApp.', 'The day’s agenda in order, with the customer one tap away: call or WhatsApp.')}</li>
        <li>${tr(l, 'As marcações no calendário do iPhone ou do Google, sozinhas.', 'Bookings in your iPhone or Google calendar, by themselves.')}</li>
      </ul>
    </div>
    <div class="shot shot-phone">${img('agenda', 390, 780, tr(l, 'A agenda do dia no telemóvel do responsável', 'The day’s agenda on the owner’s phone'))}</div>
  </section>

  <section class="band feature" aria-labelledby="f-customers">
    <div class="feature-text">
      <h2 id="f-customers" class="mc-h1">${tr(l, 'Os clientes marcam, mudam a hora e cancelam sozinhos', 'Customers book, change the time and cancel by themselves')}</h2>
      <p>${tr(l, 'Escolhem o serviço, a pessoa e a hora livre, a qualquer hora. Com o link da confirmação mudam para outra hora livre, ou cancelam, até ao prazo que definir. Se pagaram, o pagamento acompanha a marcação; se cancelam dentro do prazo, o reembolso é automático.',
        'They choose the service, the person and a free time, at any hour. With the link in their confirmation they move to another free time, or cancel, up to the deadline you set. If they paid, the payment stays with the booking; cancel in time and the refund is automatic.')}</p>
    </div>
    <div class="shot shot-pair">${img('booking', 390, 780, tr(l, 'A página de marcação, num telemóvel', 'The booking page, on a phone'))}${img('reschedule', 390, 780, tr(l, 'Mudar a hora de uma marcação, num telemóvel', 'Changing a booking’s time, on a phone'))}</div>
  </section>

  <section class="band demos" aria-labelledby="demos-title">
    <h2 id="demos-title" class="mc-h1">${tr(l, 'Experimente marcar', 'Try booking')}</h2>
    <p class="lede">${tr(l, 'Negócios de demonstração, feitos com o mesmo assistente. Os pagamentos são simulados.', 'Demo businesses, made with the same wizard. Payments are simulated.')}</p>
    <ul>${list.map((d) => {
      const trade = TRADE[d.business_type] ?? [d.business_type, d.business_type];
      const what = `${tr(l, trade[0], trade[1])}${d.city ? ` ${inTown(d.city, l)}` : ''}`;
      return html`<li>
        <a href="${d.url}" target="_blank" rel="noopener">${img(d.slug, 390, 760, tr(l, `O site de ${d.name}, ${what}, num telemóvel`, `${d.name}’s website, a ${what}, on a phone`))}</a>
        <p><a href="${d.url}" target="_blank" rel="noopener"><strong>${d.name}</strong></a> <span>${what}</span></p>
      </li>`;
    })}</ul>
  </section>

  <section class="band included" aria-labelledby="included-title">
    <h2 id="included-title" class="mc-h1">${tr(l, 'O que está incluído', 'What’s included')}</h2>
    <ul class="ticks">
      <li>${tr(l, `Um site com o seu endereço (nome.${config.platformDomain}) ou com o seu próprio domínio, pronto para o Google e para partilhar no WhatsApp.`, `A website at your own address (name.${config.platformDomain}) or on your own domain, ready for Google and for sharing on WhatsApp.`)}</li>
      <li>${tr(l, 'Marcações a qualquer hora, sem duas marcações na mesma hora com a mesma pessoa.', 'Bookings at any hour, never two at the same time with the same person.')}</li>
      <li>${reminderClaim(l)}</li>
      <li>${tr(l, 'Sinal ou pagamento antecipado por MB WAY ou cartão, direto para a sua conta Stripe. Ou paga no dia, no local.', 'A deposit or payment up front by MB WAY or card, straight into your own Stripe account. Or pay on the day, in person.')}</li>
      <li>${tr(l, 'Imagem para as histórias do Instagram e cartaz com código QR, no estilo do seu site.', 'An image for Instagram stories and a QR code poster, in your site’s style.')}</li>
      <li>${tr(l, 'Dados dos clientes guardados na União Europeia, que pode exportar ou apagar.', 'Customer data stored in the European Union, which you can export or erase.')}</li>
    </ul>
  </section>

  <section class="band prices" id="precos" aria-labelledby="prices-title">
    <h2 id="prices-title" class="mc-h1">${tr(l, 'Preços', 'Prices')}</h2>
    <p class="lede">${tr(l, `${TRIAL_DAYS} dias grátis, sem cartão. Sem comissão sobre marcações ou pagamentos. Cancela quando quiser. ${config.billingVatMode === 'pt_article_53' ? 'Em Portugal, IVA isento ao abrigo do artigo 53.º do CIVA.' : 'Aos preços acresce IVA, quando devido.'}`, `${TRIAL_DAYS} days free, no card needed. No commission on bookings or payments. Cancel whenever you like. ${config.billingVatMode === 'pt_article_53' ? 'VAT exempt in Portugal under Article 53.' : 'VAT is added where due.'}`)}</p>
    <ul class="plans">${PLANS.map((p) => html`<li>
      <h3>${p.name}</h3>
      <p class="price"><span class="amount">${formatMoney(p.price_cents, l).replace(/[.,]00(?=\D*$)/, '')}</span> <span>${tr(l, 'por mês', 'a month')}</span></p>
      <p>${tr(l, p.who_pt, p.who_en)}</p>
    </li>`)}</ul>
    <p class="muted">${tr(l, 'Tudo incluído em todos os planos; muda só o número de pessoas na agenda.', 'Everything is included in every plan; only the number of people on the calendar changes.')}</p>
  </section>

  <section class="band faq" aria-labelledby="faq-title">
    <h2 id="faq-title" class="mc-h1">${tr(l, 'Perguntas', 'Questions')}</h2>
    <details><summary>${tr(l, 'Preciso de saber de sites?', 'Do I need to know about websites?')}</summary><p>${tr(l, 'Não. Escreve o nome e o que faz; o resto vem preenchido com o habitual na sua área e muda-se tocando no que quer mudar.', 'No. You write your name and what you do; the rest comes filled in with what’s usual in your trade, and you change things by tapping them.')}</p></details>
    <details><summary>${tr(l, 'E se não tiver fotos?', 'What if I have no photos?')}</summary><p>${tr(l, 'Os estilos ficam bem só com texto e cor. Quando tiver, junte as melhores do Instagram: guarde-as no telemóvel e escolha-as no painel.', 'The styles look good with type and colour alone. When you have some, add your best from Instagram: save them to your phone and pick them in the dashboard.')}</p></details>
    <details><summary>${tr(l, 'Trabalho em casa ou vou a casa das clientes', 'I work from home, or go to customers’ homes')}</summary><p>${tr(l, 'Em casa, a morada não aparece no site: segue só com a confirmação de cada marcação. Ao domicílio, o site diz que atende na sua localidade.', 'From home, the address isn’t on the site: it goes only with each booking confirmation. At customers’ homes, the site says you come to them in your town.')}</p></details>
    <details><summary>${tr(l, 'Como recebo os pagamentos?', 'How do I get paid?')}</summary><p>${tr(l, 'Na sua própria conta Stripe, por MB WAY ou cartão, sem passar por nós e sem comissão nossa. Ou os clientes pagam no dia, como hoje.', 'Into your own Stripe account, by MB WAY or card, without going through us and with no commission from us. Or customers pay on the day, as they do now.')}</p></details>
    <details><summary>${tr(l, 'Posso usar o meu próprio domínio?', 'Can I use my own domain?')}</summary><p>${tr(l, `Sim. Começa em nome.${config.platformDomain} e, quando quiser, ligamos o seu domínio.`, `Yes. You start at name.${config.platformDomain} and, whenever you like, we connect your domain.`)}</p></details>
  </section>

  <section class="band contact" id="contacto" aria-labelledby="contact-title">
    <div>
      <h2 id="contact-title" class="mc-h1">${tr(l, 'Prefere ajuda?', 'Rather have help?')}</h2>
      <p>${tr(l, 'Criamos o site consigo, por telefone ou no seu espaço. Deixe o seu contacto e nós ligamos.', 'We’ll make the site with you, over the phone or at your place. Leave your details and we’ll call.')}</p>
      ${wa || config.contactEmail ? html`<ul class="direct">
        ${wa ? html`<li>WhatsApp: <a href="https://wa.me/${wa}" rel="noopener">${config.contactWhatsapp}</a></li>` : ''}
        ${config.contactEmail ? html`<li>Email: <a href="mailto:${config.contactEmail}">${config.contactEmail}</a></li>` : ''}
      </ul>` : ''}
    </div>
    ${sent ? html`<p class="sent" role="status">${tr(l, 'Pedido enviado. Entramos em contacto em breve.', 'Request sent. We’ll be in touch soon.')}</p>`
      : html`<form method="post" action="/contacto" class="contact-form" novalidate>
      ${Object.keys(errors).length ? html`<p class="err" role="alert">${tr(l, 'Verifique os campos assinalados.', 'Check the fields marked below.')}</p>` : ''}
      <label>${tr(l, 'O seu nome', 'Your name')}<input name="name" autocomplete="name" required maxlength="100" value="${v.name}">${err('name')}</label>
      <label>${tr(l, 'Nome do negócio (opcional)', 'Business name (optional)')}<input name="business" autocomplete="organization" maxlength="120" value="${v.business}"></label>
      <label>${tr(l, 'Telefone ou email', 'Phone or email')}<input name="contact" required maxlength="200" value="${v.contact}">${err('contact')}</label>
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

