-- 0094: a stage move is refused on a listing whose Asana task is marked [Duplicate], as its dates, address, prices, comments and assigning are.
-- One trigger for the three functions that ask for a move (ask_stage, ask_forward, ask_house), so none of them can be missed. It runs after their own
-- tests of who is asking. The desktop app reads the task again before it moves anything (writeStage), for a mark newer than the last sync.
-- Undo: supabase/undo/0094_undo.sql
create or replace function public.no_moves_on_duplicates() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- the update that finds the mark leaves the listing's own copy of the name alone and says goneWhy instead (markGone in helper/asana/apply.js)
  if exists (select 1 from public.properties p where p.id = new.property_id and (p.asana ->> 'goneWhy' = 'duplicate' or coalesce(p.asana ->> 'name', '') ~* '\[\s*duplicate\s*\]')
               and coalesce(p.asana ->> 'gid', p.asana_gid) = p.asana_gid) then
    raise exception 'marked duplicate';   -- not the bare word: Postgres says "duplicate key" too
  end if;
  return new;
end $$;
revoke all on function public.no_moves_on_duplicates() from public, anon, authenticated;
drop trigger if exists asana_writes_no_duplicates on public.asana_writes;
create trigger asana_writes_no_duplicates before insert on public.asana_writes
  for each row when (new.field = 'stage') execute function public.no_moves_on_duplicates();
