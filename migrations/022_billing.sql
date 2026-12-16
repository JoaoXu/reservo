-- Platform plans are separate from booking payments and Connect accounts.
create table platform_subscriptions (
  tenant_id uuid primary key references tenants on delete cascade,
  attempt uuid not null unique default gen_random_uuid(),
  accepted_by uuid references users on delete set null,
  accepted_at timestamptz not null default now(),
  plan_id text not null check (plan_id in ('solo','equipa','salao')),
  price_cents integer not null check (price_cents > 0),
  trial_end timestamptz,
  state text not null check (state in ('pending','trialing','active','past_due','canceled')),
  checkout_id text unique,
  customer_id text unique,
  subscription_id text unique,
  cancel_at timestamptz,
  checked_at timestamptz not null default now(),
  overdue_since timestamptz
);
create index platform_refresh on platform_subscriptions(checked_at) where state <> 'canceled';

create table billing_notices (
  tenant_id uuid references tenants on delete cascade,
  kind text not null,
  event_at timestamptz not null,
  attempts int not null default 1,
  last_attempt timestamptz not null default now(),
  sent_at timestamptz,
  primary key (tenant_id, kind, event_at)
);
