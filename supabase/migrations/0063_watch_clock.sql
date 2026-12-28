-- ============================================================
-- 0063: THE CLOCK FOR THE OUTSIDE CHECK (2026-12-28)
--
--   GitHub starts its own scheduled check (.github/workflows/watch.yml) late or not at all, so the database keeps the time. Every 15 minutes
--   watch.tick() looks at helper_pulse() (0060) and starts that check when the desktop app stops or comes back: one issue, one email. Each change starts it three
--   times, 15 minutes apart, because one run may get no answer or fail to close the issue; the check itself never tells the same thing twice.
--   Once a day it is started anyway, which proves the token and closes an issue left open.
--
--   when it tells     'quiet' already means two hours of silence, so a restart or a go-live never counts: he hears 2 hours to 2 hours 15 after
--                     the last sign of life, plus GitHub's own minute or so. 'mail' (the app can't send its emails) must be seen twice running.
--   to stop it        update watch.state set is_on = false;      (true starts it again; nothing else changes)
--   the token         a GitHub token for this repo alone (Actions: read and write), in Supabase's vault under the name github_watch. Nothing here
--                     returns, stores or raises it; a call that fails leaves one word in watch.state.result.
--   who can reach it  nobody signed in, and no stranger: everything is in the schema `watch`, which no API role may use. watch.github() takes no
--                     address: it knows one, this repo's one workflow. The add-on it calls with (`http`) sits in `extensions`, where Supabase puts it
--                     and lets no one take its rights away; the API opens only `public` and `graphql_public`, so nobody can reach it there. The app
--                     checks both halves of that once a day: the API's (helper/supabase.js schemaShut) and watch.opened() here.
--   watch_clock()     the one thing outside it: the desktop app asks once a day whether the clock runs and the token works (helper/heartbeat.js).
--
--   Without a token, or with one that has run out, nothing breaks: no call is made or it is refused, and the app tells Matt once (a missing one only
--   once one has worked, or after its first week).
--
-- Needs 0060. Safe to run more than once. The way back is supabase/undo/0063_undo.sql. Back up first (node helper/backup.js).
-- ============================================================
create schema if not exists watch;
revoke all on schema watch from public, anon, authenticated;

create table if not exists watch.state (
  one        boolean primary key default true check (one),
  is_on      boolean not null default true,
  began_at   timestamptz not null default now(),
  told       text not null default 'ok' check (told in ('ok', 'stopped')),   -- what GitHub was last started for
  again      smallint not null default 0,                                    -- starts still to make for it
  seen       text not null default 'ok',                                     -- the last look's answer
  looked_at  timestamptz,
  tried_at   timestamptz,                                                    -- the last call to GitHub, or try at one
  result     text not null default 'no token' check (result in ('ok', 'no token', 'refused', 'no answer')),
  worked_at  timestamptz,
  expires_at timestamptz,                                                    -- the token's last day, as GitHub gives it
  added      text[] not null default '{}'                                    -- the add-ons this file switched on
);
alter table watch.state enable row level security;
revoke all on watch.state from public, anon, authenticated;
insert into watch.state (one) values (true) on conflict do nothing;

-- the two add-ons, each only if it isn't here, and noted so that the undo takes away no other (a private Postgres, the tests, has neither).
-- Supabase puts `http` in the schema `extensions` whatever it is told
do $$
declare a text;
begin
  foreach a in array array['http', 'pg_cron'] loop
    if exists (select 1 from pg_available_extensions where name = a and installed_version is null) then
      execute 'create extension ' || a || case when a = 'http' then ' with schema extensions' else '' end;
      update watch.state set added = added || a;
    end if;
  end loop;
end $$;

-- start the check, or have it open its test issue; says how it went in one word
create or replace function watch.github(test boolean default false) returns text
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  pass text; r record; until text;
begin
  begin
    select btrim(decrypted_secret, E' \t\r\n') into pass from vault.decrypted_secrets where name = 'github_watch' limit 1;
    if coalesce(pass, '') = '' then return 'no token'; end if;
    begin
      perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '10000');         -- its own limits are 5 seconds in all, and 1 to connect
      perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS', '4000');
    exception when others then null;   -- an older build knows only some of these
    end;
    select h.status, h.headers into r from extensions.http(row(
      'POST', 'https://api.github.com/repos/matthewGVC/matthewgvc.github.io/actions/workflows/watch.yml/dispatches',
      array[extensions.http_header('Authorization', 'Bearer ' || pass), extensions.http_header('Accept', 'application/vnd.github+json'), extensions.http_header('User-Agent', 'workspace-watch')],
      'application/json', case when test then '{"ref":"main","inputs":{"test":"true"}}' else '{"ref":"main"}' end
    )::extensions.http_request) h;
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
  if want = s.told then
    if (pulse = 'ok') <> (want = 'ok') then return; end if;   -- emails stuck at one look: wait for the next
    if s.again = 0 and s.result = 'ok' and s.tried_at > now() - interval '1 day' then return; end if;
  end if;
  got := watch.github();
  update watch.state set tried_at = now(), result = got;
  if got = 'ok' then
    update watch.state set worked_at = now(), told = want, again = case when want <> s.told then 2 else greatest(s.again - 1, 0) end;
  end if;
end $$;

revoke execute on function watch.github(boolean), watch.tick() from public, anon, authenticated;

-- could a signed-in person get at the web caller? Through a function of ours that uses it, or GraphQL, which would show `extensions` too
create or replace function watch.opened() returns boolean
language sql stable set search_path = pg_catalog, pg_temp as $$
  select exists (select 1 from pg_extension where extname = 'pg_graphql')
      or exists (select 1 from pg_proc p where p.pronamespace in (to_regnamespace('public'), to_regnamespace('graphql_public'))
                    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
                    -- its whole text (a body kept as `begin atomic` isn't in prosrc), less its comments
                    and case when p.prokind in ('f', 'p') then regexp_replace(pg_get_functiondef(p.oid), '--[^\n]*', '', 'g') end ~* '\mhttp(_[a-z]+)*"?\s*\(')
$$;
revoke execute on function watch.opened() from public, anon, authenticated;

-- for the desktop app alone: 'open' (the above), 'ok', 'off', 'stopped', 'no token', 'refused', 'no answer' (two days of it), 'expiring' (two weeks left)
-- or 'waiting' (its first week, before any token has worked, or its first hour); null for anyone else
create or replace function public.watch_clock() returns text
language sql stable security definer set search_path = public as $$
  select case
    when watch.opened() then 'open'
    when not is_on then 'off'
    when looked_at is null and began_at > now() - interval '1 hour' then 'waiting'
    when looked_at is null or looked_at < now() - interval '1 hour' then 'stopped'
    when result = 'no token' and worked_at is null and began_at > now() - interval '7 days' then 'waiting'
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
  if to_regnamespace('cron') is not null then
    perform cron.schedule('watch-clock', '7,22,37,52 * * * *', 'select watch.tick()');
    perform cron.schedule('watch-clock-diary', '40 9 * * *', $q$delete from cron.job_run_details where end_time < now() - interval '7 days' and jobid in (select jobid from cron.job where jobname like 'watch-clock%')$q$);
  end if;
end $$;
