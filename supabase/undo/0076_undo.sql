-- ============================================================
-- 0076 UNDO: the way back from 0076 (a development's facts changed by the people who run it)
--   Take the pages back to the older code first. The two guards are 0035's and 0058's again, word for word. What people saved stays.
--   Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================
drop function if exists public.save_dev_fact(uuid, text, jsonb, jsonb);
create or replace function public.guard_dev_project_facts() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or public.member_role() in ('owner', 'helper') then return new; end if;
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
  v_role text; v_may text[] := '{}'; v_new jsonb; v_old jsonb; v_key text;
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
notify pgrst, 'reload schema';
