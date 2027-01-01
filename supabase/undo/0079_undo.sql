-- The way back from 0079: the pages say "can't be changed here" and the stage and dates asks go back to seeing only their own kind.
-- Anything still waiting to be renamed is stopped first; the rows stay as the record.
update public.asana_writes set status = 'failed', error = 'Replaced', done_at = now() where field = 'name' and status = 'waiting';
drop trigger if exists one_ask_at_a_time on public.asana_writes;
drop function if exists public.one_ask_at_a_time();
drop function if exists public.ask_name(uuid, text, text, text, text);
delete from public.sync_state where kind = 'name-write';
notify pgrst, 'reload schema';
