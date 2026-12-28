-- ============================================================
-- 0070: A FINISHED STEP, TICKED IN ASANA (questions 14 and 15; Matt, 2026-12-28)
--
--   asana_writes gets a second kind of owner, a development (dev_project_id), beside a listing: exactly one of the two on each row. A tick or its
--   undo is a row of field 'step': value { "done": true | false }, task_gid the step's own id, asana_field its name. `seen` keeps { "completedAt" },
--   the moment Asana gave when the desktop app ticked it; an undo carries it on, so only the app's own tick is ever taken off.
--   ask_step(dev, step)          a development's step a person says is done
--   undo_step(row)               takes back a tick made from here, for 30 days
--   queue_folder_step(listing, step, name)   the desktop app's own: the folder step of a home whose folder it has just made
--   Off until the desktop app says so: sync_state kind 'step-write', 'on:<markets>' (fix-write.json, "steps": true).
--
-- Safe to run more than once. Agents don't read a development's rows (its steps may be about buying the land).
-- The way back is supabase/undo/0070_undo.sql, once the pages and the desktop app are back on the older code.
-- ============================================================
alter table public.asana_writes alter column property_id drop not null;
alter table public.asana_writes add column if not exists dev_project_id uuid references public.dev_projects(id) on delete cascade;
alter table public.asana_writes drop constraint if exists asana_writes_one_owner;
alter table public.asana_writes add constraint asana_writes_one_owner check (num_nonnulls(property_id, dev_project_id) = 1);
create index if not exists asana_writes_dev on public.asana_writes (dev_project_id, asked_at desc) where dev_project_id is not null;
create index if not exists asana_writes_step on public.asana_writes (task_gid, done_at desc) where field = 'step';

drop policy if exists "agents read their own" on public.asana_writes;
create policy "agents read their own" on public.asana_writes as restrictive for select to authenticated
  using ((select public.member_role()) <> 'team' or property_id in (select p.id from public.properties p));

-- who may tick in this market, and is it switched on there: the person's name, or an exception in one of the pages' words
create or replace function public.may_tick(p_market text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_role text; v_name text; v_detail text;
begin
  select role, name into v_role, v_name from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  if v_role = 'ops' and (p_market = any (public.my_markets())) is not true then raise exception 'not your market'; end if;
  select detail into v_detail from public.sync_state
   where kind = 'step-write' and ok and detail like 'on:%' and checked_at > now() - interval '15 minutes';
  if v_detail is null or (p_market = any (string_to_array(substr(v_detail, 4), ','))) is not true then raise exception 'switched off'; end if;
  return v_name;
end $$;
revoke execute on function public.may_tick(text) from public, anon, authenticated;

create or replace function public.ask_step(p_dev uuid, p_gid text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_d public.dev_projects%rowtype; v_name text; v_step jsonb; v_last public.asana_writes%rowtype; v_read timestamptz; v_done boolean; v_row jsonb;
begin
  select * into v_d from public.dev_projects where id = p_dev;
  v_name := public.may_tick(v_d.market);
  if v_d.id is null or v_d.archived_at is not null or coalesce(v_d.asana_project_gid, '') = '' then raise exception 'not this step'; end if;
  perform pg_advisory_xact_lock(hashtext('step:' || p_gid));

  select t into v_step from jsonb_array_elements(coalesce(v_d.schedule -> 'tasks', '[]'::jsonb)) t where t ->> 'gid' = p_gid limit 1;
  if v_step is null or btrim(coalesce(v_step ->> 'name', '')) = ''
     or exists (select 1 from jsonb_array_elements(v_d.schedule -> 'tasks') t where t ->> 'parentGid' = p_gid) then raise exception 'not this step'; end if;
  if exists (select 1 from public.asana_writes where task_gid = p_gid and field = 'step' and status in ('waiting', 'working')) then raise exception 'busy'; end if;

  -- done or not: what was last done from here, until Asana has been read again since; then the schedule
  select * into v_last from public.asana_writes where task_gid = p_gid and field = 'step' and status = 'done' order by done_at desc, asked_at desc limit 1;
  select max(started_at) into v_read from public.sync_runs where kind = 'asana' and ok;
  v_done := case when v_last.id is not null and v_last.done_at >= coalesce(v_read, '-infinity') then (v_last.value ->> 'done')::boolean
                 else coalesce((v_step ->> 'completed')::boolean, false) end;
  if v_done then raise exception 'done already'; end if;
  if (select count(*) from public.asana_writes where field = 'step' and asked_by is not distinct from v_name and asked_at > now() - interval '1 hour') >= 20 then
    raise exception 'too many';
  end if;
  insert into public.asana_writes as w (dev_project_id, task_gid, field, asana_field, value, asked_by)
    values (p_dev, p_gid, 'step', v_step ->> 'name', '{"done": true}', v_name) returning to_jsonb(w) into v_row;
  return v_row;
end $$;

create or replace function public.undo_step(p_write uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_w public.asana_writes%rowtype; v_market text; v_name text; v_row jsonb;
begin
  select * into v_w from public.asana_writes where id = p_write and field = 'step';
  select coalesce((select market from public.properties where id = v_w.property_id), (select market from public.dev_projects where id = v_w.dev_project_id)) into v_market;
  v_name := public.may_tick(v_market);
  if v_w.id is null then raise exception 'not this step'; end if;
  perform pg_advisory_xact_lock(hashtext('step:' || v_w.task_gid));
  if exists (select 1 from public.asana_writes where task_gid = v_w.task_gid and field = 'step' and status in ('waiting', 'working')) then raise exception 'busy'; end if;
  -- the last thing done to this step from here, a tick that was really sent, within 30 days
  if v_w.status <> 'done' or v_w.value ->> 'done' is distinct from 'true' or v_w.seen ->> 'completedAt' is null or v_w.done_at < now() - interval '30 days'
     or p_write is distinct from (select id from public.asana_writes where task_gid = v_w.task_gid and field = 'step' and status = 'done' order by done_at desc, asked_at desc limit 1) then
    raise exception 'too late';
  end if;
  insert into public.asana_writes as w (property_id, dev_project_id, task_gid, field, asana_field, value, seen, asked_by)
    values (v_w.property_id, v_w.dev_project_id, v_w.task_gid, 'step', v_w.asana_field, '{"done": false}', v_w.seen, v_name) returning to_jsonb(w) into v_row;
  return v_row;
end $$;

-- the row, or null: this step has been ticked or asked for already, or someone has taken this listing's tick back
create or replace function public.queue_folder_step(p_property uuid, p_gid text, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row jsonb;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  if coalesce(p_gid, '') = '' or p_name !~* 'create new folder in teams files' then raise exception 'not this step'; end if;
  if not exists (select 1 from public.properties where id = p_property and coalesce(asana_gid, '') <> '' and coalesce(drive_folder, '') <> '') then raise exception 'not this listing'; end if;
  perform pg_advisory_xact_lock(hashtext('step:' || p_gid));
  if exists (select 1 from public.asana_writes where field = 'step' and ((task_gid = p_gid and status <> 'failed') or (property_id = p_property and value ->> 'done' = 'false'))) then return null; end if;
  insert into public.asana_writes as w (property_id, task_gid, field, asana_field, value) values (p_property, p_gid, 'step', p_name, '{"done": true}') returning to_jsonb(w) into v_row;
  return v_row;
end $$;

revoke execute on function public.ask_step(uuid, text), public.undo_step(uuid), public.queue_folder_step(uuid, text, text) from public, anon;
grant  execute on function public.ask_step(uuid, text), public.undo_step(uuid), public.queue_folder_step(uuid, text, text) to authenticated;
