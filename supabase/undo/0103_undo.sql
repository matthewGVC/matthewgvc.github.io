-- The way back from 0103: agents and the shared sign-in read these lines again, as after 0102. Safe to run more than once.
drop policy if exists "error claims stay with the office" on public.match_claims;
drop policy if exists "our own purchases are not for the shared sign-in" on public.properties;
drop policy if exists "the South Street folders stay with the office" on public.changes;
do $$ declare t text; begin
  foreach t in array array['asana_tasks', 'asana_writes', 'calendar_events', 'changes', 'de_listings', 'documents', 'floorplans', 'photos', 'piece_requests', 'streeteasy'] loop
    execute format('drop policy if exists "the shared sign-in follows the listings" on public.%I', t);
  end loop;
end $$;
