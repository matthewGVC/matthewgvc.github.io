-- ============================================================
-- 0038 — LEADS, COUNTS ONLY (stage 11d part 1, docs/superpowers/plans/2026-12-17-0715-stage-11d-leads.md)
--
--   lead_doors         the places leads come from ("doors"): a label, a market, a development, the Follow Up Boss source
--                      and tag names that identify it, an optional list address. Matt's alone to read and edit (through
--                      save_lead_door() and delete_lead_door()); the helper reads it. One built-in row, "Not named yet"
--                      (unnamed), catches everyone who matches no door; nobody can delete it. Three columns
--                      (last_lead_day, lead_days_ever, usual_gap_days) are written only by store_lead_days().
--   lead_days          per door per day, how many people came in on their own. Counts only: no name, no person's id.
--   lead_state         one row: new / saved / changed / on, the list version, whether the counts were ever on, when the
--                      last good read was, and the short code of the last failed read.
--   may_read_leads()   who reads the counts: owner, admin, marketing, ops, team, helper, by name. Not shared.
--   lead_door_names()  the doors without their names (fub_list_url only for the owner), for the pages.
--   store_lead_days(p) helper only. One save of a read's days; refused (-1) if the list changed while it was reading.
--   confirm_lead_catch_up(v)  helper only. Switches the counts on (saved -> on), after the checks have passed.
--   set_lead_error(c)  helper only. Records why a read failed, from a fixed list of codes.
--
-- Needs 0037. Safe to run more than once. Back up first (node helper/backup.js).
-- The way back is supabase/undo/0038_undo.sql.
-- ============================================================

-- ---------- who may read ----------
create or replace function public.may_read_leads() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper'))
$$;
revoke execute on function public.may_read_leads() from public, anon;
grant  execute on function public.may_read_leads() to authenticated;

-- ---------- the state (one row) ----------
create table if not exists public.lead_state (
  id            integer primary key default 1 check (id = 1),
  status        text not null default 'new' check (status in ('new', 'saved', 'changed', 'on')),
  list_version  integer not null default 1,
  ever_on       boolean not null default false,
  read_at       timestamptz,
  error         text check (error in ('signin', 'busy', 'down', 'network', 'toomany', 'file', 'gap', 'other'))
);
comment on table public.lead_state is
  'Where the lead counts stand (0038). Written only by save_lead_door, delete_lead_door, store_lead_days, confirm_lead_catch_up and set_lead_error.';
insert into public.lead_state (id) values (1) on conflict (id) do nothing;

-- ---------- the doors ----------
create table if not exists public.lead_doors (
  id              uuid primary key default gen_random_uuid(),
  label           text not null check (length(btrim(label)) > 0),
  market          text check (market in ('NYC', 'NJ', 'FL')),
  dev_project_id  uuid references public.dev_projects(id) on delete set null,
  fub_sources     text[] not null default '{}',
  fub_tags        text[] not null default '{}',
  fub_list_url    text check (fub_list_url is null or fub_list_url ~ '^https://([a-z0-9-]+\.)*followupboss\.com(/[^?#[:space:]]*)?$'),
  paused          boolean not null default false,
  unnamed         boolean not null default false,
  sort            integer not null default 0,
  last_lead_day   date,
  lead_days_ever  integer not null default 0,
  usual_gap_days  numeric,
  check (unnamed or market is not null)
);
comment on table public.lead_doors is
  'Places leads come from (0038). Matt''s alone to read; edited only through save_lead_door() and delete_lead_door(). The three summary columns are the helper''s, through store_lead_days().';
create unique index if not exists lead_doors_one_unnamed on public.lead_doors (unnamed) where unnamed;
insert into public.lead_doors (label, unnamed, sort)
  select 'Not named yet', true, 0 where not exists (select 1 from public.lead_doors where unnamed);

-- ---------- the days ----------
create table if not exists public.lead_days (
  door_id  uuid not null references public.lead_doors(id) on delete cascade,
  day      date not null,
  n        integer not null check (n > 0),
  primary key (door_id, day)
);
comment on table public.lead_days is
  'People who came in on their own, per door per New York day (0038). Counts only. Written only by store_lead_days() and delete_lead_door().';

-- ---------- row security: reads only; every write is a function below ----------
alter table public.lead_state enable row level security;
alter table public.lead_doors enable row level security;
alter table public.lead_days  enable row level security;

drop policy if exists "lead readers" on public.lead_state;
create policy "lead readers" on public.lead_state for select to authenticated using (public.may_read_leads());
drop policy if exists "lead day readers" on public.lead_days;
create policy "lead day readers" on public.lead_days for select to authenticated using (public.may_read_leads());
drop policy if exists "owner and helper read lead doors" on public.lead_doors;
create policy "owner and helper read lead doors" on public.lead_doors for select to authenticated
  using (public.member_role() in ('owner', 'helper'));

-- ---------- a door's summary, worked out from the whole table (inside only) ----------
create or replace function public.lead_door_summary(p_door uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_last date; v_ever integer; v_gap numeric;
begin
  select max(day), count(*)::integer into v_last, v_ever from public.lead_days where door_id = p_door and n > 0;
  -- the middle value of the gaps between its last ten days that had a lead (the average of the two middle ones when even)
  select percentile_cont(0.5) within group (order by g)::numeric into v_gap
    from (select (day - lag(day) over (order by day))::double precision g
            from (select day from public.lead_days where door_id = p_door and n > 0 order by day desc limit 10) t) x
   where g is not null;
  update public.lead_doors set last_lead_day = v_last, lead_days_ever = coalesce(v_ever, 0), usual_gap_days = v_gap where id = p_door;
end $$;
revoke execute on function public.lead_door_summary(uuid) from public, anon, authenticated;

-- ---------- the pages read the doors through this (no source or tag names; the list address is the owner's) ----------
create or replace function public.lead_door_names()
returns table (id uuid, label text, market text, dev_project_id uuid, fub_list_url text, paused boolean, unnamed boolean,
               last_lead_day date, lead_days_ever integer, usual_gap_days numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.may_read_leads() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
    select d.id, d.label, d.market, d.dev_project_id,
           case when public.member_role() = 'owner' then d.fub_list_url end,
           d.paused, d.unnamed, d.last_lead_day, d.lead_days_ever, d.usual_gap_days
      from public.lead_doors d
     order by d.sort, d.id;
end $$;
revoke execute on function public.lead_door_names() from public, anon;
grant  execute on function public.lead_door_names() to authenticated;

-- ---------- Matt adds or changes a door ----------
-- the names are kept as typed (trimmed, blanks and repeats dropped); a change of names raises the list version
create or replace function public.lead_clean_names(p_names text[]) returns text[]
language sql immutable set search_path = public as $$
  select coalesce(array_agg(n order by o), '{}')
    from (select n, min(o) o from (select btrim(x) n, o from unnest(coalesce(p_names, '{}')) with ordinality as t(x, o)) a
           where n <> '' group by n) b
$$;
revoke execute on function public.lead_clean_names(text[]) from public, anon, authenticated;

create or replace function public.lead_norm_names(p_names text[]) returns text[]
language sql immutable set search_path = public as $$
  select coalesce(array_agg(distinct lower(btrim(x)) order by lower(btrim(x))), '{}')
    from unnest(coalesce(p_names, '{}')) x where btrim(x) <> ''
$$;
revoke execute on function public.lead_norm_names(text[]) from public, anon, authenticated;

create or replace function public.save_lead_door(p_id uuid, p_label text, p_market text, p_dev uuid,
                                                  p_sources text[], p_tags text[], p_url text, p_paused boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_old     public.lead_doors%rowtype;
  v_id      uuid;
  v_url     text := nullif(btrim(coalesce(p_url, '')), '');
  v_bump    boolean := false;
begin
  if coalesce(public.member_role(), '') <> 'owner' then
    raise exception 'Only the owner can change where leads come from.' using errcode = '42501';
  end if;
  if btrim(coalesce(p_label, '')) = '' then
    raise exception 'A place needs a name.' using errcode = '22023';
  end if;
  if p_market is null or p_market not in ('NYC', 'NJ', 'FL') then
    raise exception 'The market must be NYC, NJ or FL.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.lead_doors (label, market, dev_project_id, fub_sources, fub_tags, fub_list_url, paused, sort)
      values (btrim(p_label), p_market, p_dev, public.lead_clean_names(p_sources), public.lead_clean_names(p_tags), v_url, coalesce(p_paused, false),
              coalesce((select max(sort) from public.lead_doors where not unnamed), 0) + 1)
      returning id into v_id;
    v_bump := true;
  else
    select * into v_old from public.lead_doors where id = p_id for update;
    if not found then raise exception 'No such place.' using errcode = 'P0002'; end if;
    if v_old.unnamed then raise exception 'The built-in place cannot be changed.' using errcode = '42501'; end if;
    v_id := p_id;
    v_bump := public.lead_norm_names(p_sources) is distinct from public.lead_norm_names(v_old.fub_sources)
           or public.lead_norm_names(p_tags) is distinct from public.lead_norm_names(v_old.fub_tags);
    update public.lead_doors
       set label = btrim(p_label), market = p_market, dev_project_id = p_dev,
           fub_sources = public.lead_clean_names(p_sources), fub_tags = public.lead_clean_names(p_tags),
           fub_list_url = v_url, paused = coalesce(p_paused, false)
     where id = p_id;
  end if;
  if v_bump then
    update public.lead_state
       set list_version = list_version + 1,
           status = case when status in ('saved', 'on') then 'changed' else status end
     where id = 1;
  end if;
  return v_id;
end $$;
revoke execute on function public.save_lead_door(uuid, text, text, uuid, text[], text[], text, boolean) from public, anon;
grant  execute on function public.save_lead_door(uuid, text, text, uuid, text[], text[], text, boolean) to authenticated;

-- ---------- Matt deletes a door: its days move onto "Not named yet", so no person leaves the totals ----------
create or replace function public.delete_lead_door(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_door public.lead_doors%rowtype;
  v_un   uuid;
begin
  if coalesce(public.member_role(), '') <> 'owner' then
    raise exception 'Only the owner can change where leads come from.' using errcode = '42501';
  end if;
  select * into v_door from public.lead_doors where id = p_id for update;
  if not found then raise exception 'No such place.' using errcode = 'P0002'; end if;
  if v_door.unnamed then raise exception 'The built-in place cannot be deleted.' using errcode = '42501'; end if;
  select id into v_un from public.lead_doors where unnamed;
  insert into public.lead_days (door_id, day, n)
    select v_un, day, n from public.lead_days where door_id = p_id
    on conflict (door_id, day) do update set n = public.lead_days.n + excluded.n;
  delete from public.lead_days where door_id = p_id;
  delete from public.lead_doors where id = p_id;
  perform public.lead_door_summary(v_un);
  update public.lead_state
     set list_version = list_version + 1,
         status = case when status in ('saved', 'on') then 'changed' else status end
   where id = 1;
end $$;
revoke execute on function public.delete_lead_door(uuid) from public, anon;
grant  execute on function public.delete_lead_door(uuid) to authenticated;

-- ---------- the helper saves a read ----------
-- p = { version, first_day, catch_up, days: [{ door_id, day, n }] }. A daily read replaces every door's rows from
-- first_day on; a catch-up (catch_up true) replaces every stored day. A door and day not given become no row.
create or replace function public.store_lead_days(p jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_state public.lead_state%rowtype;
  v_first date;
  v_catch boolean;
  v_n     integer;
  v_door  uuid;
begin
  if coalesce(public.member_role(), '') <> 'helper' then
    raise exception 'Only the helper can store lead counts.' using errcode = '42501';
  end if;
  select * into v_state from public.lead_state where id = 1 for update;
  if (p ->> 'version')::integer is distinct from v_state.list_version then
    return -1;
  end if;
  v_catch := coalesce((p ->> 'catch_up')::boolean, false);
  v_first := (p ->> 'first_day')::date;
  if v_first is null and not v_catch then
    raise exception 'A daily save needs its first day.' using errcode = '22023';
  end if;
  -- a catch-up never lands on counts that are on and fresh (only the helper's own gap case, a read over 25 days old, may)
  if v_catch and v_state.status = 'on' and v_state.read_at is not null and v_state.read_at > now() - interval '25 days' then
    return -1;
  end if;
  -- 'where true': the hosted database refuses a delete with no where
  if v_catch then delete from public.lead_days where true; else delete from public.lead_days where day >= v_first; end if;
  insert into public.lead_days (door_id, day, n)
    select (e ->> 'door_id')::uuid, (e ->> 'day')::date, sum((e ->> 'n')::integer)
      from jsonb_array_elements(coalesce(p -> 'days', '[]'::jsonb)) e
     where (e ->> 'n')::integer > 0 and (v_catch or (e ->> 'day')::date >= v_first)
     group by 1, 2;
  get diagnostics v_n = row_count;
  for v_door in select id from public.lead_doors loop
    perform public.lead_door_summary(v_door);
  end loop;
  update public.lead_state
     set read_at = now(), error = null,
         status = case when v_catch or status in ('new', 'changed') then 'saved' else status end
   where id = 1;
  return v_n;
end $$;
revoke execute on function public.store_lead_days(jsonb) from public, anon;
grant  execute on function public.store_lead_days(jsonb) to authenticated;

-- ---------- the helper switches the counts on, after Matt's checks ----------
create or replace function public.confirm_lead_catch_up(p_version integer) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_state public.lead_state%rowtype;
begin
  if coalesce(public.member_role(), '') <> 'helper' then
    raise exception 'Only the helper can switch lead counts on.' using errcode = '42501';
  end if;
  select * into v_state from public.lead_state where id = 1 for update;
  if v_state.status <> 'saved' or p_version is distinct from v_state.list_version or v_state.read_at is null
     or (v_state.read_at at time zone 'America/New_York')::date < (now() at time zone 'America/New_York')::date - 1 then
    return -1;
  end if;
  update public.lead_state set status = 'on', ever_on = true where id = 1;
  return 1;
end $$;
revoke execute on function public.confirm_lead_catch_up(integer) from public, anon;
grant  execute on function public.confirm_lead_catch_up(integer) to authenticated;

-- ---------- the helper records why a read failed (a code from a fixed list, never Follow Up Boss's own words) ----------
create or replace function public.set_lead_error(p_code text) returns integer
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.member_role(), '') <> 'helper' then
    raise exception 'Only the helper can record a lead read error.' using errcode = '42501';
  end if;
  if p_code is null or p_code not in ('signin', 'busy', 'down', 'network', 'toomany', 'file', 'gap', 'other') then
    raise exception 'Not a known error code.' using errcode = '22023';
  end if;
  update public.lead_state set error = p_code where id = 1;
  return 1;
end $$;
revoke execute on function public.set_lead_error(text) from public, anon;
grant  execute on function public.set_lead_error(text) to authenticated;
