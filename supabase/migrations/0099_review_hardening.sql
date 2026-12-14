-- ============================================================
-- 0099 — REVIEW HARDENING (the stage 1-8 review's database findings; 0099 is a placeholder number, renumbered
-- just before go-live)
--
-- In plain words. Nothing about what the product does changes; this only closes doors nobody uses. Until now any
-- signed-in team member could, by talking to the database directly (not through the workspace pages), delete or
-- rewrite rows in eleven tables. The pages never do that for most people, so this file lets through exactly what the
-- pages and the desktop helper really do, and nothing more. What changes:
--
--   deletes and raw writes
--     properties, pitches        insert and update stay as open as before (the fact guards still decide who may
--                                change what); a DELETE is the owner's alone (nothing in the workspace deletes a
--                                listing or pitch; the helper never does).
--     dev_projects               the same, and a new guard (guard_dev_project_facts, below): only the owner and the
--                                desktop helper may change a development's details or milestones directly. Every
--                                other sign-in may still write the three things the pages write for them: the
--                                Errors page's Dismiss (`match`) and linking a Drive folder (`drive_folder`,
--                                `folder_state`; guard_drive_folder still says who).
--     developments               the removed New Development tool's table (kept for its saved documents): the owner's alone to write.
--     documents, photos          insert and update: the owner (the tools) and the helper (it makes pieces); a
--                                DELETE is the owner's alone.
--     floorplans, sync_runs, asana_people
--                                the helper's own caches and logs: the owner and the helper write them.
--     de_listings, asana_tasks   the same for insert and delete; an UPDATE also stays open to admins, marketing and
--                                ops, because the Errors page's "Not ours" / "Ignore" and "Link to a job" write
--                                `ignored` and `property_id` there (assets/js/match-link.js).
--     Reads are untouched for every role. The photo files in storage keep their 0034 policy.
--
--   pinned search_path
--     touch_updated_at, touch_property, stamp_row, documents_version, piece_label, asana_field_of, fact_empty,
--     fact_num, fact_same, fact_entry_counts and cheat_sheet_market get `set search_path = public` (Supabase's
--     linter flags a function without one). None reads another schema.
--
--   trigger functions nobody should call
--     folder_requests_stamp, match_claims_stamp and piece_requests_stamp are security definer and were callable
--     through /rest/v1/rpc/. They are only ever run by their triggers (which still fire): execute is revoked from
--     public, anon and authenticated. is_member() is no longer callable by anon either: every policy is `to
--     authenticated`, so none evaluates it for an anonymous visitor, and no page calls it before sign-in.
--
--   guard_pitch_facts()        0028's body, unchanged, with a true sentence: "Only team members signed in as
--                              themselves can change a pitch's details." (the old "Only Marketing" is no longer who
--                              it allows: may_edit_pitch_facts is every personal sign-in).
--   comments that lied         buildings (the owner, admins and ops also save a building's facts, through
--                              save_building) and members.markets.
--   members.market             kept equal to markets[1] whenever markets is set (a trigger on members and invites;
--                              claim_member and 0034's seed already do this, so nothing there changes). Rows that
--                              disagreed are put right once, here: that is the only data this file touches.
--
-- Needs 0034. Safe to run more than once. Back up first (node helper/backup.js).
-- The way back is supabase/undo/0099_undo.sql (owner SQL, never a script; not applied by any run).
--
-- RE-RUNNING AN EARLIER FILE. 0034 said that re-running 0020, 0028 or 0029 alone puts 'shared' back; it is wider than
-- that. Any earlier file that defines something a later file replaces puts the old version back: 0004, 0005, 0006
-- (the "members write ..." policies this file replaces), 0016, 0017, 0019, 0020, 0021, 0028, 0029, 0032 and 0034
-- (the may_* lists, the guards, save_job, queue_asana_write, add_feedback and the policies). If you must re-run one of
-- them, run every later file again after it, in order, and finish with this one.
-- ============================================================

-- ---------- who may write the member tables ----------
-- properties (0004's, as 0034 rebuilt it, split by command): insert and update exactly as before; delete the owner's
drop policy if exists "members write properties" on public.properties;
drop policy if exists "members add properties" on public.properties;
create policy "members add properties" on public.properties for insert to authenticated
  with check (public.is_member() and public.member_role() <> 'shared');
drop policy if exists "members change properties" on public.properties;
create policy "members change properties" on public.properties for update to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');
drop policy if exists "owner removes properties" on public.properties;
create policy "owner removes properties" on public.properties for delete to authenticated
  using (public.member_role() = 'owner');

drop policy if exists "members write pitches" on public.pitches;
drop policy if exists "members add pitches" on public.pitches;
create policy "members add pitches" on public.pitches for insert to authenticated
  with check (public.is_member() and public.member_role() <> 'shared');
drop policy if exists "members change pitches" on public.pitches;
create policy "members change pitches" on public.pitches for update to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');
drop policy if exists "owner removes pitches" on public.pitches;
create policy "owner removes pitches" on public.pitches for delete to authenticated
  using (public.member_role() = 'owner');

drop policy if exists "members write dev projects" on public.dev_projects;
drop policy if exists "members add dev projects" on public.dev_projects;
create policy "members add dev projects" on public.dev_projects for insert to authenticated
  with check (public.is_member() and public.member_role() <> 'shared');
drop policy if exists "members change dev projects" on public.dev_projects;
create policy "members change dev projects" on public.dev_projects for update to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');
drop policy if exists "owner removes dev projects" on public.dev_projects;
create policy "owner removes dev projects" on public.dev_projects for delete to authenticated
  using (public.member_role() = 'owner');

-- the removed New Development tool's table (its saved documents stay; the owner's alone)
drop policy if exists "members write developments" on public.developments;
drop policy if exists "owner writes developments" on public.developments;
create policy "owner writes developments" on public.developments for all to authenticated
  using (public.member_role() = 'owner') with check (public.member_role() = 'owner');

-- documents and photos: the tools (the owner) and the helper (pieces) write them; only the owner deletes
drop policy if exists "members write documents" on public.documents;
drop policy if exists "owner and helper add documents" on public.documents;
create policy "owner and helper add documents" on public.documents for insert to authenticated
  with check (public.member_role() in ('owner', 'helper'));
drop policy if exists "owner and helper change documents" on public.documents;
create policy "owner and helper change documents" on public.documents for update to authenticated
  using (public.member_role() in ('owner', 'helper')) with check (public.member_role() in ('owner', 'helper'));
drop policy if exists "owner removes documents" on public.documents;
create policy "owner removes documents" on public.documents for delete to authenticated
  using (public.member_role() = 'owner');

drop policy if exists "members write photos" on public.photos;
drop policy if exists "owner and helper add photos" on public.photos;
create policy "owner and helper add photos" on public.photos for insert to authenticated
  with check (public.member_role() in ('owner', 'helper'));
drop policy if exists "owner and helper change photos" on public.photos;
create policy "owner and helper change photos" on public.photos for update to authenticated
  using (public.member_role() in ('owner', 'helper')) with check (public.member_role() in ('owner', 'helper'));
drop policy if exists "owner removes photos" on public.photos;
create policy "owner removes photos" on public.photos for delete to authenticated
  using (public.member_role() = 'owner');

-- ---------- the helper's caches and logs ----------
drop policy if exists "members write floorplans" on public.floorplans;
drop policy if exists "owner and helper write floorplans" on public.floorplans;
create policy "owner and helper write floorplans" on public.floorplans for all to authenticated
  using (public.member_role() in ('owner', 'helper')) with check (public.member_role() in ('owner', 'helper'));

drop policy if exists "members write sync runs" on public.sync_runs;
drop policy if exists "owner and helper write sync runs" on public.sync_runs;
create policy "owner and helper write sync runs" on public.sync_runs for all to authenticated
  using (public.member_role() in ('owner', 'helper')) with check (public.member_role() in ('owner', 'helper'));

drop policy if exists "members write asana people" on public.asana_people;
drop policy if exists "owner and helper write asana people" on public.asana_people;
create policy "owner and helper write asana people" on public.asana_people for all to authenticated
  using (public.member_role() in ('owner', 'helper')) with check (public.member_role() in ('owner', 'helper'));

-- the DE and Asana caches: the helper fills them; the Errors page's link and set-aside buttons update a row
-- (property_id, ignored) for the owner, admins, marketing and ops
drop policy if exists "members write de listings" on public.de_listings;
drop policy if exists "owner and helper add de listings" on public.de_listings;
create policy "owner and helper add de listings" on public.de_listings for insert to authenticated
  with check (public.member_role() in ('owner', 'helper'));
drop policy if exists "fixers change de listings" on public.de_listings;
create policy "fixers change de listings" on public.de_listings for update to authenticated
  using (public.member_role() in ('owner', 'admin', 'marketing', 'ops', 'helper'))
  with check (public.member_role() in ('owner', 'admin', 'marketing', 'ops', 'helper'));
drop policy if exists "owner and helper remove de listings" on public.de_listings;
create policy "owner and helper remove de listings" on public.de_listings for delete to authenticated
  using (public.member_role() in ('owner', 'helper'));

drop policy if exists "members write asana tasks" on public.asana_tasks;
drop policy if exists "owner and helper add asana tasks" on public.asana_tasks;
create policy "owner and helper add asana tasks" on public.asana_tasks for insert to authenticated
  with check (public.member_role() in ('owner', 'helper'));
drop policy if exists "fixers change asana tasks" on public.asana_tasks;
create policy "fixers change asana tasks" on public.asana_tasks for update to authenticated
  using (public.member_role() in ('owner', 'admin', 'marketing', 'ops', 'helper'))
  with check (public.member_role() in ('owner', 'admin', 'marketing', 'ops', 'helper'));
drop policy if exists "owner and helper remove asana tasks" on public.asana_tasks;
create policy "owner and helper remove asana tasks" on public.asana_tasks for delete to authenticated
  using (public.member_role() in ('owner', 'helper'));

-- ---------- dev_projects: the guard it never had ----------
-- save_job (0028) lets only the owner change a development's milestones or archive it; every other role's save_job
-- on a development is a note (no update at all). Nothing enforced that for a direct write. Now: the owner, the
-- desktop helper (the Asana, scan, budget and units jobs) and SQL run with nobody signed in change anything;
-- anyone else may only change `match` (the Errors page's Dismiss) and `drive_folder` / `folder_state` (linking a
-- Drive folder; guard_drive_folder still says who), and may not insert. The stamp columns are ignored (stamp_row
-- sets them). It is named to fire after dev_projects_drive_folder and before dev_projects_stamp, as properties'.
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

drop trigger if exists dev_projects_facts on public.dev_projects;
create trigger dev_projects_facts before insert or update on public.dev_projects
  for each row execute function public.guard_dev_project_facts();

-- ---------- a pitch's guard says who it allows ----------
-- 0028's body, copied; only the sentence changed
create or replace function public.guard_pitch_facts() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.may_edit_pitch_facts() then return new; end if;
  if tg_op = 'INSERT'
     or new.core is distinct from old.core or new.label is distinct from old.label
     or new.slug is distinct from old.slug then
    raise exception 'Only team members signed in as themselves can change a pitch''s details.' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------- pin search_path ----------
alter function public.touch_updated_at() set search_path = public;
alter function public.touch_property() set search_path = public;
alter function public.stamp_row() set search_path = public;
alter function public.documents_version() set search_path = public;
alter function public.piece_label(text) set search_path = public;
alter function public.asana_field_of(text) set search_path = public;
alter function public.fact_empty(jsonb) set search_path = public;
alter function public.fact_num(jsonb) set search_path = public;
alter function public.fact_same(jsonb, jsonb) set search_path = public;
alter function public.fact_entry_counts(text, text, jsonb, jsonb) set search_path = public;
alter function public.cheat_sheet_market(text) set search_path = public;

-- ---------- functions only a trigger (or a policy) runs ----------
-- a trigger still fires without this privilege (queue_asana_write is the same, 0034)
revoke execute on function public.folder_requests_stamp() from public, anon, authenticated;
revoke execute on function public.match_claims_stamp() from public, anon, authenticated;
revoke execute on function public.piece_requests_stamp() from public, anon, authenticated;
-- every policy is `to authenticated`, so none runs is_member() for an anonymous visitor, and no page calls it before sign-in
revoke execute on function public.is_member() from public, anon;
grant  execute on function public.is_member() to authenticated;

-- ---------- comments that were no longer true ----------
comment on table public.buildings is 'NYC buildings (0025): the facts every unit in one shares. The desktop helper writes them; the owner, admins and ops managers also save a building''s facts through save_building() (0028, 0031), which logs each change in building_changes.';
comment on column public.members.markets is 'The states this person works (0034). null = no own state set: every state for owner, admin and marketing (by role), no deals for ops or team. When set, market is kept equal to its first state (0099).';

-- ---------- members.market is markets[1] ----------
create or replace function public.keep_market_first() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.markets is not null then new.market := new.markets[1]; end if;
  return new;
end $$;

drop trigger if exists members_market_first on public.members;
create trigger members_market_first before insert or update on public.members
  for each row execute function public.keep_market_first();
drop trigger if exists invites_market_first on public.invites;
create trigger invites_market_first before insert or update on public.invites
  for each row execute function public.keep_market_first();

-- sync_runs: one more kind, 'usage': the helper writes a row when its questions to Claude stop for the day
-- (the daily limit, or Claude's side turning them down; helper/usage.js). The Errors page shows it to the owner.
alter table public.sync_runs drop constraint if exists sync_runs_kind_check;
alter table public.sync_runs add constraint sync_runs_kind_check
  check (kind in ('de', 'asana', 'people', 'budget', 'scan', 'backup', 'pdf', 'seed', 'events', 'usage'));

-- once: put right any row whose market is not its first state (the trigger does the fix)
update public.members set markets = markets where markets is not null and market is distinct from markets[1];
update public.invites set markets = markets where markets is not null and market is distinct from markets[1];
