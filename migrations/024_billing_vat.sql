-- Existing offers were issued with Stripe automatic tax. Preserve the terms
-- accepted at checkout even if the seller changes regime later.
alter table platform_subscriptions add column vat_mode text not null default 'automatic'
  check (vat_mode in ('automatic','pt_article_53'));
alter table platform_subscriptions alter column vat_mode drop default;
