-- ============================================================
-- 0076: A DEVELOPMENT'S FACTS, CHANGED BY THE PEOPLE WHO RUN IT (Matt, 2026-12-31: "We should be able to work ENTIRELY end to end in the workspace")
--
--   save_dev_fact(development, fact, value, seen)   one of the nine facts on its Facts card: the owner, admins, and an ops manager in their
--      own markets. `seen` is what the person had in front of them: if the fact has changed since, nothing is saved ('changed').
--      The change and its line in the history go in together, under the person's own name.
--   What it is (House or Building), its status, its Asana project, its pipeline lines and how many homes stay the owner's: save_job, link_dev_project.
--   guard_dev_project_facts (0035) and guard_member_writes (0058) let that one function through, for that one row, and are otherwise word for word as they were.
--
-- Safe to run more than once. The way back is supabase/undo/0076_undo.sql, once the pages are back on the older code.
-- ============================================================
create or replace function public.guard_dev_project_facts() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or public.member_role() in ('owner', 'helper') then return new; end if;
  -- 0076: save_dev_fact, which has judged who, which fact and the value: the facts and nothing else
  if tg_op = 'UPDATE' and current_setting('gvc.dev_fact', true) = new.id::text
     and (to_jsonb(new) - 'facts' - 'updated_at' - 'updated_by' - 'version') = (to_jsonb(old) - 'facts' - 'updated_at' - 'updated_by' - 'version') then return new; end if;
  if tg_op = 'UPDATE'
     and (to_jsonb(new) - 'match' - 'drive_folder' - 'folder_state' - 'updated_at' - 'updated_by' - 'version')
       = (to_jsonb(old) - 'match' - 'drive_folder' - 'folder_state' - 'updated_at' - 'updated_by' - 'version') then
    return new;
  end if;
  raise exception 'Only the owner can change a development''s details.' using errcode = '42501';
end $$;

create or replace function public.guard_member_writes() returns trigger
language plpgsql set search_path = public as $$
declare
  v_role text; v_may text[] := '{}'; v_new jsonb; v_old jsonb; v_key text; v_id text := to_jsonb(new) ->> 'id';
begin
  if auth.uid() is null then return new; end if;
  v_role := coalesce(public.member_role(), '');
  if v_role in ('owner', 'helper') then return new; end if;

  if tg_table_name = 'properties' then
    if v_role in ('admin', 'ops') then v_may := array['core', 'label', 'match', 'drive_folder', 'folder_state', 'de_listing_id', 'asana_gid'];   -- (a folder link: guard_drive_folder says who)
      -- "Unlink from Elliman": what Elliman said goes with the link, never anything else in its place
      if new.de_listing_id is null and new.de is null and new.de_status is null and new.de_stage is null then v_may := v_may || array['de', 'de_status', 'de_stage']; end if;
    elsif v_role = 'marketing' then v_may := array['match', 'drive_folder', 'folder_state']; end if;
  elsif tg_table_name = 'dev_projects' then
    if v_role in ('admin', 'marketing') then v_may := array['match', 'drive_folder', 'folder_state'];
    elsif v_role = 'ops' then v_may := array['match']; end if;   -- they see every state's developments on Errors, with Dismiss
    if v_role in ('admin', 'ops') and current_setting('gvc.dev_fact', true) = v_id then v_may := array['facts']; end if;   -- 0076: save_dev_fact
  else   -- the copies of Asana's tasks and Elliman's listings: which job one belongs to, or that it isn't ours
    if v_role in ('admin', 'ops') then v_may := array['property_id', 'ignored'];
    elsif v_role = 'marketing' then v_may := array['ignored']; end if;
  end if;

  v_new := to_jsonb(new) - 'updated_at' - 'updated_by' - 'version';
  v_old := to_jsonb(old) - 'updated_at' - 'updated_by' - 'version';
  for v_key in select jsonb_object_keys(v_new) loop
    if (v_new -> v_key) is distinct from (v_old -> v_key) and not (v_key = any (v_may)) then
      raise exception 'You can''t change this from here.' using errcode = '42501';
    end if;
  end loop;

  -- an ops manager: their own markets only, for the listing itself and for what is tied to one
  if v_role = 'ops' and v_new is distinct from v_old then
    if tg_table_name = 'properties' then
      -- (a dismissal on another state's development home: Errors shows them those)
      if ((v_old ->> 'market') = any (public.my_markets())) is not true
         and not (v_old ->> 'dev_project_id' is not null and v_new - 'match' = v_old - 'match') then
        raise exception 'This listing is in another market.' using errcode = '42501';
      end if;
    elsif tg_table_name in ('asana_tasks', 'de_listings') then
      if exists (select 1 from public.properties p where p.id::text in (v_old ->> 'property_id', v_new ->> 'property_id')
                    and (p.market = any (public.my_markets())) is not true) then
        raise exception 'This listing is in another market.' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.save_dev_fact(p_id uuid, p_key text, p_value jsonb, p_seen jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role text; v_name text; v_d public.dev_projects%rowtype; v_label text; v_now jsonb; v_text text; v_facts jsonb; v_row jsonb;
  v_new jsonb := nullif(p_value, 'null'::jsonb); v_seen jsonb := nullif(p_seen, 'null'::jsonb);
begin
  select role, name into v_role, v_name from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  v_label := case p_key when 'town' then 'Town' when 'units' then 'Units' when 'completion' then 'Completion' when 'developer' then 'Developer' when 'architect' then 'Architect'
                        when 'builder' then 'Builder' when 'interiors' then 'Interiors' when 'size' then 'Size' when 'website' then 'Website' end;
  if v_label is null then raise exception 'bad value'; end if;
  select * into v_d from public.dev_projects where id = p_id for update;
  if v_d.id is null then raise exception 'not this'; end if;
  if not public.may_start_dev(v_d.market) then raise exception 'not allowed'; end if;

  if v_new is not null and p_key = 'units' then
    if jsonb_typeof(v_new) <> 'number' or v_new #>> '{}' !~ '^[1-9][0-9]{0,3}$' then raise exception 'bad value'; end if;
  elsif v_new is not null then
    if jsonb_typeof(v_new) <> 'string' then raise exception 'bad value'; end if;
    v_text := btrim(regexp_replace(v_new #>> '{}', '\s+', ' ', 'g'));
    if length(v_text) > 200 or (p_key = 'website' and v_text <> '' and v_text !~ '^https://[^[:space:]"''<>]+$') then raise exception 'bad value'; end if;
    v_new := case when v_text = '' then null else to_jsonb(v_text) end;
  end if;

  v_facts := coalesce(v_d.facts, '{}'::jsonb); v_now := nullif(v_facts -> p_key, 'null'::jsonb);
  if v_now is not distinct from v_new then return to_jsonb(v_d); end if;   -- so already: a save whose answer was lost, sent again
  if v_now is distinct from v_seen then raise exception 'changed'; end if;

  if v_new is null then
    -- always leaves `sources`, which a development made from the form doesn't have: unitsNow (dev-milestones.js) reads a cleared count by it
    v_facts := (v_facts - p_key) || jsonb_build_object('sources', case when jsonb_typeof(v_facts -> 'sources') = 'object' then (v_facts -> 'sources') - p_key else '{}'::jsonb end);
  else
    v_facts := v_facts || jsonb_build_object(p_key, v_new, 'sources', case when jsonb_typeof(v_facts -> 'sources') = 'object' then v_facts -> 'sources' else '{}'::jsonb end
      || jsonb_build_object(p_key, jsonb_build_object('from', 'Matt', 'on', (now() at time zone 'America/New_York')::date)   -- 'Matt' is the pages' word for "by a person"
        || case when v_role = 'owner' then '{}'::jsonb else jsonb_build_object('by', v_name) end));
  end if;
  perform set_config('gvc.dev_fact', p_id::text, true);   -- this row, this transaction
  update public.dev_projects t set facts = v_facts where t.id = p_id returning to_jsonb(t) into v_row;
  perform set_config('gvc.dev_fact', '', true);
  insert into public.changes (dev_project_id, field, old_value, new_value, note, asked_by, source, user_id)
    values (p_id, 'facts', v_now, v_new, v_label || case when v_new is null then ' cleared.' else ' set by hand.' end, v_name, 'Matt', auth.uid());
  return v_row;
end $$;
revoke execute on function public.save_dev_fact(uuid, text, jsonb, jsonb) from public, anon;
grant  execute on function public.save_dev_fact(uuid, text, jsonb, jsonb) to authenticated;
notify pgrst, 'reload schema';
