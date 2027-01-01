-- The way back from 0089: no comment or assignment is asked for from a page any more.
-- First take "assign" and "comments" out of fix-write.json (Matt's file), and put the pages and the app back on the older code.
-- Anything still on its way is stopped first; the rows stay as the record (a stopped comment loses its text).
-- Kept on purpose, because the rows are still there: forget_comment_text() and its trigger (the text rule) and may_read_comment() with its
-- policy (who reads a comment's row). Kept too: asana_writes.asked_uid, which both of those use, and asana_users (a daily copy of the accounts,
-- harmless, and the backup may still read it).
update public.asana_writes set status = 'failed', error = 'Replaced', done_at = now() where field in ('assign', 'comment') and status = 'waiting';
update public.asana_writes set status = 'failed', error = 'it took too long. Check Asana', done_at = now() where field in ('assign', 'comment') and status = 'working';
delete from public.sync_state where kind in ('assign-write', 'comment-write');
drop function if exists public.ask_assign(uuid, text, text, text);
drop function if exists public.ask_comment(uuid, text);
notify pgrst, 'reload schema';
