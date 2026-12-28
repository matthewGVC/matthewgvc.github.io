-- ============================================================
-- 0059: THE REST OF THE PAGES' RULES, KEPT BY THE DATABASE TOO (access check, 2026-12-27). Follows 0058.
--
-- Nothing here changes what a page shows or offers, but for one button that never worked:
--
--   guard_property_facts()   0051's, with one thing added: "Unlink from Elliman" may take Elliman's own values away with the link. It was
--                            refused to everyone, the owner too, on any listing whose facts came from Elliman.
--   who adds a row           a listing, a pitch or a development is added by the desktop app or the owner. Nobody else's page adds
--                            one: "Add a place", "start a listing" and "start a development" all ask the desktop app.
--   guard_pitch_writes()     on pitches, what guard_member_writes() is on listings: only the columns the pages change, and an ops manager
--                            or an agent only in their own markets.
--   guard_match_writes()     Errors: what the check found is the desktop app's to write; a person changes only what is dismissed. An ops manager
--                            still does so on every state's developments (Matt, 2026-12-14: "yes ops should see errors for other states devs").
--   guard_ops_market()       an ops manager's sellers, building facts, StreetEasy links, showings and feedback: their own markets only.
--   Google's permission      a person's kept Drive permission goes when they are taken off the team, or given a role that has none.
--   the history              a line naming a development's budget sheet is for those who may read budgets; an agent adds a note only to a job
--                            they may open.
--   the calendar             an agent reads a showing tied to no listing when it is in their own markets or names them (the Overview's next two weeks),
--                            and its feedback.
--   table rights             nobody signed in, or out, may empty a table: no page does.
--
-- Needs 0058. Safe to run more than once. The way back is supabase/undo/0059_undo.sql. Back up first (node helper/backup.js).
-- ============================================================

-- ---------- unlink from Elliman ----------
create or replace function public.guard_property_facts() returns trigger
language plpgsql set search_path = public as $$
declare
  v_keys text[] := array['price', 'originalPrice', 'beds', 'baths', 'halfBaths', 'sqft', 'description'];
  k text; src text;
  nby jsonb; oby jsonb; nbaths jsonb; obaths jsonb; nv jsonb; ov jsonb; tgt jsonb;
  v_feed boolean; v_found boolean; v_untie boolean := false;
begin
  -- 0051: the listing's market and its copy of the Asana task are what the rules above it are judged by, so only the owner, the desktop
  -- app and SQL run with nobody signed in may set or change them
  if auth.uid() is not null and coalesce(public.member_role(), '') not in ('owner', 'helper')
     and ((tg_op = 'INSERT' and (new.market is not null or new.asana is not null))
       or (tg_op = 'UPDATE' and (new.market is distinct from old.market or new.asana is distinct from old.asana))) then
    raise exception 'A listing''s market and its Asana record come from Asana and can''t be changed here.' using errcode = '42501';
  end if;
  if not public.may_edit_facts() then
    if tg_op = 'INSERT'
       or new.core is distinct from old.core or new.label is distinct from old.label
       or new.slug is distinct from old.slug or new.extras is distinct from old.extras
       or new.details_doc is distinct from old.details_doc or new.stage is distinct from old.stage
       or new.de_listing_id is distinct from old.de_listing_id or new.asana_gid is distinct from old.asana_gid then
      raise exception 'Only the owner, admins and ops managers can change a listing''s details.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- the read-only seven (decision 42): not for the helper (the Elliman and Asana syncs) nor for SQL
  -- run with nobody signed in; not on INSERT (a new listing's first values)
  if tg_op = 'UPDATE' and auth.uid() is not null and coalesce(public.member_role(), '') <> 'helper'
     and new.core is distinct from old.core then
    nbaths := new.core #> '{facts,baths,bySource}';
    obaths := old.core #> '{facts,baths,bySource}';
    -- 0059: "Unlink from Elliman" (match-link.js untie): the link and all Elliman said go together
    v_untie := old.de_listing_id is not null and new.de_listing_id is null and new.de is null and new.de_status is null and new.de_stage is null;
    foreach k in array v_keys loop
      nv  := new.core -> k;                      ov  := old.core -> k;
      nby := new.core #> array['facts', k, 'bySource'];
      oby := old.core #> array['facts', k, 'bySource'];

      -- (a) a Matt entry may not be added or changed (removing one, a Clear, is allowed)
      if not public.fact_empty(nby -> 'Matt') and not public.fact_same(nby -> 'Matt', oby -> 'Matt') then
        raise exception 'Price, beds, baths, size and the description come from Elliman and Asana and can''t be changed here.' using errcode = '42501';
      end if;

      -- 0059: on an unlink, Elliman's entry may go (only go), and the fact then shows the next entry down the page's own order
      -- (RANK in job-facts.js), which the old record already held, or nothing when there is none
      if v_untie and (oby -> 'DE') is not null and (nby -> 'DE') is null and (nby -> 'Asana') is not distinct from (oby -> 'Asana') then
        if not public.fact_same(nv, ov) or (nv is null) <> (ov is null) then
          tgt := null;
          foreach src in array array['Matt', 'Asana', 'form', 'doc', 'legacy'] loop
            if coalesce(oby -> src, 'null'::jsonb) not in ('null'::jsonb, '""'::jsonb) then tgt := oby -> src; exit; end if;
          end loop;
          if not public.fact_same(nv, tgt) then
            raise exception 'Price, beds, baths, size and the description come from Elliman and Asana and can''t be changed here.' using errcode = '42501';
          end if;
        end if;
        continue;
      end if;

      -- (d) the Elliman and Asana entries are the feeds' own: only the helper writes them. Without this a
      -- caller could forge bySource.DE beside core.<fact>, or delete both so the fact looks library-only.
      -- Compared exactly, not with fact_same: under fact_same '' equals 0, so a caller could turn Elliman's 0 into ''.
      -- A key missing on both sides is the same (a SQL null on both).
      if (nby -> 'DE') is distinct from (oby -> 'DE') or (nby -> 'Asana') is distinct from (oby -> 'Asana') then
        raise exception 'Price, beds, baths, size and the description come from Elliman and Asana and can''t be changed here.' using errcode = '42501';
      end if;

      -- (c) library-only: neither the new nor the old record holds an Elliman or Asana value for the
      -- fact (for half baths, nor for baths): its own first-hand value, free to correct
      v_feed := public.fact_entry_counts(k, 'DE', nby, nbaths) or public.fact_entry_counts(k, 'Asana', nby, nbaths)
             or public.fact_entry_counts(k, 'DE', oby, obaths) or public.fact_entry_counts(k, 'Asana', oby, obaths);
      if k = 'halfBaths' then
        v_feed := v_feed
               or public.fact_entry_counts('baths', 'DE', nbaths, nbaths) or public.fact_entry_counts('baths', 'Asana', nbaths, nbaths)
               or public.fact_entry_counts('baths', 'DE', obaths, obaths) or public.fact_entry_counts('baths', 'Asana', obaths, obaths);
      end if;

      -- (b) core.<fact> may only move to the highest-ranked counting entry of Elliman and Asana. When neither counts for
      -- this key (half baths follow baths), only to the highest-ranked form, doc or legacy entry of the OLD record, which
      -- the caller cannot have forged. (The Elliman and Asana entries are the same in both records here, by (d).)
      if v_feed and not public.fact_same(nv, ov) then
        v_found := false;
        foreach src in array array['DE', 'Asana'] loop
          if public.fact_entry_counts(k, src, nby, nbaths) then tgt := nby -> src; v_found := true; exit; end if;
        end loop;
        if not v_found then
          foreach src in array array['form', 'doc', 'legacy'] loop
            if public.fact_entry_counts(k, src, oby, obaths) then tgt := oby -> src; v_found := true; exit; end if;
          end loop;
        end if;
        if not v_found or not public.fact_same(nv, tgt) then
          raise exception 'Price, beds, baths, size and the description come from Elliman and Asana and can''t be changed here.' using errcode = '42501';
        end if;
      end if;
    end loop;
  end if;
  return new;
end $$;

-- ---------- who adds a row ----------
drop policy if exists "members add properties" on public.properties;
create policy "members add properties" on public.properties for insert to authenticated with check (public.member_role() in ('owner', 'helper'));
drop policy if exists "members add pitches" on public.pitches;
create policy "members add pitches" on public.pitches for insert to authenticated with check (public.member_role() in ('owner', 'helper'));
drop policy if exists "members add dev projects" on public.dev_projects;
create policy "members add dev projects" on public.dev_projects for insert to authenticated with check (public.member_role() in ('owner', 'helper'));

-- ---------- pitches ----------
create or replace function public.guard_pitch_writes() returns trigger
language plpgsql set search_path = public as $$
declare
  v_role text; v_may text[] := '{}'; v_new jsonb; v_old jsonb; v_key text;
begin
  if auth.uid() is null then return new; end if;
  v_role := coalesce(public.member_role(), '');
  if v_role in ('owner', 'helper') then return new; end if;
  if v_role in ('admin', 'marketing', 'ops') then v_may := array['core', 'drive_folder', 'folder_state'];   -- (a folder link: guard_drive_folder says who)
  elsif v_role = 'team' then v_may := array['core']; end if;
  v_new := to_jsonb(new) - 'updated_at' - 'updated_by' - 'version';
  v_old := to_jsonb(old) - 'updated_at' - 'updated_by' - 'version';
  for v_key in select jsonb_object_keys(v_new) loop
    if (v_new -> v_key) is distinct from (v_old -> v_key) and not (v_key = any (v_may)) then
      raise exception 'You can''t change this from here.' using errcode = '42501';
    end if;
  end loop;
  if v_role in ('ops', 'team') and v_new is distinct from v_old and (old.market = any (public.my_markets())) is not true then
    raise exception 'This pitch is in another market.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists pitches_member on public.pitches;
create trigger pitches_member before update on public.pitches for each row execute function public.guard_pitch_writes();

-- ---------- a kept Google permission goes with the place on the team ----------
-- (the roles are the drive-token function's ROLES)
create or replace function public.drop_google_token() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then delete from public.google_tokens where user_id = old.user_id; return old; end if;
  if new.active is not true or new.role is null or new.role not in ('owner', 'admin', 'marketing', 'ops', 'team') then
    delete from public.google_tokens where user_id = new.user_id;
  end if;
  return new;
end $$;
revoke execute on function public.drop_google_token() from public, anon, authenticated;
drop trigger if exists members_google_token on public.members;
create trigger members_google_token after update or delete on public.members for each row execute function public.drop_google_token();

-- ---------- Errors: only what is dismissed ----------
-- (the lines carry words, days and a folder's address that other people read, and that "Make its folder" uses as they are)
create or replace function public.guard_match_writes() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or new.match is not distinct from old.match or coalesce(public.member_role(), '') in ('owner', 'helper') then return new; end if;
  if jsonb_typeof(new.match) is distinct from 'object' or jsonb_typeof(coalesce(new.match -> 'dismissed', '{}'::jsonb)) <> 'object'
     or (new.match - 'dismissed') is distinct from (case when jsonb_typeof(old.match) = 'object' then old.match - 'dismissed' else '{}'::jsonb end) then
    raise exception 'You can dismiss a line here, not change it.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists properties_match on public.properties;
create trigger properties_match before update on public.properties for each row execute function public.guard_match_writes();
drop trigger if exists dev_projects_match on public.dev_projects;
create trigger dev_projects_match before update on public.dev_projects for each row execute function public.guard_match_writes();

-- ---------- an ops manager's own markets ----------
-- (a trigger, so it holds whichever function or request does the writing: auth.uid() is still the person's inside one)
create or replace function public.guard_ops_market() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_mine boolean; v_row jsonb;
begin
  if auth.uid() is not null and public.member_role() = 'ops' then
    foreach v_row in array array[case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end] loop
      continue when v_row is null;
      if tg_table_name = 'buildings' then v_mine := (v_row ->> 'market') = any (public.my_markets());
      elsif v_row ->> 'property_id' is null then
        -- a showing tied to nothing yet, or what was said about one: the showing's own market, when it has one
        select coalesce(bool_and(e.market is null or e.market = any (public.my_markets())), true) into v_mine
          from public.calendar_events e where e.event_key = v_row ->> 'event_key';
      else select p.market = any (public.my_markets()) into v_mine from public.properties p where p.id = (v_row ->> 'property_id')::uuid; end if;
      if v_mine is not true then raise exception 'This is in another market.' using errcode = '42501'; end if;
    end loop;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function public.guard_ops_market() from public, anon, authenticated;
drop trigger if exists buildings_ops_market on public.buildings;
create trigger buildings_ops_market before insert or update or delete on public.buildings for each row execute function public.guard_ops_market();
drop trigger if exists deal_sellers_ops_market on public.deal_sellers;
create trigger deal_sellers_ops_market before insert or update or delete on public.deal_sellers for each row execute function public.guard_ops_market();
drop trigger if exists streeteasy_ops_market on public.streeteasy;
create trigger streeteasy_ops_market before insert or update or delete on public.streeteasy for each row execute function public.guard_ops_market();
drop trigger if exists calendar_events_ops_market on public.calendar_events;
create trigger calendar_events_ops_market before update on public.calendar_events for each row execute function public.guard_ops_market();
drop trigger if exists typed_showings_ops_market on public.typed_showings;
create trigger typed_showings_ops_market before insert on public.typed_showings for each row execute function public.guard_ops_market();
drop trigger if exists showing_feedback_ops_market on public.showing_feedback;
create trigger showing_feedback_ops_market before insert on public.showing_feedback for each row execute function public.guard_ops_market();

-- ---------- the history ----------
drop policy if exists "budget lines for budget readers" on public.changes;
create policy "budget lines for budget readers" on public.changes as restrictive for select to authenticated
  using (field is distinct from 'budget_sheet' or (select public.may_read_budgets()));
drop policy if exists "agents add to their own" on public.changes;
create policy "agents add to their own" on public.changes as restrictive for insert to authenticated
  with check ((select public.member_role()) <> 'team'
    or ((property_id is null or property_id in (select p.id from public.properties p)) and (pitch_id is null or pitch_id in (select q.id from public.pitches q))));

-- ---------- the calendar ----------
drop policy if exists "agents read their own" on public.calendar_events;
create policy "agents read their own" on public.calendar_events as restrictive for select to authenticated
  using ((select public.member_role()) <> 'team' or property_id in (select p.id from public.properties p)
    or (property_id is null and (market = any ((select public.my_markets())::text[]) or (select public.my_roster_id()) = any (agent_ids))));
drop policy if exists "agents read their own" on public.showing_feedback;
create policy "agents read their own" on public.showing_feedback as restrictive for select to authenticated
  using ((select public.member_role()) <> 'team' or property_id in (select p.id from public.properties p)
    or (property_id is null and event_key in (select e.event_key from public.calendar_events e)));

-- ---------- table rights ----------
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;
