// Read-only screenshots from the local demo. The booking link opens the actual
// fictional business. This page never loads a dashboard or a customer record.
import { html } from '../lib/html.ts';
import type { Locale } from '../lib/i18n.ts';
import { tr } from './admin/layout.ts';
import { ASSET_VERSION } from './layout.ts';

export function bookingStory(l: Locale, tour: boolean, mareUrl?: string) {
  const t = (pt: string, en: string) => tr(l, pt, en);
  const screens = [
    {
      id: 'time', label: t('Horários', 'Times'),
      copy: t('O cliente escolhe o tratamento e o terapeuta. Vê as horas livres e pode procurar outro dia.', 'Clients choose a treatment and therapist, then see available times or pick another day.'),
      alt: t('Escolha de dia e hora para uma massagem na Maré', 'Choosing a day and time for a massage at Maré'),
    },
    {
      id: 'payment', label: t('Pagamento', 'Payment'),
      copy: t('O cliente paga os 55 € da massagem ao marcar. Quando chega ao estúdio, já está tudo pago.', 'The client pays the full €55 when booking. Nothing is due when they arrive at the studio.'),
      alt: t('Resumo da marcação e opções de pagamento da Maré', 'Booking summary and payment options at Maré'),
    },
    {
      id: 'list', label: t('Agenda', 'Schedule'),
      copy: t('Veja quem vem, a que horas e quanto espera receber. No painel, pode alterar a marcação ou contactar o cliente.', 'See who’s coming, when and how much you expect to earn. In the dashboard, change a booking or contact the client.'),
      alt: t('Agenda da Maré com quatro marcações e atalhos para contactar os clientes', 'Maré’s day view with four bookings and shortcuts to contact clients'),
    },
    {
      id: 'grid', label: t('Equipa', 'Team'),
      copy: t('Compare os horários da equipa antes de aceitar uma marcação por telefone. Acrescente-a à mesma agenda das marcações online.', 'Check the team’s schedule before taking a phone booking. Add it to the same calendar as your online appointments.'),
      alt: t('Agenda da Maré organizada por terapeuta', 'Maré’s schedule grouped by therapist'),
    },
  ];
  const views = tour ? screens : screens.slice(2);
  return html`<section class="product-preview ${tour ? 'tour' : 'overview'}" id="como" aria-labelledby="story-title">
    <div class="pv-intro">
      <p class="pv-meta">${t('Maré · Pré-visualização com dados fictícios', 'Maré · Preview with fictional data')}</p>
      ${tour ? html`<h1 id="story-title">${t('Como funciona uma marcação?', 'How does a booking work?')}</h1>`
        : html`<h2 id="story-title">${t('O seu dia numa só agenda.', 'Your day in one place.')}</h2>`}
    </div>
    <fieldset class="pv-switch"><legend class="mc-sr">${t('Escolha o ecrã a ver', 'Choose a screen to preview')}</legend>
      ${views.map((v, i) => html`<input type="radio" name="product-view" id="pv-${v.id}" aria-describedby="pv-desc-${v.id}" ${i === 0 ? 'checked' : ''}><label for="pv-${v.id}">${v.label}</label>`)}
    </fieldset>
    ${views.map((v, i) => {
      const admin = v.id === 'grid' || v.id === 'list';
      const file = `/static/img/home/tour-${v.id}-${l}`;
      return html`<div class="pv-panel panel-${v.id}">
        <p class="pv-desc" id="pv-desc-${v.id}">${v.copy}</p>
        <div class="pv-stage">
          <picture class="${admin ? 'pv-dashboard' : 'pv-client'}">
            ${admin ? html`<source media="(max-width: 650px)" srcset="${file}-phone.webp?v=${ASSET_VERSION}" width="390" height="742">` : ''}
            <img src="${file}${admin ? '-wide' : ''}.webp?v=${ASSET_VERSION}" width="${admin ? 1200 : 390}" height="${admin ? 800 : v.id === 'payment' ? 780 : 742}" alt="${v.alt}" loading="${tour && !i ? 'eager' : 'lazy'}" decoding="async">
          </picture>
        </div>
      </div>`;
    })}
    <div class="pv-actions">${!tour ? html`<a href="/como-funciona" class="mc-btn">${t('Ver como se marca e paga', 'See booking and payment')}</a>`
      : html`${mareUrl ? html`<a class="mc-btn" href="${mareUrl}/marcar?lang=${l}">${t('Experimentar uma marcação', 'Try a booking')}</a>` : ''}
        <a class="quiet" href="#editor">${t('Ver o editor', 'See the editor')}</a>`}</div>
  </section>`;
}
