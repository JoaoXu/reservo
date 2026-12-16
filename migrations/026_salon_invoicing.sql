-- References to documents the salon issued in its own invoicing software, one
-- history per payment and per refund. Nothing here issues or checks a document.
-- What still needs review is derived from payments and refunds, so only the
-- owner's own actions are stored and no payment state is ever copied or changed.
-- The highest revision is the current state: a reference, or reopened.

alter table refunds add constraint refunds_tenant_id_id unique (tenant_id, id);

create table salon_invoice_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  payment_id uuid,
  refund_id uuid,
  source_id uuid not null generated always as (coalesce(payment_id, refund_id)) stored,
  revision int not null check (revision > 0),
  action text not null check (action in ('recorded', 'corrected', 'reopened')),
  document_ref text check (char_length(document_ref) between 1 and 60 and document_ref = btrim(document_ref)),
  -- The name as it was then; the login may be renamed later.
  actor_id uuid not null,
  actor_name text not null,
  -- Not now(): a transaction that waited for another must not be dated before it.
  created_at timestamptz not null default clock_timestamp(),
  check (num_nonnulls(payment_id, refund_id) = 1),
  check ((action = 'reopened') = (document_ref is null)),
  check (revision > 1 or action = 'recorded'),
  -- Two changes made from the same state can't both be stored.
  unique (tenant_id, source_id, revision),
  foreign key (tenant_id, payment_id) references payments (tenant_id, id) on delete cascade,
  foreign key (tenant_id, refund_id) references refunds (tenant_id, id) on delete cascade,
  foreign key (tenant_id, actor_id) references users (tenant_id, id)
);

-- Append-only. The one way out is a cascade (the business itself is deleted):
-- foreign keys delete from inside their own trigger, so the depth is above 1.
create function salon_invoice_events_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'salon_invoice_events is append-only';
end
$$;

create trigger salon_invoice_events_append_only before update or delete on salon_invoice_events
  for each row execute function salon_invoice_events_append_only();
