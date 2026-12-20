-- ============================================================
-- 0045 UNDO — the way back from 0045 (off the market, one way)
--
--   Puts ask_stage() back as 0043 wrote it: the five moves (lost, withdrawn, paused, back, fell-through), the deal stages
--   offered under the switch word 'on+deals', and a retry that skips the stored-stage test. The body below is copied
--   verbatim from supabase/migrations/0043_say_it_once.sql (0043's own undo only drops the function, so it does not hold it).
--   That body is coherent only with the OLD code (assets/js/stage-moves.js with five moves and the 'on+deals' word):
--   run this only after the code is put back too. A waiting stage row whose move is one 0045 retired ('back',
--   'fell-through') is unaffected here; while 0045 is live the desktop app fails such a row as "doesn't know that change".
--   Nothing else changes: no table, column or policy. Stop the desktop app first.
--   Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in supabase/undo/, not
--   supabase/migrations/, so no numbered run applies it. Safe to run more than once. Back up first (node helper/backup.js).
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
  v_deal    text[] := array['Accepted offer', 'In contract'];
  -- the SQL copy of assets/js/stage-moves.js: the stored stages each move is allowed from
  v_from    text[] := case p_move
    when 'lost'         then array['Prep', 'Live', 'Accepted offer', 'In contract']
    when 'withdrawn'    then array['Prep', 'Live', 'Accepted offer', 'In contract']
    when 'paused'       then array['Prep', 'Live', 'Accepted offer', 'In contract']
    when 'back'         then array['Off market']
    when 'fell-through' then array['Accepted offer', 'In contract']
  end;
  v_detail  text;
  v_last    record;
  v_retry   boolean := false;
  v_row     jsonb;
begin
  select role, name, markets into v_role, v_name, v_markets from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  if v_from is null then raise exception 'bad move'; end if;

  select market, side, asana_gid, stage into v_market, v_side, v_gid, v_stage from public.properties where id = p_id;
  if not found then raise exception 'not this listing'; end if;
  -- an ops manager: their own markets only (a null on either side means no)
  if v_role = 'ops' and (v_market = any (v_markets)) is not true then raise exception 'not allowed'; end if;
  if v_market is distinct from 'NYC' or coalesce(v_side, '') = 'buy' or coalesce(v_gid, '') = '' then
    raise exception 'not this listing';
  end if;

  -- two asks for one listing at the same moment take turns (nothing is locked on properties)
  perform pg_advisory_xact_lock(hashtext('ask_stage:' || p_id::text));

  -- the retry door: the newest stage row failed, for this same move, under a day ago
  select status, value, asked_at into v_last from public.asana_writes
   where property_id = p_id and field = 'stage' order by asked_at desc, id desc limit 1;
  if found and v_last.status = 'failed' and v_last.value = to_jsonb(p_move) and v_last.asked_at > now() - interval '1 day' then
    v_retry := true;
  end if;
  if not v_retry and (v_stage = any (v_from)) is not true then raise exception 'not from this stage'; end if;

  -- the switch: on, and heard from in the last 15 minutes; the deal stages need 'on+deals'
  select detail into v_detail from public.sync_state
   where kind = 'stage-write' and ok and detail in ('on', 'on+deals') and checked_at > now() - interval '15 minutes';
  if v_detail is null then raise exception 'switched off'; end if;
  if v_stage = any (v_deal) and v_detail <> 'on+deals' then raise exception 'switched off'; end if;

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
