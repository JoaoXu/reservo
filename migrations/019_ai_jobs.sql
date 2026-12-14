-- AI website generation and editing (src/ai). One row per request to the
-- model. The request returns at once; the job runs in the background and the
-- page asks for its state. The result stays here until the owner applies it
-- to the draft: nothing an AI returns reaches the site by itself.
create table ai_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kind text not null check (kind in ('generate', 'edit')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  -- What the owner sees while waiting.
  stage text not null default 'queued',
  -- Sent by the page, so a double click or a retry returns the same job.
  request_id text not null check (request_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  -- What was asked (the owner's words, the selected section). Never logged.
  input jsonb not null default '{}'::jsonb,
  -- The draft state the request was made from; applying the result to another state is refused.
  base_draft text not null default '',
  base_rev int not null default 0,
  result jsonb,
  error_code text,
  attempts int not null default 0,
  lease_until timestamptz,
  model text not null default '',
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd numeric(10, 5) not null default 0,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  applied_at timestamptz,
  unique (tenant_id, request_id),
  unique (tenant_id, id)
);
-- One job of each kind at a time per business.
create unique index ai_jobs_one_active on ai_jobs (tenant_id, kind) where status in ('queued', 'running');
create index ai_jobs_queue on ai_jobs (created_at) where status in ('queued', 'running');
create index ai_jobs_day on ai_jobs (tenant_id, kind, created_at);
