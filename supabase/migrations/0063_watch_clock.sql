-- ============================================================
-- 0063: THE CLOCK FOR THE OUTSIDE CHECK (2026-12-28)
--
--   GitHub starts its own scheduled check (.github/workflows/watch.yml) late or not at all, so the database keeps the time. Every 15 minutes
--   watch.tick() looks at helper_pulse() (0060) and starts that check only when the desktop app stops or comes back: one issue, one email.
--
--   when it tells     'quiet' already means two hours of silence, so a restart or a go-live never counts: he hears 2 hours to 2 hours 15 after
--                     the last sign of life, plus GitHub's own minute or so. 'mail' (the app can't send its emails) must be seen twice running.
--   to stop it        update watch.state set is_on = false;      (true starts it again; nothing else changes)
--   the token         a GitHub token for this repo alone (Actions: read and write), in Supabase's vault under the name github_watch. Nothing here
--                     returns, stores or raises it; a call that fails leaves one word in watch.state.result.
--   who can reach it  nobody signed in, and no stranger: everything is in the schema `watch`, which no API role may use, the web caller (the
--                     `http` add-on) included. watch.github() takes no address: the two it knows are this repo's one workflow.
--   watch_clock()     the one thing outside it: the desktop app asks once a day whether the clock runs and the token works (helper/heartbeat.js).
--
--   Without a token, or with one that has run out, nothing breaks: no call is made or it is refused, and the app tells Matt once.
--
-- Needs 0060. Safe to run more than once. The way back is supabase/undo/0063_undo.sql. Back up first (node helper/backup.js).
-- ============================================================
create schema if not exists watch;
revoke all on schema watch from public, anon, authenticated;

-- a private Postgres (the tests) has neither add-on
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'http') then execute 'create extension if not exists http with schema watch'; end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then execute 'create extension if not exists pg_cron'; end if;
end $$;

create table if not exists watch.state (
  one        boolean primary key default true check (one),
  is_on      boolean not null default true,
  told       text not null default 'ok' check (told in ('ok', 'stopped')),   -- what GitHub was last started for
  seen       text not null default 'ok',                                     -- the last look's answer
  looked_at  timestamptz,
  tried_at   timestamptz,                                                    -- the last call to GitHub, or try at one
  result     text not null default 'no token' check (result in ('ok', 'no token', 'refused', 'no answer')),
  worked_at  timestamptz,
  expires_at timestamptz                                                     -- the token's last day, as GitHub gives it
);
alter table watch.state enable row level security;
revoke all on watch.state from public, anon, authenticated;
insert into watch.state (one) values (true) on conflict do nothing;

-- start the check ('start'; 'test' opens its test issue), or only ask whether the token still works ('ask'); says how it went in one word
create or replace function watch.github(what text) returns text
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  base constant text := 'https://api.github.com/repos/matthewGVC/matthewgvc.github.io/actions/workflows/watch.yml';
  pass text; r record; until text;
begin
  if what not in ('start', 'test', 'ask') then return 'refused'; end if;
  begin
    select btrim(decrypted_secret, E' \t\r\n') into pass from vault.decrypted_secrets where name = 'github_watch' limit 1;
    if coalesce(pass, '') = '' then return 'no token'; end if;
    select h.status, h.headers into r from watch.http(row(
      case when what = 'ask' then 'GET' else 'POST' end,
      case when what = 'ask' then base else base || '/dispatches' end,
      array[watch.http_header('Authorization', 'Bearer ' || pass), watch.http_header('Accept', 'application/vnd.github+json'), watch.http_header('User-Agent', 'workspace-watch')],
      case when what = 'ask' then null else 'application/json' end,
      case what when 'ask' then null when 'test' then '{"ref":"main","inputs":{"test":"true"}}' else '{"ref":"main"}' end
    )::watch.http_request) h;
  exception when others then
    return 'no answer';   -- never the error's own words
  end;
  if r.status between 200 and 299 then
    begin
      select h.value into until from unnest(r.headers) h where lower(h.field) = 'github-authentication-token-expiration' limit 1;
      update watch.state set expires_at = until::timestamptz;
    exception when others then null;   -- a date it can't read
    end;
    return 'ok';
  end if;
  return case when r.status between 400 and 499 and r.status not in (408, 429) then 'refused' else 'no answer' end;
end $$;

create or replace function watch.tick() returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare s watch.state; pulse text := public.helper_pulse(); want text; got text;
begin
  select * into s from watch.state for update;
  update watch.state set looked_at = now(), seen = pulse;
  if not s.is_on then return; end if;
  want := case when pulse = 'ok' then 'ok' when pulse = 'quiet' or s.seen <> 'ok' then 'stopped' else s.told end;
  -- a refused token is tried once an hour, not every look
  if s.result = 'refused' and s.tried_at > now() - interval '55 minutes' then return; end if;
  if want <> s.told then
    got := watch.github('start');
    if got = 'ok' then update watch.state set told = want; end if;
  elsif s.result <> 'ok' or s.tried_at is null or s.tried_at < now() - interval '1 day' then
    got := watch.github('ask');
  else
    return;
  end if;
  update watch.state set tried_at = now(), result = got, worked_at = case when got = 'ok' then now() else worked_at end;
end $$;

revoke execute on function watch.github(text), watch.tick() from public, anon, authenticated;

-- for the desktop app alone: 'ok', 'off', 'stopped', 'no token', 'refused', 'no answer' (two days of it) or 'expiring' (two weeks left); null for anyone else
create or replace function public.watch_clock() returns text
language sql stable security definer set search_path = public as $$
  select case
    when not is_on then 'off'
    when looked_at is null or looked_at < now() - interval '1 hour' then 'stopped'
    when result in ('no token', 'refused') then result
    when worked_at is null or worked_at < now() - interval '2 days' then 'no answer'
    when expires_at < now() + interval '14 days' then 'expiring'
    else 'ok' end
  from watch.state where public.member_role() = 'helper'
$$;
revoke execute on function public.watch_clock() from public, anon;
grant  execute on function public.watch_clock() to authenticated;

-- every 15 minutes; the timer's own diary keeps a week
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('watch-clock', '7,22,37,52 * * * *', 'select watch.tick()');
    perform cron.schedule('watch-clock-diary', '40 9 * * *', $q$delete from cron.job_run_details where end_time < now() - interval '7 days'$q$);
  end if;
end $$;
