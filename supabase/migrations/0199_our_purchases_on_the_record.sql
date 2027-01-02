-- ============================================================
-- 0199 (a placeholder: it takes the next free number on the day): our own purchases on the track record.
--
--   deal_closings.our_purchase   true on a sold-list line that is our own purchase of a property, as the workspace or a person
--                                says (buy_side_answers, 0091). Set by the morning's rebuild (helper/deals/closings.js).
--   replace_deal_closings()      0083's, with that one column; every limit in it is unchanged.
--   team_track_record()          0050's, and an agent isn't given a marked row. Everybody else keeps it, and it is still counted.
--
-- Needs 0083. Safe to run more than once. Back up first. The way back is supabase/undo/0199_undo.sql.
-- ============================================================
alter table public.deal_closings add column if not exists our_purchase boolean not null default false;
comment on column public.deal_closings.our_purchase is 'Our own purchase of a property: on the record, and not given to agents by team_track_record().';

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
                                    place_id, building_id, property_id, deal_id, from_list, asana_gids, agents_from, stage, offer_on, signed_on, closing_on, our_purchase)
    select x.market, x.state, x.kind, x.side, x.address, x.unit, x.town, x.zip, x.closed_on, x.price, x.price_from, coalesce(x.agents, '{}'),
           x.place_id, x.building_id, x.property_id, x.deal_id, coalesce(x.from_list, false), coalesce(x.asana_gids, '{}'), x.agents_from, x.stage, x.offer_on, x.signed_on, x.closing_on, coalesce(x.our_purchase, false)
      from jsonb_to_recordset(rows) as x(market text, state text, kind text, side text, address text, unit text, town text, zip text,
             closed_on date, price numeric, price_from text, agents text[], place_id uuid, building_id uuid, property_id uuid,
             deal_id uuid, from_list boolean, asana_gids text[], agents_from text, stage text, offer_on date, signed_on date, closing_on date, our_purchase boolean);
  return n;
end $$;
revoke execute on function public.replace_deal_closings(jsonb, boolean) from public, anon;
grant  execute on function public.replace_deal_closings(jsonb, boolean) to authenticated;

create or replace function public.team_track_record()
returns table (market text, kind text, side text, address text, unit text, town text, building text, year integer, agents text[])
language sql stable security definer set search_path = public as $$
  select c.market, c.kind, c.side, c.address, c.unit, c.town, b.label, extract(year from c.closed_on)::integer, c.agents
    from public.deal_closings c
    left join public.buildings b on b.id = c.building_id
   where c.state = 'closed'
     and exists (select 1 from public.members m where m.user_id = auth.uid() and m.active
                    and (m.role <> 'team' or not c.our_purchase)
                    and (m.role in ('owner', 'admin', 'marketing', 'team') or (m.role = 'ops' and public.may_read_deal_market(c.market))))
   order by extract(year from c.closed_on) desc nulls last, c.address, c.unit nulls first, c.id
$$;
revoke execute on function public.team_track_record() from public, anon;
grant  execute on function public.team_track_record() to authenticated;
