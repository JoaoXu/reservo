// The platform's home page (PLATFORM_DOMAIN/, also www. and app.): what it
// does for the four trades, the three demo businesses, how it works, prices,
// contact. Its own stylesheet (public/css/home.css), the same CSP as
// everything else. The phone pictures are screenshots of the demos
// (public/img/home/<slug>.webp; see docs/ONBOARDING.md to retake them).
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
  const description = tr(l, 'Site e marcações online para barbearias, cabeleireiros, salões de unhas e estúdios de massagem. Pronto em 10 minutos, 30 dias grátis, sem comissão.',
    'Website and online booking for barbershops, hair salons, nail salons and massage studios. Ready in 10 minutes, 30 days free, no commission.');
  return htmlReply(html`<!doctype html>
<html lang="${l === 'en' ? 'en' : 'pt-PT'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${config.platformName}: ${tr(l, 'site e marcações online para o seu negócio', 'website and online booking for your business')}</title>
<meta name="description" content="${description}">
<meta property="og:title" content="${config.platformName}">
<meta property="og:description" content="${description}">
<link rel="alternate" hreflang="pt-PT" href="/?lang=pt"><link rel="alternate" hreflang="en" href="/?lang=en">
<link rel="preload" href="/static/fonts/jost.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/home.css?v=${ASSET_VERSION}">
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
</head>
<body class="home">
<a class="skip" href="#main">${tr(l, 'Saltar para o conteúdo', 'Skip to content')}</a>
<header class="bar">
  <a class="brand" href="/">${config.platformName}</a>
  <nav aria-label="${tr(l, 'Principal', 'Main')}">
    <a href="#precos">${tr(l, 'Preços', 'Prices')}</a>
    <a href="/entrar">${tr(l, 'Entrar', 'Sign in')}</a>
    <a href="?lang=${other}" hreflang="${other}" lang="${other === 'en' ? 'en' : 'pt-PT'}">${other === 'en' ? 'EN' : 'PT'}</a>
  </nav>
</header>
<main id="main">${body}</main>
<footer class="foot">
  <p>${config.platformName}</p>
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
  return tr(l, `Lembretes aos clientes por ${list(pt, 'ou')}, na véspera da marcação.`, `Reminders to customers by ${list(en, 'or')}, the day before.`);
}

export async function homePage(ctx: Ctx, form?: { values: ContactForm; errors: Record<string, string> }): Promise<Reply> {
  const l = ctx.locale;
  const list = await demos();
  const sent = ctx.query.get('enviado') === '1';
  const errors = form?.errors ?? {};
  const v = form?.values ?? { name: '', business: '', contact: '', message: '' };
  const err = (k: string) => (errors[k] ? html`<span class="err" role="alert">${errors[k]}</span>` : '');
  const wa = config.contactWhatsapp.replace(/[^\d]/g, '');

  const body = html`
  <section class="hero" aria-labelledby="hero-title">
    <div class="hero-text">
      <h1 id="hero-title">${tr(l, 'O site do seu negócio, com marcações online.', 'Your business’s website, with online booking.')}</h1>
      <p class="lede">${tr(l, `Para barbearias, cabeleireiros, salões de unhas e massagem. Responde a umas perguntas no telemóvel e, em cerca de 10 minutos, o site está no ar com os seus serviços, preços e horário. ${TRIAL_DAYS} dias grátis.`,
        `For barbershops, hair salons, nail salons and massage. Answer a few questions on your phone and, in about 10 minutes, your site is live with your services, prices and hours. ${TRIAL_DAYS} days free.`)}</p>
      <p class="actions"><a class="btn" href="/criar">${tr(l, 'Criar o meu site', 'Create my site')}</a>
        <a class="quiet" href="#contacto">${tr(l, 'Prefiro que me ajudem', 'I’d rather have help')}</a></p>
    </div>
    <ul class="phones" aria-label="${tr(l, 'Três negócios de exemplo', 'Three example businesses')}">
      ${list.map((d) => {
        const trade = TRADE[d.business_type] ?? [d.business_type, d.business_type];
        const what = `${tr(l, trade[0], trade[1])}${d.city ? ` ${inTown(d.city, l)}` : ''}`;
        return html`<li class="phone phone-${d.slug}">
          <a href="${d.url}" target="_blank" rel="noopener"><img src="/static/img/home/${d.slug}.webp?v=${ASSET_VERSION}" width="390" height="760" alt="${tr(l, `O site de ${d.name}, ${what}, num telemóvel`, `${d.name}’s website, a ${what}, on a phone`)}"></a>
          <p><a href="${d.url}" target="_blank" rel="noopener"><strong>${d.name}</strong></a> <span>${what}</span></p>
        </li>`;
      })}
    </ul>
    <p class="phones-note">${tr(l, 'Negócios de demonstração, feitos com o mesmo assistente. Abra-os e experimente marcar.', 'Demo businesses, made with the same wizard. Open them and try booking.')}</p>
  </section>

  <section class="band trades" aria-labelledby="trades-title">
    <h2 id="trades-title">${tr(l, 'Já vem preparado para o seu ofício', 'Set up for your trade from the start')}</h2>
    <ul>
      <li><h3>${tr(l, 'Barbearia', 'Barbershop')}</h3><p>${tr(l, 'Cortes, barba e toalha quente, com o cliente a escolher o barbeiro.', 'Cuts, beards and hot towel shaves, with the customer choosing the barber.')}</p></li>
      <li><h3>${tr(l, 'Cabeleireiro', 'Hair salon')}</h3><p>${tr(l, 'Madeixas e coloração ocupam o tempo que precisam na agenda, nem mais nem menos.', 'Highlights and colour take the time they need on the calendar, no more, no less.')}</p></li>
      <li><h3>${tr(l, 'Unhas', 'Nails')}</h3><p>${tr(l, 'Gel, manutenção e remoção, cada serviço com a sua duração e o seu preço.', 'Gel, maintenance and removal, each with its own length and price.')}</p></li>
      <li><h3>${tr(l, 'Massagem', 'Massage')}</h3><p>${tr(l, 'Tratamentos de 60 ou 90 minutos, com tempo para preparar a sala entre clientes.', '60 or 90 minute treatments, with time to get the room ready between clients.')}</p></li>
    </ul>
  </section>

  <section class="band steps" aria-labelledby="steps-title">
    <h2 id="steps-title">${tr(l, 'Como funciona', 'How it works')}</h2>
    <ol>
      <li><h3>${tr(l, 'Responda a umas perguntas', 'Answer a few questions')}</h3><p>${tr(l, 'O nome do negócio, os serviços, a equipa e o horário. Os serviços habituais já vêm preenchidos; muda o que quiser.', 'Your business name, services, team and hours. The usual services are filled in already; change whatever you like.')}</p></li>
      <li><h3>${tr(l, 'Veja o site antes de publicar', 'See the site before it goes live')}</h3><p>${tr(l, 'Escolha um de três estilos e veja-o com o seu nome, os seus serviços e as suas fotos.', 'Pick one of three styles and see it with your name, your services and your photos.')}</p></li>
      <li><h3>${tr(l, 'Publique e partilhe o link', 'Publish and share the link')}</h3><p>${tr(l, 'No Instagram, no WhatsApp e no Google. As marcações chegam ao painel, no seu telemóvel.', 'On Instagram, WhatsApp and Google. Bookings arrive in the dashboard, on your phone.')}</p></li>
    </ol>
    <p><a class="btn" href="/criar">${tr(l, 'Começar agora', 'Start now')}</a></p>
  </section>

  <section class="band included" aria-labelledby="included-title">
    <h2 id="included-title">${tr(l, 'O que está incluído', 'What’s included')}</h2>
    <ul>
      <li>${tr(l, `Um site com o seu endereço (nome.${config.platformDomain}) ou com o seu próprio domínio.`, `A website at your own address (name.${config.platformDomain}) or on your own domain.`)}</li>
      <li>${tr(l, 'Marcações a qualquer hora, sem marcações sobrepostas.', 'Bookings at any hour, never two in the same slot.')}</li>
      <li>${reminderClaim(l)}</li>
      <li>${tr(l, 'Sinal ou pagamento antecipado por MB WAY ou cartão, direto para a sua conta Stripe. Ou paga no dia, no local.', 'A deposit or payment up front by MB WAY or card, straight into your own Stripe account. Or pay on the day, in person.')}</li>
      <li>${tr(l, 'Um painel no telemóvel: agenda, marcações, serviços, equipa, fotos e o site.', 'A dashboard on your phone: calendar, bookings, services, team, photos and the site.')}</li>
      <li>${tr(l, 'Dados dos clientes guardados na União Europeia, que pode exportar ou apagar.', 'Customer data stored in the European Union, which you can export or erase.')}</li>
    </ul>
  </section>

  <section class="band prices" id="precos" aria-labelledby="prices-title">
    <h2 id="prices-title">${tr(l, 'Preços', 'Prices')}</h2>
    <p class="lede">${tr(l, `${TRIAL_DAYS} dias grátis, sem cartão. Sem comissão sobre marcações ou pagamentos. Cancela quando quiser. Aos preços acresce IVA, quando devido.`, `${TRIAL_DAYS} days free, no card needed. No commission on bookings or payments. Cancel whenever you like. VAT is added where due.`)}</p>
    <ul class="plans">${PLANS.map((p) => html`<li>
      <h3>${p.name}</h3>
      <p class="price"><span class="amount">${formatMoney(p.price_cents, l).replace(/[.,]00(?=\D*$)/, '')}</span> <span>${tr(l, 'por mês', 'a month')}</span></p>
      <p>${tr(l, p.who_pt, p.who_en)}</p>
    </li>`)}</ul>
    <p class="muted">${tr(l, 'Tudo incluído em todos os planos; muda só o número de pessoas na agenda.', 'Everything is included in every plan; only the number of people on the calendar changes.')}</p>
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
      : html`<form method="post" action="/contacto" class="contact-form" novalidate>
      ${Object.keys(errors).length ? html`<p class="err" role="alert">${tr(l, 'Verifique os campos assinalados.', 'Check the fields marked below.')}</p>` : ''}
      <label>${tr(l, 'O seu nome', 'Your name')}<input name="name" autocomplete="name" required maxlength="100" value="${v.name}">${err('name')}</label>
      <label>${tr(l, 'Nome do negócio (opcional)', 'Business name (optional)')}<input name="business" autocomplete="organization" maxlength="120" value="${v.business}"></label>
      <label>${tr(l, 'Telefone ou email', 'Phone or email')}<input name="contact" required maxlength="200" value="${v.contact}">${err('contact')}</label>
      <label>${tr(l, 'Mensagem (opcional)', 'Message (optional)')}<textarea name="message" rows="3" maxlength="2000">${v.message}</textarea></label>
      <p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
      <button class="btn" type="submit">${tr(l, 'Pedir contacto', 'Ask us to call')}</button>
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

