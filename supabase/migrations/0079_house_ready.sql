-- ============================================================
-- 0079 - a new house is ready to list, asked for from the workspace, and its way back
--
--   A New Jersey house being built has one Asana task, in the TJ New Dev section of NJ Listings. 'ready-to-list' moves that task to In Prep
--   to List; 'still-building' puts it back. Each is one asana_writes row of field 'stage', like ask_stage's, and the desktop app makes the
--   move. No second task is ever made. Only a house of a New Jersey development, and only from the section stored now: a blank one is refused.
--   ask_stage is not touched: it still refuses a house being built, and refuses these two words as a bad move.
--   Way back: supabase/undo/0078_undo.sql. Safe to run more than once.
-- ============================================================

create or replace function public.ask_house(p_id uuid, p_move text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role    text;
  v_name    text;
  v_markets text[];
  v_p       public.properties%rowtype;
  -- the SQL copy of assets/js/stage-moves.js: the section each move starts from. Asana's own names start with an emoji, so the words are looked for
  v_from    text := case p_move
    when 'ready-to-list'  then 'tj new dev'
    when 'still-building' then 'in prep to list'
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
  -- ours to sell, in New Jersey, a development's, with a live task
  if v_p.market is distinct from 'NJ' or coalesce(v_p.side, '') = 'buy' or coalesce(v_p.asana_gid, '') = ''
     or (v_p.asana ->> 'gid') is distinct from v_p.asana_gid or (v_p.asana ->> 'gone') is not null
     or (v_p.dev_project_id is null and not exists (select 1 from public.dev_projects where house_listing_id = p_id)) then
    raise exception 'not this listing';
  end if;
  if exists (select 1 from public.dev_pipeline where asana_gid = v_p.asana_gid and gone_at is null)
     and not exists (select 1 from public.sync_state where kind = 'stage-write-pipeline' and ok and detail = 'on'
                       and checked_at > now() - interval '15 minutes') then
    raise exception 'on the pipeline';
  end if;

  -- two asks for one listing at the same moment take turns, the other moves' too
  perform pg_advisory_xact_lock(hashtext('ask_stage:' || p_id::text));

  if v_p.stage is distinct from 'Prep' or strpos(lower(coalesce(v_p.asana ->> 'section', '')), v_from) = 0 then raise exception 'not from this stage'; end if;
  -- the way back is only for one that came from TJ New Dev and hasn't left In Prep since (the desktop app keeps the day)
  if p_move = 'still-building' and (v_p.asana ->> 'leftNewDevAt') is null then raise exception 'not from this stage'; end if;

  if not exists (select 1 from public.sync_state where kind = 'stage-write-nj' and ok and detail = 'on+back' and checked_at > now() - interval '15 minutes') then
    raise exception 'switched off';
  end if;

  -- one at a time for a listing, and not the same move again within ten minutes of its being done; nor while this house's own task is being asked for
  if exists (select 1 from public.asana_writes where property_id = p_id and field = 'stage'
       and ((status in ('waiting', 'working') and asked_at > now() - interval '10 minutes')
         or (status = 'done' and value = to_jsonb(p_move) and coalesce(done_at, asked_at) > now() - interval '10 minutes')))
     or exists (select 1 from public.dev_asks a where a.kind = 'house' and a.status in ('waiting', 'working')
       and a.dev_project_id in (select d.id from public.dev_projects d where d.id = v_p.dev_project_id or d.house_listing_id = p_id)
       and (a.value ->> 'lot' is null or a.value ->> 'lot' = regexp_replace(lower(btrim(coalesce(v_p.core ->> 'unit', ''))), '^house\s+', ''))) then
    raise exception 'busy';
  end if;
  if (select count(*) from public.asana_writes where field = 'stage' and asked_by is not distinct from v_name
       and asked_at > now() - interval '1 hour') >= 10 then
    raise exception 'too many';
  end if;

  update public.asana_writes set status = 'failed', error = 'Replaced', done_at = now()
   where property_id = p_id and field = 'stage' and status = 'waiting';
  insert into public.asana_writes as w (property_id, change_id, task_gid, field, asana_field, value, asked_by)
    values (p_id, null, v_p.asana_gid, 'stage', 'Listing Status', to_jsonb(p_move), v_name)
    returning to_jsonb(w) into v_row;
  return v_row;
end $$;
revoke execute on function public.ask_house(uuid, text) from public, anon;
grant  execute on function public.ask_house(uuid, text) to authenticated;
notify pgrst, 'reload schema';
