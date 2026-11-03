-- Photos are processed on the server: besides the main file, smaller WebP
-- copies are stored as t/<tenant_id>/<name>.w<width>.webp for the widths in
-- `variants`, so pages can offer phones a small copy (srcset). Photos uploaded
-- before this have no copies until scripts/media-variants.ts has run.
alter table media
  add column variants int[] not null default '{}',
  -- Dominant colour, shown while the photo loads.
  add column color text check (color ~ '^#[0-9a-f]{6}$'),
  -- Default description for screen readers and search engines, wherever the photo is used.
  add column alt_pt text not null default '' check (length(alt_pt) <= 200),
  add column alt_en text not null default '' check (length(alt_en) <= 200);
