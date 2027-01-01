-- ============================================================
-- 0087 UNDO: a listing's checklist is ticked in Asana again. ask_listing_step goes, and ask_step and queue_folder_step are 0070's. What was ticked stays
--   ticked in Asana. Only once the pages and the desktop app are back on the older code. Owner SQL, in the Supabase SQL editor. Safe to run more than once.
-- ============================================================
-- The older Folder card names a listing's newest tick, whatever step it is, so what is kept of the others loses its Undo. Where one of them was undone,
-- 0070's queue_folder_step leaves that listing's folder step for a person to tick.
drop function if exists public.ask_listing_step(uuid, text);
update public.asana_writes set seen = null
 where field = 'step' and property_id is not null and status = 'done' and seen is not null and coalesce(asana_field, '') !~* 'create new folder in teams files';
update public.asana_writes set status = 'failed', done_at = now(), error = 'this is switched off right now. Change it in Asana'
 where field = 'step' and property_id is not null and asked_by is not null and status = 'waiting';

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

revoke execute on function public.ask_step(uuid, text), public.queue_folder_step(uuid, text, text) from public, anon;
grant  execute on function public.ask_step(uuid, text), public.queue_folder_step(uuid, text, text) to authenticated;
