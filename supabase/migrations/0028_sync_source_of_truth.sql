-- ============================================================
-- 0028 — SYNC AND SOURCE OF TRUTH (stage 5; decisions 39-43, Matt 12-11)
--
--   Part A: who may write, what is read-only, what goes to Asana
--     may_edit_facts()        now owner, admin, ops, helper and shared (0020 had marketing and
--                             team as well): decision 43, "owner, admin and ops edit; marketing
--                             and team read". 'shared' stays while the shared sign-in is on.
--     may_edit_pitch_facts()  0020's list, unchanged (owner, admin, marketing, ops, team, helper,
--                             shared): decision 43 names facts on deals, not pitches, so a pitch
--                             keeps its writers; guard_pitch_facts uses it, nothing else differs.
--     guard_property_facts    0014's guard with the new sentence, and the read-only rule (decision
--                             42): price, original price, beds, baths, half baths, sq ft and the
--                             description come from Elliman and Asana. On UPDATE, for everyone but
--                             the helper and SQL run with nobody signed in, core.<fact> may only
--                             move to the value Elliman (then Asana, form, doc, legacy) holds, a
--                             Matt entry may not be added or changed, and a fact for which neither
--                             Elliman nor Asana holds a value is the listing's own first-hand value
--                             (library-only) and may still be corrected. An INSERT (a new listing's
--                             first values) is not checked. One rule for every route: save_job runs
--                             it as the caller, and so does every tool's direct write.
--     fact_same(a, b)         "the same value, not the same bytes": null, an absent key, '' and
--                             whitespace are one empty; a number and its numeric text are one value;
--                             '' and the number 0 are one value (a studio's beds a tool sent as '').
--                             (fact_empty, fact_num and fact_entry_counts are its helpers.)
--     save_job                0021's, except a listing's core is the owner's, an admin's and an ops
--                             manager's; marketing and team add notes only. Pitches and developments
--                             keep 0021's roles.
--     asana_field_of          price, original price, sq ft and the description are no longer
--                             written to Asana (read-only now); agentIds goes to the Point Person.
--     queue_asana_write       0021's, except an agentIds change to an empty list queues nothing.
--
--   Part B: a building's facts
--     buildings.version       the page's stale-save check (the helper's inserts need not send it).
--     building_changes        who changed which building fact, when (changes needs exactly one of
--                             property, pitch or development, so a building has its own log).
--     save_building()         owner, admin and ops write a building's facts; logged.
--
-- Matt, 12-11. Needs 0027. Safe to run more than once. Back up first (node helper/backup.js).
-- The way back is supabase/undo/0028_undo.sql (owner SQL, never a script; not applied by any run).
-- ============================================================

-- ---------- part A: who may write ----------
create or replace function public.may_edit_facts() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'ops', 'helper', 'shared'))
$$;
revoke execute on function public.may_edit_facts() from public, anon;
grant  execute on function public.may_edit_facts() to authenticated;

-- a pitch keeps today's writers (0020's may_edit_facts, copied)
create or replace function public.may_edit_pitch_facts() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper', 'shared'))
$$;
revoke execute on function public.may_edit_pitch_facts() from public, anon;
grant  execute on function public.may_edit_pitch_facts() to authenticated;

-- ---------- the same value, not the same bytes ----------
-- empty: null, an absent key, '' or whitespace
create or replace function public.fact_empty(a jsonb) returns boolean
language sql immutable as $f$
  select a is null or a = 'null'::jsonb
      or (jsonb_typeof(a) = 'string' and (a #>> '{}') ~ '^\s*$')
$f$;

-- a number, or text that is one once spaces, commas and $ are taken out; else null
create or replace function public.fact_num(a jsonb) returns numeric
language plpgsql immutable as $f$
declare s text;
begin
  if a is null then return null; end if;
  if jsonb_typeof(a) = 'number' then return (a #>> '{}')::numeric; end if;
  if jsonb_typeof(a) <> 'string' then return null; end if;
  s := regexp_replace(a #>> '{}', '[\s,$]', '', 'g');
  if s ~ '^-?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' then return s::numeric; end if;
  return null;
end $f$;

-- the same JS rule, GVC_FACTS.factSame (assets/js/job-facts.js); both run one table of pairs
create or replace function public.fact_same(a jsonb, b jsonb) returns boolean
language sql immutable as $f$
  select case
    when public.fact_empty(a) and public.fact_empty(b) then true
    -- '' (or whitespace) beside the number 0: a studio's beds that a tool round-tripped as ''
    -- (the zero may be the number or numeric text: '' against '0' is the same, as in JS)
    when jsonb_typeof(a) = 'string' and public.fact_empty(a) and public.fact_num(b) = 0 then true
    when jsonb_typeof(b) = 'string' and public.fact_empty(b) and public.fact_num(a) = 0 then true
    when public.fact_num(a) is not null and public.fact_num(b) is not null then public.fact_num(a) = public.fact_num(b)
    else coalesce(a = b, false)
  end
$f$;

-- Does the source's entry in a fact record's bySource count as a value? Not when it is empty, nor
-- (sq ft and baths) when it is a zero: Elliman's 0 means "not known" on a co-op (the SQL twin of
-- deBlank, job-facts.js), so the next entry down is the one that counts. Half baths: Elliman's 0
-- is skipped too while its baths entry is empty or 0 (Elliman stores a half baths 0 beside a
-- blank baths 0). p_baths_by is the same record's baths bySource.
create or replace function public.fact_entry_counts(p_key text, p_src text, p_by jsonb, p_baths_by jsonb) returns boolean
language sql immutable as $f$
  select case
    when p_by is null or public.fact_empty(p_by -> p_src) then false
    when p_key in ('sqft', 'baths') and public.fact_num(p_by -> p_src) = 0 then false
    when p_key = 'halfBaths' and p_src = 'DE' and public.fact_num(p_by -> 'DE') = 0
         and (public.fact_empty(p_baths_by -> 'DE') or public.fact_num(p_baths_by -> 'DE') = 0) then false
    else true
  end
$f$;

-- ---------- the guard: who may write a listing's facts, and the read-only seven ----------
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
      if not public.fact_same(nby -> 'DE', oby -> 'DE') or not public.fact_same(nby -> 'Asana', oby -> 'Asana') then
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

      -- (b) core.<fact> may only move to the highest-ranked non-Matt entry (Elliman, Asana, form, doc, legacy)
      if v_feed and not public.fact_same(nv, ov) then
        v_found := false;
        foreach src in array array['DE', 'Asana', 'form', 'doc', 'legacy'] loop
          if public.fact_entry_counts(k, src, nby, nbaths) then tgt := nby -> src; v_found := true; exit; end if;
        end loop;
        if not v_found or not public.fact_same(nv, tgt) then
          raise exception 'Price, beds, baths, size and the description come from Elliman and Asana and can''t be changed here.' using errcode = '42501';
        end if;
      end if;
    end loop;
  end if;
  return new;
end $$;

-- a pitch keeps its writers and its rule: 0014's guard, calling may_edit_pitch_facts()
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

drop trigger if exists properties_facts on public.properties;
create trigger properties_facts before insert or update on public.properties
  for each row execute function public.guard_property_facts();
drop trigger if exists pitches_facts on public.pitches;
create trigger pitches_facts before insert or update on public.pitches
  for each row execute function public.guard_pitch_facts();

-- ---------- save_job: a listing's core is the owner's, an admin's and an ops manager's ----------
-- (0021's, copied; the read-only rule is the guard above, fired by the update as the caller)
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
    v_allowed := array['milestones', 'archived'];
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

-- ---------- what goes to Asana ----------
-- the workspace's fact → the Asana field it writes (asana-map.js reads the same fields). The price,
-- original price, sq ft and description are read-only now (they come from Elliman and Asana), so
-- they are not written; the agents go to the Point Person. helper/asana-write.js FIELDS is the same list.
create or replace function public.asana_field_of(p_field text) returns text
language sql immutable as $$
  select case p_field
    when 'lotSize'       then 'ℹ️ Acreage'
    when 'zip'           then '📍 Zip'
    when 'county'        then '📍 County'
    when 'mapsUrl'       then 'Google Maps Link'
    when 'listingUrl'    then '🛜 Elliman Link'
    when 'agentIds'      then '🧑‍💼 Point Person'
  end
$$;

create or replace function public.queue_asana_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_gid text; v_af text;
begin
  if new.source <> 'Matt' or new.property_id is null or new.field is null then return new; end if;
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
drop trigger if exists queue_asana_write on public.changes;
create trigger queue_asana_write after insert on public.changes for each row execute function public.queue_asana_write();

-- ---------- part B: a building's facts ----------
alter table public.buildings add column if not exists version integer not null default 1;

create table if not exists public.building_changes (
  id          uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings(id) on delete cascade,
  at          timestamptz default now(),
  field       text,
  old_value   jsonb,
  new_value   jsonb,
  note        text,
  asked_by    text,
  user_id     uuid references auth.users(id) on delete set null
);
create index if not exists building_changes_building on public.building_changes (building_id, at desc);
comment on table public.building_changes is
  'Who changed which building fact, and when (0028). Not `changes`: that needs exactly one of property, pitch or development.';

alter table public.building_changes enable row level security;
drop policy if exists "members read building changes" on public.building_changes;
create policy "members read building changes" on public.building_changes for select to authenticated using (public.is_member());
drop policy if exists "owner and helper add building changes" on public.building_changes;
create policy "owner and helper add building changes" on public.building_changes for insert to authenticated
  with check (public.member_role() in ('owner', 'helper'));
-- no update or delete policy: a log row is never edited or removed

-- Write a building's facts (owner, admin, ops). p_set is { "<fact>": <record or null> } (null removes
-- it); the keys must match GVC_FACTS.BUILDING_FACTS (assets/js/job-facts.js: the 29 grouped
-- cheat-sheet extras, board rules, money and building; a test compares the two). p_changes rows go
-- to building_changes. A stale p_version is a conflict, as save_job.
create or replace function public.save_building(p_id uuid, p_version integer, p_set jsonb, p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_role    text;
  v_name    text;
  v_keys    text[] := array[
    'petPolicy', 'subletPolicy', 'piedATerre', 'piedATerreTax', 'llcPurchase', 'trustPurchase', 'guarantors', 'gifting',
    'coPurchasing', 'parentPurchase', 'postClosingLiquidity', 'debtToIncome', 'boardInterview', 'washerDryer', 'alterationRules', 'moveFees',
    'assessmentBreakdown', 'assessmentPurpose', 'maintenanceSurcharge', 'taxDeduction', 'amenityFee', 'utilities',
    'buildingUnits', 'buildingStaff', 'storage', 'schoolDistrict', 'keys', 'managementContacts', 'buildingNotes'];
  v_key     text;
  v_val     jsonb;
  v_chg     jsonb;
  v_facts   jsonb;
  v_row     jsonb;
  v_set     jsonb := coalesce(p_set, '{}'::jsonb);
  v_changes jsonb := coalesce(p_changes, '[]'::jsonb);
begin
  select role, name into v_role, v_name from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  if jsonb_typeof(v_set) <> 'object' then raise exception 'bad set'; end if;
  for v_key in select jsonb_object_keys(v_set) loop
    if not (v_key = any (v_keys)) then raise exception 'bad key %', v_key; end if;
  end loop;

  if v_set <> '{}'::jsonb then
    select facts into v_facts from public.buildings where id = p_id and version = p_version for update;
    if not found then raise exception 'conflict' using errcode = 'P0001'; end if;
    for v_key, v_val in select * from jsonb_each(v_set) loop
      if jsonb_typeof(v_val) = 'null' then v_facts := v_facts - v_key;
      else v_facts := v_facts || jsonb_build_object(v_key, v_val); end if;
    end loop;
    update public.buildings t set facts = v_facts, version = t.version + 1, updated_at = now()
     where t.id = p_id and t.version = p_version returning to_jsonb(t) into v_row;
    if v_row is null then raise exception 'conflict' using errcode = 'P0001'; end if;
  else
    select to_jsonb(t) into v_row from public.buildings t where t.id = p_id;
    if v_row is null then raise exception 'conflict' using errcode = 'P0001'; end if;
  end if;

  for v_chg in select * from jsonb_array_elements(v_changes) loop
    insert into public.building_changes (building_id, field, old_value, new_value, note, asked_by, user_id)
      values (p_id, v_chg ->> 'field', v_chg -> 'old_value', v_chg -> 'new_value', v_chg ->> 'note',
              coalesce(v_chg ->> 'asked_by', v_name), auth.uid());
  end loop;

  return v_row;
end $$;
revoke execute on function public.save_building(uuid, integer, jsonb, jsonb) from public, anon;
grant  execute on function public.save_building(uuid, integer, jsonb, jsonb) to authenticated;
