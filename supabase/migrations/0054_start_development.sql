-- ============================================================
-- 0054 — START A DEVELOPMENT (stage R12): one row per ask to start a new development, or to make the Asana project of one already here
--
--   dev_requests   the ask and how far the desktop app has got with it. ask: 'new' (the form: the development's row, its Drive folder and,
--                  with a construction start, its Asana project) or 'project' (Make its Asana project, on a development that exists).
--     status       waiting -> working -> done | failed | cleared
--     step         how far: check, development, folder, ready, sending, making. Past 'ready' a project may exist in Asana, so a failed row at
--                  'sending' or 'making' is never tried again by itself or by a button: it is checked, linked, or cleared by the owner.
--     dev_project_id   a 'new' ask's development has the ask's own id, so a second try can't make a second one. No foreign key on purpose:
--                  a development the owner has deleted since is then still known to have been made.
--     sent_at      when the one request went to Asana. A failed row at 'ready' that has it was refused by Asana in plain words.
--     check_found  how many projects a finished check found; empty while a check runs or when one could not finish.
--   Who asks: the owner and admins anywhere, an ops manager in their own markets; New Jersey and Florida only. Who reads: the same, and the
--   desktop app. Only the desktop app changes a row; a person has the four functions below. Nobody deletes one.
--   retry_dev_request(id)  a failed one that never reached Asana, or that Asana refused: back to waiting, from the first step
--   check_dev_request(id)  one whose project may exist: asks the desktop app to look in Asana. Writes nothing else
--   clear_dev_request(id)  the owner alone, when a finished check an hour or more after the send found no project
--   put_away_dev_request(id)  the person who asked, or the owner, on a failed one that never reached Asana or that Asana refused: it is over,
--                  and leaves the list of those not finished. Its status is then 'cleared', with the step it stopped at
--     Each answers true when it did it and false when the row had already moved on, so a second press does nothing.
--   link_dev_project(id, version, gid)  not about an ask: the owner alone links a development to the Asana project that is already there (or puts a
--                  wrong link right), on the development's own page. Never one another development has. The page has asked Asana first that it is a
--                  project. save_job has no key for it, and still has none
--   The switch is the desktop app's own row in sync_state, kind 'start-dev': 'on:NJ', 'on:NJ,FL', with '+existing' at the end when projects may
--   also be made for developments that were not started here.
--
-- Needs 0039 (dev_pipeline) and 0026 (sync_state). Safe to run more than once. Back up first (node helper/backup.js).
-- The way back is supabase/undo/0054_undo.sql.
-- ============================================================

create table if not exists public.dev_requests (
  id              uuid primary key default gen_random_uuid(),
  ask             text not null check (ask in ('new', 'project')),
  market          text not null check (market in ('NJ', 'FL')),
  kind            text check (kind in ('house', 'two', 'building')),
  name            text not null check (length(name) between 1 and 200),
  address         text check (address is null or (length(address) <= 200 and address ~ '^[0-9]')),
  town            text check (town is null or length(town) between 1 and 80),
  homes           integer check (homes is null or homes in (1, 2)),
  units           integer check (units is null or units between 1 and 5000),
  start_on        date check (start_on is null or start_on between date '2000-01-01' and date '2100-01-01'),
  confirmed_new   boolean not null default false,
  pipeline        jsonb not null default '[]'::jsonb,
  listing_id      uuid,
  dev_project_id  uuid,
  status          text not null default 'waiting' check (status in ('waiting', 'working', 'done', 'failed', 'cleared')),
  step            text check (step is null or step in ('check', 'development', 'folder', 'ready', 'sending', 'making')),
  sent_name       text,
  team_gid        text check (team_gid is null or team_gid ~ '^[0-9]{1,30}$'),
  job_gid         text check (job_gid is null or job_gid ~ '^[0-9]{1,30}$'),
  project_gid     text check (project_gid is null or project_gid ~ '^[0-9]{1,30}$'),
  sent_at         timestamptz,
  check_asked_at  timestamptz,
  checked_at      timestamptz,
  check_found     integer check (check_found is null or check_found >= 0),
  cleared_at      timestamptz,
  message         text,
  asked_by        uuid references auth.users(id) on delete set null default auth.uid(),
  asked_name      text,
  asked_at        timestamptz not null default now(),
  started_at      timestamptz,
  finished_at     timestamptz,
  constraint dev_requests_ask_fits check (case ask when 'new' then kind is not null and address is not null and town is not null else dev_project_id is not null and start_on is not null end)
);
comment on table public.dev_requests is 'Asks to start a new development, or to make the Asana project of one already here (0054). The desktop app works through them one at a time; only it changes a row. Rows are kept: they are the record that one ask made at most one project.';
comment on column public.dev_requests.address is 'Its street address. A house is named by it; a building may have a name of its own, and its street is still asked for, so one already here can be found.';
comment on column public.dev_requests.pipeline is 'The ND Pipeline lines this development was started from: [{ "gid": "<task>", "lot": "1" }]; lot only when one lot holds two houses.';
comment on column public.dev_requests.sent_name is 'The project name as it was sent to Asana. A check looks for exactly this one, in team_gid.';

-- one open ask for a development, and one for an address
create unique index if not exists dev_requests_open_dev on public.dev_requests (dev_project_id)
  where status in ('waiting', 'working') and dev_project_id is not null;
create unique index if not exists dev_requests_open_place on public.dev_requests (market, lower(address), coalesce(lower(town), ''))
  where status in ('waiting', 'working') and ask = 'new';
create index if not exists dev_requests_dev on public.dev_requests (dev_project_id, asked_at desc);
create index if not exists dev_requests_asked on public.dev_requests (asked_at desc);

-- ---------- who ----------
-- the owner and admins in either market, an ops manager in their own: their list, else the one market of an older sign-in, as 0052 asks it
-- (a null on either side is a no)
create or replace function public.may_start_dev(p_market text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid() and active
                   and (role in ('owner', 'admin') or (role = 'ops' and (p_market = any (case when cardinality(markets) > 0 then markets else array[market] end)) is true)))
$$;
revoke execute on function public.may_start_dev(text) from public, anon;
grant  execute on function public.may_start_dev(text) to authenticated;

-- ---------- the insert check ----------
create or replace function public.dev_requests_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_dev    public.dev_projects%rowtype;
  v_maker  text;
  v_line   jsonb;
  v_gids   text[] := '{}';
  v_gid    text;
begin
  if auth.uid() is null then return new; end if;   -- the SQL Editor, a restore
  if not public.may_start_dev(new.market) then raise exception 'not allowed'; end if;
  -- the form says the same, to the day; a day more here, for the time zones
  if new.start_on < current_date - interval '2 years 1 day' or new.start_on > current_date + interval '5 years 1 day' then raise exception 'start date out of range'; end if;
  -- one ask is weighed at a time, so two sent together can't both pass
  perform pg_advisory_xact_lock(hashtext('dev_requests'));

  -- an ask is always the asker's own, waiting, now: how it goes is the desktop app's to say
  new.asked_by := auth.uid();
  new.asked_name := (select name from public.members where user_id = auth.uid());
  new.asked_at := now();
  new.status := 'waiting';
  new.step := null; new.sent_name := null; new.team_gid := null; new.job_gid := null; new.project_gid := null; new.sent_at := null; new.check_asked_at := null;
  new.checked_at := null; new.check_found := null; new.cleared_at := null; new.message := null; new.started_at := null; new.finished_at := null;

  if new.ask = 'project' then
    select * into v_dev from public.dev_projects where id = new.dev_project_id;
    if not found or v_dev.market is distinct from new.market then raise exception 'no such development'; end if;
    if v_dev.archived_at is not null or coalesce(v_dev.status, 'active') <> 'active' then raise exception 'not a live development'; end if;
    if coalesce(v_dev.asana_project_gid, '') <> '' then raise exception 'already has a project'; end if;
    -- the ask that made it comes first: its own Try again or Check
    select status into v_maker from public.dev_requests where id = v_dev.id and ask = 'new';
    if v_maker is not null and v_maker not in ('done', 'cleared') then raise exception 'not finished'; end if;
    if v_maker is null and not exists (
      select 1 from public.sync_state where kind = 'start-dev' and ok and checked_at > now() - interval '15 minutes'
         and detail ~ '^on:[A-Z]+(,[A-Z]+)*\+existing$'
         and new.market = any (string_to_array(substring(detail from '^on:([A-Z,]+)\+existing$'), ','))) then
      raise exception 'not started here';
    end if;
    if exists (select 1 from public.dev_requests where dev_project_id = v_dev.id and step in ('sending', 'making') and status not in ('done', 'cleared')) then
      raise exception 'may have been made';
    end if;
    new.name := v_dev.label;   -- the rest comes from the development
    new.kind := null; new.address := null; new.town := null; new.homes := null; new.units := null; new.listing_id := null; new.pipeline := '[]'::jsonb; new.confirmed_new := false;
    return new;
  end if;

  -- a new one
  if new.dev_project_id is not null then raise exception 'a new one names no development'; end if;
  if exists (select 1 from public.dev_projects where id = new.id) then raise exception 'a new one names no development'; end if;
  new.address := btrim(regexp_replace(regexp_replace(coalesce(new.address, ''), '\s+', ' ', 'g'), '[., ]+$', ''));   -- "12 Main St." is "12 Main St"
  new.name := btrim(regexp_replace(regexp_replace(coalesce(new.name, ''), '\s+', ' ', 'g'), '[., ]+$', ''));
  if new.kind is distinct from 'building' or new.name = '' then new.name := new.address; end if;   -- only a building has a name of its own
  new.town := nullif(btrim(regexp_replace(coalesce(new.town, ''), '\s+', ' ', 'g')), '');
  new.homes := case new.kind when 'house' then 1 when 'two' then 2 end;
  if new.kind is distinct from 'building' then new.units := null; end if;
  if new.listing_id is not null and not exists (select 1 from public.properties where id = new.listing_id and market = new.market) then
    raise exception 'no such listing';
  end if;
  new.pipeline := coalesce(new.pipeline, '[]'::jsonb);
  if jsonb_typeof(new.pipeline) <> 'array' or jsonb_array_length(new.pipeline) > (case when new.kind = 'two' then 2 else 1 end) then raise exception 'bad pipeline line'; end if;
  for v_line in select * from jsonb_array_elements(new.pipeline) loop
    v_gid := case when jsonb_typeof(v_line) = 'object' then v_line ->> 'gid' end;
    if v_gid is null or v_gid !~ '^[0-9]{1,30}$' or v_gid = any (v_gids) or jsonb_typeof(v_line -> 'gid') <> 'string'
       or exists (select 1 from jsonb_object_keys(v_line) k where k not in ('gid', 'lot'))
       or (v_line ? 'lot' and (new.kind is distinct from 'two' or jsonb_typeof(v_line -> 'lot') <> 'string' or v_line ->> 'lot' not in ('1', '2'))) then
      raise exception 'bad pipeline line';
    end if;
    v_gids := v_gids || v_gid;
    if not exists (select 1 from public.dev_pipeline where asana_gid = v_gid and state = new.market and gone_at is null and dev_project_id is null) then
      raise exception 'no such pipeline line';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists dev_requests_stamp on public.dev_requests;
create trigger dev_requests_stamp before insert on public.dev_requests
  for each row execute function public.dev_requests_stamp();
revoke execute on function public.dev_requests_stamp() from public, anon, authenticated;

-- ---------- what never changes, whoever asks ----------
create or replace function public.dev_requests_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.id <> old.id or new.ask <> old.ask or new.market <> old.market then raise exception 'an ask does not change'; end if;
  if old.status in ('done', 'cleared') and new.status <> old.status then raise exception 'finished'; end if;
  -- past the send there is no second try
  if old.step in ('sending', 'making') and new.status = 'waiting' then raise exception 'may have been made'; end if;
  return new;
end $$;
drop trigger if exists dev_requests_guard on public.dev_requests;
create trigger dev_requests_guard before update on public.dev_requests
  for each row execute function public.dev_requests_guard();
revoke execute on function public.dev_requests_guard() from public, anon, authenticated;

-- ---------- what a person may do to an ask ----------
create or replace function public.retry_dev_request(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v public.dev_requests%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('dev_requests'));
  select * into v from public.dev_requests where id = p_id for update;
  if not found or not public.may_start_dev(v.market) then raise exception 'not allowed'; end if;
  if v.status <> 'failed' or coalesce(v.step, 'check') in ('sending', 'making') then return false; end if;
  if v.dev_project_id is not null and exists (select 1 from public.dev_requests where dev_project_id = v.dev_project_id and id <> v.id
       and (status in ('waiting', 'working') or (step in ('sending', 'making') and status not in ('done', 'cleared')))) then
    raise exception 'another ask is open';
  end if;
  begin
    update public.dev_requests set status = 'waiting', step = null, message = null, started_at = null, finished_at = null, sent_name = null, team_gid = null, sent_at = null,
      job_gid = null, check_asked_at = null, checked_at = null, check_found = null where id = p_id;
  exception when unique_violation then raise exception 'another ask is open';
  end;
  return true;
end $$;
revoke execute on function public.retry_dev_request(uuid) from public, anon;
grant  execute on function public.retry_dev_request(uuid) to authenticated;

create or replace function public.check_dev_request(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v public.dev_requests%rowtype;
begin
  select * into v from public.dev_requests where id = p_id for update;
  if not found or not public.may_start_dev(v.market) then raise exception 'not allowed'; end if;
  if v.status <> 'failed' or coalesce(v.step, 'check') not in ('sending', 'making') then return false; end if;
  if v.check_asked_at is not null and (v.checked_at is null or v.checked_at <= v.check_asked_at) then return false; end if;   -- one is waiting
  -- after the last check by this clock or by the desktop's, whichever is ahead
  update public.dev_requests set check_asked_at = greatest(now(), v.checked_at + interval '1 millisecond') where id = p_id;
  return true;
end $$;
revoke execute on function public.check_dev_request(uuid) from public, anon;
grant  execute on function public.check_dev_request(uuid) to authenticated;

create or replace function public.clear_dev_request(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v public.dev_requests%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('dev_requests'));
  select * into v from public.dev_requests where id = p_id for update;
  if not found or public.member_role() is distinct from 'owner' then raise exception 'not allowed'; end if;
  if v.status <> 'failed' or coalesce(v.step, 'check') not in ('sending', 'making') then return false; end if;
  if (v.check_found = 0 and v.checked_at >= v.sent_at + interval '1 hour' and v.checked_at > v.check_asked_at) is not true then return false; end if;
  update public.dev_requests set status = 'cleared', cleared_at = now(), finished_at = now() where id = p_id;
  return true;
end $$;
revoke execute on function public.clear_dev_request(uuid) from public, anon;
grant  execute on function public.clear_dev_request(uuid) to authenticated;

create or replace function public.put_away_dev_request(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v public.dev_requests%rowtype;
begin
  select * into v from public.dev_requests where id = p_id for update;
  if not found or not public.may_start_dev(v.market) or (v.asked_by = auth.uid() or public.member_role() = 'owner') is not true then raise exception 'not allowed'; end if;
  if v.status <> 'failed' or coalesce(v.step, 'check') in ('sending', 'making') then return false; end if;   -- past the send a project may exist
  update public.dev_requests set status = 'cleared', cleared_at = now(), finished_at = now() where id = p_id;
  return true;
end $$;
revoke execute on function public.put_away_dev_request(uuid) from public, anon;
grant  execute on function public.put_away_dev_request(uuid) to authenticated;

-- ---------- the owner's link to a project that is already in Asana ----------
create or replace function public.link_dev_project(p_id uuid, p_version integer, p_gid text) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v public.dev_projects%rowtype; v_taken text; v_row jsonb;
  -- the team's own lists: the listings (New York, New Jersey, Florida), the three loose lists, the people, the posts and the pipeline.
  -- Kept the same as `asana` in helper/config.js by scripts/test-dev-requests-db.js; a new list there is a new line here
  v_lists constant text[] := array['1209188026968555', '1209188026968552', '1209188026968549', '1211384244337827', '1211306429530596',
    '1209322192180451', '1209434796793215', '1209188026768032', '1209197618877705'];
begin
  if public.member_role() is distinct from 'owner' then raise exception 'not allowed'; end if;
  if p_gid is null or p_gid !~ '^[0-9]{1,30}$' then raise exception 'bad project'; end if;
  if p_gid = any (v_lists) then raise exception 'team list'; end if;
  perform pg_advisory_xact_lock(hashtext('link_dev_project'));   -- one at a time, so two links can't take the same project
  select coalesce(label, slug) into v_taken from public.dev_projects where asana_project_gid = p_gid and id <> p_id limit 1;
  if v_taken is not null then raise exception 'taken: %', v_taken; end if;
  select * into v from public.dev_projects where id = p_id and version = p_version for update;
  if not found then raise exception 'conflict' using errcode = 'P0001'; end if;
  if v.asana_project_gid is not distinct from p_gid then return to_jsonb(v); end if;
  update public.dev_projects t set asana_project_gid = p_gid where id = p_id and version = p_version returning to_jsonb(t) into v_row;
  insert into public.changes (dev_project_id, field, old_value, new_value, note, asked_by, source, user_id)
    values (p_id, 'asana_project_gid', to_jsonb(v.asana_project_gid), to_jsonb(p_gid), 'Linked to its Asana project by hand',
            (select name from public.members where user_id = auth.uid()), 'Matt', auth.uid());
  return v_row;
end $$;
revoke execute on function public.link_dev_project(uuid, integer, text) from public, anon;
grant  execute on function public.link_dev_project(uuid, integer, text) to authenticated;

-- ---------- row security ----------
alter table public.dev_requests enable row level security;
drop policy if exists "starters read dev requests" on public.dev_requests;
create policy "starters read dev requests" on public.dev_requests for select to authenticated
  using (public.may_start_dev(market) or public.member_role() = 'helper');
drop policy if exists "starters add dev requests" on public.dev_requests;
create policy "starters add dev requests" on public.dev_requests for insert to authenticated with check (public.may_start_dev(market));
drop policy if exists "helper works dev requests" on public.dev_requests;
create policy "helper works dev requests" on public.dev_requests for update to authenticated
  using (public.member_role() = 'helper') with check (public.member_role() = 'helper');
