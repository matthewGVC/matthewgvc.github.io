-- ============================================================
-- 0074 — a listing moved forward from the workspace, with the day it happened
--
--   Matt, 2026-12-31: "We should be able to work ENTIRELY end to end in the workspace, not replacing asana, but as a shell to asana".
--   Six moves: on the market, offer accepted, signed, closed (two ways), everything done. Each is one asana_writes row of field 'stage',
--   like ask_stage's, with the date the move writes in stage_on and the date the person saw in Asana in stage_from. The desktop app writes
--   the date, then moves the task; Asana's own rules do the rest. ask_stage is not touched, and refuses these words as a bad move.
--   They need the market's switch to say on+back and the 'stage-forward' row, which only a desktop app that can make them writes.
--   Way back: supabase/undo/0074_undo.sql. Safe to run more than once.
-- ============================================================

alter table public.asana_writes add column if not exists stage_on date;
alter table public.asana_writes add column if not exists stage_from date;

create or replace function public.ask_forward(p_id uuid, p_move text, p_on date, p_from date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role    text;
  v_name    text;
  v_markets text[];
  v_p       public.properties%rowtype;
  v_section text;
  v_kind    text;
  v_held    jsonb;
  v_has     date;
  -- the SQL copy of assets/js/stage-moves.js: the stored stages each move is allowed from, and the Asana date it writes
  v_from    text[] := case p_move
    when 'go-active'   then array['Prep']
    when 'offer-in'    then array['Live']
    when 'signed'      then array['Accepted offer']
    when 'closed-open' then array['In contract']
    when 'closed-done' then array['In contract']
    when 'finished'    then array['Sold', 'Rented']
  end;
  v_field   text := case p_move
    when 'go-active'   then '🗓️ Listing Date'
    when 'offer-in'    then '🗓️ AO Date'
    when 'signed'      then '🗓️ CS Date'
    when 'closed-open' then '🗓️ Closing Date'
    when 'closed-done' then '🗓️ Closing Date'
  end;
  v_row     jsonb;
begin
  -- who: as ask_stage asks it
  select role, name, case when cardinality(markets) > 0 then markets else array[market] end
    into v_role, v_name, v_markets from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  if v_from is null then raise exception 'bad move'; end if;

  select * into v_p from public.properties where id = p_id;
  if not found then raise exception 'not this listing'; end if;
  if v_role = 'ops' and (v_p.market = any (v_markets)) is not true then raise exception 'not allowed'; end if;
  v_kind := case v_p.market when 'NYC' then 'stage-write' when 'NJ' then 'stage-write-nj' when 'FL' then 'stage-write-fl' end;
  -- ours to sell or rent, with a live task that has been read since it was linked (its dates are compared below)
  if v_kind is null or coalesce(v_p.side, '') = 'buy' or coalesce(v_p.asana_gid, '') = ''
     or (v_p.asana ->> 'gid') is distinct from v_p.asana_gid or (v_p.asana ->> 'gone') is not null then
    raise exception 'not this listing';
  end if;
  v_section := coalesce(v_p.asana ->> 'section', '');
  if v_p.market <> 'NYC' then
    if v_section ilike '%TJ New Dev%'
       or (v_section = '' and v_p.market = 'NJ' and coalesce(v_p.stage, '') = 'Prep'
           and (v_p.dev_project_id is not null or exists (select 1 from public.dev_projects where house_listing_id = p_id))) then
      raise exception 'still being built';
    end if;
    if exists (select 1 from public.dev_pipeline where asana_gid = v_p.asana_gid and gone_at is null)
       and not exists (select 1 from public.sync_state where kind = 'stage-write-pipeline' and ok and detail = 'on'
                         and checked_at > now() - interval '15 minutes') then
      raise exception 'on the pipeline';
    end if;
  end if;

  -- two asks for one listing at the same moment take turns, ask_stage's too
  perform pg_advisory_xact_lock(hashtext('ask_stage:' || p_id::text));

  if (v_p.stage = any (v_from)) is not true or (p_move = 'finished' and v_section !~* 'post-?closing') then
    raise exception 'not from this stage';
  end if;

  -- the market's switch, with its second word, and the forward moves' own row naming the market
  if not exists (select 1 from public.sync_state where kind = v_kind and ok and detail = 'on+back' and checked_at > now() - interval '15 minutes')
     or not exists (select 1 from public.sync_state where kind = 'stage-forward' and ok and detail like 'on:%'
          and v_p.market = any (string_to_array(substr(detail, 4), ',')) and checked_at > now() - interval '15 minutes') then
    raise exception 'switched off';
  end if;

  -- the date: none for 'finished', nor for an offer where the task has no such field (AO Date outside New York)
  v_held := coalesce(v_p.asana -> 'fields', '{}'::jsonb);
  if v_field is null or (p_move = 'offer-in' and v_p.market <> 'NYC' and not v_held ? v_field) then
    if p_on is not null or p_from is not null then raise exception 'bad date'; end if;
  else
    if not v_held ? v_field then raise exception 'no field'; end if;
    if p_on is null or p_on < date '2010-01-01' or p_on > (now() at time zone 'America/New_York')::date then raise exception 'bad date'; end if;
    -- what Asana held when it was last read: the date the person saw, or the new one already; or our own save from the last ten minutes
    begin v_has := left(nullif(v_held ->> v_field, ''), 10)::date; exception when others then raise exception 'changed'; end;
    if v_has is distinct from p_from and v_has is distinct from p_on
       and not exists (select 1 from public.asana_writes where property_id = p_id and coalesce(done_at, asked_at) > now() - interval '10 minutes'
             and ((field = 'fix' and status = 'done' and p_from is not null and (
                     (p_move = 'offer-in' and value -> 'acceptedOfferOn' ->> 'to' = p_from::text)
                  or (p_move = 'signed' and value -> 'contractOn' ->> 'to' = p_from::text)
                  or (p_move in ('closed-open', 'closed-done') and value -> 'closedOn' ->> 'to' = p_from::text)))
               or (field = 'stage' and value = to_jsonb(p_move) and stage_on = p_from
                   and (status = 'done' or error = 'the date was saved, but the listing was not moved')))) then
      raise exception 'changed';
    end if;
  end if;

  -- one at a time for a listing, and not the same move again within ten minutes of its being done
  if exists (select 1 from public.asana_writes where property_id = p_id and field = 'stage'
       and ((status in ('waiting', 'working') and asked_at > now() - interval '10 minutes')
         or (status = 'done' and value = to_jsonb(p_move) and coalesce(done_at, asked_at) > now() - interval '10 minutes'))) then
    raise exception 'busy';
  end if;
  if (select count(*) from public.asana_writes where field = 'stage' and asked_by is not distinct from v_name
       and asked_at > now() - interval '1 hour') >= 10 then
    raise exception 'too many';
  end if;

  update public.asana_writes set status = 'failed', error = 'Replaced', done_at = now()
   where property_id = p_id and field = 'stage' and status = 'waiting';
  insert into public.asana_writes as w (property_id, change_id, task_gid, field, asana_field, value, asked_by, stage_on, stage_from)
    values (p_id, null, v_p.asana_gid, 'stage', 'Listing Status', to_jsonb(p_move), v_name, p_on, p_from)
    returning to_jsonb(w) into v_row;
  return v_row;
end $$;
revoke execute on function public.ask_forward(uuid, text, date, date) from public, anon;
grant  execute on function public.ask_forward(uuid, text, date, date) to authenticated;
notify pgrst, 'reload schema';
