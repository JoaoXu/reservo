-- AI proposals during sign-up: a job can belong to a sign-up draft (a business
-- that does not exist yet) instead of a business.
-- draft_id is set to null, not deleted, when the draft goes (published, or
-- expired): the job's cost must keep counting against the daily cap for the
-- rest of its 24 hours. Old jobs are removed by the cron sweep.
alter table ai_jobs
  alter column tenant_id drop not null,
  add column draft_id text references signup_drafts(id) on delete set null,
  -- A hash of the visitor's address: the per-address daily limit outlives the draft (and is not the address).
  add column ip_hash text;
-- One request id per draft, and one job of each kind in progress per draft.
create unique index ai_jobs_draft_request on ai_jobs (draft_id, request_id) where draft_id is not null;
create unique index ai_jobs_draft_active on ai_jobs (draft_id, kind) where draft_id is not null and status in ('queued', 'running');
create index ai_jobs_draft_day on ai_jobs (draft_id, created_at) where draft_id is not null;
create index ai_jobs_ip_day on ai_jobs (ip_hash, created_at) where ip_hash is not null;
