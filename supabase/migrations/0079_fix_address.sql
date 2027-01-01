-- ============================================================
-- 0079: FIX THE ADDRESS from a listing's page (the number is taken again just before it goes live)
--
--   ask_name(listing, from, address, unit, to): one asana_writes row, field 'name', for the desktop app to rename the task by
--   (helper/address-write.js). The rules and the sentences are assets/js/address-fix.js; this holds the name's shape and everything only the
--   database can see: who, the market, the switch, another deal on the home, a development's home, one still being built or on the pipeline,
--   and a change that is on its way or not read back yet. Whether the new address is taken is the desktop app's to look at.
--
--   one_ask_at_a_time: a trigger on asana_writes. A listing's stage, dates and name are changed one at a time: an ask of one kind is refused
--   ('busy with the stage', 'the fix' or 'the name') while one of another kind is waiting or being sent and under ten minutes old. Each ask's own rules for its own kind (a newer one
--   replaces one still waiting, and so on) stay where they are, and no other kind of row is looked at: a step's tick, the folder's tick, and
--   a zip or a link saved from Facts go on as before. Each ask function takes its own lock first and this one after it, always in that order.
--
-- Needs 0051, 0072 to 0075. Safe to run more than once. Back up first (node helper/backup.js). The way back: supabase/undo/0079_undo.sql.
-- ============================================================
create or replace function public.one_ask_at_a_time() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_other text;
begin
  if new.property_id is null or new.status is distinct from 'waiting' or new.field not in ('stage', 'fix', 'name') then return new; end if;
  perform pg_advisory_xact_lock(hashtext('one_ask:' || new.property_id::text));
  select field into v_other from public.asana_writes where property_id = new.property_id and field in ('stage', 'fix', 'name') and field <> new.field
     and status in ('waiting', 'working') and asked_at > now() - interval '10 minutes' order by asked_at desc limit 1;
  if v_other is not null then raise exception 'busy with the %', v_other; end if;   -- asana-fix.js: onItsWay says which; a page from before reads 'busy'
  return new;
end $$;
revoke execute on function public.one_ask_at_a_time() from public, anon, authenticated;
drop trigger if exists one_ask_at_a_time on public.asana_writes;
create trigger one_ask_at_a_time before insert on public.asana_writes for each row execute function public.one_ask_at_a_time();

create or replace function public.ask_name(p_id uuid, p_from text, p_address text, p_unit text, p_to text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role    text;
  v_name    text;
  v_markets text[];
  v_p       public.properties%rowtype;
  v_last    public.asana_writes%rowtype;
  v_unit    text := coalesce(p_unit, '');
  v_detail  text;
  v_row     jsonb;
  v_built   text;
begin
  -- 1. who
  select role, name, markets into v_role, v_name, v_markets from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  select * into v_p from public.properties where id = p_id;
  if not found then raise exception 'not this listing'; end if;
  if v_role = 'ops' and (v_p.market = any (v_markets)) is not true then raise exception 'not your market'; end if;

  -- 2. which: ours to sell or rent, on the books, with a live Asana task read since it was linked; never a development's home
  if v_p.market is null or coalesce(v_p.side, '') = 'buy' or coalesce(v_p.stage, 'Archived') in ('Archived', 'Off market') or coalesce(v_p.asana_gid, '') = ''
     or (v_p.asana ->> 'gid') is distinct from v_p.asana_gid or (v_p.asana ->> 'gone') is not null or coalesce(v_p.asana ->> 'name', '') ~* '\[\s*duplicate\s*\]'
     or v_p.dev_project_id is not null or exists (select 1 from public.dev_projects where house_listing_id = p_id)
     or exists (select 1 from public.dev_pipeline where asana_gid = v_p.asana_gid and gone_at is null)
     or coalesce(v_p.asana ->> 'section', '') ilike '%TJ New Dev%' then
    raise exception 'not this listing';
  end if;

  -- 3. the name: a street that starts with its number, a unit or none, and the whole built one way (address-fix.js: nameFrom)
  v_built := p_address || case when v_unit = '' then '' else ' - ' || v_unit end || case when v_p.kind = 'rental' then ' (Rental)' else '' end;
  if p_from is null or p_address is null or p_to is null or p_address !~ '^[0-9][^[:space:]]* [^[:space:]]' or p_address ~ '[](),[[:cntrl:]]|  | - ' or length(p_address) > 120
     or p_address <> btrim(p_address) or v_unit <> btrim(v_unit) or v_unit ~ '[](),[[:cntrl:]]|  | - ' or length(v_unit) > 20
     or p_to <> v_built
     or p_to = p_from then
    raise exception 'bad value';
  end if;

  -- 4. the switch: its own row, on for this market, and heard from in the last 15 minutes
  select detail into v_detail from public.sync_state
   where kind = 'name-write' and ok and detail like 'on:%' and checked_at > now() - interval '15 minutes';
  if v_detail is null or (v_p.market = any (string_to_array(substr(v_detail, 4), ','))) is not true then raise exception 'switched off'; end if;

  -- 5. one at a time (the trigger looks at the other kinds)
  perform pg_advisory_xact_lock(hashtext('ask_name:' || p_id::text));
  if exists (select 1 from public.asana_writes where property_id = p_id and field = 'name' and status in ('waiting', 'working')
              and asked_at > now() - interval '10 minutes') then
    raise exception 'busy';
  end if;
  -- the newest one landed and the sync has not used it yet, or nobody knows if it landed
  select * into v_last from public.asana_writes where property_id = p_id and field = 'name' order by asked_at desc, id desc limit 1;
  if found and ((v_last.status = 'done' and coalesce(v_last.done_at, v_last.asked_at) > now() - interval '1 day'
                 and (v_p.asana ->> 'nameAsk') is distinct from v_last.id::text and (v_p.asana ->> 'name') = (v_last.value ->> 'from'))
             or (v_last.status = 'failed' and v_last.error in ('Asana did not answer. Check Asana', 'it took too long. Check Asana')
                 and coalesce(v_last.done_at, v_last.asked_at) > now() - interval '10 minutes')) then
    raise exception 'still reading';
  end if;

  -- 6. Asana's name is the one the person saw
  if (v_p.asana ->> 'name') is distinct from p_from then raise exception 'changed'; end if;

  -- 7. any other deal on this home, whatever its stage: renaming one would split the home's record
  if v_p.place_id is not null and exists (select 1 from public.properties where place_id = v_p.place_id and id <> p_id) then raise exception 'another deal'; end if;

  -- 8. twenty an hour for one person
  if (select count(*) from public.asana_writes where field = 'name' and asked_by is not distinct from v_name and asked_at > now() - interval '1 hour') >= 20 then
    raise exception 'too many';
  end if;

  update public.asana_writes set status = 'failed', error = 'Replaced', done_at = now() where property_id = p_id and field = 'name' and status = 'waiting';
  insert into public.asana_writes as w (property_id, change_id, task_gid, field, asana_field, value, asked_by)
    values (p_id, null, v_p.asana_gid, 'name', 'Name', jsonb_build_object('from', p_from, 'to', p_to, 'address', p_address, 'unit', v_unit), v_name)
    returning to_jsonb(w) into v_row;
  return v_row;
end $$;
revoke execute on function public.ask_name(uuid, text, text, text, text) from public, anon;
grant  execute on function public.ask_name(uuid, text, text, text, text) to authenticated;
notify pgrst, 'reload schema';
