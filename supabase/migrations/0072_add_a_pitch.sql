-- ============================================================
-- 0072 — A PITCH FROM THE WORKSPACE (docs/superpowers/plans/2026-12-31-1930-add-a-pitch.md; Matt, 2026-12-31: "Add a pitch choice!")
--
--   folder_requests   two more columns, so a start_listing ask can be for a pitch:
--                       pitch      true when the ask is for a pitch: one Asana task in Leads, and no folder. Default false.
--                       pitch_on   the day of the pitch, when it is known.
--                     A pitch is always a start_listing ask, so 0044's checks hold it too (no property_id, a point_person).
--                     The stamp, the policies and the one-open-ask-per-place index are unchanged.
--   ask_stage(p_id, p_move)   replaces 0053's. Same signature, definer, search path and grants. Two more moves, from Pitch only:
--                     'won'         to In Prep to List. Loud (Asana adds the checklist and tells people), so it needs 'on+back', one at a
--                                   time, and not again within ten minutes;
--                     'pitch-lost'  to the Graveyard. No retry door: a failed one is judged by the stage again.
--                     Every other rule and move is 0053's to the letter.
--
--   It first reads the ask_stage it is about to replace and goes on only if that is 0053's or its own, spaces and line ends aside.
--   Both md5 values are held to the two files by scripts/test-migrations.js.
--
-- Needs 0044 and 0053. Run the file as one. Safe to run more than once. Run it before the desktop app and the pages of the same
-- change. The way back is supabase/undo/0072_undo.sql. Back up first (node helper/backup.js).
-- ============================================================

do $$
declare
  v_body text;
  v_safe boolean;
begin
  select md5(btrim(regexp_replace(p.prosrc, '\s+', ' ', 'g'))), p.prosecdef and p.proconfig = array['search_path=public']
    into v_body, v_safe from pg_proc p where p.oid = to_regprocedure('public.ask_stage(uuid,text)');
  if v_safe is not true or v_body not in ('4678b638609e5eba991330029c6bfe0a',   -- 0053's
                                          '45c7baf894ef0b490597675acf75b50f') then -- 0072's
    raise exception 'ask_stage is not the one from 0053: nothing was changed';
  end if;
end $$;

alter table public.folder_requests add column if not exists pitch    boolean not null default false;
alter table public.folder_requests add column if not exists pitch_on date;
alter table public.folder_requests drop constraint if exists folder_requests_pitch_check;
alter table public.folder_requests add constraint folder_requests_pitch_check
  check ((not pitch or start_listing) and (pitch_on is null or pitch));
comment on column public.folder_requests.pitch is 'True when a start_listing ask is for a pitch: one Asana task in Leads and no folder (0072).';
comment on column public.folder_requests.pitch_on is 'The day of the pitch, when it is known (0072).';

create or replace function public.ask_stage(p_id uuid, p_move text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role    text;
  v_name    text;
  v_markets text[];
  v_market  text;
  v_side    text;
  v_gid     text;
  v_stage   text;
  v_dev     uuid;
  v_section text;
  v_kind    text;
  -- the SQL copy of assets/js/stage-moves.js: the stored stages each move is allowed from
  v_from    text[] := case p_move
    when 'lost'      then array['Prep', 'Live']
    when 'withdrawn' then array['Prep', 'Live']
    when 'paused'    then array['Prep', 'Live']
    when 'to-prep'   then array['Live']
    when 'back-active'       then array['Off market']
    when 'back-prep'         then array['Off market']
    when 'deal-fell-through' then array['Accepted offer', 'In contract']
    when 'won'               then array['Pitch']
    when 'pitch-lost'        then array['Pitch']
  end;
  -- the moves after which Asana emails people (stage-moves.js: loud)
  v_loud    boolean := p_move in ('back-prep', 'back-active', 'deal-fell-through', 'won');
  v_detail  text;
  v_last    record;
  v_retry   boolean := false;
  v_row     jsonb;
begin
  -- the markets a person works: the list, or the one market when the list is empty (who-sees.js: marketsOf)
  select role, name, case when cardinality(markets) > 0 then markets else array[market] end
    into v_role, v_name, v_markets from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  if v_from is null then raise exception 'bad move'; end if;

  select market, side, asana_gid, stage, dev_project_id, coalesce(asana ->> 'section', '')
    into v_market, v_side, v_gid, v_stage, v_dev, v_section from public.properties where id = p_id;
  if not found then raise exception 'not this listing'; end if;
  -- an ops manager: their own markets only (a null on either side means no)
  if v_role = 'ops' and (v_market = any (v_markets)) is not true then raise exception 'not allowed'; end if;
  -- the switch each market reads (stage-moves.js: switchKind)
  v_kind := case v_market when 'NYC' then 'stage-write' when 'NJ' then 'stage-write-nj' when 'FL' then 'stage-write-fl' end;
  if v_kind is null or coalesce(v_side, '') = 'buy' or coalesce(v_gid, '') = '' then
    raise exception 'not this listing';
  end if;
  if v_market <> 'NYC' then
    -- a development's house that is not ready to list (stage-moves.js: beingBuilt). Asana's own section names start with an
    -- emoji, so the words are looked for, never the whole name
    if v_section ilike '%TJ New Dev%'
       or (v_section = '' and v_market = 'NJ' and coalesce(v_stage, '') = 'Prep'
           and (v_dev is not null or exists (select 1 from public.dev_projects where house_listing_id = p_id))) then
      raise exception 'still being built';
    end if;
    -- its one task is on the new development pipeline too, where another rule could react: not until that has been released
    if exists (select 1 from public.dev_pipeline where asana_gid = v_gid and gone_at is null)
       and not exists (select 1 from public.sync_state where kind = 'stage-write-pipeline' and ok and detail = 'on'
                         and checked_at > now() - interval '15 minutes') then
      raise exception 'on the pipeline';
    end if;
  end if;

  -- two asks for one listing at the same moment take turns (nothing is locked on properties)
  perform pg_advisory_xact_lock(hashtext('ask_stage:' || p_id::text));

  -- the retry door: the newest stage row failed, for this same move, under a day ago
  select status, value, asked_at into v_last from public.asana_writes
   where property_id = p_id and field = 'stage' order by asked_at desc, id desc limit 1;
  -- (only for the three reasons: a loud move and one back to In Prep to relist are judged by v_from alone)
  if p_move = any (array['lost', 'withdrawn', 'paused']) and found and v_last.status = 'failed' and v_last.value = to_jsonb(p_move) and v_last.asked_at > now() - interval '1 day' then
    v_retry := true;
  end if;
  -- the stored stage must be one the move is allowed from; through the retry door Off market passes as well (a
  -- half-finished move may already have been read back). coalesce: a null stage must refuse, not slip through.
  if (v_stage = any (v_from)) is not true
     and not (v_retry and coalesce(v_stage = any (array['Prep', 'Live', 'Off market']), false)) then
    raise exception 'not from this stage';
  end if;

  -- this market's switch: on, and heard from in the last 15 minutes
  select detail into v_detail from public.sync_state
   where kind = v_kind and ok and detail in ('on', 'on+back') and checked_at > now() - interval '15 minutes';
  if v_detail is null or (v_loud and v_detail is distinct from 'on+back') then raise exception 'switched off'; end if;
  -- back to In Prep to relist: a second row as well, naming the markets it is on in (stage-moves.js: prepOn)
  if p_move = 'to-prep' and not exists (select 1 from public.sync_state where kind = 'stage-write-prep' and ok and detail like 'on:%'
       and v_market = any (string_to_array(substr(detail, 4), ',')) and checked_at > now() - interval '15 minutes') then
    raise exception 'switched off';
  end if;

  -- a loud move, or one back to In Prep to relist: one at a time for a listing, and not again for the same move within 10 minutes of its being done
  -- (done_at, else asked_at: the same clock as the page's)
  if (v_loud or p_move = 'to-prep') and exists (select 1 from public.asana_writes where property_id = p_id and field = 'stage'
       and ((status in ('waiting', 'working') and asked_at > now() - interval '10 minutes')
         or (status = 'done' and value = to_jsonb(p_move) and coalesce(done_at, asked_at) > now() - interval '10 minutes'))) then
    raise exception 'busy';
  end if;

  if exists (select 1 from public.asana_writes where property_id = p_id and field = 'stage' and status = 'working'
              and asked_at > now() - interval '10 minutes') then
    raise exception 'busy';
  end if;
  if (select count(*) from public.asana_writes where field = 'stage' and asked_by is not distinct from v_name
       and asked_at > now() - interval '1 hour') >= 10 then
    raise exception 'too many';
  end if;

  -- a newer ask replaces one still waiting: marked, not deleted, so it still counts toward the 10
  update public.asana_writes set status = 'failed', error = 'Replaced', done_at = now()
   where property_id = p_id and field = 'stage' and status = 'waiting';
  insert into public.asana_writes as w (property_id, change_id, task_gid, field, asana_field, value, asked_by)
    values (p_id, null, v_gid, 'stage', 'Listing Status', to_jsonb(p_move), v_name)
    returning to_jsonb(w) into v_row;
  return v_row;
end $$;
revoke execute on function public.ask_stage(uuid, text) from public, anon;
grant  execute on function public.ask_stage(uuid, text) to authenticated;
