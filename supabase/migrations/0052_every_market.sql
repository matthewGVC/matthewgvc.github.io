-- ============================================================
-- 0052 — EVERY MARKET (R11, docs/superpowers/plans/2026-12-21-2350-r11-nj-fl-stage-and-start.md)
--
--   ask_stage(p_id, p_move)   replaces 0046's. Same signature, same security definer and search path, same grants.
--                     A listing in New Jersey or Florida may be moved too, each market behind a switch row of its own in sync_state:
--                     'stage-write' (New York, as before), 'stage-write-nj', 'stage-write-fl'. No row, no move, so nothing is on
--                     in a new market until the desktop app says so. Two new refusals, New Jersey and Florida only:
--       'still being built'  the listing's stored Asana section is TJ New Dev, or it is a New Jersey development's house at In
--                            Prep with no section stored;
--       'on the pipeline'    its Asana task is a live line of dev_pipeline, unless the row 'stage-write-pipeline' says 'on' and
--                            was heard from in the last 15 minutes.
--                     An ops manager's own markets are members.markets, or members.market when that is empty, as who-sees.js has it
--                     (0046 read the list only); with neither, none.
--                     Every other rule is 0046's to the letter: the six moves, the roles, never a buy side, one at a time, ten
--                     minutes between loud moves, ten asks an hour.
--
--   may_ask_folder_for(p_market, p_property_id)   who may ask for a Drive folder, and where. It takes the place of
--                     may_ask_folder() (role only) in the insert policy of folder_requests:
--       the desktop app (the nightly scan) as before;
--       the owner in every market; an ops manager in their own markets (members.markets, or members.market when that is empty, as
--       who-sees.js has it), none with neither;
--       with a listing named, it must exist and its market must be the row's (the page gives the row's market, the desktop app
--       works from the listing's), so an ops manager can't ask for another state's listing by naming their own market.
--                     may_ask_folder() stays, unused by any policy, for the way back.
--
--   folder_requests_open_place   one open ask per place, now with the town in New Jersey and Florida, where one street name is
--                     in many towns. The town is compared as places.js sameTown compares it: "Wall", "Wall Township" and "Wall, NJ" are
--                     one. A blank town is a place of its own here (no index can make it equal to every town); the page and the desktop app
--                     look for that. New York's rule is the same.
--
-- No table or column changes. Needs 0039, 0046 and 0049; and 0051, which keeps a listing's market and Asana record from being changed by
-- anyone but the owner and the desktop app. Run it before the desktop app and the pages of the same change. Safe to run more
-- than once. The way back is supabase/undo/0052_undo.sql. Back up first (node helper/backup.js).
-- ============================================================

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
    when 'back-active'       then array['Off market']
    when 'back-prep'         then array['Off market']
    when 'deal-fell-through' then array['Accepted offer', 'In contract']
  end;
  -- the moves after which Asana emails people (stage-moves.js: loud)
  v_loud    boolean := p_move in ('back-prep', 'back-active', 'deal-fell-through');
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
  -- (never for a loud move: it is judged by v_from alone)
  if not v_loud and found and v_last.status = 'failed' and v_last.value = to_jsonb(p_move) and v_last.asked_at > now() - interval '1 day' then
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

  -- a loud move: one at a time for a listing, and not again for the same move within 10 minutes of its being done
  -- (done_at, else asked_at: the same clock as the page's)
  if v_loud and exists (select 1 from public.asana_writes where property_id = p_id and field = 'stage'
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

/* ---------- who may ask for a folder, and in which market ---------- */
create or replace function public.may_ask_folder_for(p_market text, p_property_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when m.role = 'helper' then true
      when m.role not in ('owner', 'ops') then false
      when m.role = 'ops' and (p_market = any (case when cardinality(m.markets) > 0 then m.markets else array[m.market] end)) is not true then false
      when p_property_id is null then true
      else exists (select 1 from public.properties p where p.id = p_property_id and p.market = p_market)
    end
    from public.members m where m.user_id = auth.uid() and m.active), false)
$$;
revoke execute on function public.may_ask_folder_for(text, uuid) from public, anon;
grant  execute on function public.may_ask_folder_for(text, uuid) to authenticated;

drop policy if exists "askers add folder requests" on public.folder_requests;
create policy "askers add folder requests" on public.folder_requests for insert to authenticated
  with check (public.may_ask_folder_for(market, property_id));

/* ---------- one open ask per place, the town included outside New York ---------- */
drop index if exists public.folder_requests_open_place;
create unique index folder_requests_open_place on public.folder_requests
  (market, lower(address), coalesce(lower(unit), ''), (case when market in ('NJ', 'FL') then
    regexp_replace(btrim(regexp_replace(regexp_replace(regexp_replace(upper(coalesce(town, '')), '[.,]', ' ', 'g'), '\y(NJ|NY|FL)\y', ' ', 'g'), '\s+', ' ', 'g')),
      '\s+(TOWNSHIP|TWP|BOROUGH|BORO|VILLAGE)$', '') else '' end))
  where status in ('waiting', 'working');
