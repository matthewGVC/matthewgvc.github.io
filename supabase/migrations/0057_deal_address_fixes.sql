-- ============================================================
-- 0057 — A DEAL'S ADDRESS PUT RIGHT BY HAND (the track record's map; Matt 2026-12-22: "Get these 12 on the map")
--
--   deal_address_fixes     the few addresses no service could place: as the sold list or Asana has it (was, town), how it is
--                          really spelled where that differs (address), where it is, and the two sources that say so (found_in).
--                          Read by the helper as it rebuilds the track record each morning (helper/deals/address-fixes.js), so a
--                          correction outlives the next import. Nobody signed in may read or write it from a page; a row is added
--                          by hand in Supabase. No unit, name, price, date or side. The rows are not in this file: the code is
--                          public, and where our closed deals are is not.
--   deal_points.source     may also be 'checked': the point came from that list.
--
-- Needs 0056. Safe to run more than once. The way back is supabase/undo/0057_undo.sql.
-- ============================================================
create table if not exists public.deal_address_fixes (
  id       bigint generated always as identity primary key,
  market   text not null check (market in ('NYC', 'NJ', 'FL')),
  was      text not null check (was ~ '^\d' and length(was) <= 120 and was !~ '\d{3}[- ]?\d{2}[- ]?\d{4}'),
  town     text not null default '' check (length(town) <= 60),
  address  text check (address ~ '^\d' and length(address) <= 120 and address !~ '\d{3}[- ]?\d{2}[- ]?\d{4}'),
  zip      text not null check (zip ~ '^\d{5}$'),
  lat      numeric not null check (lat between 24 and 42),
  lng      numeric not null check (lng between -88 and -73),
  found_in text not null check (found_in like '%;%' and length(found_in) <= 300),
  added_at timestamptz not null default now(),
  unique (market, was, town)
);
comment on table public.deal_address_fixes is
  'Closed deals'' addresses put right by hand (0057): spelling and spot, from two sources each. Read by the helper only.';

alter table public.deal_address_fixes enable row level security;
drop policy if exists "helper reads the address fixes" on public.deal_address_fixes;
create policy "helper reads the address fixes" on public.deal_address_fixes for select to authenticated
  using (public.member_role() = 'helper');
revoke all on public.deal_address_fixes from anon;
revoke insert, update, delete, truncate on public.deal_address_fixes from authenticated;

alter table public.deal_points drop constraint if exists deal_points_source_check;
alter table public.deal_points add constraint deal_points_source_check check (source in ('geosearch', 'census', 'checked'));
