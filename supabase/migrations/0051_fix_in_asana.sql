-- ============================================================
-- 0051 — A LISTING'S DATES, ZIP AND ELLIMAN LINK ARE PUT RIGHT IN ASANA FROM THE WORKSPACE (R9, D171)
--
--   asana_writes.seen    one new column, empty by default. For the six facts sent since 0021 it is { "v": what Asana was last known to
--                        hold }, so the desktop app never overwrites something newer. On an R9 row it is empty until the app refuses
--                        for a newer value; then it holds what Asana says now, by key.
--   ask_fix(p_id, p_set) new. The owner, admins and ops managers (their own markets) ask for up to six of eight fields of ONE
--                        listing: p_set is { "<key>": { "from": …, "to": … } }. It adds ONE asana_writes row (field 'fix', asana_field
--                        'Dates and links') and returns it. It never touches properties: Asana stays the master, and the normal read brings
--                        the value back. The keys, their Asana fields and the date rules are held to assets/js/asana-fix.js by
--                        scripts/test-migrations.js. It refuses everything until the desktop app says 'on:<markets>' in sync_state
--                        (kind 'fix-write'), so nothing changes for anyone while the switch is off.
--                        One key may carry the same from and to: Contract closing, beside Closed being cleared (a date that must stay).
--                        Its refusals: not allowed, not your market, bad value, not this listing, switched off, busy, no field,
--                        changed, bad date, too many (asana-fix.js SAID has the words a person reads).
--   queue_asana_write    0034's, copied, and: it fills `seen`; an ops manager queues nothing for a listing outside their markets.
--   save_job             0036's, copied, and: an ops manager's fact save on a listing needs that listing's market to be theirs. A plain
--                        note is as it was. BEFORE running this, check that no ops member has an empty `markets`: they would lose the edits they have today.
--   guard_property_facts 0029's, copied, and: only the owner, the desktop app and SQL run with nobody signed in may set or change a
--                        listing's `market` or `asana` (every rule above is judged by those two).
--
-- Every statement runs inside one transaction: run the file as one, so it lands whole or not at all. Needs 0049.
-- Safe to run more than once. The way back is supabase/undo/0051_undo.sql. Back up first (node helper/backup.js).
-- ============================================================

alter table public.asana_writes add column if not exists seen jsonb;
comment on column public.asana_writes.seen is
  'What Asana was last known to hold when the edit was made, { "v": ... } (the six facts), or, on a refused fix row, what Asana holds now by key.';

-- ---------- ask for a date, the zip or the Elliman link ----------
create or replace function public.ask_fix(p_id uuid, p_set jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  -- the SQL copy of assets/js/asana-fix.js: each key's Asana field
  v_fields  jsonb := jsonb_build_object(
    'exclusiveOn',        '🗓️ Exclusive Date',
    'exclusiveExpiresOn', '🗓️ Exclusive Expires',
    'acceptedOfferOn',    '🗓️ AO Date',
    'contractOn',         '🗓️ CS Date',
    'ccOn',               '🗓️ CC Date',
    'closedOn',           '🗓️ Closing Date',
    'zip',                '📍 Zip',
    'listingUrl',         '🛜 Elliman Link');
  v_past    text[] := array['acceptedOfferOn', 'contractOn', 'closedOn'];          -- today or earlier
  v_clear   text[] := array['acceptedOfferOn', 'contractOn', 'ccOn', 'closedOn'];  -- may be cleared
  v_sale    text[] := array['ccOn'];                                               -- never on a rental
  v_ends    text[] := array['exclusiveOn', 'exclusiveExpiresOn'];
  v_role    text;
  v_name    text;
  v_markets text[];
  v_p       public.properties%rowtype;
  v_held    jsonb;
  v_today   date := (now() at time zone 'America/New_York')::date;
  v_key     text;
  v_chg     jsonb;
  v_from    text;
  v_to      text;
  v_has     text;
  v_day     date;
  v_start   text;
  v_end     text;
  v_detail  text;
  v_row     jsonb;
begin
  -- 1. who
  select role, name, markets into v_role, v_name, v_markets from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  select * into v_p from public.properties where id = p_id;
  if not found then raise exception 'not this listing'; end if;
  if v_role = 'ops' and (v_p.market = any (v_markets)) is not true then raise exception 'not your market'; end if;

  -- 2. the keys: one to six of the eight, each { from, to } and nothing else, each a word or null
  if p_set is null or jsonb_typeof(p_set) <> 'object' or p_set = '{}'::jsonb or (select count(*) from jsonb_object_keys(p_set)) > 6 then
    raise exception 'bad value';
  end if;
  for v_key, v_chg in select * from jsonb_each(p_set) loop
    if not v_fields ? v_key or jsonb_typeof(v_chg) <> 'object' or not (v_chg ?& array['from', 'to'])
       or (select count(*) from jsonb_object_keys(v_chg)) <> 2
       or jsonb_typeof(v_chg -> 'from') not in ('string', 'null') or jsonb_typeof(v_chg -> 'to') not in ('string', 'null') then
      raise exception 'bad value';
    end if;
  end loop;

  -- 3. which listings: ours to sell or rent, not archived, with a live Asana task that has been read since it was linked; never a
  -- home still under its development (Prep in Asana's TJ New Dev section, or in none: D169; Asana's own name for it starts with an emoji)
  if v_p.market is null or coalesce(v_p.side, '') = 'buy' or coalesce(v_p.stage, 'Archived') = 'Archived' or coalesce(v_p.asana_gid, '') = ''
     or (v_p.asana ->> 'gid') is distinct from v_p.asana_gid or (v_p.asana ->> 'gone') is not null
     or coalesce(v_p.asana ->> 'name', '') ~* '\[\s*duplicate\s*\]'
     or (v_p.dev_project_id is not null and v_p.stage = 'Prep' and coalesce(nullif(v_p.asana ->> 'section', ''), 'TJ New Dev') ilike '%TJ New Dev%') then
    raise exception 'not this listing';
  end if;
  v_held := coalesce(v_p.asana -> 'fields', '{}'::jsonb);

  -- 4. the switch: on for this market, and heard from in the last 15 minutes
  select detail into v_detail from public.sync_state
   where kind = 'fix-write' and ok and detail like 'on:%' and checked_at > now() - interval '15 minutes';
  if v_detail is null or (v_p.market = any (string_to_array(substr(v_detail, 4), ','))) is not true then raise exception 'switched off'; end if;

  -- 5. one at a time for a listing: two asks at the same moment take turns (nothing is locked on properties)
  perform pg_advisory_xact_lock(hashtext('ask_fix:' || p_id::text));
  if exists (select 1 from public.asana_writes where property_id = p_id and field = 'fix' and status in ('waiting', 'working')
              and asked_at > now() - interval '10 minutes') then
    raise exception 'busy';
  end if;

  -- 6. each `from` is what Asana held when it was last read, or our own save of it from the last ten minutes (not read back yet)
  for v_key, v_chg in select * from jsonb_each(p_set) loop
    if not v_held ? (v_fields ->> v_key) then raise exception 'no field'; end if;
    v_from := nullif(v_chg ->> 'from', '');
    v_has := nullif(v_held ->> (v_fields ->> v_key), '');
    if v_key like '%On' then v_has := left(v_has, 10); end if;
    if v_has is distinct from v_from and not exists (select 1 from public.asana_writes where property_id = p_id and field = 'fix' and status = 'done'
         and coalesce(done_at, asked_at) > now() - interval '10 minutes' and value ? v_key and nullif(value -> v_key ->> 'to', '') is not distinct from v_from) then
      raise exception 'changed';
    end if;
  end loop;

  -- 7. what each may be. Contract closing with from and to alike, beside Closed being cleared on a sale: a date that must still be there
  -- (step 6 has looked at it here, the desktop app looks in Asana); it is never written
  for v_key, v_chg in select * from jsonb_each(p_set) loop
    v_to := v_chg ->> 'to';
    if v_key = 'ccOn' and v_to is not null and v_to = (v_chg ->> 'from') and v_p.kind is distinct from 'rental'
       and (p_set -> 'closedOn' ->> 'from') is not null and (p_set -> 'closedOn' ->> 'to') is null then
      continue;
    end if;
    if v_to is not distinct from (v_chg ->> 'from') then raise exception 'bad value'; end if;
    if v_key = 'zip' then
      if v_to is null or v_to !~ '^[0-9]{5}$' then raise exception 'bad value'; end if;
    elsif v_key = 'listingUrl' then
      if v_to is null or v_to !~ '^https://www\.elliman\.com/[^[:space:]]*$' or (v_chg ->> 'from') is not null then raise exception 'bad value'; end if;
    elsif v_key = any (v_sale) and v_p.kind = 'rental' then
      raise exception 'bad date';
    elsif v_to is null then
      if not (v_key = any (v_clear)) then raise exception 'bad date'; end if;
    else
      if v_to !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'bad date'; end if;
      begin v_day := v_to::date; exception when others then raise exception 'bad date'; end;
      if v_day < date '2010-01-01' or v_day > (v_today + interval '10 years')::date or (v_key = any (v_past) and v_day > v_today) then
        raise exception 'bad date';
      end if;
    end if;
  end loop;
  if p_set ?| array['exclusiveOn', 'exclusiveExpiresOn'] then
    foreach v_key in array v_ends loop
      v_has := left(nullif(v_held ->> (v_fields ->> v_key), ''), 10);
      if p_set ? v_key then
        v_has := p_set -> v_key ->> 'to';
      -- our own save of it from the last ten minutes (the newest), while the workspace still holds a date from before it was read back
      elsif exists (select 1 from public.asana_writes where property_id = p_id and field = 'fix' and status = 'done'
           and coalesce(done_at, asked_at) > now() - interval '10 minutes' and value ? v_key
           and (nullif(value -> v_key ->> 'from', '') is not distinct from v_has or nullif(value -> v_key ->> 'to', '') is not distinct from v_has)) then
        select nullif(value -> v_key ->> 'to', '') into v_has from public.asana_writes where property_id = p_id and field = 'fix' and status = 'done'
           and coalesce(done_at, asked_at) > now() - interval '10 minutes' and value ? v_key order by coalesce(done_at, asked_at) desc limit 1;
      end if;
      if v_key = 'exclusiveOn' then v_start := v_has; else v_end := v_has; end if;
    end loop;
    if v_end < v_start then raise exception 'bad date'; end if;
  end if;

  -- 8. twenty an hour for one person
  if (select count(*) from public.asana_writes where field = 'fix' and asked_by is not distinct from v_name
       and asked_at > now() - interval '1 hour') >= 20 then
    raise exception 'too many';
  end if;

  -- one that never started is marked, not deleted, so it still counts toward the 20
  update public.asana_writes set status = 'failed', error = 'Replaced', done_at = now()
   where property_id = p_id and field = 'fix' and status = 'waiting';
  insert into public.asana_writes as w (property_id, change_id, task_gid, field, asana_field, value, asked_by)
    values (p_id, null, v_p.asana_gid, 'fix', 'Dates and links', p_set, v_name)
    returning to_jsonb(w) into v_row;
  return v_row;
end $$;
revoke execute on function public.ask_fix(uuid, jsonb) from public, anon;
grant  execute on function public.ask_fix(uuid, jsonb) to authenticated;

-- ---------- a fact edit's row carries what Asana was last known to hold ----------
create or replace function public.queue_asana_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_gid text; v_af text; v_asana jsonb; v_seen jsonb;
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
  -- 0051: an ops manager reaches Asana for a listing in their own markets only (a null on either side means no)
  if exists (select 1 from public.members where user_id = new.user_id and active and role = 'ops')
     and not exists (select 1 from public.members m, public.properties p where m.user_id = new.user_id and p.id = new.property_id
                       and (p.market = any (m.markets)) is true) then
    return new;
  end if;
  -- a cleared value leaves Asana's as it is
  if new.new_value is null or new.new_value = 'null'::jsonb then return new; end if;
  -- ...and so does an emptied agents list (the Point Person keeps what it holds)
  if new.field = 'agentIds' and jsonb_typeof(new.new_value) = 'array' and jsonb_array_length(new.new_value) = 0 then return new; end if;
  v_af := public.asana_field_of(new.field);
  if v_af is null then return new; end if;
  select asana_gid, asana into v_gid, v_asana from public.properties where id = new.property_id;
  if v_gid is null or v_gid = '' then return new; end if;
  -- 0051: what Asana was last known to hold, for the desktop app's compare. Empty when the workspace has not read this task (or this
  -- field) yet: the app then writes as it always has.
  if v_asana ->> 'gid' = v_gid and v_asana -> 'fields' ? v_af then
    v_seen := jsonb_build_object('v', v_asana -> 'fields' -> v_af);
  end if;
  -- a newer edit of the same field replaces one still waiting
  delete from public.asana_writes where property_id = new.property_id and field = new.field and status = 'waiting';
  insert into public.asana_writes (property_id, change_id, task_gid, field, asana_field, value, asked_by, seen)
    values (new.property_id, new.id, v_gid, new.field, v_af, new.new_value, new.asked_by, v_seen);
  return new;
end $$;
revoke execute on function public.queue_asana_write() from public, anon, authenticated;

-- ---------- save_job ----------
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
    -- 0051: an ops manager changes the facts of listings in their own markets only (a null on either side means no); a plain note is as it was
    if v_role = 'ops' and p_table = 'properties'
       and (v_set <> '{}'::jsonb or exists (select 1 from jsonb_array_elements(v_changes) c where jsonb_typeof(c) <> 'object' or c ?| array['field', 'old_value', 'new_value', 'no_rebuild']))
       and not exists (select 1 from public.members m, public.properties p where m.user_id = auth.uid() and p.id = p_id and (p.market = any (m.markets)) is true) then
      raise exception 'not allowed';
    end if;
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

-- ---------- the guard ----------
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
