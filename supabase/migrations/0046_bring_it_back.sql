-- ============================================================
-- 0046 — BRING IT BACK, AND THE DEAL THAT FELL THROUGH (R3c, docs/superpowers/plans/2026-12-20-0500-r3c-bring-it-back.md; D165)
--
--   ask_stage(p_id, p_move)   replaces 0045's. Same signature, same security definer and search path, same grants.
--                     Matt, 2026-12-20: single moves that email people are fine (only a bulk run was the trouble). So the workspace
--                     may make three more moves, each ONE section move in Asana, whose own rules then rebuild the checklist and
--                     email the team: 'back-prep' and 'back-active' (from Off market, to In Prep to List or Active) and
--                     'deal-fell-through' (from Accepted offer or In contract, to Active). They are `loud`.
--                     The move words, their stored `from` stages and which moves are loud are held to assets/js/stage-moves.js
--                     by scripts/test-migrations.js. R3's 'back' and 'fell-through' stay refused ('bad move'); the new words are
--                     different on purpose, so an old failed row with the value 'back' can never open the retry door.
--   What changes from 0045:
--     - six moves in v_from; any other word raises 'bad move';
--     - v_loud: true for the three new moves. The retry door applies only when NOT v_loud (a loud move is judged by v_from
--       alone; the writer's own section test makes a late retry a quiet success or a refusal that sends nothing);
--     - the switch is 'on' or 'on+back'; a loud move needs 'on+back', else 'switched off';
--     - for a loud move: a stage row for this listing that is waiting or working and asked under 10 minutes ago, or done for the
--       same move with done_at (else asked_at) under 10 minutes ago, raises 'busy'. A failed row never counts.
--   Everything else is kept exactly as 0045 had it: owner, admin or ops only (ops in their own markets), New York only, never a
--   buy side, an Asana task, the advisory lock, the switch fresh within 15 minutes, no stage row 'working' for under 10 minutes,
--   ten asks an hour, a waiting row "Replaced" by a newer ask, and its refusal texts. ONE asana_writes row is added.
--
-- 0043's and 0045's headers (applied files, left as they were) describe older lists.
-- No table, column or policy changes. Safe to run more than once. The way back is supabase/undo/0046_undo.sql.
-- Back up first (node helper/backup.js).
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

  -- the switch: on, and heard from in the last 15 minutes
  select detail into v_detail from public.sync_state
   where kind = 'stage-write' and ok and detail in ('on', 'on+back') and checked_at > now() - interval '15 minutes';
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
