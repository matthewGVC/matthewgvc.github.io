-- ============================================================
-- 0083 — DEALS FOR OUR BUYERS AND TENANTS (workflow map, 2026-12-31)
--
--   deal_closings.stage, offer_on, signed_on, closing_on
--                               what Asana says of a deal under contract, written by the morning job. Null on a closed row.
--   replace_deal_closings()     0067's, with the four new columns; every limit in it is unchanged.
--   client_deal_agents          who a deal belongs to when Asana names nobody, chosen in the workspace. Never written into
--                               deal_closings, so the morning's rebuild can't lose or move it. It counts only while the deal is the
--                               one it was chosen for: the same market, kind, address and unit, and no task that wasn't there then.
--   set_client_deal_agents()    the one way to choose, change or (with an empty list) take away: the owner, admins, and an ops
--                               manager in their own markets. Refused where Asana names somebody.
--   client_deals()              the deals under way. The owner and admins: all. An ops manager: their own markets. An agent: only
--                               those that are theirs, without agents or chooser. Everybody else: none.
--
-- No client's name, price or note is in any of it. Needs 0032, 0048 and 0067. Safe to run more than once. Back up first.
-- The way back is supabase/undo/0083_undo.sql.
-- ============================================================
alter table public.deal_closings add column if not exists stage text;
alter table public.deal_closings add column if not exists offer_on date;
alter table public.deal_closings add column if not exists signed_on date;
alter table public.deal_closings add column if not exists closing_on date;
alter table public.deal_closings drop constraint if exists deal_closings_stage_of_a_contract;
alter table public.deal_closings add constraint deal_closings_stage_of_a_contract check (
  (stage is null or (state = 'contract' and stage in ('Accepted offer', 'In contract')))
  and (state = 'contract' or (offer_on is null and signed_on is null and closing_on is null)));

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
                                    place_id, building_id, property_id, deal_id, from_list, asana_gids, agents_from, stage, offer_on, signed_on, closing_on)
    select x.market, x.state, x.kind, x.side, x.address, x.unit, x.town, x.zip, x.closed_on, x.price, x.price_from, coalesce(x.agents, '{}'),
           x.place_id, x.building_id, x.property_id, x.deal_id, coalesce(x.from_list, false), coalesce(x.asana_gids, '{}'), x.agents_from, x.stage, x.offer_on, x.signed_on, x.closing_on
      from jsonb_to_recordset(rows) as x(market text, state text, kind text, side text, address text, unit text, town text, zip text,
             closed_on date, price numeric, price_from text, agents text[], place_id uuid, building_id uuid, property_id uuid,
             deal_id uuid, from_list boolean, asana_gids text[], agents_from text, stage text, offer_on date, signed_on date, closing_on date);
  return n;
end $$;
revoke execute on function public.replace_deal_closings(jsonb, boolean) from public, anon;
grant  execute on function public.replace_deal_closings(jsonb, boolean) to authenticated;

-- ---------- who a deal belongs to, when Asana names nobody ----------
create table if not exists public.client_deal_agents (
  id         uuid primary key default gen_random_uuid(),
  market     text not null check (market in ('NYC', 'NJ', 'FL')),
  kind       text not null check (kind in ('sale', 'rental')),
  address    text not null,
  unit       text,
  asana_gids text[] not null check (cardinality(asana_gids) > 0),
  agents     text[] not null check (cardinality(agents) between 1 and 2),
  chosen_by  text not null,
  chosen_at  timestamptz not null default now()
);
comment on table public.client_deal_agents is
  'Whose deal it is, chosen in the workspace where Asana names nobody (0083). Written only by set_client_deal_agents(); read through client_deals().';
alter table public.client_deal_agents enable row level security;
drop policy if exists "owner and the app read chosen agents" on public.client_deal_agents;
create policy "owner and the app read chosen agents" on public.client_deal_agents for select to authenticated
  using (public.member_role() in ('owner', 'helper'));
revoke all on public.client_deal_agents from anon;
revoke insert, update, delete, truncate on public.client_deal_agents from authenticated;

create or replace function public.set_client_deal_agents(p_deal uuid, p_agents text[]) returns void
language plpgsql security definer set search_path = public as $$
declare d public.deal_closings%rowtype; who text; list text[];
begin
  if coalesce(public.member_role(), '') not in ('owner', 'admin', 'ops') then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct a), '{}') into list from unnest(coalesce(p_agents, '{}')) a;
  if cardinality(list) > 2 then raise exception 'two people at most'; end if;
  if array_position(list, null) is not null or exists (select 1 from unnest(list) a where a !~ '^[a-z][a-z0-9-]{1,59}$') then raise exception 'that is not somebody on the team list'; end if;
  lock table public.client_deal_agents in share row exclusive mode;
  select * into d from public.deal_closings where id = p_deal and state = 'contract' and stage is not null;
  if not found or not public.may_read_deal_market(d.market) then raise exception 'This deal has changed since the page opened. Reload the page.'; end if;
  if d.agents <> '{}' then raise exception 'Asana already names the agent. Reload the page.'; end if;
  if cardinality(d.asana_gids) = 0 then raise exception 'this deal has no Asana task'; end if;
  delete from public.client_deal_agents where asana_gids && d.asana_gids;
  if cardinality(list) = 0 then return; end if;
  select m.name into who from public.members m where m.user_id = auth.uid() and m.active limit 1;
  insert into public.client_deal_agents (market, kind, address, unit, asana_gids, agents, chosen_by)
    values (d.market, d.kind, d.address, d.unit, d.asana_gids, list, coalesce(nullif(btrim(who), ''), 'the team'));
end $$;
revoke execute on function public.set_client_deal_agents(uuid, text[]) from public, anon;
grant  execute on function public.set_client_deal_agents(uuid, text[]) to authenticated;

create or replace function public.client_deals()
returns table (deal uuid, market text, kind text, address text, unit text, town text, stage text, offer_on date, signed_on date, closing_on date,
               asana_gid text, built_at timestamptz, agents text[], chosen_by text, chosen_at timestamptz)
language sql stable security definer set search_path = public as $$
  with me as (select public.member_role() as role, public.my_roster_id() as roster),
  deals as (
    select c.*, case when c.agents <> '{}' then c.agents else coalesce(w.agents, '{}') end as whose, w.chosen_by as by_whom, w.chosen_at as at_when
      from public.deal_closings c
      left join public.client_deal_agents w
        on c.agents = '{}' and cardinality(c.asana_gids) > 0 and c.asana_gids <@ w.asana_gids
       and w.market = c.market and w.kind = c.kind and w.address = c.address and w.unit is not distinct from c.unit
     where c.state = 'contract' and c.stage is not null)
  select d.id, d.market, d.kind, d.address, d.unit, d.town, d.stage, d.offer_on, d.signed_on, d.closing_on, d.asana_gids[1], d.built_at,
         case when me.role = 'team' then null else d.whose end, case when me.role = 'team' then null else d.by_whom end, case when me.role = 'team' then null else d.at_when end
    from deals d cross join me
   where (me.role in ('owner', 'admin', 'ops') and public.may_read_deal_market(d.market))
      or (me.role = 'team' and me.roster is not null and me.roster = any(d.whose))
   order by d.closing_on nulls last, d.address, d.unit nulls first, d.id
$$;
revoke execute on function public.client_deals() from public, anon;
grant  execute on function public.client_deals() to authenticated;
