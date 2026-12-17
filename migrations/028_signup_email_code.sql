-- The sign-up confirms the email with a one-time code before the second step.

-- token_hash: the cookie's current token once it has been replaced (it is
-- replaced every time an email is confirmed); until then the row is found by
-- its id, as before. The id itself never changes: photos and AI jobs point at it.
-- email_verified_at: when `email` was confirmed. Drafts already in progress
-- have none, so they confirm their email before carrying on.
-- code_*: the code being waited for and the address it was sent to. Only a
-- hash keyed with the cookie's token is kept.
alter table signup_drafts
  add column token_hash text check (token_hash ~ '^[0-9a-f]{64}$'),
  add column email_verified_at timestamptz,
  add column code_email text,
  add column code_hash text check (code_hash ~ '^[0-9a-f]{64}$'),
  add column code_expires_at timestamptz,
  add column code_sent_at timestamptz,
  add column code_attempts int not null default 0;
create unique index signup_drafts_token on signup_drafts (coalesce(token_hash, id));
