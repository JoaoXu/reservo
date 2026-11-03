-- Sites spec phase 4: the sign-up wizard.

-- Progress through the wizard, kept on the server so a refresh or coming back
-- later loses nothing. The cookie holds a random token; the row is keyed by
-- its hash. tenant_id is reserved up front: photos uploaded during sign-up
-- are stored under it, so publishing only has to link them.
create table signup_drafts (
  id text primary key check (id ~ '^[0-9a-f]{64}$'),
  tenant_id uuid not null unique,
  step int not null default 1,
  data jsonb not null default '{}'::jsonb,
  email text,
  assisted_by text,
  ip text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index on signup_drafts (expires_at);

-- Photos belong to a business, or (during sign-up) to a draft.
alter table media
  alter column tenant_id drop not null,
  add column draft_id text references signup_drafts(id) on delete set null,
  add constraint media_owner check (tenant_id is not null or draft_id is not null);
create index on media (draft_id) where draft_id is not null;

-- How a business came to be, whether its owner confirmed their email (its
-- site isn't indexed until then), and what they accepted. Businesses that
-- already exist count as verified.
alter table tenants
  add column created_via text not null default 'file' check (created_via in ('file', 'self', 'assisted')),
  add column email_verified_at timestamptz,
  add column verify_warned_at timestamptz,
  add column terms_version text,
  add column dpa_version text,
  add column terms_accepted_at timestamptz,
  add column onboarding_hidden_at timestamptz;
update tenants set email_verified_at = now();

-- An owner created without a password chooses one from a link.
alter table users add column password_set boolean not null default true;

-- Single-use links: signing in right after publishing (minutes), confirming
-- the email, choosing a password, signing in from /entrar. Stored hashed.
create table login_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  purpose text not null check (purpose in ('login', 'verify', 'set_password', 'magic')),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index on login_tokens (tenant_id, purpose);
