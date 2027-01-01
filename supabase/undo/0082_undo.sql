-- The way back from 0082: the stage and dates asks go back to seeing only their own kind.
-- First take "names": true out of fix-write.json (Matt's file), or the app puts the switch back within a minute and the page shows a link that can't work.
-- Anything still waiting to be renamed is stopped first; the rows stay as the record.
update public.asana_writes set status = 'failed', error = 'Replaced', done_at = now() where field = 'name' and status = 'waiting';
drop trigger if exists one_ask_at_a_time on public.asana_writes;
drop function if exists public.one_ask_at_a_time();
drop function if exists public.ask_name(uuid, text, text, text, text);
delete from public.sync_state where kind = 'name-write';
notify pgrst, 'reload schema';
