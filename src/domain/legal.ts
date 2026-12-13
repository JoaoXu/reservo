import { config } from '../config.ts';

/**
 * Versions of the documents an owner accepts: the terms of service
 * (src/legal/termos.pt.md) and the DPA, the EU standard clauses (Decision
 * 2021/915) with the platform's annexes (src/legal/dpa.pt.md). A change to
 * either means a new version and date; owners accept it from the dashboard
 * notice (src/web/admin/layout.ts).
 */
export const TERMS_VERSION = 'termos-2026-12-13';
export const TERMS_DATE = '2026-12-13';
export const DPA_VERSION = 'dpa-2026-12-13';
export const DPA_DATE = '2026-12-13';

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
