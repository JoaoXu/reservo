// Starting points for a new business, per trade: services with typical
// durations and prices, opening hours, theme, and starter texts for the home
// page. They are defaults the owner edits in the wizard and the dashboard, not
// market data. Starter texts use only what the owner told us (name, town) and
// invent nothing (no founding year, awards or client counts).
import type { BusinessType } from './tenants.ts';
import type { Direction } from './design.ts';
import { inTown } from '../lib/i18n.ts';

export const TRADES = ['massagem', 'cabeleireiro', 'barbearia', 'unhas', 'depilacao', 'rosto', 'olhar'] as const;
export type Trade = (typeof TRADES)[number];

export interface PresetService { category: string; category_en: string; name_pt: string; name_en: string; duration_min: number; price_eur: number; buffer_min: number }

export interface Preset {
  pt: string; en: string;
  business_type: BusinessType;
  direction: Direction;
  /** weekday (0 = Sunday) -> [open, close] in minutes after midnight */
  hours: Record<number, [number, number]>;
  services: PresetService[];
  headline: { pt: string; en: string };
  intro: { pt: string; en: string };
}

const h = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const days = (from: number, to: number, open: string, close: string): Record<number, [number, number]> =>
  Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, [h(open), h(close)]]));
const svc = (category: string, category_en: string, buffer_min: number) =>
  (name_pt: string, name_en: string, duration_min: number, price_eur: number): PresetService => ({ category, category_en, name_pt, name_en, duration_min, price_eur, buffer_min });

const cortes = svc('Cortes', 'Cuts', 5), barba = svc('Barba', 'Beard', 5);
const sCortes = svc('Cortes', 'Cuts', 10), sCor = svc('Cor', 'Colour', 10), sTrat = svc('Tratamentos', 'Treatments', 10);
const maos = svc('Mãos', 'Hands', 10), pes = svc('Pés', 'Feet', 10);
const depRosto = svc('Rosto', 'Face', 5), depCorpo = svc('Corpo', 'Body', 10);
const pestanas = svc('Pestanas', 'Lashes', 10);
const faciais = svc('Tratamentos de rosto', 'Facials', 15), olhar = svc('Sobrancelhas', 'Eyebrows', 5);
const massagens = svc('Massagens', 'Massages', 15), terapias = svc('Terapias', 'Therapies', 15);

export const PRESETS: Record<Trade, Preset> = {
  barbearia: {
    pt: 'Barbearia', en: 'Barbershop', business_type: 'barber', direction: 'dark',
    hours: days(2, 6, '09:00', '19:00'),
    services: [
      cortes('Corte de cabelo', 'Haircut', 30, 15), cortes('Corte à máquina', 'Clipper cut', 20, 12), cortes('Corte + barba', 'Haircut + beard', 45, 22),
      barba('Barba', 'Beard trim', 20, 10), barba('Barba com toalha quente', 'Hot towel shave', 30, 15),
      cortes('Corte criança (até 12 anos)', 'Kids’ cut (up to 12)', 25, 12), cortes('Desenho/risca', 'Design/line', 10, 3),
    ],
    headline: { pt: 'Barbearia em {town}.', en: 'Barbershop in {town}.' },
    intro: { pt: 'Consulte os preços e escolha a hora da sua próxima visita.', en: 'See prices and choose a time to visit {name}.' },
  },
  cabeleireiro: {
    pt: 'Cabeleireiro', en: 'Hair salon', business_type: 'salon', direction: 'soft',
    hours: days(2, 6, '09:30', '19:00'),
    services: [
      sCortes('Corte senhora', 'Women’s cut', 45, 25), sCortes('Brushing', 'Blow-dry', 30, 18), sCortes('Corte + brushing', 'Cut + blow-dry', 60, 35),
      sCortes('Corte homem', 'Men’s cut', 30, 15), sCor('Coloração raiz', 'Root colour', 90, 40), sCor('Madeixas', 'Highlights', 120, 65),
      sTrat('Tratamento hidratante', 'Hydrating treatment', 30, 20),
    ],
    headline: { pt: 'Cabeleireiro em {town}.', en: 'Hair studio in {town}.' },
    intro: { pt: 'Uma mudança de visual ou só um retoque? Escolha o serviço e a hora.', en: 'A new look or a quick touch-up? Choose your service and time.' },
  },
  unhas: {
    pt: 'Unhas', en: 'Nail salon', business_type: 'nails', direction: 'soft',
    hours: days(1, 6, '10:00', '19:00'),
    services: [
      maos('Manicure simples', 'Classic manicure', 30, 12), maos('Verniz gel mãos', 'Gel polish, hands', 45, 20),
      maos('Unhas de gel (construção)', 'Gel nail extensions', 90, 35), maos('Manutenção de gel', 'Gel maintenance', 75, 28),
      maos('Remoção de gel', 'Gel removal', 20, 8), pes('Pedicure simples', 'Classic pedicure', 45, 20), pes('Pedicure com verniz gel', 'Pedicure with gel polish', 60, 28),
    ],
    headline: { pt: 'Estúdio de unhas em {town}.', en: 'Nail studio in {town}.' },
    intro: { pt: 'Veja os serviços de {name}, os preços e a duração de cada sessão.', en: 'Explore services at {name}, with prices and appointment lengths.' },
  },
  depilacao: {
    pt: 'Depilação', en: 'Waxing studio', business_type: 'beauty', direction: 'soft',
    hours: days(1, 6, '10:00', '19:00'),
    services: [
      depRosto('Buço', 'Upper lip wax', 10, 5), depRosto('Sobrancelhas', 'Eyebrow wax', 15, 8),
      depCorpo('Axilas', 'Underarm wax', 15, 8), depCorpo('Meia perna', 'Half leg wax', 30, 15), depCorpo('Perna completa', 'Full leg wax', 45, 25),
      depCorpo('Virilha', 'Bikini line wax', 20, 12), depCorpo('Virilha completa', 'Full bikini wax', 30, 20),
    ],
    headline: { pt: 'Depilação em {town}.', en: 'Waxing studio in {town}.' },
    intro: { pt: 'Escolha a zona, veja o preço e marque a hora que lhe convém.', en: 'Choose an area, check the price and book a time at {name}.' },
  },
  olhar: {
    pt: 'Pestanas e sobrancelhas', en: 'Lashes and brows', business_type: 'beauty', direction: 'soft',
    hours: days(2, 6, '10:00', '19:00'),
    services: [
      olhar('Design de sobrancelhas', 'Eyebrow shaping', 20, 12),
      olhar('Laminação de sobrancelhas', 'Brow lamination', 45, 30),
      pestanas('Lifting de pestanas', 'Lash lift', 60, 35),
      pestanas('Extensão de pestanas', 'Lash extensions', 90, 50),
      pestanas('Manutenção de pestanas', 'Lash infill', 60, 30),
    ],
    headline: { pt: 'Pestanas e sobrancelhas em {town}.', en: 'Lashes and brows in {town}.' },
    intro: { pt: 'Escolha o serviço e consulte as horas disponíveis.', en: 'Choose a service and see available times.' },
  },
  rosto: {
    pt: 'Cuidados de rosto', en: 'Facial studio', business_type: 'beauty', direction: 'organic',
    hours: days(2, 6, '10:00', '19:00'),
    services: [
      faciais('Limpeza de pele', 'Deep cleansing facial', 60, 40), faciais('Limpeza de pele expresso', 'Express facial', 30, 25),
      faciais('Facial hidratante', 'Hydrating facial', 60, 45), faciais('Facial luminosidade', 'Radiance facial', 60, 50),
      faciais('Massagem facial', 'Facial massage', 30, 25), olhar('Design de sobrancelhas', 'Eyebrow shaping', 20, 12),
    ],
    headline: { pt: 'Cuidados de rosto em {town}.', en: 'Facials in {town}.' },
    intro: { pt: 'Conheça os cuidados de rosto de {name} e escolha a hora da sua sessão.', en: 'Explore facials at {name} and choose a time for your appointment.' },
  },
  massagem: {
    pt: 'Massagem', en: 'Massage', business_type: 'massage', direction: 'organic',
    hours: days(1, 6, '10:00', '20:00'),
    services: [
      massagens('Massagem de relaxamento', 'Relaxing massage', 60, 45), massagens('Massagem de relaxamento longa', 'Long relaxing massage', 90, 65),
      massagens('Tecidos profundos', 'Deep tissue', 60, 55), terapias('Drenagem linfática', 'Lymphatic drainage', 60, 50),
      massagens('Pedras quentes', 'Hot stones', 75, 65), terapias('Reflexologia', 'Reflexology', 45, 35),
    ],
    headline: { pt: 'Massagem em {town}.', en: 'Massage in {town}.' },
    intro: { pt: 'Reserve um momento para si. Escolha a sessão e a hora que lhe convêm.', en: 'Take a moment for yourself. Explore sessions and available times at {name}.' },
  },
};

/** Texts shared by every trade, also filled with the owner's own details. */
export const STARTER = {
  about: {
    pt: '{name} fica em {town}. Marque online o serviço e a hora que lhe dão jeito; para qualquer dúvida, ligue ou envie uma mensagem.',
    en: '{name} is in {town}. Book the service and time that suit you online; for any question, call or send a message.',
  },
  cta: { title: { pt: 'Marque a sua próxima visita', en: 'Book your next visit' }, text: { pt: 'Escolha o serviço e a hora que lhe dão jeito.', en: 'Pick the service and a time that suits you.' } },
};

export function fill(template: string, vars: { name: string; town: string }): string {
  const town = vars.town || 'Portugal';
  return template.replace(/\{name\}/g, vars.name).replace(/\bem \{town\}/g, inTown(town)).replace(/\{town\}/g, town);
}

/**
 * Service names must be unique within a business; presets with the same name
 * in two durations (massage 60/90) get the duration added.
 */
export function uniqueNames(services: PresetService[]): PresetService[] {
  const count = new Map<string, number>();
  for (const s of services) count.set(s.name_pt, (count.get(s.name_pt) ?? 0) + 1);
  return services.map((s) => (count.get(s.name_pt)! > 1 ? { ...s, name_pt: `${s.name_pt} ${s.duration_min} min`, name_en: `${s.name_en} ${s.duration_min} min` } : s));
}
