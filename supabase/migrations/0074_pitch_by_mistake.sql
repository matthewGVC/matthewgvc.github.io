-- ============================================================
-- 0074 — A PITCH ADDED BY MISTAKE (docs/superpowers/plans/2026-12-31-2035-undo-or-correct-a-pitch.md)
--
--   ask_stage(p_id, p_move)   replaces 0072's. Same signature, definer, search path and grants. Two more moves:
--                     'pitch-mistake'  from Pitch, to the Graveyard. Quiet, and judged as 'pitch-lost' is; the desktop app keeps the word.
--                     'pitch-back'     from Archived, back to Leads. Loud. Only a pitch Asana archived, never listed, whose home is not live again.
--                     A pitch's answers no longer replace one another while one is on its way ('busy'); every other rule and move is 0072's.
--   It first reads the ask_stage it is about to replace and goes on only if that is 0072's or its own, spaces and line ends aside.
--
-- Needs 0072. Run the file as one. Safe to run more than once. Run it before the desktop app and the pages of the same change.
-- The way back is supabase/undo/0074_undo.sql. Back up first (node helper/backup.js).
-- ============================================================

do $$
declare
  v_body text;
  v_safe boolean;
begin
  select md5(btrim(regexp_replace(p.prosrc, '\s+', ' ', 'g'))), p.prosecdef and p.proconfig = array['search_path=public']
    into v_body, v_safe from pg_proc p where p.oid = to_regprocedure('public.ask_stage(uuid,text)');
  if v_safe is not true or v_body not in ('45c7baf894ef0b490597675acf75b50f',   -- 0072's
                                          'e256e37a688f3ff17c9206193ce4b4f0') then -- 0074's
    raise exception 'ask_stage is not the one from 0072: nothing was changed';
  end if;
end $$;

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
    when 'pitch-mistake'     then array['Pitch']
    when 'pitch-back'        then array['Archived']
  end;
  -- the moves after which Asana emails people (stage-moves.js: loud)
  v_loud    boolean := p_move in ('back-prep', 'back-active', 'deal-fell-through', 'won', 'pitch-back');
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

  -- how a pitch went is answered once: while one is on its way, or done and not read back yet, another never replaces it
  if p_move in ('won', 'pitch-lost', 'pitch-mistake') and exists (select 1 from public.asana_writes a where a.property_id = p_id and a.field = 'stage' and a.value <@ '["won", "pitch-lost", "pitch-mistake"]'::jsonb
       and ((a.status in ('waiting', 'working') and a.asked_at > now() - interval '10 minutes')
         -- or one is done and the stage hasn't been read back since
         or (a.status = 'done' and coalesce(a.done_at, a.asked_at) > now() - interval '10 minutes' and not exists (select 1 from public.changes c
              where c.property_id = p_id and c.field = 'stage' and c.at > coalesce(a.done_at, a.asked_at))))) then
    raise exception 'busy';
  end if;

  -- an archived pitch comes back only when Asana archived it (never one archived here by hand), it was never listed, and its home
  -- is not a live pitch or listing again (stage-ask.js: backPitch)
  if p_move = 'pitch-back' then
    if not exists (select 1 from public.properties where id = p_id and stage_source = 'Asana' and v_section ilike '%graveyard%'
                     and (jsonb_typeof(milestones -> 'listedOn') is distinct from 'object' or coalesce(milestones -> 'listedOn' ->> 'on', '') = ''
                          or coalesce(milestones -> 'listedOn' ->> 'planned', 'false') = 'true')
                     and jsonb_typeof(milestones -> 'listedOn') is distinct from 'string') then
      raise exception 'not from this stage';
    end if;
    if exists (select 1 from public.properties p join public.properties q on q.place_id = p.place_id and q.id <> p.id
                where p.id = p_id and coalesce(q.side, '') <> 'buy' and coalesce(q.kind, 'sale') = coalesce(p.kind, 'sale')
                  and q.stage in ('Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract')) then
      raise exception 'there already';
    end if;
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
