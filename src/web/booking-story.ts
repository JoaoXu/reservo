// A small, self-contained simulation. No customer data, no availability requests,
// no real booking. Native radios drive both the time and the calendar.
import { html } from '../lib/html.ts';
import type { Locale } from '../lib/i18n.ts';
import { tr } from './admin/layout.ts';

export function bookingStory(l: Locale) {
  const pt = (a: string, b: string) => tr(l, a, b);
  const hours = ['13:00', '14:30', '16:00'];
  return html`<section class="booking-story" aria-labelledby="story-title">
    <div class="bs-copy">
      <h2 id="story-title">${pt('Do site para a agenda.', 'From website to calendar.')}</h2>
      <p>${pt('O cliente escolhe uma hora livre. A marcação aparece na agenda da equipa e esse horário deixa de estar disponível.', 'A customer picks a free time. The appointment appears in the team calendar and that slot is taken off the website.')}</p>
    </div>
    <div class="bs-stage">
      <div class="bs-picker">
        <div class="bs-line"><strong>Maré</strong><span>${pt('Demonstração', 'Simulation')}</span></div>
        <p>${pt('Massagem de relaxamento', 'Relaxing massage')}</p>
        <div class="bs-meta">Inês Carvalho · 60 min · 55 €</div>
        <fieldset>
          <legend>${pt('Experimente mudar a hora', 'Try changing the time')}</legend>
          <div class="bs-hours">${hours.map((h,i) => html`<label><input type="radio" name="story-time" value="${i}" ${i === 1 ? 'checked' : ''}><span>${h}</span></label>`)}</div>
        </fieldset>
      </div>
      <div class="bs-calendar">
        <div class="bs-top"><strong>${pt('Agenda', 'Calendar')}</strong><span>${pt('Terça-feira, 12 de maio', 'Tuesday, 12 May')}</span></div>
        <div class="bs-grid">
          <div></div>${['Inês', 'Rafael', 'Mariana'].map(name=>html`<b>${name}</b>`)}
          ${hours.map((h,i) => html`<div class="bs-time">${h}</div>
            <div class="bs-cell"><div class="bs-new bs-at-${i}"><strong>Sofia M.</strong><span>${h} · 60 min</span></div></div>
            ${[i === 1 ? '' : i === 0 ? 'Tiago A.' : 'Luís S.', i === 1 ? 'Rita P.' : ''].map(name=>html`<div class="bs-cell">${name ? html`<div class="bs-appt"><strong>${name}</strong><span>${h} · 60 min</span></div>` : ''}</div>`)}`)}
        </div>
      </div>
    </div>
    <p class="bs-fine">${pt('Simulação com dados fictícios. Não é feita nenhuma marcação.', 'Illustration with fictional data. No appointment is made.')}</p>
  </section>`;
}
