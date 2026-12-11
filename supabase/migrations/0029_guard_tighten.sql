-- ============================================================
-- 0029 — GUARD TIGHTENED (stage 5 follow-up; three review findings, Matt 12-11)
--
--   queue_asana_write       0028's, except a write is queued only when the change row's user_id is an active
--                           owner, admin, ops manager or the shared sign-in (the roles that may write facts, less
--                           the helper), or when there is no user_id and nobody is signed in (owner SQL). Before,
--                           any member could insert a changes row (source 'Matt', field agentIds, zip, county...
--                           and a property_id) and the security definer trigger queued an Asana write for it.
--   guard_property_facts    0028's, except
--                             (d) compares the Elliman and Asana entries exactly (is distinct from), not with
--                                 fact_same, so Elliman's 0 can no longer be changed to '' (or back);
--                             (b) picks its target from the Elliman and Asana entries only; where neither counts
--                                 (half baths follow baths) the target is the highest-ranked form, doc or legacy
--                                 entry of the OLD record, so a caller's own forged entries can't become the target.
--                           The Clear path (a Matt entry removed, the value back to the next entry down) is unchanged.
--
-- Matt, 12-11. Needs 0028. Safe to run more than once. Back up first (node helper/backup.js).
-- The way back is supabase/undo/0029_undo.sql (owner SQL, never a script; not applied by any run).
-- ============================================================

-- ---------- who may queue an Asana write ----------
create or replace function public.queue_asana_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_gid text; v_af text;
begin
  if new.source <> 'Matt' or new.property_id is null or new.field is null then return new; end if;
  -- Only an owner, admin, ops manager or the shared sign-in (the roles may_edit_facts() lets write facts, less the
  -- helper) may queue a write: a marketing or team member can insert a changes row (RLS: any member, own user_id) and
  -- must not be able to reach Asana through this security definer trigger. A row with no user_id is SQL run with
  -- nobody signed in (the owner in the SQL editor): it still queues. A signed-in caller with no user_id cannot exist
  -- (the insert policy needs user_id = auth.uid()), but would not queue here.
  if new.user_id is null then
    if auth.uid() is not null then return new; end if;
  elsif not exists (select 1 from public.members where user_id = new.user_id and active
                      and role in ('owner', 'admin', 'ops', 'shared')) then
    return new;
  end if;
  -- a cleared value leaves Asana's as it is
  if new.new_value is null or new.new_value = 'null'::jsonb then return new; end if;
  -- ...and so does an emptied agents list (the Point Person keeps what it holds)
  if new.field = 'agentIds' and jsonb_typeof(new.new_value) = 'array' and jsonb_array_length(new.new_value) = 0 then return new; end if;
  v_af := public.asana_field_of(new.field);
  if v_af is null then return new; end if;
  select asana_gid into v_gid from public.properties where id = new.property_id;
  if v_gid is null or v_gid = '' then return new; end if;
  -- a newer edit of the same field replaces one still waiting
  delete from public.asana_writes where property_id = new.property_id and field = new.field and status = 'waiting';
  insert into public.asana_writes (property_id, change_id, task_gid, field, asana_field, value, asked_by)
    values (new.property_id, new.id, v_gid, new.field, v_af, new.new_value, new.asked_by);
  return new;
end $$;
revoke execute on function public.queue_asana_write() from public, anon, authenticated;

-- ---------- the guard ----------
create or replace function public.guard_property_facts() returns trigger
language plpgsql set search_path = public as $$
declare
  v_keys text[] := array['price', 'originalPrice', 'beds', 'baths', 'halfBaths', 'sqft', 'description'];
  k text; src text;
  nby jsonb; oby jsonb; nbaths jsonb; obaths jsonb; nv jsonb; ov jsonb; tgt jsonb;
  v_feed boolean; v_found boolean;
begin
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
