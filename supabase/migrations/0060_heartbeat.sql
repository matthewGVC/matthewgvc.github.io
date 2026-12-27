-- ============================================================
-- 0060: IS THE DESKTOP APP STILL RUNNING? (2026-12-27)
--
--   helper_pulse()   'ok' while the desktop app's row in sync_state (kind 'heartbeat', helper/heartbeat.js, every ten minutes) is less than
--                    two hours old, 'mail' when it is but the app can't send its emails, 'quiet' when it is older or missing. Nothing
--                    else: no time, no job, no name. It is the one thing here anybody may ask without signing in, because the watcher on GitHub
--                    (.github/workflows/watch.yml) holds no password.
--
--   the row's time   is the database's own: a PC with a wrong clock would look silent, or hide a real silence.
--
-- Needs 0026. Safe to run more than once. The way back is supabase/undo/0060_undo.sql. Back up first (node helper/backup.js).
-- ============================================================
create or replace function public.helper_pulse() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select case when detail = 'unsent' then 'mail' else 'ok' end from public.sync_state
                    where kind = 'heartbeat' and checked_at > now() - interval '2 hours'), 'quiet')
$$;
revoke execute on function public.helper_pulse() from public;
grant  execute on function public.helper_pulse() to anon, authenticated;

create or replace function public.stamp_heartbeat() returns trigger
language plpgsql set search_path = public as $$
begin
  new.checked_at := now();
  return new;
end $$;
revoke execute on function public.stamp_heartbeat() from public, anon, authenticated;
drop trigger if exists sync_state_heartbeat on public.sync_state;
create trigger sync_state_heartbeat before insert or update on public.sync_state for each row when (new.kind = 'heartbeat') execute function public.stamp_heartbeat();
