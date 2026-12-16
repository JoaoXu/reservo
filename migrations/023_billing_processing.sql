-- Stripe can report active while the first post-trial invoice is still a draft.
alter table platform_subscriptions drop constraint platform_subscriptions_state_check,
  add constraint platform_subscriptions_state_check
  check (state in ('pending','trialing','processing','active','past_due','canceled'));
