// Where an appointment happens, as told to the customer who booked it
// (booking page, calendar file, messages).
import { inTown, t, type Locale } from '../lib/i18n.ts';
import type { TenantContent } from './tenants.ts';

/**
 * «Atendemos ao domicílio em Lisboa.» for businesses that go to the customer,
 * otherwise null. When it isn't null, the saved address must not be shown: it
 * is usually the professional's own home, and not where the visit happens.
 * `address_private` is different: those customers do get the address.
 */
export function homeVisitText(c: TenantContent, l: Locale): string | null {
  if (!c.mobile) return null;
  const city = c.city?.trim();
  return t(l, 'visit.mobile', { town: city ? inTown(city, l) : '' }).replace(' .', '.');
}
