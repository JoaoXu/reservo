-- Sites spec phase 6: the contact form on the platform home page. Not
-- tenant data (the person has no business with us yet), so no tenant_id.
-- Founders see these in /ops; handled requests go after 12 months.
create table contact_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  business text not null default '',
  contact text not null,
  message text not null default '',
  locale text not null default 'pt',
  ip text not null default '',
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by text
);
create index on contact_requests (created_at desc);
