-- ============================================================
-- 0048 — THE TRACK RECORD (stage R5, second half; Matt 2026-12-21)
--
--   deal_sold_list          the "All Sold" tab of the team's sold list, one row per line, as it is. Replaced as a whole
--                           by each import; read by the desktop helper only.
--   deal_closings           every closed deal in one place: New York, New Jersey and Florida, both sides, sales and
--                           rentals; and one row per buy-side deal under contract. Rebuilt as a whole by each run of
--                           helper/deals/closings.js from the sold list, Asana and the deal sheets, so its ids change
--                           and nothing may link to them. A mistake is fixed at its source and the next run shows it.
--   may_read_deal_market()  the owner, admins and the helper: any market. An ops manager: their own markets only.
--                           It is the rule for deal_closings, and from here on for 0040's two tables as well, whose
--                           select policies are made again under the same names.
--   replace_deal_sold_list(), replace_deal_closings()
--                           the only way a row gets in. The helper alone may call them. Each takes the whole set and
--                           swaps it in one transaction, and refuses an empty set, more than 3,000 rows, a set more
--                           than 20 rows shorter than the last one (unless forced by hand), and any address, unit or
--                           town holding a private number (deal_text_ok, 0040).
--
--   Nobody, the owner included, writes either table directly. There is no column for a person outside the team.
--   Running 0040 again brings its wider read rule back: run this file after it.
--
-- Needs 0008, 0025 and 0040. Safe to run more than once. Back up first (node helper/backup.js).
-- The way back is supabase/undo/0048_undo.sql (owner SQL, never a script); run it before 0040's.
-- ============================================================

-- ---------- who reads ----------
create or replace function public.may_read_deal_market(m text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid() and active
                   and (role in ('owner', 'admin', 'helper') or (role = 'ops' and m = any(markets))))
$$;
revoke execute on function public.may_read_deal_market(text) from public, anon;
grant  execute on function public.may_read_deal_market(text) to authenticated;

-- ---------- the sold list, as it is ----------
create table if not exists public.deal_sold_list (
  id          uuid primary key default gen_random_uuid(),
  market      text not null check (market in ('NYC', 'NJ', 'FL')),
  address     text not null,
  unit        text,
  town        text,
  zip         text,
  price       numeric not null check (price >= 0),
  closed_on   date not null,
  imported_at timestamptz not null default now()
);
comment on table public.deal_sold_list is
  'The All Sold tab of the team''s sold list (0048), replaced as a whole by each import. Read by the helper only; deal_closings is what a page reads.';

-- ---------- every closed deal, and buy-side deals under contract ----------
create table if not exists public.deal_closings (
  id          uuid primary key default gen_random_uuid(),
  market      text not null check (market in ('NYC', 'NJ', 'FL')),
  state       text not null check (state in ('closed', 'contract')),
  kind        text not null check (kind in ('sale', 'rental')),
  side        text check (side in ('list', 'buy', 'both')),
  address     text not null,
  unit        text,
  town        text,
  zip         text,
  closed_on   date,
  price       numeric check (price >= 0),
  price_from  text check (price_from in ('list', 'sheet', 'elliman')),
  agents      text[] not null default '{}',
  place_id    uuid references public.places(id) on delete set null,
  building_id uuid references public.buildings(id) on delete set null,
  property_id uuid references public.properties(id) on delete set null,
  deal_id     uuid,   -- the deal sheet (deal_records); no foreign key, so 0040's undo still runs
  from_list   boolean not null default false,
  asana_gids  text[] not null default '{}',
  built_at    timestamptz not null default now(),
  constraint deal_closings_contract_has_no_close check (state = 'closed' or (closed_on is null and price is null)),
  constraint deal_closings_price_has_a_source check ((price is null) = (price_from is null))
);
comment on table public.deal_closings is
  'The track record (0048): one row per closed deal and per buy-side deal under contract. Rebuilt as a whole by helper/deals/closings.js; ids change, so link to nothing here. Read by the owner, admins, the helper, and an ops manager in their own markets.';
create index if not exists deal_closings_closed_idx on public.deal_closings (closed_on desc nulls last, id);

-- ---------- the two writers ----------
create or replace function public.replace_deal_sold_list(rows jsonb, force boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer; had integer;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed' using errcode = '42501'; end if;
  if rows is null or jsonb_typeof(rows) <> 'array' then raise exception 'the rows must be a list'; end if;
  lock table public.deal_sold_list in exclusive mode;
  n := jsonb_array_length(rows);
  select count(*) into had from public.deal_sold_list;
  if n = 0 then raise exception 'an empty set is refused'; end if;
  if n > 3000 then raise exception 'more than 3000 rows is refused'; end if;
  if not coalesce(force, false) and n < had - 20 then raise exception 'the set is shorter by more than 20 rows (% now, % given)', had, n; end if;
  if exists (select 1 from jsonb_array_elements(rows) r
              where not public.deal_text_ok(coalesce(r->>'address', '')) or not public.deal_text_ok(coalesce(r->>'unit', ''))
                 or not public.deal_text_ok(coalesce(r->>'town', ''))) then
    raise exception 'an address, unit or town holds a private number';
  end if;
  delete from public.deal_sold_list where true;
  insert into public.deal_sold_list (market, address, unit, town, zip, price, closed_on)
    select x.market, x.address, x.unit, x.town, x.zip, x.price, x.closed_on
      from jsonb_to_recordset(rows) as x(market text, address text, unit text, town text, zip text, price numeric, closed_on date);
  return n;
end $$;
revoke execute on function public.replace_deal_sold_list(jsonb, boolean) from public, anon;
grant  execute on function public.replace_deal_sold_list(jsonb, boolean) to authenticated;

create or replace function public.replace_deal_closings(rows jsonb, force boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer; had integer;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed' using errcode = '42501'; end if;
  if rows is null or jsonb_typeof(rows) <> 'array' then raise exception 'the rows must be a list'; end if;
  lock table public.deal_closings in exclusive mode;
  n := jsonb_array_length(rows);
  select count(*) into had from public.deal_closings;
  if n = 0 then raise exception 'an empty set is refused'; end if;
  if n > 3000 then raise exception 'more than 3000 rows is refused'; end if;
  if not coalesce(force, false) and n < had - 20 then raise exception 'the set is shorter by more than 20 rows (% now, % given)', had, n; end if;
  if exists (select 1 from jsonb_array_elements(rows) r
              where not public.deal_text_ok(coalesce(r->>'address', '')) or not public.deal_text_ok(coalesce(r->>'unit', ''))
                 or not public.deal_text_ok(coalesce(r->>'town', ''))) then
    raise exception 'an address, unit or town holds a private number';
  end if;
  delete from public.deal_closings where true;
  insert into public.deal_closings (market, state, kind, side, address, unit, town, zip, closed_on, price, price_from, agents,
                                    place_id, building_id, property_id, deal_id, from_list, asana_gids)
    select x.market, x.state, x.kind, x.side, x.address, x.unit, x.town, x.zip, x.closed_on, x.price, x.price_from, coalesce(x.agents, '{}'),
           x.place_id, x.building_id, x.property_id, x.deal_id, coalesce(x.from_list, false), coalesce(x.asana_gids, '{}')
      from jsonb_to_recordset(rows) as x(market text, state text, kind text, side text, address text, unit text, town text, zip text,
             closed_on date, price numeric, price_from text, agents text[], place_id uuid, building_id uuid, property_id uuid,
             deal_id uuid, from_list boolean, asana_gids text[]);
  return n;
end $$;
revoke execute on function public.replace_deal_closings(jsonb, boolean) from public, anon;
grant  execute on function public.replace_deal_closings(jsonb, boolean) to authenticated;

-- ---------- row security ----------
alter table public.deal_sold_list enable row level security;
alter table public.deal_closings enable row level security;
drop policy if exists "helper reads the sold list" on public.deal_sold_list;
create policy "helper reads the sold list" on public.deal_sold_list for select to authenticated
  using (public.member_role() = 'helper');
drop policy if exists "deal readers read closings in their markets" on public.deal_closings;
create policy "deal readers read closings in their markets" on public.deal_closings for select to authenticated
  using (public.may_read_deal_market(market));
-- no insert, update or delete policy on either: the two functions above are the only writers
revoke all on public.deal_sold_list from anon;
revoke all on public.deal_closings from anon;
revoke insert, update, delete, truncate on public.deal_sold_list from authenticated;
revoke insert, update, delete, truncate on public.deal_closings from authenticated;

-- 0040's two read rules, now by market: an ops manager reads the deal sheets of their own markets
drop policy if exists "owner admin ops read deal records" on public.deal_records;
create policy "owner admin ops read deal records" on public.deal_records for select to authenticated
  using (public.may_read_deal_market(market));
drop policy if exists "owner admin ops read deal parties" on public.deal_parties;
create policy "owner admin ops read deal parties" on public.deal_parties for select to authenticated
  using (exists (select 1 from public.deal_records d where d.id = deal_id and public.may_read_deal_market(d.market)));
