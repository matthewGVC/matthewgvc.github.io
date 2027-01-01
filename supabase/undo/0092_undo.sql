-- Undo 0092: stage moves are no longer refused in the database on a task marked [Duplicate] (the desktop app still refuses them).
drop trigger if exists asana_writes_no_duplicates on public.asana_writes;
drop function if exists public.no_moves_on_duplicates();
