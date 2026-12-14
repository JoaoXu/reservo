-- One undo and redo history for the draft of a site, covering every save:
-- edits in the editor, a change of theme, and (later) AI proposals. Each save
-- stores the whole draft as the next revision; undo and redo move the draft's
-- `head` along them. The head is also the draft's version token: a save that
-- names the head it was based on is refused if the draft has moved since.
alter table site_versions add column head int not null default 0;

create table draft_revisions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  draft_id uuid not null,
  seq int not null check (seq >= 0),
  name text not null,
  content jsonb not null,
  theme jsonb not null,
  site jsonb not null,
  -- What made it: base (the state the history starts from), edit, theme, ai.
  source text not null default 'edit',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  unique (draft_id, seq),
  foreign key (tenant_id, draft_id) references site_versions (tenant_id, id) on delete cascade
);
