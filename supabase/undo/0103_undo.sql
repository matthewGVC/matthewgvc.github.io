-- The way back from 0103: agents and the shared sign-in read these lines again, as after 0102. Safe to run more than once. Run it before 0101's undo, which drops a function this asks.
drop policy if exists "error claims stay with the office" on public.match_claims;
drop policy if exists "our own purchases are not for the shared sign-in" on public.properties;
drop policy if exists "the South Street folders stay with the office" on public.changes;
drop policy if exists "folder requests follow the listings" on public.folder_requests;
drop policy if exists "agents read their own photo files" on storage.objects;
create policy "agents read their own photo files" on storage.objects as restrictive for select to authenticated using (bucket_id <> 'property-photos' or (select public.member_role()) <> 'team'
    or split_part(name, '/', 1) in (select p.id::text from public.properties p union all select q.id::text from public.pitches q union all select d.id::text from public.dev_keys() d));
do $$ declare t text; begin
  foreach t in array array['asana_tasks', 'asana_writes', 'calendar_events', 'changes', 'de_listings', 'documents', 'floorplans', 'photos', 'piece_requests', 'showing_feedback', 'streeteasy', 'typed_showings'] loop
    execute format('drop policy if exists "the shared sign-in follows the listings" on public.%I', t);
  end loop;
end $$;
