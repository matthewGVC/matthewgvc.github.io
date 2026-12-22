-- ============================================================
-- 0052 UNDO — the way back from 0052 (every market)
--
--   In this order:
--     1. every waiting stage row of a listing outside New York is failed in plain words: the desktop app from before 0052 does not
--        look at a listing's market, so with New York's switch on it would move them;
--     2. of two open folder asks the old index would refuse (one address in two towns), the newer is failed, and 0033's index is back;
--     3. ask_stage() is 0046's again, the folder policy is 0033's, and may_ask_folder_for() is gone.
--   The switch rows of the other markets in sync_state may stay: nothing reads them after this.
--   Take the site's code off first, and stop the desktop app: a page of the newer code is refused in New Jersey and Florida
--   once this has run ('not this listing'). The bodies below are copied verbatim from supabase/migrations/0046 and 0033.
--   Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in supabase/undo/, not
--   supabase/migrations/, so no numbered run applies it. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================

update public.asana_writes w set status = 'failed', error = 'that change is switched off right now. Change it in Asana', done_at = now()
  from public.properties p
 where p.id = w.property_id and w.field = 'stage' and w.status = 'waiting' and p.market is distinct from 'NYC';

update public.folder_requests r set status = 'failed', finished_at = now(),
       message = 'Another request for this address was already open. Ask again once that one is done.'
 where r.status in ('waiting', 'working') and exists (
   select 1 from public.folder_requests o where o.id <> r.id and o.status in ('waiting', 'working') and o.market = r.market
      and lower(o.address) = lower(r.address) and coalesce(lower(o.unit), '') = coalesce(lower(r.unit), '')
      and (o.asked_at, o.id) < (r.asked_at, r.id));
drop index if exists public.folder_requests_open_place;
create unique index folder_requests_open_place on public.folder_requests (market, lower(address), coalesce(lower(unit), ''))
  where status in ('waiting', 'working');

drop policy if exists "askers add folder requests" on public.folder_requests;
create policy "askers add folder requests"   on public.folder_requests for insert to authenticated with check (public.may_ask_folder());
drop function if exists public.may_ask_folder_for(text, uuid);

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
