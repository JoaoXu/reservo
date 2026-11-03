// The plans shown on the platform home page: the one place prices live.
// PROPOSED (sites spec, 3 Nov 2026): the founder confirms the names, prices,
// team sizes and whether prices include VAT before launch. Billing isn't
// built yet; every business is on the 30-day trial.

export const TRIAL_DAYS = 30;

export interface Plan {
  id: 'solo' | 'equipa' | 'salao';
  name: string;
  /** Monthly price in cents. */
  price_cents: number;
  who_pt: string; who_en: string;
}

export const PLANS: Plan[] = [
  { id: 'solo', name: 'Solo', price_cents: 1900, who_pt: 'Para quem trabalha sozinho.', who_en: 'For one person working alone.' },
  { id: 'equipa', name: 'Equipa', price_cents: 3900, who_pt: 'Até 4 pessoas na agenda.', who_en: 'Up to 4 people on the calendar.' },
  { id: 'salao', name: 'Salão', price_cents: 5900, who_pt: '5 ou mais pessoas na agenda.', who_en: '5 or more people on the calendar.' },
];
