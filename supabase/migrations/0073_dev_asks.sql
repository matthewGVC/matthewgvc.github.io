-- ============================================================
-- 0073: NEW DEVELOPMENT, CHANGED IN ASANA FROM THE WORKSPACE (Matt, 2026-12-31: "Same with new dev, Florida listings, NJ, etc! All encompassing")
--
--   dev_asks       one row an ask: a step's dates, a new step, a New Jersey house's own task, a pipeline line, a new line. The desktop app
--                  (helper/dev-asks.js) works them; nobody adds, changes or deletes one by hand.
--   ask_dev(kind, development, gid, value, seen)   the only way in: the owner, admins, and an ops manager in their own markets
--   helper_look()  (0064) also says yes under `devs` while an ask is waiting or half done
--   Off until the desktop app says so: sync_state kind 'dev-asks', 'on:<kind>:<market>,...'. The limits are assets/js/dev-asks.js's too.
--
-- Of the team, only the people who may ask read the rows: a step can be about buying the land. Needs 0039, 0054 and 0064.
-- Safe to run more than once. The way back is supabase/undo/0073_undo.sql, once the pages and the desktop app are back on the older code.
-- ============================================================
create table if not exists public.dev_asks (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('dates', 'step', 'house', 'line', 'newline')),
  market         text not null check (market in ('NYC', 'NJ', 'FL')),
  dev_project_id uuid references public.dev_projects(id) on delete cascade,
  task_gid       text,
  label          text not null,
  value          jsonb not null,
  seen           jsonb,
  status         text not null default 'waiting' check (status in ('waiting', 'working', 'done', 'failed')),
  sent_at        timestamptz,
  result         jsonb,
  error          text,
  asked_by       text not null,
  asked_at       timestamptz not null default now(),
  started_at     timestamptz,
  done_at        timestamptz
);
create index if not exists dev_asks_open on public.dev_asks (status, asked_at) where status in ('waiting', 'working');
create index if not exists dev_asks_dev on public.dev_asks (dev_project_id, asked_at desc);
create index if not exists dev_asks_who on public.dev_asks (asked_by, asked_at desc);

alter table public.dev_asks enable row level security;
revoke all on public.dev_asks from anon, authenticated;
grant select, update on public.dev_asks to authenticated;
drop policy if exists "askers read dev asks" on public.dev_asks;
create policy "askers read dev asks" on public.dev_asks for select to authenticated
  using (public.may_start_dev(market) or (select public.member_role()) = 'helper');
drop policy if exists "helper works dev asks" on public.dev_asks;
create policy "helper works dev asks" on public.dev_asks for update to authenticated
  using ((select public.member_role()) = 'helper') with check ((select public.member_role()) = 'helper');

-- a date as the pages write it: null for blank, an exception for anything that is not a real day in range
create or replace function public.dev_ask_day(p jsonb) returns date
language plpgsql stable set search_path = public as $$
declare v text := p #>> '{}'; d date;
begin
  if p is null or jsonb_typeof(p) = 'null' then return null; end if;
  if jsonb_typeof(p) <> 'string' or v !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'bad value'; end if;
  begin d := make_date(substr(v, 1, 4)::int, substr(v, 6, 2)::int, substr(v, 9, 2)::int); exception when others then raise exception 'bad value'; end;
  if d < date '2010-01-01' or d > make_date(extract(year from now())::int + 10, 12, 31) then raise exception 'bad value'; end if;
  return d;
end $$;
revoke execute on function public.dev_ask_day(jsonb) from public, anon, authenticated;

create or replace function public.ask_dev(p_kind text, p_dev uuid, p_gid text, p_value jsonb, p_seen jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role text; v_name text; v_market text; v_label text; v_key text; v_homes int; v_lot int; v_row jsonb; v_word text; v_gid text; v_dev uuid;
  v_value jsonb := coalesce(p_value, '{}'::jsonb); v_seen jsonb := p_seen; v_step jsonb; v_d public.dev_projects%rowtype; v_l public.dev_pipeline%rowtype;
  v_start date; v_due date; v_tasks jsonb; v_street text;
  v_sections text[] := array['Imminent', 'Active', 'DD/Approvals', 'Pause', 'Closed', 'Graveyard']; v_keys text[];
begin
  select role, name into v_role, v_name from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  v_keys := case p_kind when 'dates' then array['start', 'due'] when 'step' then array['name', 'parentGid', 'section', 'start', 'due'] when 'house' then array['lot']
                        when 'line' then array['section', 'est', 'units'] when 'newline' then array['name', 'state', 'town', 'units', 'est', 'section'] end;
  if v_keys is null or jsonb_typeof(v_value) <> 'object' or exists (select 1 from jsonb_object_keys(v_value) k where k <> all (v_keys)) then raise exception 'bad value'; end if;

  -- whose it is: the market comes from the row, never from the page
  if p_kind in ('dates', 'step', 'house') then
    select * into v_d from public.dev_projects where id = p_dev;
    if v_d.id is null then raise exception 'not this'; end if;
    v_market := v_d.market; v_dev := v_d.id;
  elsif p_kind = 'line' then
    select * into v_l from public.dev_pipeline where asana_gid = p_gid;
    if v_l.asana_gid is null or v_l.gone_at is not null or v_l.state is null then raise exception 'not this'; end if;
    v_market := v_l.state; v_dev := v_l.dev_project_id;
  else
    v_market := v_value ->> 'state';
    if v_market is null or v_market not in ('NJ', 'FL') then raise exception 'bad value'; end if;
  end if;
  if not public.may_start_dev(v_market) then raise exception 'not your market'; end if;
  select detail into v_word from public.sync_state where kind = 'dev-asks' and ok and detail like 'on:%' and checked_at > now() - interval '15 minutes';
  if v_word is null or ((p_kind || ':' || v_market) = any (string_to_array(substr(v_word, 4), ','))) is not true then raise exception 'switched off'; end if;

  if p_kind in ('dates', 'step') then
    if v_d.archived_at is not null or coalesce(v_d.asana_project_gid, '') = '' then raise exception 'not this'; end if;
    v_tasks := coalesce(v_d.schedule -> 'tasks', '[]'::jsonb);
    v_start := public.dev_ask_day(v_value -> 'start'); v_due := public.dev_ask_day(v_value -> 'due');
    if v_start is not null and (v_due is null or v_start > v_due) then raise exception 'bad value'; end if;
    v_value := v_value || jsonb_build_object('start', v_start, 'due', v_due);
  end if;

  if p_kind = 'dates' then
    select t into v_step from jsonb_array_elements(v_tasks) t where t ->> 'gid' = p_gid limit 1;
    if v_step is null or btrim(coalesce(v_step ->> 'name', '')) = '' or coalesce((v_step ->> 'completed')::boolean, false)
       or exists (select 1 from jsonb_array_elements(v_tasks) t where t ->> 'parentGid' = p_gid) then raise exception 'not this'; end if;
    if coalesce((v_step ->> 'milestone')::boolean, false) and v_start is not null then raise exception 'bad value'; end if;
    if jsonb_typeof(v_seen) is distinct from 'object' then raise exception 'bad value'; end if;
    v_seen := jsonb_build_object('start', public.dev_ask_day(v_seen -> 'start'), 'due', public.dev_ask_day(v_seen -> 'due'));
    v_gid := p_gid; v_label := v_step ->> 'name'; v_key := 'dates:' || p_gid;

  elsif p_kind = 'step' then
    v_label := btrim(regexp_replace(coalesce(v_value ->> 'name', ''), '\s+', ' ', 'g'));
    if jsonb_typeof(v_value -> 'name') is distinct from 'string' or v_label = '' or length(v_label) > 200 then raise exception 'bad value'; end if;
    if (coalesce(v_value ->> 'parentGid', '') = '') = (coalesce(v_value ->> 'section', '') = '') then raise exception 'bad value'; end if;
    if coalesce(v_value ->> 'parentGid', '') <> '' then
      if not exists (select 1 from jsonb_array_elements(v_tasks) t where t ->> 'gid' = v_value ->> 'parentGid' and t ->> 'parentGid' is null)
         or not exists (select 1 from jsonb_array_elements(v_tasks) t where t ->> 'parentGid' = v_value ->> 'parentGid') then raise exception 'not this'; end if;
    elsif not exists (select 1 from jsonb_array_elements(v_tasks) t where t ->> 'section' = v_value ->> 'section') then raise exception 'not this'; end if;
    v_value := jsonb_strip_nulls(v_value || jsonb_build_object('name', v_label)); v_seen := null; v_key := 'step:' || p_dev || ':' || lower(v_label);

  elsif p_kind = 'house' then
    if v_d.archived_at is not null or v_market <> 'NJ' or (v_d.facts ->> 'kind') is distinct from 'sfh' then raise exception 'not this'; end if;
    -- how many homes: the development's own facts, else the ones from before the form (HOMES in assets/js/workspace-data.js)
    v_homes := case when v_d.facts ->> 'homes' in ('1', '2') then (v_d.facts ->> 'homes')::int when v_d.slug in ('304-union-ln', '405-old-bridge-rd', '315-foreman-ave') then 2 else 1 end;
    if v_value ->> 'lot' is not null and (jsonb_typeof(v_value -> 'lot') <> 'number' or v_value ->> 'lot' not in ('1', '2')) then raise exception 'bad value'; end if;
    v_lot := (v_value ->> 'lot')::int;
    if (v_homes = 2) <> (v_lot is not null) then raise exception 'not this'; end if;
    if exists (select 1 from public.properties p where (p.dev_project_id = v_d.id or p.id = v_d.house_listing_id) and p.side is distinct from 'buy' and p.stage is distinct from 'Archived'
                 and (v_lot is null or (p.id = v_d.house_listing_id and v_lot = 1)
                      or (p.id is distinct from v_d.house_listing_id and regexp_replace(lower(btrim(coalesce(p.core ->> 'unit', ''))), '^house\s+', '') = v_lot::text))) then raise exception 'not this'; end if;
    v_street := btrim(coalesce(nullif(btrim(v_d.facts ->> 'address'), ''), v_d.label));
    if v_street !~ '^\d' then raise exception 'not this'; end if;
    v_value := jsonb_build_object('lot', v_lot, 'address', v_street, 'town', nullif(btrim(coalesce(v_d.facts ->> 'town', '')), ''));
    v_label := v_street || coalesce(' (House ' || v_lot || ')', ''); v_seen := null; v_key := 'house:' || p_dev || ':' || coalesce(v_lot, 0);

  else
    if v_value ? 'section' and (jsonb_typeof(v_value -> 'section') <> 'string' or (v_value ->> 'section') <> all (v_sections)) then raise exception 'bad value'; end if;
    if v_value ? 'units' and jsonb_typeof(v_value -> 'units') <> 'null' then
      if jsonb_typeof(v_value -> 'units') <> 'number' or v_value ->> 'units' !~ '^\d{1,4}$' or (v_value ->> 'units')::int not between 1 and 2000 then raise exception 'bad value'; end if;
    end if;
    if v_value ? 'est' then v_value := v_value || jsonb_build_object('est', public.dev_ask_day(v_value -> 'est')); end if;
    if p_kind = 'line' then
      if v_value = '{}'::jsonb or jsonb_typeof(v_seen) is distinct from 'object' or exists (select 1 from jsonb_object_keys(v_value) k where not v_seen ? k) then raise exception 'bad value'; end if;
      v_seen := (select jsonb_object_agg(k, v_seen -> k) from jsonb_object_keys(v_value) k);
      v_gid := p_gid; v_label := coalesce(nullif(btrim(v_l.name), ''), 'A pipeline line'); v_key := 'line:' || p_gid;
    else
      v_label := btrim(regexp_replace(coalesce(v_value ->> 'name', ''), '\s+', ' ', 'g'));
      if jsonb_typeof(v_value -> 'name') is distinct from 'string' or v_label = '' or length(v_label) > 200 or not v_value ? 'section' or length(coalesce(v_value ->> 'town', '')) > 80 then raise exception 'bad value'; end if;
      v_value := jsonb_strip_nulls(v_value || jsonb_build_object('name', v_label)); v_seen := null; v_key := 'newline:' || v_market || ':' || lower(v_label);
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('dev-asks:' || v_key)); perform pg_advisory_xact_lock(hashtext('dev-asks-by:' || v_name));
  if exists (select 1 from public.dev_asks a where a.status in ('waiting', 'working') and a.asked_at > now() - interval '10 minutes' and a.kind = p_kind and a.market = v_market
               and case when p_kind in ('dates', 'line') then a.task_gid = v_gid when p_kind = 'newline' then lower(a.label) = lower(v_label)
                        else a.dev_project_id = v_dev and lower(a.label) = lower(v_label) end) then raise exception 'busy'; end if;
  if (select count(*) from public.dev_asks where asked_by = v_name and asked_at > now() - interval '1 hour') >= 20 then raise exception 'too many'; end if;
  insert into public.dev_asks as a (kind, market, dev_project_id, task_gid, label, value, seen, asked_by)
    values (p_kind, v_market, v_dev, v_gid, v_label, v_value, v_seen, v_name) returning to_jsonb(a) into v_row;
  return v_row;
end $$;
revoke execute on function public.ask_dev(text, uuid, text, jsonb, jsonb) from public, anon;
grant  execute on function public.ask_dev(text, uuid, text, jsonb, jsonb) to authenticated;

create or replace function public.helper_look() returns json
language sql stable security invoker set search_path = '' as $$
  select case when public.member_role() = 'helper' then json_build_object(
    'pieces',  exists (select 1 from public.piece_requests  where status = 'waiting'),
    'folders', exists (select 1 from public.folder_requests where status in ('waiting', 'working')),
    'devs',    exists (select 1 from public.dev_requests    where status in ('waiting', 'working')
                         or (status = 'failed' and check_asked_at is not null and (checked_at is null or checked_at <= check_asked_at)))
               or exists (select 1 from public.dev_asks     where status in ('waiting', 'working')),
    'writes',  exists (select 1 from public.asana_writes    where status in ('waiting', 'working')),
    'named',   exists (select 1 from public.changes where at > now() - interval '15 minutes' and field in ('label', 'asana name'))
  ) end
$$;
revoke execute on function public.helper_look() from public, anon;
grant  execute on function public.helper_look() to authenticated;
notify pgrst, 'reload schema';
