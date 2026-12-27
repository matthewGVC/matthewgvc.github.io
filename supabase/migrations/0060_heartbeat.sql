-- ============================================================
-- 0060: IS THE DESKTOP APP STILL RUNNING? (2026-12-27)
--
--   helper_pulse()   'ok' while the desktop app's row in sync_state (kind 'heartbeat', helper/heartbeat.js, every ten minutes) is less than
--                    two hours old, 'quiet' when it is older, missing, or says an email to Matt couldn't be sent. Nothing else: no time,
--                    no job, no name. It is the one thing here anybody may ask without signing in, because the watcher on GitHub
--                    (.github/workflows/watch.yml) holds no password.
--
-- Needs 0026. Safe to run more than once. The way back is supabase/undo/0060_undo.sql. Back up first (node helper/backup.js).
-- ============================================================
create or replace function public.helper_pulse() returns text
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.sync_state where kind = 'heartbeat' and checked_at > now() - interval '2 hours' and detail is distinct from 'unsent')
              then 'ok' else 'quiet' end
$$;
revoke execute on function public.helper_pulse() from public;
grant  execute on function public.helper_pulse() to anon, authenticated;
