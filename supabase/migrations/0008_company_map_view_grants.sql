-- 0008 · Let signed-in users' owner policy reach the map view columns.
-- 0001 grants UPDATE on company_settings column by column, so columns added later (0007) are not
-- writable by anyone until granted here. The owner-only RLS update policy still decides who may write.

grant update (map_center_lat, map_center_lng, map_zoom) on public.company_settings to authenticated;
