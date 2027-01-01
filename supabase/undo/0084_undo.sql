-- The way back from 0084 (owner SQL, never a script). Who was chosen in the workspace is lost; the deals themselves stay, and the
-- morning job goes on writing them without the stage and the dates. Put the page and the app back first.
drop function if exists public.client_deals();
drop function if exists public.set_client_deal_agents(uuid, text[]);
drop table if exists public.client_deal_agents;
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
                                    place_id, building_id, property_id, deal_id, from_list, asana_gids, agents_from)
    select x.market, x.state, x.kind, x.side, x.address, x.unit, x.town, x.zip, x.closed_on, x.price, x.price_from, coalesce(x.agents, '{}'),
           x.place_id, x.building_id, x.property_id, x.deal_id, coalesce(x.from_list, false), coalesce(x.asana_gids, '{}'), x.agents_from
      from jsonb_to_recordset(rows) as x(market text, state text, kind text, side text, address text, unit text, town text, zip text,
             closed_on date, price numeric, price_from text, agents text[], place_id uuid, building_id uuid, property_id uuid,
             deal_id uuid, from_list boolean, asana_gids text[], agents_from text);
  return n;
end $$;
revoke execute on function public.replace_deal_closings(jsonb, boolean) from public, anon;
grant  execute on function public.replace_deal_closings(jsonb, boolean) to authenticated;
alter table public.deal_closings drop constraint if exists deal_closings_stage_of_a_contract;
alter table public.deal_closings drop column if exists stage, drop column if exists offer_on, drop column if exists signed_on, drop column if exists closing_on;
