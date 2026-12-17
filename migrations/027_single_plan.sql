-- One plan for every business. The earlier plans stay valid because existing
-- subscriptions, including unfinished checkouts, keep the terms they accepted.
alter table platform_subscriptions drop constraint platform_subscriptions_plan_id_check,
  add constraint platform_subscriptions_plan_id_check
  check (plan_id in ('marcame','solo','equipa','salao'));
