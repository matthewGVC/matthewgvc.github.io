-- The way back from 0057. The list goes with its points, so those addresses are "not on the map" again: take a backup first
-- (node helper/backup.js), it is the only copy. Put the code from before 0057 back before this, or the next morning's run stops.
delete from public.deal_points where source = 'checked';
alter table public.deal_points drop constraint if exists deal_points_source_check;
alter table public.deal_points add constraint deal_points_source_check check (source in ('geosearch', 'census'));
drop table if exists public.deal_address_fixes;
