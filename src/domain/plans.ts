// Published monthly price, excluding applicable VAT.

export const EXEMPT_NOTICE = 'IVA - regime de isenção';
export const TRIAL_DAYS = 30;

export interface Plan {
  id: 'marcame' | 'solo' | 'equipa' | 'salao';
  name: string;
  /** Monthly price in cents. */
  price_cents: number;
}

/** The only plan on offer: one price per business, whatever the team size. */
export const PLAN: Plan = { id: 'marcame', name: 'Marca-me', price_cents: 2900 };

// Historical prices come exclusively from the accepted subscription.
const PLAN_NAMES: Record<Plan['id'], string> = {
  marcame: PLAN.name, solo: 'Solo', equipa: 'Equipa', salao: 'Salão',
};

export function acceptedPlan(id: Plan['id'], price_cents: number): Plan {
  if (!Object.hasOwn(PLAN_NAMES, id)) throw Error('Unknown plan');
  return { id, name: PLAN_NAMES[id], price_cents };
}
