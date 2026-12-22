-- ============================================================
-- 0056 — WHERE EACH CLOSED DEAL IS (the track record's map; Matt 2026-12-22)
--
--   deal_points          one row per address of a closed deal: its point, its zip as the address service has it, and
--                        whether it could be placed. Looked up once by helper/deals/points.js and kept. The key is
--                        market|street|town, so there is no unit, name, price or date here. `live` says a closed deal
--                        has the address today: one whose deal went away is kept, not shown and not asked about again.
--   save_deal_points()   the only way a row gets in, and what sets `live`. The helper alone may call it.
--   team_deal_points()   key, lat, lng of the placed, live addresses: all a page needs to draw the map. An active owner,
--                        admin, marketing or team member gets every market; an ops manager their own markets
--                        (may_read_deal_market, 0048); the site lead, the shared sign-in, the TV login and a stranger
--                        get none. Agents and marketing already see these addresses in team_track_record() (0050).
--
-- Needs 0040 and 0048. Safe to run more than once. The way back is supabase/undo/0056_undo.sql.
-- ============================================================
create table if not exists public.deal_points (
  key       text primary key check (length(key) between 4 and 200),
  market    text not null check (market in ('NYC', 'NJ', 'FL')),
  status    text not null check (status in ('placed', 'unsure', 'none')),
  lat       numeric,
  lng       numeric,
  zip       text check (zip ~ '^\d{5}$'),
  source    text not null check (source in ('geosearch', 'census')),
  live      boolean not null default true,
  looked_at timestamptz not null default now(),
  constraint deal_points_placed_has_a_point check ((status = 'placed') = (lat is not null and lng is not null)),
  constraint deal_points_zip_is_placed check (zip is null or status = 'placed')
);
comment on table public.deal_points is
  'Where each closed deal is on the track record''s map (0056): one row per address, looked up once by helper/deals/points.js. Read by the helper only; pages call team_deal_points().';

-- keys: every address with a closed deal today. rows: what was just looked up, a thousand at most
create or replace function public.save_deal_points(rows jsonb, keys text[]) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed' using errcode = '42501'; end if;
  if rows is null or jsonb_typeof(rows) <> 'array' then raise exception 'the rows must be a list'; end if;
  if keys is null or cardinality(keys) = 0 then raise exception 'an empty set is refused'; end if;
  n := jsonb_array_length(rows);
  if n > 1000 or cardinality(keys) > 3000 then raise exception 'too many rows'; end if;
  if exists (select 1 from jsonb_array_elements(rows) r where not public.deal_text_ok(coalesce(r->>'key', ''))) then
    raise exception 'a key holds a private number';
  end if;
  insert into public.deal_points (key, market, status, lat, lng, zip, source)
    select x.key, x.market, x.status, x.lat, x.lng, x.zip, x.source
      from jsonb_to_recordset(rows) as x(key text, market text, status text, lat numeric, lng numeric, zip text, source text)
  on conflict (key) do update set status = excluded.status, lat = excluded.lat, lng = excluded.lng, zip = excluded.zip,
    source = excluded.source, looked_at = now();
  update public.deal_points p set live = (p.key = any(keys)) where p.live is distinct from (p.key = any(keys));
  return n;
end $$;
revoke execute on function public.save_deal_points(jsonb, text[]) from public, anon;
grant  execute on function public.save_deal_points(jsonb, text[]) to authenticated;

create or replace function public.team_deal_points()
returns table (key text, lat numeric, lng numeric)
language sql stable security definer set search_path = public as $$
  select p.key, p.lat, p.lng
    from public.deal_points p
   where p.status = 'placed' and p.live
     and exists (select 1 from public.members m where m.user_id = auth.uid() and m.active
                    and (m.role in ('owner', 'admin', 'marketing', 'team') or (m.role = 'ops' and public.may_read_deal_market(p.market))))
   order by p.key
$$;
revoke execute on function public.team_deal_points() from public, anon;
grant  execute on function public.team_deal_points() to authenticated;

alter table public.deal_points enable row level security;
drop policy if exists "helper reads the deal points" on public.deal_points;
create policy "helper reads the deal points" on public.deal_points for select to authenticated
  using (public.member_role() = 'helper');
revoke all on public.deal_points from anon;
revoke insert, update, delete, truncate on public.deal_points from authenticated;
