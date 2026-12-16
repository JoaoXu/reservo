// The business's public contact details as links: the map and Instagram. Used
// by both renderers (sections.ts, families/shared.ts), the schema.org data and
// the dashboard, so every page agrees on what may be shown.
import { publicAddress, type TenantContent } from '../domain/tenants.ts';

const squash = (s: string | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
/** Equal apart from case and accents («Évora» / «evora»). */
const same = (a: string, b: string): boolean => a.localeCompare(b, 'pt', { sensitivity: 'base' }) === 0;

/**
 * The public address as one line for a map search, with the town and postcode
 * once each, or '' when it isn't enough to find the place (no street, or
 * neither town nor postcode).
 */
export function mapQuery(content: TenantContent): string {
  const pub = publicAddress(content);
  const address = squash(pub.address);
  if (!address) return '';
  const given = squash(pub.postal_code);
  const postal = /^\d{4}(-\d{3})?$/.test(given) ? given : (address.match(/\b\d{4}-\d{3}\b/)?.[0] ?? '');
  const city = squash(content.city);
  const street = address.split(',').map((part) => {
    // Only a full postcode is looked for: four digits alone could be a door number.
    const hasPostal = postal.length === 8 && part.includes(postal);
    const s = squash(hasPostal ? part.replace(postal, ' ') : part);
    if (city && same(s, city)) return '';
    // «Rua X 5 3000-351 Coimbra», written without commas.
    return hasPostal && city && same(s.slice(-city.length - 1), ` ${city}`) ? s.slice(0, -city.length).trim() : s;
  }).filter(Boolean).join(', ');
  if (!/\p{L}{3}/u.test(street) || !(city || postal)) return '';
  return `${street}, ${[postal, city].filter(Boolean).join(' ')}`;
}

/** The map link to show: the owner's own link, else a Google Maps search for the public address, else none. */
export function mapLink(content: TenantContent): string {
  const own = publicAddress(content).map_url.trim();
  try {
    // http links saved before are kept; anything that isn't an absolute web address is ignored.
    if (own && ['https:', 'http:'].includes(new URL(own).protocol)) return own;
  } catch { /* not a full address: use the fallback */ }
  const query = mapQuery(content);
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : '';
}

const INSTAGRAM_HOSTS = ['instagram.com', 'www.instagram.com', 'm.instagram.com'];
/** First path segments on instagram.com that aren't profiles. */
const NOT_PROFILES = ['_u', 'p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts', 'direct', 'about', 'legal', 'developer', 'share', 's'];

/**
 * The Instagram username in what an owner typed: «@nome», «nome» or a profile
 * link, with or without https:// (the sign-up form may have put an @ before a
 * link). '' for anything else: other websites, posts, pages inside a profile,
 * links with a login or port, invalid names.
 */
export function instagramHandle(value: string | null | undefined): string {
  const typed = (value ?? '').trim();
  const v = typed.replace(/^@\s*/, '');
  let handle = v;
  if (v.includes('/')) {
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
      // `host` includes any port, so only the plain Instagram addresses match.
      if (!['https:', 'http:'].includes(url.protocol) || !INSTAGRAM_HOSTS.includes(url.host) || url.username || url.password) return '';
      const path = url.pathname.split('/').filter(Boolean);
      if (path[0] === '_u') path.shift();
      if (path.length !== 1) return '';
      handle = path[0].replace(/^@/, '');
      if (NOT_PROFILES.includes(handle.toLowerCase())) return '';
    } catch {
      return '';
    }
  } else if (INSTAGRAM_HOSTS.includes(v.toLowerCase()) || (!typed.startsWith('@') && /^www\./i.test(v))) {
    // Instagram's own address without a profile, or a website. Other dotted names («salao.pt», «@www.salao») are usernames.
    return '';
  }
  return /^(?!\.)(?!.*\.\.)[a-z0-9._]{1,30}(?<!\.)$/i.test(handle) ? handle : '';
}

/**
 * What to store for the Instagram field: «@nome», or '' when empty. An invalid
 * value saved before stays as it is while unchanged, so it doesn't block other
 * edits (it is never linked). null: refuse it.
 */
export function instagramToSave(typed: string, saved: string | undefined): string | null {
  const handle = instagramHandle(typed);
  if (handle) return `@${handle}`;
  if (!typed.trim()) return '';
  return saved !== undefined && typed.trim() === saved.trim() ? saved : null;
}

export function instagramLink(value: string | null | undefined): string {
  const handle = instagramHandle(value);
  return handle ? `https://www.instagram.com/${handle}` : '';
}

/** The schema.org address and social profile: only what the public site shows. */
export function contactJsonLd(content: TenantContent): Record<string, unknown> {
  const pub = publicAddress(content);
  const instagram = instagramLink(content.instagram);
  return {
    ...(pub.address || content.city ? { address: {
      '@type': 'PostalAddress',
      ...(pub.address ? { streetAddress: pub.address } : {}),
      ...(pub.postal_code ? { postalCode: pub.postal_code } : {}),
      ...(content.city ? { addressLocality: content.city } : {}),
      addressCountry: 'PT',
    } } : {}),
    ...(instagram ? { sameAs: [instagram] } : {}),
  };
}
