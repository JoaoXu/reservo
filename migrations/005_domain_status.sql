-- Custom domains: a domain is 'pending' until a check proves that its DNS
-- reaches us, its certificate is valid and it serves the right business
-- (npm run tenant:domain -- check). Only active domains are used for links
-- and redirects. Existing rows (platform subdomains, demo hosts) are active;
-- the default stays 'active' so the previous app version can still insert.
alter table tenant_domains
  add column status text not null default 'active' check (status in ('pending', 'active')),
  add column checked_at timestamptz;

-- At most one primary domain per business. Older code only ever set one, but
-- keep the oldest if a duplicate slipped in.
update tenant_domains d set is_primary = false
where is_primary and exists (
  select 1 from tenant_domains o
  where o.tenant_id = d.tenant_id and o.is_primary and (o.created_at, o.domain) < (d.created_at, d.domain)
);
create unique index tenant_domains_one_primary on tenant_domains (tenant_id) where is_primary;
