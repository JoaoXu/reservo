-- Keep the original billing identity when a business cancels and later
-- subscribes again. Never resolve a refund against the new subscription.
create table billing_profiles (
  attempt uuid primary key,
  tenant_id uuid not null references tenants on delete restrict,
  fiscal_name text not null,
  nif text not null check (nif ~ '^[0-9]{9}$'),
  price_cents integer not null check (price_cents > 0),
  customer_id text,
  subscription_id text unique,
  created_at timestamptz not null default now()
);

-- The queue stores provider references, never webhook payloads or access keys.
create table fiscal_documents (
  source_id text primary key,
  kind text not null check (kind in ('invoice_receipt','credit_note')),
  attempt uuid references billing_profiles,
  payment_intent text,
  amount_cents integer,
  document_id bigint unique,
  state text not null default 'waiting' check (state in ('waiting','draft','issuing','issued','sending','sent','review')),
  attempts int not null default 0,
  next_run timestamptz not null default now(),
  issue text,
  created_at timestamptz not null default now()
);
create unique index fiscal_receipt_payment on fiscal_documents(payment_intent) where kind='invoice_receipt';
create index fiscal_work on fiscal_documents(next_run) where state not in ('review','sent');
