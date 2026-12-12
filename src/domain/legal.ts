import { config } from '../config.ts';

/**
 * Versions of the documents an owner accepts. The terms are still a
 * placeholder. The DPA is the EU standard clauses (Decision 2021/915) with the
 * platform's annexes, in src/legal/dpa.pt.md; a change there means a new
 * DPA_VERSION and DPA_DATE, and owners accept it from the dashboard notice.
 */
export const TERMS_VERSION = 'termos-rascunho-2026-11';
export const DPA_VERSION = 'dpa-2026-12';
export const DPA_DATE = '2026-12-12';

/** The platform's own address (sign-up, sign-in, /termos, /dpa). */
export function platformBaseUrl(): string {
  const local = config.platformDomain === 'localhost';
  return `${local ? 'http' : 'https'}://app.${config.platformDomain}${local ? `:${config.port}` : ''}`;
}
