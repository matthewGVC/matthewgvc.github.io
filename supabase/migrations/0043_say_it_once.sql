-- ============================================================
-- 0043 — SAY IT ONCE (R3, docs/superpowers/plans/2026-12-18-1400-r3-say-it-once.md; D158)
--
--   ask_stage(p_id, p_move)   a New York listing's job page asks for the listing to leave the market or come back:
--                     'lost', 'withdrawn', 'paused', 'back' or 'fell-through' (the move words of assets/js/stage-moves.js;
--                     a test holds the list below to that file). It adds ONE asana_writes row (field 'stage', asana_field
--                     'Listing Status', value the move word, asked_by the caller's name, change_id null) and nothing else:
--                     no changes row, and properties is never written. Asana stays the master of stage: the desktop app
--                     writes Asana, and the normal read brings the new stage back.
--                     It refuses unless every one of these holds:
--                       - the caller is an active owner, admin or ops member; an ops member only for a listing whose
--                         market is in their own markets (a null on either side means no);
--                       - the listing is a property in NYC, its side is not 'buy', and it has an Asana task;
--                       - its stored stage is one the move is allowed from (skipped by the retry door, below);
--                       - the switch is on and fresh: the sync_state row of kind 'stage-write' has ok true, detail 'on'
--                         or 'on+deals', and checked_at within 15 minutes, so a stopped desktop app closes the door by
--                         itself. A listing in Accepted offer or In contract needs 'on+deals';
--                       - no stage row for the listing is 'working' and younger than 10 minutes;
--                       - the caller has asked for fewer than 10 stage rows in the last hour (counted by asked_by and
--                         asked_at, whatever became of them).
--                     A stage row still waiting for the listing is marked failed with the reason "Replaced" (never
--                     deleted, so it still counts toward the 10).
--                     The retry door: when the listing's newest stage row is failed, is for this same move and is
--                     younger than a day, the stored-stage test is skipped (the read may already have brought back a
--                     half-done move's new stage). Every other test still applies, and the writer's own compare decides.
--                     Its refusals, as the page reads them: 'not allowed', 'bad move', 'not this listing', 'not from
--                     this stage', 'switched off', 'busy', 'too many'.
--   can_fix_error(p_table, p_owner)   who may claim or fix ONE Errors line. True wherever can_fix_errors() is (owner,
--                     admin, marketing: 0011, unchanged); also true for an active ops member when p_table is exactly
--                     'properties' and p_owner is a property whose market is in their markets (a null on either side,
--                     any other table, or an owner that is not a property, means no). match_claims.owner_id is a
--                     properties id or a dev_projects id and owner_table says which, so the table is asked as well:
--                     a development's own lines stay closed to ops, even on a row that carries a property's id.
--   match_claims      its one write policy, "fixers write match claims", is re-created on
--                     can_fix_error(owner_table, owner_id).
--
-- asana_writes needs no change: change_id was always nullable and no check limits field (0021). No table is added.
-- Safe to run more than once. The way back is supabase/undo/0043_undo.sql. Back up first (node helper/backup.js).
-- ============================================================

-- ---------- ask_stage: one row for the desktop app, and nothing else ----------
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

-- ---------- can_fix_error: ops may claim and fix a line on a listing in their own markets ----------
-- (an earlier draft of this file took the owner's id alone; the policy is dropped first so that one can go)
drop policy if exists "fixers write match claims" on public.match_claims;
drop function if exists public.can_fix_error(uuid);
create or replace function public.can_fix_error(p_table text, p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_fix_errors() or (p_table = 'properties' and exists (
    select 1 from public.members m join public.properties p on p.id = p_owner
     where m.user_id = auth.uid() and m.active and m.role = 'ops' and p.market = any (m.markets))) is true
$$;
revoke execute on function public.can_fix_error(text, uuid) from public, anon;
grant  execute on function public.can_fix_error(text, uuid) to authenticated;

create policy "fixers write match claims" on public.match_claims
  for all to authenticated using (public.can_fix_error(owner_table, owner_id)) with check (public.can_fix_error(owner_table, owner_id));
comment on table public.match_claims is
  'Who claimed an error on a job and who marked it fixed (Errors page). Owner, admin and marketing members write; an ops member writes for a listing in their own markets (0043); the team reads.';
