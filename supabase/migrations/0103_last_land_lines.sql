-- 0103: the last places an agent ('team') or the shared sign-in ('shared') could read about land we bought (after 0100 and 0101; every table looked at 2027-01-02).
-- Nothing stored changes; running it twice is fine. The way back: supabase/undo/0103_undo.sql.

-- 1. Who claimed or fixed a line on the Errors page (0011). Neither has that page, and a fixed line keeps the values it was fixed with: a land date could be one.
drop policy if exists "error claims stay with the office" on public.match_claims;
create policy "error claims stay with the office" on public.match_claims as restrictive for select to authenticated
  using (coalesce((select public.member_role()), '') not in ('team', 'shared'));

-- 2. Our own purchases: 0100 kept them from agents. The shared sign-in reads none either, nor what hangs on one: the other tables ask the listings.
drop policy if exists "our own purchases are not for the shared sign-in" on public.properties;
create policy "our own purchases are not for the shared sign-in" on public.properties as restrictive for select to authenticated
  using (coalesce((select public.member_role()), '') <> 'shared' or side is distinct from 'buy');
do $$ declare t text; begin
  foreach t in array array['asana_tasks', 'asana_writes', 'calendar_events', 'changes', 'de_listings', 'documents', 'floorplans', 'photos', 'piece_requests', 'streeteasy'] loop
    execute format('drop policy if exists "the shared sign-in follows the listings" on public.%I', t);
    execute format('create policy "the shared sign-in follows the listings" on public.%I as restrictive for select to authenticated
      using (coalesce((select public.member_role()), '''') <> ''shared'' or property_id is null or property_id in (select p.id from public.properties p))', t);
  end loop;
end $$;

-- 3. A listing that once pointed at a folder in the South Street paperwork: 0101 keeps that folder's name off a development, and this off a listing's history.
drop policy if exists "the South Street folders stay with the office" on public.changes;
create policy "the South Street folders stay with the office" on public.changes as restrictive for select to authenticated
  using (field is distinct from 'drive_folder' or coalesce((select public.member_role()), '') not in ('team', 'shared')
    or coalesce(old_value::text, '') || coalesce(new_value::text, '') not ilike '%South Street Development Docs%');
