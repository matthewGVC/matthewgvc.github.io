-- ============================================================
-- 0088: A PRICE CHANGE AND A CONTRACT PRICE, SAVED FROM THE LISTING'S PAGE (the number is taken again just before it goes live)
--
--   ask_price(listing, what, from, to): one asana_writes row for the desktop app to write one number by (helper/price-write.js). what is
--   'current' or 'original', the field an asking price goes in (field 'price', value { field, from, to, stage }), or 'contract' (field
--   'contract', value { from, to, stage }). The rules and the sentences are assets/js/price-fix.js; this holds an SQL copy of who, which
--   listings, which field and what a price may be. stage is the listing's stage when it was asked: the desktop app sends nothing once
--   Asana says another. Asana's Contract Price is never read into the database, so only the desktop app can compare it with `from`.
--
--   A contract price is for the owner, admins and that market's ops alone (may_read_deal_market, 0048). The read rule below keeps its rows from
--   everybody else, and contract_price(listing) is how a page reads them: the last one saved, the newest try after it, and whether an older
--   deal's was left out. A price asked for before the listing last went to Pitch, Prep, Active or Off market, or on another task, is an older deal's.
--
--   one_ask_at_a_time (0084) also takes these two kinds.
--
-- Needs 0048, 0051 and 0084. Safe to run more than once; run it again after running 0084 again. Back up first (node helper/backup.js).
-- The way back: supabase/undo/0088_undo.sql.
-- ============================================================
create or replace function public.one_ask_at_a_time() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_other text;
begin
  if new.property_id is null or new.status is distinct from 'waiting' or new.field not in ('stage', 'fix', 'name', 'price', 'contract') then return new; end if;
  perform pg_advisory_xact_lock(hashtext('one_ask:' || new.property_id::text));
  select field into v_other from public.asana_writes where property_id = new.property_id and field in ('stage', 'fix', 'name', 'price', 'contract') and field <> new.field
     and status in ('waiting', 'working') and asked_at > now() - interval '10 minutes' order by asked_at desc limit 1;
  if v_other is not null then raise exception 'busy with the %', v_other; end if;   -- asana-fix.js: onItsWay says which; a page from before reads 'busy'
  return new;
end $$;
revoke execute on function public.one_ask_at_a_time() from public, anon, authenticated;

-- a contract price's row: nobody else's to read, whatever else lets them read the queue
-- (the same people as may_read_deal_market, looked up here: this rule is kept when 0088 is undone, and 0048's own way back drops that function)
create or replace function public.may_read_contract_of(p_property uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from public.properties p, public.members m where p.id = p_property and m.user_id = auth.uid() and m.active
                   and (m.role in ('owner', 'admin', 'helper') or (m.role = 'ops' and p.market = any (m.markets))));
end $$;
revoke execute on function public.may_read_contract_of(uuid) from public, anon;
grant  execute on function public.may_read_contract_of(uuid) to authenticated;
drop policy if exists "contract prices stay with ops" on public.asana_writes;
create policy "contract prices stay with ops" on public.asana_writes as restrictive for select to authenticated
  using (field <> 'contract' or public.may_read_contract_of(property_id));

-- a price as our copy of Asana's fields holds it: null for none, and for 0 ("not filled in")
create or replace function public.asana_price(p_fields jsonb, p_name text) returns numeric
language sql immutable set search_path = public as $$
  select case when (p_fields ->> p_name) ~ '^[0-9]+(\.[0-9]+)?$' then nullif((p_fields ->> p_name)::numeric, 0) end
$$;
revoke execute on function public.asana_price(jsonb, text) from public, anon, authenticated;

create or replace function public.ask_price(p_property uuid, p_what text, p_from numeric, p_to numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role     text;
  v_name     text;
  v_markets  text[];
  v_p        public.properties%rowtype;
  v_contract boolean := p_what = 'contract';
  v_field    text := case when p_what = 'contract' then 'contract' else 'price' end;
  v_f        jsonb;
  v_kind     text;
  v_sr       text;
  v_want     text;
  v_has      numeric;
  v_detail   text;
  v_row      jsonb;
begin
  -- 1. who
  select role, name, markets into v_role, v_name, v_markets from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  -- the listing's row is held, so two asks take turns (an insert elsewhere that only points at the listing doesn't wait for it)
  select * into v_p from public.properties where id = p_property for no key update;
  if not found then raise exception 'not this listing'; end if;
  if v_role = 'ops' and (v_p.market = any (v_markets)) is not true then raise exception 'not your market'; end if;

  -- 2. the price: whole dollars, $500 to $500,000,000, and a change
  if p_what is null or p_what not in ('current', 'original', 'contract') or p_to is null or p_to <> trunc(p_to) or p_to < 500 or p_to > 500000000
     or p_to is not distinct from p_from or p_from <= 0 then
    raise exception 'bad value';
  end if;

  -- 3. which listings: ask_fix's rule (0068), and its stage
  if v_p.market is null or coalesce(v_p.side, '') = 'buy' or coalesce(v_p.stage, 'Archived') = 'Archived' or coalesce(v_p.asana_gid, '') = ''
     or (v_p.asana ->> 'gid') is distinct from v_p.asana_gid or (v_p.asana ->> 'gone') is not null
     or coalesce(v_p.asana ->> 'name', '') ~* '\[\s*duplicate\s*\]'
     or (v_p.dev_project_id is not null and v_p.stage = 'Prep' and coalesce(nullif(v_p.asana ->> 'section', ''), 'TJ New Dev') ilike '%TJ New Dev%')
     or not (v_p.stage = any (case when v_contract then array['Accepted offer', 'In contract', 'Sold'] else array['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract'] end)) then
    raise exception 'not this listing';
  end if;
  -- a sale or a rental, in Asana as here: both, or neither, is refused (price-fix.js: saleRent). A contract price is a sale's
  v_f := coalesce(v_p.asana -> 'fields', '{}'::jsonb);
  v_kind := coalesce(v_p.kind, 'sale');
  v_sr := coalesce(v_f ->> 'Sale/Rent', '');
  if (v_sr ~* 'sale' and v_sr ~* 'rent') or (v_contract and v_kind <> 'sale')
     or v_kind is distinct from (case when coalesce(v_p.asana ->> 'name', '') ~* '\(\s*rental\s*\)\s*$' then 'rental' when v_sr ~* 'sale' then 'sale' when v_sr ~* 'rent' then 'rental' end) then
    raise exception 'not this listing';
  end if;

  -- 4. the switch: its own row, on for this market, and heard from in the last 15 minutes
  select detail into v_detail from public.sync_state
   where kind = 'price-write' and ok and detail like 'on:%' and checked_at > now() - interval '15 minutes';
  if v_detail is null or (v_p.market = any (string_to_array(substr(v_detail, 4), ','))) is not true then raise exception 'switched off'; end if;

  -- 5. one at a time, the two kinds together (the trigger looks at the other kinds)
  if exists (select 1 from public.asana_writes where property_id = p_property and field in ('price', 'contract') and status in ('waiting', 'working')
              and asked_at > now() - interval '10 minutes') then
    raise exception 'busy';
  end if;

  -- 6. an asking price: the field the page said is the one this stage changes, and `from` is what Asana held when it was last read, or
  -- what a save from here put there in the last ten minutes (not read back yet)
  if not v_contract then
    v_want := case when v_p.stage in ('Pitch', 'Prep') and public.asana_price(v_f, '💵 Current Price') is null then 'original' else 'current' end;
    if p_what <> v_want then raise exception 'moved'; end if;
    if not v_f ? (case p_what when 'current' then '💵 Current Price' else '💵 Original Price' end) then raise exception 'no field'; end if;
    v_has := public.asana_price(v_f, case p_what when 'current' then '💵 Current Price' else '💵 Original Price' end);
    if v_has is distinct from p_from and not exists (select 1 from public.asana_writes where property_id = p_property and field = 'price' and status = 'done' and task_gid = v_p.asana_gid
         and coalesce(done_at, asked_at) > now() - interval '10 minutes' and jsonb_typeof(value) = 'object' and value ->> 'field' = p_what and value -> 'to' = to_jsonb(p_from)) then
      raise exception 'changed';
    end if;
  end if;

  -- 7. twenty an hour for one person
  if (select count(*) from public.asana_writes where field in ('price', 'contract') and asked_by is not distinct from v_name and asked_at > now() - interval '1 hour') >= 20 then
    raise exception 'too many';
  end if;

  update public.asana_writes set status = 'failed', error = 'Replaced', done_at = now() where property_id = p_property and field = v_field and status = 'waiting';
  insert into public.asana_writes as w (property_id, change_id, task_gid, field, asana_field, value, asked_by)
    values (p_property, null, v_p.asana_gid, v_field, case p_what when 'current' then '💵 Current Price' when 'original' then '💵 Original Price' else '💵 Contract Price' end,
      jsonb_build_object('from', p_from, 'to', p_to, 'stage', v_p.stage) || case when v_contract then '{}'::jsonb else jsonb_build_object('field', p_what) end, v_name)
    returning to_jsonb(w) into v_row;
  return v_row;
end $$;
revoke execute on function public.ask_price(uuid, text, numeric, numeric) from public, anon;
grant  execute on function public.ask_price(uuid, text, numeric, numeric) to authenticated;

-- { last: { to, by, at } | null, tried: { to, from, status, error, seen, asked_at, done_at, by } | null, older }, or null for anyone who may not see it
create or replace function public.contract_price(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_p     public.properties%rowtype;
  v_since timestamptz;
  v_last  public.asana_writes%rowtype;
  v_try   public.asana_writes%rowtype;
begin
  select * into v_p from public.properties where id = p_property;
  if not found or public.may_read_deal_market(v_p.market) is not true or public.member_role() = 'helper' then return null; end if;
  select max(at) into v_since from public.changes
   where property_id = p_property and field = 'stage' and new_value in ('"Pitch"'::jsonb, '"Prep"'::jsonb, '"Live"'::jsonb, '"Off market"'::jsonb);
  select * into v_last from public.asana_writes where property_id = p_property and field = 'contract' and task_gid = v_p.asana_gid and status = 'done'
     and asked_at > coalesce(v_since, '-infinity') order by asked_at desc, id desc limit 1;
  select * into v_try from public.asana_writes where property_id = p_property and field = 'contract' and task_gid = v_p.asana_gid and status <> 'done' and error is distinct from 'Replaced'
     and asked_at > coalesce(v_since, '-infinity') and asked_at > coalesce(v_last.asked_at, '-infinity') order by asked_at desc, id desc limit 1;
  return jsonb_build_object(
    'last', case when v_last.id is not null then jsonb_build_object('to', v_last.value -> 'to', 'by', v_last.asked_by, 'at', coalesce(v_last.done_at, v_last.asked_at)) end,
    'tried', case when v_try.id is not null then jsonb_build_object('to', v_try.value -> 'to', 'from', v_try.value -> 'from', 'status', v_try.status, 'error', v_try.error,
       'seen', v_try.seen, 'asked_at', v_try.asked_at, 'done_at', v_try.done_at, 'by', v_try.asked_by) end,
    'older', exists (select 1 from public.asana_writes where property_id = p_property and field = 'contract' and task_gid = v_p.asana_gid and asked_at <= v_since
       and (status in ('done', 'working') or error in ('Asana did not answer. Check Asana', 'it took too long. Check Asana'))));
end $$;
revoke execute on function public.contract_price(uuid) from public, anon;
grant  execute on function public.contract_price(uuid) to authenticated;
notify pgrst, 'reload schema';
