-- ============================================================
-- 0054 UNDO — the way back from 0054 (start a development)
--
--   Fails every ask still open, then drops the four functions a person has, the owner's link, the two triggers' functions and the table. Developments already
--   made stay, with their folders and their projects in Asana, and so does every link.
--   First delete start-dev.json from the desktop app's home and let a project being followed finish. Run this BEFORE the code is reverted.
--   Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in supabase/undo/, not
--   supabase/migrations/, so no numbered run applies it. Safe to run more than once. Back up first (node helper/backup.js): the
--   table's rows are the only record of which ask made which project.
-- ============================================================

do $$
begin
  if to_regclass('public.dev_requests') is not null then
    update public.dev_requests set status = 'failed', message = 'This is switched off now.', finished_at = now() where status in ('waiting', 'working');
  end if;
end $$;

drop function if exists public.retry_dev_request(uuid);
drop function if exists public.check_dev_request(uuid);
drop function if exists public.clear_dev_request(uuid);
drop function if exists public.put_away_dev_request(uuid);
drop function if exists public.link_dev_project(uuid, integer, text);
drop table if exists public.dev_requests;
drop function if exists public.dev_requests_stamp();
drop function if exists public.dev_requests_guard();
drop function if exists public.may_start_dev(text);
delete from public.sync_state where kind = 'start-dev';
