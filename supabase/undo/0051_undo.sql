-- ============================================================
-- 0051 UNDO — the way back from 0051 (a listing's dates, zip and Elliman link put right in Asana)
--
--   Takes ask_fix() away, fails every edit still waiting (nothing was sent for it), puts queue_asana_write (0034), save_job (0036)
--   and guard_property_facts (0029) back word for word, and drops asana_writes.seen. Finished rows stay as history.
--   First delete fix-write.json from the desktop app's home, and wait for its next minute: the buttons go and nothing new starts. Run this
--   BEFORE the code is reverted, so the older buttons never meet the newer rules.
--   Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in supabase/undo/, not
--   supabase/migrations/, so no numbered run applies it. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================

drop function if exists public.ask_fix(uuid, jsonb);
update public.asana_writes set status = 'failed', error = 'this is switched off right now. Change it in Asana', done_at = now()
 where field = 'fix' and status = 'waiting';

create or replace function public.queue_asana_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_gid text; v_af text;
begin
  if new.source <> 'Matt' or new.property_id is null or new.field is null then return new; end if;
  -- Only an owner, admin or ops manager (the roles may_edit_facts() lets write facts, less the helper) may queue
  -- a write: any other member must not be able to reach Asana through this security definer trigger. A row with
  -- no user_id is SQL run with nobody signed in (the owner in the SQL editor): it still queues. A signed-in
  -- caller with no user_id cannot exist (the insert policy needs user_id = auth.uid()), but would not queue here.
  if new.user_id is null then
    if auth.uid() is not null then return new; end if;
  elsif not exists (select 1 from public.members where user_id = new.user_id and active
                      and role in ('owner', 'admin', 'ops')) then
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

create or replace function public.save_job(p_table text, p_id uuid, p_version integer,
                                           p_set jsonb, p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_role    text;
  v_name    text;
  v_allowed text[];
  v_owner   text;
  v_key     text;
  v_val     jsonb;
  v_chg     jsonb;
  v_sets    text[] := '{}';
  v_cur     public.properties%rowtype;
  v_snap    jsonb;
  v_to      text;
  v_row     jsonb;
  v_set     jsonb := coalesce(p_set, '{}'::jsonb);
  v_changes jsonb := coalesce(p_changes, '[]'::jsonb);
begin
  if p_table = 'properties' then
    v_allowed := array['core', 'extras', 'details_doc', 'photo_hero', 'photo_order', 'stage'];
    v_owner := 'property_id';
  elsif p_table = 'pitches' then
    v_allowed := array['core'];
    v_owner := 'pitch_id';
  elsif p_table = 'dev_projects' then
    v_allowed := array['milestones', 'archived', 'facts', 'status'];   -- 0036: facts and status, the owner's alone
    v_owner := 'dev_project_id';
  else
    raise exception 'bad table';
  end if;

  select role, name into v_role, v_name from public.members where user_id = auth.uid() and active;
  if v_role is null then raise exception 'not allowed'; end if;

  if v_role in ('admin', 'ops') or (p_table <> 'properties' and v_role in ('marketing', 'team')) then
    -- an admin or an ops manager (0020) writes a listing's facts (core) and notes; marketing and team
    -- keep 0021's rights on a pitch (decision 43 names facts on deals only); the stage, photos, the
    -- details doc and a development's milestones stay the owner's
    if p_table = 'dev_projects' and v_set <> '{}'::jsonb then raise exception 'not allowed'; end if;
    for v_key in select jsonb_object_keys(v_set) loop
      if v_key <> 'core' then raise exception 'not allowed'; end if;
    end loop;
  elsif v_role <> 'owner' then
    -- anyone else (marketing and team on a listing, the shared sign-in): a note only (no fact, no field, no values)
    if v_set <> '{}'::jsonb then raise exception 'not allowed'; end if;
    for v_chg in select * from jsonb_array_elements(v_changes) loop
      if jsonb_typeof(v_chg) <> 'object'
         or coalesce(btrim(v_chg ->> 'note'), '') = ''
         or v_chg ?| array['field', 'old_value', 'new_value', 'no_rebuild'] then
        raise exception 'not allowed';
      end if;
    end loop;
  end if;

  for v_key in select jsonb_object_keys(v_set) loop
    if not (v_key = any (v_allowed)) then raise exception 'bad key %', v_key; end if;
  end loop;

  if v_set <> '{}'::jsonb then
    -- the row as the page loaded it, before any other rule: a stale save is a conflict
    execute format('select to_jsonb(t) from public.%I t where id = $1 and version = $2', p_table)
      into v_row using p_id, p_version;
    if v_row is null then
      raise exception 'conflict' using errcode = 'P0001';
    end if;

    for v_key, v_val in select * from jsonb_each(v_set) loop
      if p_table = 'properties' and v_key = 'stage' then
        select * into v_cur from public.properties where id = p_id;
        v_to := v_val #>> '{}';
        v_snap := coalesce(v_cur.asana, '{}'::jsonb);
        if v_to = 'Archived' then
          v_sets := v_sets || format('stage = %L, stage_source = %L', 'Archived', 'Matt');
        elsif v_cur.stage = 'Archived'
              and v_to = coalesce(nullif(v_snap ->> 'stageFromStatus', ''), nullif(v_snap ->> 'stageFromSection', ''), 'Prep') then
          v_sets := v_sets || format('stage = %L, stage_source = %L', v_to, 'Asana');
        else
          raise exception 'bad stage %', v_to;
        end if;
      elsif p_table = 'dev_projects' and v_key = 'archived' then
        -- 0018: true archives the development (now), false brings it back
        if jsonb_typeof(v_val) <> 'boolean' then raise exception 'bad archived'; end if;
        v_sets := v_sets || case when (v_val #>> '{}')::boolean then 'archived_at = now()' else 'archived_at = null' end;
      else
        v_sets := v_sets || format('%I = (jsonb_populate_record(null::public.%I, jsonb_build_object(%L, %L::jsonb))).%I',
                                   v_key, p_table, v_key, v_val::text, v_key);
      end if;
    end loop;

    execute format('update public.%I t set %s where id = $1 and version = $2 returning to_jsonb(t)',
                   p_table, array_to_string(v_sets, ', '))
      into v_row using p_id, p_version;
    if v_row is null then
      raise exception 'conflict' using errcode = 'P0001';
    end if;
  else
    execute format('select to_jsonb(t) from public.%I t where id = $1', p_table) into v_row using p_id;
    if v_row is null then raise exception 'conflict' using errcode = 'P0001'; end if;
  end if;

  for v_chg in select * from jsonb_array_elements(v_changes) loop
    -- who: the page's name for them, else the signed-in member's (0021)
    execute format('insert into public.changes (%I, field, old_value, new_value, note, asked_by, no_rebuild, source, user_id)
                    values ($1, $2, $3, $4, $5, $6, $7, ''Matt'', $8)', v_owner)
      using p_id, v_chg ->> 'field', v_chg -> 'old_value', v_chg -> 'new_value', v_chg ->> 'note',
            coalesce(v_chg ->> 'asked_by', v_name), coalesce((v_chg ->> 'no_rebuild')::boolean, false), auth.uid();
    -- "Typo, no rebuild" (0009, S16; 0010 for a pitch's pieces too): the printed pieces take the
    -- new value, so none goes stale
    if p_table in ('properties', 'pitches') and coalesce((v_chg ->> 'no_rebuild')::boolean, false)
       and coalesce(v_chg ->> 'field', '') <> '' then
      execute format('update public.documents
                         set built_from = jsonb_set(built_from, array[''facts'', $2], coalesce($3, ''null''::jsonb))
                       where %I = $1 and built_from -> ''facts'' ? $2', v_owner)
        using p_id, v_chg ->> 'field', v_chg -> 'new_value';
    end if;
  end loop;

  return v_row;
end $$;
revoke execute on function public.save_job(text, uuid, integer, jsonb, jsonb) from public, anon;
grant  execute on function public.save_job(text, uuid, integer, jsonb, jsonb) to authenticated;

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

alter table public.asana_writes drop column if exists seen;
