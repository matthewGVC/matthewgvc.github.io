-- ============================================================
-- 0063 UNDO: the database no longer keeps the time for the outside check; GitHub's own timetable is all that is left. To pause it instead:
--   update watch.state set is_on = false;
-- Then delete the token at GitHub (Settings > Developer settings > Fine-grained tokens): this takes away only the copy kept here.
-- The add-ons go only if 0063 switched them on: a later timer of someone else's keeps pg_cron. Before running this, look for
-- a later function that calls extensions.http: the database doesn't know it needs the add-on, and would let it go.
-- ============================================================
do $$
declare mine text[] := '{}';
begin
  if to_regclass('watch.state') is not null then select added into mine from watch.state; end if;
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname in ('watch-clock', 'watch-clock-diary');
    if 'pg_cron' = any(mine) and not exists (select 1 from cron.job) then execute 'drop extension if exists pg_cron'; end if;
  end if;
  if 'http' = any(mine) then execute 'drop extension if exists http'; end if;
  if to_regclass('vault.secrets') is not null then execute $q$delete from vault.secrets where name = 'github_watch'$q$; end if;
end $$;
drop function if exists public.watch_clock();
drop function if exists watch.tick();
drop function if exists watch.opened();
drop function if exists watch.github(boolean);
drop table if exists watch.state;
drop schema if exists watch;
