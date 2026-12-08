-- 0007 · Company map view (Command Center design, spec §5.3; Chris 8 Dec 2026).
-- The owner sets where the office job map opens. All three values are set together or none are.
-- Existing company_settings policies already give org staff read access and the owner write access.

alter table public.company_settings
  add column map_center_lat numeric(8, 6) check (map_center_lat between -90 and 90),
  add column map_center_lng numeric(9, 6) check (map_center_lng between -180 and 180),
  add column map_zoom numeric(4, 2) check (map_zoom between 3 and 18),
  add constraint company_settings_map_view_complete check (
    (map_center_lat is null) = (map_center_lng is null)
    and (map_center_lat is null) = (map_zoom is null)
  );

-- New columns are not audited until listed (0006 ruling).
update public.audit_field_policy
  set columns = columns || array['map_center_lat', 'map_center_lng', 'map_zoom']
  where table_name = 'company_settings';
