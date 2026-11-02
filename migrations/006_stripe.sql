-- Payments move from ifthenpay to Stripe Connect. Each business connects its
-- own Stripe account (customers pay the business directly; we take no cut)
-- and customers pay on Stripe's hosted Checkout page.
--
-- 'ifthenpay' stays in the allowed values only so the previous app version
-- keeps working during the rollout; no business uses it.
update tenants set payment_provider = 'none' where payment_provider = 'ifthenpay';

alter table tenants
  add column stripe_account_id text unique,
  add column stripe_charges_enabled boolean not null default false,
  add column stripe_details_submitted boolean not null default false,
  drop constraint tenants_payment_provider_check,
  add constraint tenants_payment_provider_check check (payment_provider in ('none', 'mock', 'stripe', 'ifthenpay'));

-- 'online': the customer picks MB WAY or card on Stripe's page; the row gets
-- the real method once Stripe reports it. Multibanco is no longer offered
-- (it confirms days later); 'multibanco' stays allowed for older rows, and
-- tenants.multibanco_hold_hours, payments.mb_entity and payments.mb_reference
-- are unused and can be dropped once this release is out.
alter table payments
  drop constraint payments_provider_check,
  add constraint payments_provider_check check (provider in ('mock', 'stripe', 'manual', 'ifthenpay')),
  drop constraint payments_method_check,
  add constraint payments_method_check check (method in ('online', 'mbway', 'multibanco', 'card', 'cash', 'card_terminal', 'transfer')),
  add column checkout_url text,
  add column stripe_payment_intent text;

-- provider_request_id holds the Checkout Session id for Stripe payments.
create unique index payments_stripe_session on payments (provider_request_id) where provider = 'stripe';
create index payments_stripe_intent on payments (stripe_payment_intent) where stripe_payment_intent is not null;
