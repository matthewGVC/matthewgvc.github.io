-- ============================================================
-- 0085: A LISTING'S OWN CHECKLIST STEP, TICKED FROM ITS PAGE (Matt, 2026-12-28: "Yes workspace may tick items that are complete")
--
--   ask_listing_step(listing, step)   a step of the listing's checklist (properties.asana, which now keeps each step's id) a person says is done. The same
--                                     people, switch and queue as a development's (0070); its undo is undo_step, as it is.
--   Not for an archived listing, one with no task, one whose checklist is another task's, a task that is gone or marked [duplicate], an approval, or a
--   step that is also in a project (the photo and video one: a tick there starts that project's own rules).
--   Two functions of 0070 are made again, each with one change:
--     ask_step            its 20 an hour counts a development's steps alone; a listing's have 60 of their own
--     queue_folder_step   only an undone FOLDER step stops the app ticking that listing's folder step for good, not any step undone
--
-- Safe to run more than once. Running 0070 again takes the last two back: run this again after it.
-- The way back is supabase/undo/0085_undo.sql, once the pages and the desktop app are back on the older code (and before 0070's own undo).
-- ============================================================
create or replace function public.ask_listing_step(p_listing uuid, p_gid text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_p public.properties%rowtype; v_name text; v_step jsonb; v_row jsonb;
begin
  select * into v_p from public.properties where id = p_listing;
  v_name := public.may_tick(v_p.market);
  if v_p.id is null or coalesce(v_p.stage, 'Archived') = 'Archived' or coalesce(v_p.asana_gid, '') = '' or coalesce(p_gid, '') = ''
     or (v_p.asana ->> 'gid') is distinct from v_p.asana_gid or (v_p.asana ->> 'gone') is not null
     or coalesce(v_p.asana ->> 'name', '') ~* '\[\s*duplicate\s*\]' then
    raise exception 'not this step';
  end if;
  perform pg_advisory_xact_lock(hashtext('step:' || p_gid));

  select s into v_step from jsonb_array_elements(case when jsonb_typeof(v_p.asana -> 'checklist') = 'array' then v_p.asana -> 'checklist' else '[]'::jsonb end) b,
    jsonb_array_elements(case when jsonb_typeof(b -> 'steps') = 'array' then b -> 'steps' else '[]'::jsonb end) s where s ->> 'gid' = p_gid limit 1;
  if v_step is null or btrim(coalesce(v_step ->> 'name', '')) = '' or v_step ->> 'fixed' is not null then raise exception 'not this step'; end if;
  if exists (select 1 from public.asana_writes where task_gid = p_gid and field = 'step' and status in ('waiting', 'working')) then raise exception 'busy'; end if;
  if coalesce((v_step ->> 'done')::boolean, false) then raise exception 'done already'; end if;
  if (select count(*) from public.asana_writes where field = 'step' and property_id is not null and asked_by is not distinct from v_name and asked_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many';
  end if;
  insert into public.asana_writes as w (property_id, task_gid, field, asana_field, value, asked_by)
    values (p_listing, p_gid, 'step', v_step ->> 'name', '{"done": true}', v_name) returning to_jsonb(w) into v_row;
  return v_row;
end $$;
revoke execute on function public.ask_listing_step(uuid, text) from public, anon;
grant  execute on function public.ask_listing_step(uuid, text) to authenticated;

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
  if (select count(*) from public.asana_writes where field = 'step' and dev_project_id is not null and asked_by is not distinct from v_name and asked_at > now() - interval '1 hour') >= 20 then
    raise exception 'too many';
  end if;
  insert into public.asana_writes as w (dev_project_id, task_gid, field, asana_field, value, asked_by)
    values (p_dev, p_gid, 'step', v_step ->> 'name', '{"done": true}', v_name) returning to_jsonb(w) into v_row;
  return v_row;
end $$;

create or replace function public.queue_folder_step(p_property uuid, p_gid text, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_row jsonb;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  if coalesce(p_gid, '') = '' or p_name !~* 'create new folder in teams files' then raise exception 'not this step'; end if;
  if not exists (select 1 from public.properties where id = p_property and coalesce(asana_gid, '') <> '' and coalesce(drive_folder, '') <> '') then raise exception 'not this listing'; end if;
  perform pg_advisory_xact_lock(hashtext('step:' || p_gid));
  if exists (select 1 from public.asana_writes where field = 'step' and ((task_gid = p_gid and status <> 'failed') or (property_id = p_property and asana_field ~* 'create new folder in teams files' and value ->> 'done' = 'false'))) then return null; end if;
  insert into public.asana_writes as w (property_id, task_gid, field, asana_field, value) values (p_property, p_gid, 'step', p_name, '{"done": true}') returning to_jsonb(w) into v_row;
  return v_row;
end $$;

revoke execute on function public.ask_step(uuid, text), public.queue_folder_step(uuid, text, text) from public, anon;
grant  execute on function public.ask_step(uuid, text), public.queue_folder_step(uuid, text, text) to authenticated;
