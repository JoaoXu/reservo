-- Sites spec phase 3: the site editor.
-- The draft counts its saved changes (for the "N changes to publish" bar) and
-- remembers when it was started (the dashboard reminds the owner after a day).
alter table site_versions
  add column changes int not null default 0,
  add column started_at timestamptz;

-- Undo for one section: its state before each change, newest first. The last
-- 20 are kept per section; undoing restores the newest into the draft.
create table section_revisions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  section_id text not null check (section_id ~ '^[a-z0-9-]{1,24}$'),
  section jsonb not null,
  saved_by text not null default '',
  saved_at timestamptz not null default now()
);
create index on section_revisions (tenant_id, section_id, saved_at desc);
