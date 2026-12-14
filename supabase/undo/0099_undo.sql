-- ============================================================
-- 0099 UNDO — the way back from 0099 (the review hardening): the state 0034 left
--
--   policies         the eleven "members write ..." policies come back as 0034 left them (one `for all` policy
--                    per table: any member but the shared sign-in), and the split policies this file made are
--                    dropped.
--   dev_projects     the guard (guard_dev_project_facts and its trigger) is dropped.
--   guard_pitch_facts 0028's again, with its old sentence ("Only Marketing can change a listing's details.").
--   search_path      the eleven functions' pinned search_path is removed again.
--   execute          the three stamp trigger functions and is_member() can be called through the API again.
--   comments         buildings (0025's) and members.markets (0034's) are back as they were.
--   members.market   the trigger that kept it equal to markets[1] is dropped (keep_market_first). Rows it
--                    corrected stay as they are: that was data, and is not undone.
--
-- Re-running 0020, 0028 or 0029 alone puts 'shared' back in the may_* lists (see 0034's undo); this file does not
-- touch those lists. After any earlier file is re-run, run every later one again, ending with 0099.
--
-- Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in
-- supabase/undo/, not supabase/migrations/, so neither scripts/test-migrations.js's numbered run nor a
-- Supabase CLI push applies it. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================

-- ---------- members.market (0099) ----------
drop trigger if exists members_market_first on public.members;
drop trigger if exists invites_market_first on public.invites;
drop function if exists public.keep_market_first();

-- ---------- comments (0025, 0034) ----------
comment on table public.buildings is 'NYC buildings (0025): the facts every unit in one shares. Written only by the helper.';
comment on column public.members.markets is 'The states this person works (0034). null = no own state set: every state for owner, admin and marketing (by role), no deals for ops or team. market is the first of these.';

-- ---------- execute (0004 and the stamp functions' own files: open to every role by default) ----------
grant execute on function public.is_member() to public, anon, authenticated;
grant execute on function public.folder_requests_stamp() to public, anon, authenticated;
grant execute on function public.match_claims_stamp() to public, anon, authenticated;
grant execute on function public.piece_requests_stamp() to public, anon, authenticated;

-- ---------- search_path ----------
alter function public.touch_updated_at() reset search_path;
alter function public.touch_property() reset search_path;
alter function public.stamp_row() reset search_path;
alter function public.documents_version() reset search_path;
alter function public.piece_label(text) reset search_path;
alter function public.asana_field_of(text) reset search_path;
alter function public.fact_empty(jsonb) reset search_path;
alter function public.fact_num(jsonb) reset search_path;
alter function public.fact_same(jsonb, jsonb) reset search_path;
alter function public.fact_entry_counts(text, text, jsonb, jsonb) reset search_path;
alter function public.cheat_sheet_market(text) reset search_path;

-- ---------- a pitch's guard (0028) ----------
create or replace function public.guard_pitch_facts() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.may_edit_pitch_facts() then return new; end if;
  if tg_op = 'INSERT'
     or new.core is distinct from old.core or new.label is distinct from old.label
     or new.slug is distinct from old.slug then
    raise exception 'Only Marketing can change a listing''s details.' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------- the dev_projects guard ----------
drop trigger if exists dev_projects_facts on public.dev_projects;
drop function if exists public.guard_dev_project_facts();

-- ---------- the write policies, as 0034 left them ----------
drop policy if exists "members add properties" on public.properties;
drop policy if exists "members change properties" on public.properties;
drop policy if exists "owner removes properties" on public.properties;
drop policy if exists "members write properties" on public.properties;
create policy "members write properties" on public.properties for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members add pitches" on public.pitches;
drop policy if exists "members change pitches" on public.pitches;
drop policy if exists "owner removes pitches" on public.pitches;
drop policy if exists "members write pitches" on public.pitches;
create policy "members write pitches" on public.pitches for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members add dev projects" on public.dev_projects;
drop policy if exists "members change dev projects" on public.dev_projects;
drop policy if exists "owner removes dev projects" on public.dev_projects;
drop policy if exists "members write dev projects" on public.dev_projects;
create policy "members write dev projects" on public.dev_projects for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "owner writes developments" on public.developments;
drop policy if exists "members write developments" on public.developments;
create policy "members write developments" on public.developments for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "owner and helper add documents" on public.documents;
drop policy if exists "owner and helper change documents" on public.documents;
drop policy if exists "owner removes documents" on public.documents;
drop policy if exists "members write documents" on public.documents;
create policy "members write documents" on public.documents for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "owner and helper add photos" on public.photos;
drop policy if exists "owner and helper change photos" on public.photos;
drop policy if exists "owner removes photos" on public.photos;
drop policy if exists "members write photos" on public.photos;
create policy "members write photos" on public.photos for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "owner and helper write floorplans" on public.floorplans;
drop policy if exists "members write floorplans" on public.floorplans;
create policy "members write floorplans" on public.floorplans for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "owner and helper write sync runs" on public.sync_runs;
drop policy if exists "members write sync runs" on public.sync_runs;
create policy "members write sync runs" on public.sync_runs for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "owner and helper write asana people" on public.asana_people;
drop policy if exists "members write asana people" on public.asana_people;
create policy "members write asana people" on public.asana_people for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "owner and helper add de listings" on public.de_listings;
drop policy if exists "fixers change de listings" on public.de_listings;
drop policy if exists "owner and helper remove de listings" on public.de_listings;
drop policy if exists "members write de listings" on public.de_listings;
create policy "members write de listings" on public.de_listings for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "owner and helper add asana tasks" on public.asana_tasks;
drop policy if exists "fixers change asana tasks" on public.asana_tasks;
drop policy if exists "owner and helper remove asana tasks" on public.asana_tasks;
drop policy if exists "members write asana tasks" on public.asana_tasks;
create policy "members write asana tasks" on public.asana_tasks for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

-- sync_runs: back to the kinds before 'usage' (its rows go first, or the check would refuse)
delete from public.sync_runs where kind = 'usage';
alter table public.sync_runs drop constraint if exists sync_runs_kind_check;
alter table public.sync_runs add constraint sync_runs_kind_check
  check (kind in ('de', 'asana', 'people', 'budget', 'scan', 'backup', 'pdf', 'seed', 'events'));
