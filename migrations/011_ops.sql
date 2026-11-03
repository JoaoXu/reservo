-- Sites spec phase 5: the founder admin (/ops).

-- The platform's founders. Not tenant data, so no tenant_id: a founder sees
-- every business. Only addresses listed in FOUNDER_EMAILS can sign in, so
-- removing one from the config revokes access. The password and the TOTP
-- secret are chosen through a single-use setup link from
-- scripts/ops-founder.ts; the secret is encrypted with DATA_ENCRYPTION_KEY.
create table founders (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text,
  totp_secret bytea,
  -- The last 30-second step accepted, so a code can't be used twice.
  totp_last_step bigint not null default 0,
  setup_token_hash text unique,
  setup_expires_at timestamptz,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index founders_email on founders (lower(email));

create table founder_sessions (
  id_hash text primary key,
  founder_id uuid not null references founders(id) on delete cascade,
  csrf_token text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on founder_sessions (expires_at);

-- "Log in as owner": a short owner session started by a founder. The
-- dashboard shows a banner while it lasts; each one is in audit_log.
alter table sessions add column impersonated_by uuid references founders(id) on delete cascade;

alter table login_tokens
  add column founder_id uuid references founders(id) on delete cascade,
  drop constraint login_tokens_purpose_check,
  add constraint login_tokens_purpose_check check (purpose in ('login', 'verify', 'set_password', 'magic', 'impersonate'));

-- Why a business is suspended, and what it was before: confirming the email
-- only lifts a suspension for not confirming it, never one by a founder. A
-- founder who reactivates an unconfirmed business gives it time to confirm
-- before the daily job suspends it again.
alter table tenants
  add column suspended_reason text check (suspended_reason in ('unverified', 'ops')),
  add column suspended_from text check (suspended_from in ('demo', 'trial', 'active')),
  add column verify_grace_until timestamptz;
update tenants set suspended_reason = 'unverified', suspended_from = 'trial'
  where status = 'suspended' and created_via <> 'file' and email_verified_at is null;
