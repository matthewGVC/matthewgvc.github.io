-- ============================================================
-- 0058 — THE PAGES' RULES, KEPT BY THE DATABASE TOO (security review, 2026-12-23)
--
-- What a person may do was partly kept by the pages alone: someone signed in could go round a page and ask the database
-- directly. Nothing here changes what a page shows or offers; it stops the ways round it.
--
--   my_markets()             the signed-in person's markets.
--   guard_member_writes()    on properties, dev_projects, asana_tasks and de_listings, for everyone but the owner, the desktop app
--                            and SQL run with nobody signed in: an UPDATE may change only the columns that person's pages change,
--                            an ops manager only on a listing in their own markets. 0051's and 0035's guards stay as they
--                            are: they hold what a value may be, and who may add a row.
--   guard_change_rows()      a history row carries the name of the person signed in, whatever the request said; an agent adds
--                            notes only, marketing notes and dismissals (a pitch's facts as before).
--   read rules               an agent reads a listing only while it is live and in their own markets, or part of a development
--                            (inScope in who-sees.js), and the history, saved pieces and photos of those only; of the Asana
--                            copies only the social posts; and not the record of sync runs. Everyone else reads what they did.
--   photo files              only the owner and the desktop app add, change or remove one (as 0035 has it for the photos table),
--                            and only pictures.
--   every "members read" rule asks is_member() once a query instead of once a row.
--
-- Needs 0057. Every statement runs in one transaction. Safe to run more than once. The way back is supabase/undo/0058_undo.sql.
-- Back up first (node helper/backup.js).
-- ============================================================

create or replace function public.my_markets() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((select case when cardinality(m.markets) > 0 then m.markets when m.market is not null then array[m.market] else '{}'::text[] end
                     from public.members m where m.user_id = auth.uid() and m.active), '{}'::text[])
$$;
revoke execute on function public.my_markets() from public, anon;
grant  execute on function public.my_markets() to authenticated;

-- ---------- writes ----------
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
    elsif v_role = 'marketing' then v_may := array['match', 'drive_folder', 'folder_state']; end if;
  elsif tg_table_name = 'dev_projects' then
    if v_role = 'admin' then v_may := array['match', 'drive_folder', 'folder_state'];
    elsif v_role = 'marketing' then v_may := array['match', 'drive_folder', 'folder_state']; end if;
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
      if ((v_old ->> 'market') = any (public.my_markets())) is not true then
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

-- triggers run by name: after the guards that judge the values (their own words come first), before the stamp
drop trigger if exists properties_member on public.properties;
create trigger properties_member before update on public.properties for each row execute function public.guard_member_writes();
drop trigger if exists dev_projects_member on public.dev_projects;
create trigger dev_projects_member before update on public.dev_projects for each row execute function public.guard_member_writes();
drop trigger if exists asana_tasks_member on public.asana_tasks;
create trigger asana_tasks_member before update on public.asana_tasks for each row execute function public.guard_member_writes();
drop trigger if exists de_listings_member on public.de_listings;
create trigger de_listings_member before update on public.de_listings for each row execute function public.guard_member_writes();

-- ---------- the history ----------
create or replace function public.guard_change_rows() returns trigger
language plpgsql set search_path = public as $$
declare v_role text;
begin
  if auth.uid() is null then return new; end if;
  v_role := coalesce(public.member_role(), '');
  if v_role in ('owner', 'helper') then return new; end if;
  if new.pitch_id is null and new.field is not null
     and (v_role = 'team' or (v_role = 'marketing' and new.field <> 'match')) then
    raise exception 'You can add a note here, not a change.' using errcode = '42501';
  end if;
  new.asked_by := (select m.name from public.members m where m.user_id = auth.uid());
  if new.source is distinct from 'match' then new.source := 'Matt'; end if;   -- the pages' word for "by a person"
  new.at := now();
  new.run_id := null;
  return new;
end $$;
drop trigger if exists a_changes_rows on public.changes;
create trigger a_changes_rows before insert on public.changes for each row execute function public.guard_change_rows();

-- ---------- reads ----------
-- (select f()) is worked out once a query; f() alone is worked out again for every row
do $$
declare p record;
begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and cmd = 'SELECT' and qual = 'is_member()' loop
    execute format('alter policy %I on public.%I using ((select public.is_member()))', p.policyname, p.tablename);
  end loop;
end $$;

-- a listing an agent may open: live and in their markets, or part of a development
drop policy if exists "members read properties" on public.properties;
create policy "members read properties" on public.properties for select to authenticated
  using ((select public.is_member()) and ((select public.member_role()) <> 'team' or dev_project_id is not null
    or (market = any ((select public.my_markets())::text[]) and coalesce(stage, 'Archived') not in ('Archived', 'Off market', 'Not won', 'Sold', 'Rented'))));

-- what hangs from a listing follows it (the inner read of properties asks the rule above)
drop policy if exists "members read changes" on public.changes;
create policy "members read changes" on public.changes for select to authenticated
  using ((select public.is_member()) and ((select public.member_role()) <> 'team' or property_id is null
    or property_id in (select p.id from public.properties p)));
drop policy if exists "members read documents" on public.documents;
create policy "members read documents" on public.documents for select to authenticated
  using ((select public.is_member()) and ((select public.member_role()) <> 'team' or property_id is null
    or property_id in (select p.id from public.properties p)));
drop policy if exists "members read photos" on public.photos;
create policy "members read photos" on public.photos for select to authenticated
  using ((select public.is_member()) and ((select public.member_role()) <> 'team' or property_id is null
    or property_id in (select p.id from public.properties p)));
drop policy if exists "members read asana tasks" on public.asana_tasks;
create policy "members read asana tasks" on public.asana_tasks for select to authenticated
  using ((select public.is_member()) and ((select public.member_role()) <> 'team' or (kind = 'post'
    and (property_id is null or property_id in (select p.id from public.properties p)))));
drop policy if exists "members read sync runs" on public.sync_runs;
create policy "members read sync runs" on public.sync_runs for select to authenticated
  using ((select public.is_member()) and (select public.member_role()) <> 'team');

-- ---------- photo files ----------
drop policy if exists "members write photo files" on storage.objects;
drop policy if exists "owner and helper write photo files" on storage.objects;
create policy "owner and helper write photo files" on storage.objects for all to authenticated
  using (bucket_id = 'property-photos' and public.member_role() in ('owner', 'helper'))
  with check (bucket_id = 'property-photos' and public.member_role() in ('owner', 'helper'));
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'] where id = 'property-photos'$q$;
  end if;
end $$;
