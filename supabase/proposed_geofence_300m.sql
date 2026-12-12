-- PREPARED ONLY. NOT APPLIED. Separate owner approval required.
-- Update fallback/default; do not override existing employer coordinates or settings.
begin;
alter table public.locations alter column geofence_radius_m set default 300;
-- Existing non-300 locations require owner-approved scoped updates; do not guess coordinates.
commit;
