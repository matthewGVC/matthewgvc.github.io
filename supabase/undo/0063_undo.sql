-- ============================================================
-- 0063 UNDO: the database no longer keeps the time for the outside check; GitHub's own timetable is all that is left. To pause it instead:
--   update watch.state set is_on = false;
-- Then delete the token at GitHub (Settings > Developer settings > Fine-grained tokens): this takes away only the copy kept here.
-- ============================================================
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('watch-clock', 'watch-clock-diary');
    if not exists (select 1 from cron.job) then execute 'drop extension pg_cron'; end if;   -- a later job of someone else's keeps it
  end if;
  if to_regclass('vault.secrets') is not null then execute $q$delete from vault.secrets where name = 'github_watch'$q$; end if;
end $$;
drop function if exists public.watch_clock();
drop function if exists watch.tick();
drop function if exists watch.github(text);
drop table if exists watch.state;
drop extension if exists http;
drop schema if exists watch;
