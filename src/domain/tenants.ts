import { sql, type Tx } from '../db.ts';
import { config } from '../config.ts';
import { isPlatformHost } from '../http/core.ts';
import type { Direction, FontPair } from './design.ts';
import type { FamilyDesign } from './families.ts';
import type { Section } from './sections.ts';

export interface TenantContent {
  tagline_pt?: string; tagline_en?: string;
  intro_pt?: string; intro_en?: string;
  about_pt?: string; about_en?: string;
  policy_pt?: string; policy_en?: string;
  address?: string; city?: string; postal_code?: string;
  map_url?: string;
  phone?: string; whatsapp?: string; email?: string; instagram?: string;
  hours_note_pt?: string; hours_note_en?: string;
  nif?: string; legal_name?: string;
  /** Works at customers' homes: no address on the site; it says so instead. */
  mobile?: boolean;
  /** Works from home: the address is only given to customers who book (confirmation page, messages, calendar file). */
  address_private?: boolean;
}

/** The address the public site may show: none for home visits or when it is given only to customers who book, even if one is saved. */
export function publicAddress(c: TenantContent): { address: string; postal_code: string; map_url: string } {
  return c.address_private || c.mobile ? { address: '', postal_code: '', map_url: '' } : { address: c.address ?? '', postal_code: c.postal_code ?? '', map_url: c.map_url ?? '' };
}

export interface TenantTheme {
  ink?: string; // main text and buttons
  paper?: string; // page background
  accent?: string; // selected states, highlights
  soft?: string; // secondary surfaces
  /** Library file names (see domain/media.ts). */
  logo_file?: string;
  cover_file?: string;
  /** Preset key from design.ts PALETTES, or 'custom'. */
  palette?: string;
  /** Before schema 2 (now site.design.font). */
  font?: string;
}

// 'beauty' is no longer offered; kept for businesses created with it.
export const BUSINESS_TYPES = ['massage', 'salon', 'barber', 'nails', 'beauty'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

/** A page of the public site: the home page has slug '' and always comes first. */
export interface Page {
  id: string;
  slug: string;
  title_pt: string;
  title_en: string;
  show_in_nav: boolean;
  sections: Section[];
}

/** The public site: a theme and its pages (see domain/sites.ts, domain/sections.ts). */
/** What the owner chose for the site's look (the direction decides everything else). */
export interface SiteDesign extends Partial<FamilyDesign> {
  direction: Direction;
  /** A preset key from design.ts PALETTES, or 'custom' (the colours in the tenant's theme). */
  palette: string;
  font: FontPair;
}

/**
 * The site JSON. Schema 2 is a "direction" (the frozen renderer in
 * web/sections.ts); schema 3 adds a design family (domain/families.ts), which
 * renders through web/families. A schema-3 design still carries direction,
 * palette and font, set to the family's closest direction, so code that only
 * knows directions (share image, sharing kit) keeps working. Older documents
 * (a `theme` key) are converted on read (sites.ts).
 */
export interface SiteConfig {
  schema: 2 | 3;
  design: SiteDesign;
  pages: Page[];
}

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  status: 'demo' | 'trial' | 'active' | 'suspended';
  business_type: BusinessType;
  timezone: string;
  default_locale: 'pt' | 'en';
  content: TenantContent;
  theme: TenantTheme;
  /** As stored: the current shape, or the older one (read through siteOf in domain/sites.ts). */
  site: Record<string, unknown>;
  slot_interval_min: number;
  min_lead_min: number;
  max_advance_days: number;
  cancel_window_hours: number;
  payment_mode: 'none' | 'deposit' | 'full';
  deposit_percent: number;
  pay_at_studio_allowed: boolean;
  payment_provider: 'none' | 'mock' | 'stripe';
  stripe_account_id: string | null;
  stripe_charges_enabled: boolean;
  stripe_details_submitted: boolean;
  terms_version: string | null;
  dpa_version: string | null;
  dpa_accepted_at: Date | null;
  notify_owner_email: string | null;
  notify_owner_phone: string | null;
  primary_domain: string | null;
  created_via: 'file' | 'self' | 'assisted';
  /** Null until a signed-up owner confirms their email; the site isn't indexed until then. */
  email_verified_at: Date | null;
  trial_ends_at: Date | null;
  onboarding_hidden_at: Date | null;
}

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { at: number; tenant: Tenant | null }>();

export function normalizeHost(hostHeader: string | undefined): string {
  return (hostHeader ?? '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

/** Finds the studio for a request: custom domain first, then <slug>.<platform domain>. */
export async function tenantForHost(host: string): Promise<Tenant | null> {
  const hit = cache.get(host);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.tenant;

  let rows = await sql<Tenant[]>`
    select t.*, (select domain from tenant_domains p where p.tenant_id = t.id and p.is_primary and p.status = 'active') as primary_domain
    from tenant_domains d join tenants t on t.id = d.tenant_id
    where d.domain = ${host} and t.status <> 'suspended'`;
  if (!rows.length && host.endsWith('.' + config.platformDomain)) {
    const slug = host.slice(0, -(config.platformDomain.length + 1));
    rows = await sql<Tenant[]>`
      select t.*, (select domain from tenant_domains p where p.tenant_id = t.id and p.is_primary and p.status = 'active') as primary_domain
      from tenants t where slug = ${slug} and status <> 'suspended'`;
  }
  const tenant = rows[0] ?? null;
  cache.set(host, { at: Date.now(), tenant });
  if (cache.size > 5000) cache.delete(cache.keys().next().value as string);
  return tenant;
}

export async function tenantById(id: string, tx: Tx = sql): Promise<Tenant | null> {
  const rows = await tx<Tenant[]>`
    select t.*, (select domain from tenant_domains p where p.tenant_id = t.id and p.is_primary and p.status = 'active') as primary_domain
    from tenants t where id = ${id}`;
  return rows[0] ?? null;
}

export function invalidateTenantCache(): void {
  cache.clear();
}

/**
 * Base URL of the studio's public site, for links in messages. A primary
 * domain on the platform (its own address, or one on an old platform domain)
 * gives way to <slug>.<platform domain>, which is always current.
 */
export function tenantBaseUrl(t: Pick<Tenant, 'primary_domain' | 'slug'>): string {
  if (t.primary_domain && !isPlatformHost(t.primary_domain)) {
    const local = t.primary_domain.endsWith('localhost');
    return `${local ? 'http' : 'https'}://${t.primary_domain}${local ? `:${config.port}` : ''}`;
  }
  const local = config.platformDomain === 'localhost';
  return `${local ? 'http' : 'https'}://${t.slug}.${config.platformDomain}${local ? `:${config.port}` : ''}`;
}

export function mockPaymentsAllowed(t: Pick<Tenant, 'status'>): boolean {
  return config.allowMockPayments || t.status === 'demo';
}

// Initial handoff only. Later document updates must not unpublish existing sites.
export function awaitingOwner(t: Tenant): boolean {
  return t.created_via === 'assisted' && !t.terms_version && !t.dpa_version;
}
