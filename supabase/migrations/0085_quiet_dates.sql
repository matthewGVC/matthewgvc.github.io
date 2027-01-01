-- ============================================================
-- 0085: THE FIVE QUIET DATES, CHANGED FROM THE LISTING'S PAGE (2027-01-01)
--
--   ask_fix() is 0068's, and takes five more keys: pitchedOn, estListingOn, boardPackageOn, boardInterviewOn and boardApprovedOn. Each may be
--   cleared, and none is refused for being ahead or back (the weekly email lists planned board dates). One press may now hold all eleven
--   dates (it was six). Nothing else changed. 0084's trigger one_ask_at_a_time holds as it did: this inserts the same 'fix' row.
--
-- Needs 0068 (and 0051). Safe to run more than once; run it again after running 0051 or 0068 again. Back up first (node helper/backup.js).
-- The way back is supabase/undo/0085_undo.sql: until the pages are back on the older code, a new date then says "That can't be saved here."
-- ============================================================
create or replace function public.ask_fix(p_id uuid, p_set jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  -- the SQL copy of assets/js/asana-fix.js: each key's Asana field
  v_fields  jsonb := jsonb_build_object(
    'pitchedOn',          '🗓️ Pitch',
    'exclusiveOn',        '🗓️ Exclusive Date',
    'exclusiveExpiresOn', '🗓️ Exclusive Expires',
    'estListingOn',       '🗓️ Est. Listing Date',
    'acceptedOfferOn',    '🗓️ AO Date',
    'contractOn',         '🗓️ CS Date',
    'boardPackageOn',     '🗓️ BPS Date',
    'boardInterviewOn',   '🗓️ BI Date',
    'boardApprovedOn',    '🗓️ BA Date',
    'ccOn',               '🗓️ CC Date',
    'closedOn',           '🗓️ Closing Date',
    'zip',                '📍 Zip',
    'listingUrl',         '🛜 Elliman Link',
    'listingStatus',      'Listing Status');
  v_past    text[] := array['acceptedOfferOn', 'contractOn', 'closedOn'];          -- today or earlier
  v_clear   text[] := array['pitchedOn', 'estListingOn', 'acceptedOfferOn', 'contractOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn', 'ccOn', 'closedOn'];  -- may be cleared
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
  v_status  boolean := false;   -- a blank Listing Status (0068)
begin
  -- 1. who
  select role, name, markets into v_role, v_name, v_markets from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  select * into v_p from public.properties where id = p_id;
  if not found then raise exception 'not this listing'; end if;
  if v_role = 'ops' and (v_p.market = any (v_markets)) is not true then raise exception 'not your market'; end if;

  -- 2. the keys: one to eleven (every date) of the fourteen, each { from, to } and nothing else, each a word or null
  if p_set is null or jsonb_typeof(p_set) <> 'object' or p_set = '{}'::jsonb or (select count(*) from jsonb_object_keys(p_set)) > 11 then
    raise exception 'bad value';
  end if;
  for v_key, v_chg in select * from jsonb_each(p_set) loop
    if not v_fields ? v_key or jsonb_typeof(v_chg) <> 'object' or not (v_chg ?& array['from', 'to'])
       or (select count(*) from jsonb_object_keys(v_chg)) <> 2
       or jsonb_typeof(v_chg -> 'from') not in ('string', 'null') or jsonb_typeof(v_chg -> 'to') not in ('string', 'null') then
      raise exception 'bad value';
    end if;
  end loop;

  -- a blank Listing Status: alone, and only to TJ New Dev (Asana moves a task to the section its status names)
  if p_set ? 'listingStatus' then
    v_status := true;
    if (select count(*) from jsonb_object_keys(p_set)) <> 1 or (p_set -> 'listingStatus' ->> 'to') is distinct from 'TJ New Dev'
       or (p_set -> 'listingStatus' ->> 'from') is not null then
      raise exception 'bad value';
    end if;
  end if;

  -- 3. which listings: ours to sell or rent, not archived, with a live Asana task that has been read since it was linked; never a
  -- home still under its development (Prep in Asana's TJ New Dev section, or in none: D169; Asana's own name for it starts with an emoji),
  -- but for a blank status, which is only for a task in that very section
  if v_p.market is null or coalesce(v_p.side, '') = 'buy' or coalesce(v_p.stage, 'Archived') = 'Archived' or coalesce(v_p.asana_gid, '') = ''
     or (v_p.asana ->> 'gid') is distinct from v_p.asana_gid or (v_p.asana ->> 'gone') is not null
     or coalesce(v_p.asana ->> 'name', '') ~* '\[\s*duplicate\s*\]'
     or (v_status and coalesce(v_p.asana ->> 'section', '') not ilike '%TJ New Dev%')
     or (not v_status and v_p.dev_project_id is not null and v_p.stage = 'Prep' and coalesce(nullif(v_p.asana ->> 'section', ''), 'TJ New Dev') ilike '%TJ New Dev%') then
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
    if v_key = 'listingStatus' then
      continue;   -- step 2 has looked at it
    elsif v_key = 'zip' then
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
