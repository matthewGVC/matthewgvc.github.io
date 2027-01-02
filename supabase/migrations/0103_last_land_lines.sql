-- 0103: the last places an agent ('team') or the shared sign-in ('shared') could read about land we bought (after 0100 and 0101; every table looked at 2027-01-02).
-- Nothing stored changes; running it twice is fine. After 0101 is ever run again, run this again: 0101 puts back its own rule for the photo files. The way back: supabase/undo/0103_undo.sql.

-- 1. Who claimed or fixed a line on the Errors page (0011). Neither has that page, and a fixed line keeps the values it was fixed with: a land date could be one.
drop policy if exists "error claims stay with the office" on public.match_claims;
create policy "error claims stay with the office" on public.match_claims as restrictive for select to authenticated
  using (coalesce((select public.member_role()), '') not in ('team', 'shared'));

-- 2. Our own purchases: 0100 kept them from agents. The shared sign-in reads none either, nor what hangs on one: the other tables ask the listings.
drop policy if exists "our own purchases are not for the shared sign-in" on public.properties;
create policy "our own purchases are not for the shared sign-in" on public.properties as restrictive for select to authenticated
  using (coalesce((select public.member_role()), '') <> 'shared' or side is distinct from 'buy');
do $$ declare t text; begin
  foreach t in array array['asana_tasks', 'asana_writes', 'calendar_events', 'changes', 'de_listings', 'documents', 'floorplans', 'photos', 'piece_requests', 'showing_feedback', 'streeteasy', 'typed_showings'] loop
    execute format('drop policy if exists "the shared sign-in follows the listings" on public.%I', t);
    execute format('create policy "the shared sign-in follows the listings" on public.%I as restrictive for select to authenticated
      using (coalesce((select public.member_role()), '''') <> ''shared'' or property_id is null or property_id in (select p.id from public.properties p))', t);
  end loop;
end $$;

-- a request for a folder carries the address and the folder's path: 0092 asks an agent's state only, so this one is for both
drop policy if exists "folder requests follow the listings" on public.folder_requests;
create policy "folder requests follow the listings" on public.folder_requests as restrictive for select to authenticated
  using (coalesce((select public.member_role()), '') not in ('team', 'shared') or ((property_id is null or property_id in (select p.id from public.properties p))
    and (listing_id is null or listing_id in (select p.id from public.properties p))));   -- listing_id: a listing started from the workspace
-- and the photo files themselves: 0101's rule for agents, for both. A file is in a folder named by its listing's id, or by an older id when two
-- listings were made one (8 files of a listing for sale on 2027-01-02, which an agent could not open): then the photos table says whose it is
drop policy if exists "agents read their own photo files" on storage.objects;
create policy "agents read their own photo files" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'property-photos' or coalesce((select public.member_role()), '') not in ('team', 'shared') or name in (select h.path from public.photos h)
    or split_part(name, '/', 1) in (select p.id::text from public.properties p union all select q.id::text from public.pitches q union all select d.id::text from public.dev_keys() d));

-- 3. A listing that once pointed at a folder in the South Street paperwork: 0101 keeps that folder's name off a development, and this off a listing's history.
drop policy if exists "the South Street folders stay with the office" on public.changes;
create policy "the South Street folders stay with the office" on public.changes as restrictive for select to authenticated
  using (field is distinct from 'drive_folder' or coalesce((select public.member_role()), '') not in ('team', 'shared')
    or coalesce(old_value::text, '') || coalesce(new_value::text, '') not ilike '%South Street Development Docs%');
