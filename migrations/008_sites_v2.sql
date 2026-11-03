-- Sites spec phase 2: sites are a theme plus pages of sections, stored in the
-- existing site_versions.site / tenants.site JSON (converted from the older
-- shape when read, so no data is rewritten here). Nail salons become their
-- own business type; 'beauty' stays allowed for businesses created with it.
alter table tenants
  drop constraint tenants_business_type_check,
  add constraint tenants_business_type_check check (business_type in ('massage', 'salon', 'barber', 'nails', 'beauty'));
