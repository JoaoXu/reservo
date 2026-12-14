-- The owner app (redesign phase 6): private calendar feeds, push
-- notifications on the owner's phone, and the platform's own keys.

-- Composite keys elsewhere point at (tenant_id, id), as for staff and services.
alter table users add constraint users_tenant_id_key unique (tenant_id, id);

-- A private calendar link: the whole business (staff_id null) or one person.
-- Only the token's hash is kept; the link is shown once, when it is made.
create table calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  staff_id uuid,
  token_hash text not null unique,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, staff_id) references staff (tenant_id, id) on delete cascade
);
create index calendar_feeds_tenant on calendar_feeds (tenant_id) where revoked_at is null;

-- A browser that agreed to receive notifications for a signed-in user (Web Push).
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  label text not null default '',
  created_at timestamptz not null default now(),
  last_sent_at timestamptz,
  failures int not null default 0,
  unique (tenant_id, id),
  foreign key (tenant_id, user_id) references users (tenant_id, id) on delete cascade
);
create index push_subscriptions_tenant on push_subscriptions (tenant_id, user_id);

-- Keys the platform makes for itself (the Web Push VAPID key pair), encrypted
-- with DATA_ENCRYPTION_KEY. Not about any business.
create table platform_keys (
  name text primary key,
  secret bytea not null,
  created_at timestamptz not null default now()
);
