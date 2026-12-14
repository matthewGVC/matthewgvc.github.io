-- ============================================================
-- 0036 UNDO — the way back from 0036 (new developments): the functions as main had them before it
--
--   save_job   0028's again: dev_projects takes milestones and archived only (not facts or status).
--   tv_board   0034's again: every unarchived development, with its milestones as stored.
--   columns    dev_projects.status, facts, ssdg_folder and overview STAY. Dropping them would lose the
--              facts, the South Street folder names and the overview; the old pages and helper ignore them.
--              To drop them too, after a backup: alter table public.dev_projects drop column status, drop
--              column facts, drop column ssdg_folder, drop column overview;
--
-- Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in
-- supabase/undo/, not supabase/migrations/, so no numbered run applies it. Safe to run more than once.
-- Back up first (node helper/backup.js). If 0028 or 0034 changed save_job / tv_board after 0036 on main, rebuild from there instead.
-- ============================================================

-- ---------- save_job (0028) ----------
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

-- ---------- tv_board (0034) ----------
create or replace function public.tv_board(p_market text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_props jsonb;
  v_pitch jsonb;
  v_devs  jsonb;
  v_evs   jsonb;
begin
  -- no null shortcut (unlike the may_* functions): nobody signed in is refused
  if auth.uid() is null
     or not (exists (select 1 from public.screen_logins where user_id = auth.uid())
             or exists (select 1 from public.members where user_id = auth.uid() and active and role = 'owner')) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if p_market is null or p_market not in ('NYC', 'NJ', 'FL') then
    raise exception 'The market must be NYC, NJ or FL.' using errcode = '22023';
  end if;

  -- the listings and Pitch-stage leads of the state: not our own purchases, never a development's units
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'slug', p.slug, 'label', p.label, 'kind', p.kind, 'market', p.market, 'stage', p.stage,
      'side', p.side, 'dev_project_id', p.dev_project_id, 'place_id', p.place_id, 'asana_gid', p.asana_gid,
      'match', null, 'scan', null, 'drive_folder', null, 'folder_state', null, 'asana', null, 'de_listing_id', null,
      'core', jsonb_strip_nulls(jsonb_build_object(
        'address', public.tv_scalar(p.core -> 'address'), 'unit', public.tv_scalar(p.core -> 'unit'),
        'city', public.tv_scalar(p.core -> 'city'), 'town', public.tv_scalar(p.core -> 'town'),
        'neighborhood', public.tv_scalar(p.core -> 'neighborhood'),
        'agentIds', public.tv_strings(p.core -> 'agentIds'), 'suggestedAgentIds', public.tv_strings(p.core -> 'suggestedAgentIds'),
        'price', public.tv_scalar(p.core -> 'price'), 'beds', public.tv_scalar(p.core -> 'beds'), 'baths', public.tv_scalar(p.core -> 'baths'))),
      'de', jsonb_strip_nulls(jsonb_build_object(
        'price', public.tv_scalar(p.de -> 'price'), 'beds', public.tv_scalar(p.de -> 'beds'), 'baths', public.tv_scalar(p.de -> 'baths'),
        'status', public.tv_scalar(p.de -> 'status'))),
      -- each deal date as {on, planned} (or the bare date string an older row keeps), for the keys the page reads
      'milestones', (
        select coalesce(jsonb_object_agg(k, public.tv_date(p.milestones -> k)), '{}'::jsonb)
          from unnest(array['pitchedOn', 'listedOn', 'acceptedOfferOn', 'contractOn', 'ccOn', 'closedOn']) as k
         where public.tv_date(p.milestones -> k) is not null)
    ) order by p.label, p.id), '[]'::jsonb)
    into v_props
    from public.properties p
   where p.market = p_market
     and p.stage in ('Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract')
     and p.side is distinct from 'buy'
     and p.dev_project_id is null;

  -- open pitches
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'slug', q.slug, 'label', q.label, 'market', q.market, 'outcome', q.outcome, 'pitched_on', q.pitched_on,
      'version', null, 'folder_state', null, 'drive_folder', null
    ) order by q.label, q.id), '[]'::jsonb)
    into v_pitch
    from public.pitches q
   where q.market = p_market and q.outcome = 'open';

  -- developments not archived: its name, state, size and which milestones are done (never the schedule or hints)
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'slug', d.slug, 'label', d.label, 'market', d.market, 'archived_at', d.archived_at, 'size_band', d.size_band,
      'milestones', (
        select coalesce(jsonb_object_agg(k, jsonb_build_object('done', (d.milestones -> k -> 'done') = 'true'::jsonb)), '{}'::jsonb)
          from unnest(array['agreement', 'landClosed', 'architecturals', 'permits', 'renders', 'finishes', 'floorplans', 'branding',
                            'listingAgreement', 'websiteLive', 'groundbreaking', 'launchEvent', 'showingAssets', 'listedUnits',
                            'construction', 'tco', 'contractsSales', 'closedOut']) as k
         where jsonb_typeof(d.milestones -> k) = 'object')
    ) order by d.label, d.id), '[]'::jsonb)
    into v_devs
    from public.dev_projects d
   where d.market = p_market and d.archived_at is null;

  -- open houses in the next two weeks (a few hours back, so one under way today still shows), on the deals above,
  -- matched on the DEAL's state (the event's own market can be null): when, all day or not, and the deal's name
  -- as plain text (the TV login can't read places or buildings). No title, location, agents or notes.
  select coalesce(jsonb_agg(jsonb_build_object(
      'starts_at', e.starts_at, 'all_day', e.all_day,
      'place', case when p.label is not null and p.asana_gid is not null then p.label
                    else coalesce(nullif(btrim(coalesce(p.core ->> 'address', '') || ' ' || coalesce(p.core ->> 'unit', '')), ''), p.label) end
    ) order by e.starts_at, p.label), '[]'::jsonb)
    into v_evs
    from public.calendar_events e
    join public.properties p on p.id = e.property_id
   where p.market = p_market
     and p.stage in ('Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract')
     and p.side is distinct from 'buy'
     and p.dev_project_id is null
     and e.kind = 'open_house'
     and not e.cancelled
     and e.starts_at >= now() - interval '6 hours'
     and e.starts_at <  now() + interval '14 days';

  return jsonb_build_object('properties', v_props, 'pitches', v_pitch, 'devProjects', v_devs, 'events', v_evs);
end $$;
revoke execute on function public.tv_board(text) from public, anon;
grant  execute on function public.tv_board(text) to authenticated;
