-- Focal point of each library photo, in percent from the left and from the
-- top (50/50 = centre). Layouts crop photos to their own aspect ratio; the
-- focal point keeps the face, the hands or the chair in frame at every size.
alter table media
  add column focal_x smallint not null default 50 check (focal_x between 0 and 100),
  add column focal_y smallint not null default 50 check (focal_y between 0 and 100);
