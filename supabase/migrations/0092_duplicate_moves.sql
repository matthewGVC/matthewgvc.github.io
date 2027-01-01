-- 0092: a stage move is refused on a listing whose Asana task is marked [Duplicate], as its dates, address, prices, comments and assigning are.
-- One trigger for the three functions that ask for a move (ask_stage, ask_forward, ask_house), so none of them can be missed. It runs after their own
-- tests of who is asking. The desktop app reads the task again before it moves anything (writeStage), for a mark newer than the last sync.
-- Undo: supabase/undo/0092_undo.sql
create or replace function public.no_moves_on_duplicates() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.properties p where p.id = new.property_id and coalesce(p.asana ->> 'name', '') ~* '\[\s*duplicate\s*\]'
               and coalesce(p.asana ->> 'gid', p.asana_gid) = p.asana_gid) then
    raise exception 'duplicate';
  end if;
  return new;
end $$;
revoke all on function public.no_moves_on_duplicates() from public, anon, authenticated;
drop trigger if exists asana_writes_no_duplicates on public.asana_writes;
create trigger asana_writes_no_duplicates before insert on public.asana_writes
  for each row when (new.field = 'stage') execute function public.no_moves_on_duplicates();
