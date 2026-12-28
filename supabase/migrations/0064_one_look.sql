-- ============================================================
-- 0064: ONE LOOK FOR WORK (2026-12-28)
--
--   helper_look()   what the desktop app asks every 15 seconds (helper/look.js), in one small answer instead of a question to
--                   each table: is a piece, a folder, a development or an edit to Asana waiting (or half done), and was a
--                   listing renamed in the last 15 minutes. Yes or no only, never a row. It reads as whoever calls it, so it
--                   shows nobody more than the tables already do, and anyone but the desktop app gets no answer.
--
-- Needs 0004, 0017, 0021, 0033 and 0054. Safe to run more than once. The way back is supabase/undo/0064_undo.sql: without it
-- the desktop app asks each table itself, as before.
-- ============================================================
create or replace function public.helper_look() returns json
language sql stable security invoker set search_path = '' as $$
  select case when public.member_role() = 'helper' then json_build_object(
    'pieces',  exists (select 1 from public.piece_requests  where status = 'waiting'),
    'folders', exists (select 1 from public.folder_requests where status in ('waiting', 'working')),
    'devs',    exists (select 1 from public.dev_requests    where status in ('waiting', 'working')
                         or (status = 'failed' and check_asked_at is not null and (checked_at is null or checked_at <= check_asked_at))),
    'writes',  exists (select 1 from public.asana_writes    where status in ('waiting', 'working')),
    'named',   exists (select 1 from public.changes where at > now() - interval '15 minutes' and field in ('label', 'asana name'))
  ) end
$$;
revoke execute on function public.helper_look() from public, anon;
grant  execute on function public.helper_look() to authenticated;
notify pgrst, 'reload schema';
