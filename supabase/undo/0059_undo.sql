-- ============================================================
-- 0059 UNDO: 0058's and 0051's rules again. "Unlink from Elliman" is refused once more on a listing whose facts came from Elliman. No row changes.
-- Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================
create or replace function public.guard_property_facts() returns trigger
language plpgsql set search_path = public as $$
declare
  v_keys text[] := array['price', 'originalPrice', 'beds', 'baths', 'halfBaths', 'sqft', 'description'];
  k text; src text;
  nby jsonb; oby jsonb; nbaths jsonb; obaths jsonb; nv jsonb; ov jsonb; tgt jsonb;
  v_feed boolean; v_found boolean;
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
    foreach k in array v_keys loop
      nv  := new.core -> k;                      ov  := old.core -> k;
      nby := new.core #> array['facts', k, 'bySource'];
      oby := old.core #> array['facts', k, 'bySource'];

      -- (a) a Matt entry may not be added or changed (removing one, a Clear, is allowed)
      if not public.fact_empty(nby -> 'Matt') and not public.fact_same(nby -> 'Matt', oby -> 'Matt') then
        raise exception 'Price, beds, baths, size and the description come from Elliman and Asana and can''t be changed here.' using errcode = '42501';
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

drop policy if exists "members add properties" on public.properties;
create policy "members add properties" on public.properties for insert to authenticated
  with check (public.is_member() and public.member_role() <> 'shared');
drop policy if exists "members add pitches" on public.pitches;
create policy "members add pitches" on public.pitches for insert to authenticated
  with check (public.is_member() and public.member_role() <> 'shared');
drop policy if exists "members add dev projects" on public.dev_projects;
create policy "members add dev projects" on public.dev_projects for insert to authenticated
  with check (public.is_member() and public.member_role() <> 'shared');

drop trigger if exists members_google_token on public.members;
drop function if exists public.drop_google_token();
drop trigger if exists properties_match on public.properties;
drop trigger if exists dev_projects_match on public.dev_projects;
drop function if exists public.guard_match_writes();
drop trigger if exists pitches_member on public.pitches;
drop function if exists public.guard_pitch_writes();
drop trigger if exists buildings_ops_market on public.buildings;
drop trigger if exists deal_sellers_ops_market on public.deal_sellers;
drop trigger if exists streeteasy_ops_market on public.streeteasy;
drop trigger if exists calendar_events_ops_market on public.calendar_events;
drop trigger if exists typed_showings_ops_market on public.typed_showings;
drop trigger if exists showing_feedback_ops_market on public.showing_feedback;
drop function if exists public.guard_ops_market();
drop policy if exists "budget lines for budget readers" on public.changes;
drop policy if exists "agents add to their own" on public.changes;

-- 0058's read rule for these two
do $$
declare t text;
begin
  foreach t in array array['calendar_events', 'showing_feedback'] loop
    execute format('drop policy if exists "agents read their own" on public.%I', t);
    execute format('create policy "agents read their own" on public.%I as restrictive for select to authenticated using ((select public.member_role()) <> ''team''
      or ((property_id is null or property_id in (select p.id from public.properties p))))', t);
  end loop;
end $$;
-- (the table rights stay off: no page or script ever used them)
