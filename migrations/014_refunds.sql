-- Refunds of online payments, made by the platform on the business's Stripe
-- account (a customer cancelling in time, the owner cancelling or refunding
-- from the dashboard) or by the business in its own Stripe Dashboard (picked
-- up from the charge.refunded webhook). One row per Stripe refund; a payment
-- can have several (partial refunds).
--
-- payments.refunded_cents is the sum of the payment's succeeded refunds;
-- bookings.paid_cents stays the money the business holds (paid minus refunded).

alter table payments
  add column refunded_cents int not null default 0 check (refunded_cents >= 0);
-- Refunds recorded before this table existed were always full refunds.
update payments set refunded_cents = amount_cents where status = 'refunded';

alter table payments add constraint payments_tenant_id_id unique (tenant_id, id);

create table refunds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  payment_id uuid not null,
  -- Null until Stripe has accepted the request (and always for the demo's mock payments).
  stripe_refund_id text,
  amount_cents int not null check (amount_cents > 0),
  -- requested: not yet accepted by Stripe (retried by the refunds job);
  -- pending: accepted, money on its way (or Stripe asked the customer for details).
  status text not null check (status in ('requested', 'pending', 'succeeded', 'failed', 'canceled')),
  reason text not null check (reason in ('customer_cancelled', 'owner_cancelled', 'owner', 'stripe_dashboard')),
  failure_reason text,
  requested_by uuid references users(id) on delete set null,
  checked_at timestamptz,
  owner_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, payment_id) references payments (tenant_id, id) on delete cascade
);
create unique index refunds_stripe_id on refunds (stripe_refund_id) where stripe_refund_id is not null;
create index refunds_payment on refunds (payment_id);
create index refunds_open on refunds (status, checked_at) where status in ('requested', 'pending');
create index refunds_failed_unnotified on refunds (created_at) where status = 'failed' and owner_notified_at is null;
