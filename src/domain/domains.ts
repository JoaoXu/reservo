// A business's own domains (casalotus.pt and www.casalotus.pt). Every business
// also has <slug>.<platform domain>, which stays as a fallback. Only the
// platform admin attaches domains (npm run tenant:domain); the certificate and
// DNS records come from deploy/aws/domains.tf.
//
// A domain starts 'pending'. The check fetches https://<domain>/.well-known/
// reservo-domain, which proves in one request that DNS reaches the load
// balancer, the certificate is valid and the domain maps to this business.
// Only active domains become primary; public pages on a business's other
// hosts then redirect to its primary domain.
import { domainToASCII } from 'node:url';
import { sql, type Tx } from '../db.ts';
import { config } from '../config.ts';
import { isPlatformHost } from '../http/core.ts';
import { invalidateTenantCache } from './tenants.ts';

export class DomainError extends Error {}

export type DomainRow = { domain: string; tenant_id: string; is_primary: boolean; status: 'pending' | 'active'; checked_at: Date | null };

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** Lower-case ASCII form (punycode for accented names), or a DomainError. */
export function normalizeDomain(input: string): string {
  const d = domainToASCII(input.trim().toLowerCase().replace(/\.$/, ''));
  const labels = d.split('.');
  if (!d || d.length > 253 || labels.length < 2 || !labels.every((l) => LABEL.test(l)) || /^\d+$/.test(labels.at(-1)!)) {
    throw new DomainError(`"${input}" is not a domain name`);
  }
  if (isPlatformHost(d)) throw new DomainError(`${d} is a platform address; every business already has <slug>.${config.platformDomain}`);
  return d;
}

export async function listDomains(tenantId: string): Promise<DomainRow[]> {
  return sql<DomainRow[]>`
    select domain, tenant_id, is_primary, status, checked_at from tenant_domains
    where tenant_id = ${tenantId} order by is_primary desc, domain`;
}

/** Adds a domain (and its www. name unless www = false) as pending. Returns the names added. */
export async function addDomain(tenantId: string, input: string, opts: { www?: boolean } = {}): Promise<string[]> {
  const apex = normalizeDomain(input);
  const names = opts.www === false || apex.startsWith('www.') ? [apex] : [apex, `www.${apex}`];
  const added: string[] = [];
  await sql.begin(async (tx) => {
    for (const domain of names) {
      const [row] = await tx<{ tenant_id: string }[]>`select tenant_id from tenant_domains where domain = ${domain} for update`;
      if (row && row.tenant_id !== tenantId) throw new DomainError(`${domain} already belongs to another business`);
      if (row) continue;
      await tx`insert into tenant_domains (domain, tenant_id, is_primary, status) values (${domain}, ${tenantId}, false, 'pending')`;
      added.push(domain);
    }
  });
  invalidateTenantCache();
  return added;
}

export type DomainCheck = { domain: string; ok: boolean; detail: string };
export type Verifier = (domain: string) => Promise<{ slug: string }>;

/** Asks the domain itself which business it serves, over HTTPS with certificate checks. */
export const httpsVerifier: Verifier = async (domain) => {
  const r = await fetch(`https://${domain}/.well-known/reservo-domain`, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as { slug: string };
};

/**
 * Checks every own domain of a business. A passing domain becomes active; a
 * failing one keeps its status (a DNS blip must not flip links), so the
 * report is what tells the admin to act.
 */
export async function checkDomains(tenantId: string, verify: Verifier = httpsVerifier): Promise<DomainCheck[]> {
  const [t] = await sql<{ slug: string }[]>`select slug from tenants where id = ${tenantId}`;
  const own = (await listDomains(tenantId)).filter((d) => !isPlatformHost(d.domain));
  const out: DomainCheck[] = [];
  for (const d of own) {
    let check: DomainCheck;
    try {
      const got = await verify(d.domain);
      check = got.slug === t.slug
        ? { domain: d.domain, ok: true, detail: 'serves this business with a valid certificate' }
        : { domain: d.domain, ok: false, detail: `serves another business (${got.slug})` };
    } catch (err) {
      const cause = (err as { cause?: { code?: string; message?: string } }).cause;
      check = { domain: d.domain, ok: false, detail: cause?.code ?? cause?.message ?? (err as Error).message };
    }
    if (check.ok) await sql`update tenant_domains set status = 'active', checked_at = now() where domain = ${d.domain}`;
    out.push(check);
  }
  invalidateTenantCache();
  return out;
}

async function domainRow(tx: Tx, domain: string): Promise<DomainRow> {
  const [row] = await tx<DomainRow[]>`select domain, tenant_id, is_primary, status, checked_at from tenant_domains where domain = ${domain} for update`;
  if (!row) throw new DomainError(`${domain} is not attached to any business`);
  return row;
}

/** Makes an active domain the one links and redirects use. */
export async function setPrimary(input: string): Promise<void> {
  const domain = input.trim().toLowerCase().replace(/\.$/, '');
  await sql.begin(async (tx) => {
    const row = await domainRow(tx, domain);
    if (row.status !== 'active') throw new DomainError(`${domain} is still pending: run the check first`);
    await tx`update tenant_domains set is_primary = false where tenant_id = ${row.tenant_id} and is_primary`;
    await tx`update tenant_domains set is_primary = true where domain = ${domain}`;
  });
  invalidateTenantCache();
}

/** Detaches an own domain. If it was primary, the platform address takes over. */
export async function removeDomain(input: string): Promise<void> {
  const domain = input.trim().toLowerCase().replace(/\.$/, '');
  if (isPlatformHost(domain)) throw new DomainError(`${domain} is the business's platform address and can't be removed`);
  await sql.begin(async (tx) => {
    const row = await domainRow(tx, domain);
    await tx`delete from tenant_domains where domain = ${domain}`;
    if (row.is_primary) {
      await tx`
        update tenant_domains set is_primary = true
        where tenant_id = ${row.tenant_id}
          and domain = (select slug || '.' || ${config.platformDomain} from tenants where id = ${row.tenant_id})`;
    }
  });
  invalidateTenantCache();
}

/**
 * Once PLATFORM_DOMAIN has changed: moves every business's platform address
 * from the old domain to the current one (mare.old.dev -> mare.new.pt), keeping
 * it primary where it was. Safe to run again. Returns how many moved.
 */
export async function movePlatformAddresses(oldDomain: string): Promise<number> {
  const old = oldDomain.trim().toLowerCase().replace(/\.$/, '');
  const cur = config.platformDomain;
  if (!old || old === cur) throw new DomainError(`Give the old platform domain (the current one is ${cur})`);
  const n = await sql.begin(async (tx) => {
    // Already has the new address (re-seeded in between): drop the old row,
    // handing primary over if it had it.
    const dropped = await tx<{ tenant_id: string; is_primary: boolean }[]>`
      delete from tenant_domains o using tenants t
      where t.id = o.tenant_id and o.domain = t.slug || '.' || ${old}
        and exists (select 1 from tenant_domains n where n.domain = t.slug || '.' || ${cur})
      returning o.tenant_id, o.is_primary`;
    for (const d of dropped.filter((r) => r.is_primary)) {
      await tx`update tenant_domains set is_primary = true
               where domain = (select slug || '.' || ${cur} from tenants where id = ${d.tenant_id})`;
    }
    const renamed = await tx`
      update tenant_domains d set domain = t.slug || '.' || ${cur}
      from tenants t where t.id = d.tenant_id and d.domain = t.slug || '.' || ${old}`;
    return dropped.length + renamed.count;
  });
  invalidateTenantCache();
  return n;
}

/** Own domains, kept aside while a demo business is wiped and set up again. */
export async function ownDomains(tenantId: string, tx: Tx = sql): Promise<DomainRow[]> {
  const rows = await tx<DomainRow[]>`select domain, tenant_id, is_primary, status, checked_at from tenant_domains where tenant_id = ${tenantId}`;
  return rows.filter((d) => !isPlatformHost(d.domain));
}

export async function restoreDomains(tenantId: string, rows: DomainRow[]): Promise<void> {
  if (!rows.length) return;
  await sql.begin(async (tx) => {
    if (rows.some((d) => d.is_primary)) await tx`update tenant_domains set is_primary = false where tenant_id = ${tenantId}`;
    for (const d of rows) {
      await tx`
        insert into tenant_domains (domain, tenant_id, is_primary, status, checked_at)
        values (${d.domain}, ${tenantId}, ${d.is_primary}, ${d.status}, ${d.checked_at})
        on conflict (domain) do nothing`;
    }
  });
  invalidateTenantCache();
}
