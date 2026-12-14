-- A write generation for the draft, separate from its place in the undo
-- history. `head` moves back and forth with undo and redo, so two different
-- states can share a head (undo, then a new edit). `rev` only ever goes up:
-- every save, undo and redo adds one. It is the token an edit must present.
alter table site_versions add column rev int not null default 0;
