import { config } from '../config.ts';

/**
 * Versions of the documents an owner accepts: the terms of service
 * (src/legal/termos.pt.md) and the DPA, the EU standard clauses (Decision
 * 2021/915) with the platform's annexes (src/legal/dpa.pt.md). A change to
 * either means a new version and date; owners accept it from the dashboard
 * notice (src/web/admin/layout.ts).
 */
export const TERMS_DATE = '2026-12-18';
export const TERMS_VERSION = 'termos-' + TERMS_DATE;
export const PREVIOUS_TERMS_DATE = '2026-12-13';
export const PREVIOUS_TERMS_VERSION = 'termos-' + PREVIOUS_TERMS_DATE;
export const DPA_VERSION = 'dpa-2026-12-17';
export const DPA_DATE = '2026-12-17';

// A rolling deployment or rollback can serve an older edition. Never ask an
// owner to replace a newer dated acceptance. Legacy undated drafts need review.
export function needsAcceptance(saved: string | null, current: string): boolean {
  // The December 18 edition is prospective. Leave existing acceptances in
  // force, including when the owner accepts a separate DPA update.
  if (current === 'termos-2026-12-18' && saved === PREVIOUS_TERMS_VERSION) return false;
  if (!saved) return true;
  if (saved === current) return false;
  return !/^(?:termos|dpa)-\d{4}-\d{2}-\d{2}$/.test(saved) ||
    !saved.startsWith(current.split('-')[0] + '-') || saved < current;
}

/** The platform's home page (the bare domain). */
export function platformHomeUrl(): string {
  const local = config.platformDomain === 'localhost';
  return local ? `http://localhost:${config.port}` : `https://${config.platformDomain}`;
}

/** The platform's own address (sign-up, sign-in, /termos, /dpa). */
export function platformBaseUrl(): string {
  const local = config.platformDomain === 'localhost';
  return `${local ? 'http' : 'https'}://app.${config.platformDomain}${local ? `:${config.port}` : ''}`;
}
