-- ============================================================
-- 0040 — THE TEAM'S DEAL RECORDS (stage R5, first half; D153, Matt 2026-12-17)
--
--   deal_records      one row per tab of a deal file (the sheet sent to a deal's attorneys): where it came from,
--                     the address and apartment, the team's side, the price, shares, the terms and milestone dates
--                     as the sheet words them, and the place and building it is on when the workspace has them.
--   deal_parties      the people and firms on a record: sellers, purchasers, both attorneys, both sides' agents,
--                     the managing agent, their assistant and the closing agent, each with the contact lines the
--                     sheet gives.
--   may_read_deals()  true for the owner, admins, ops managers and the desktop helper. It names its roles, so a
--                     site lead (0041), marketing, an agent, the shared sign-in, the TV login and a stranger are
--                     all refused.
--
--   Who reads: may_read_deals(). Who writes: the helper adds and changes records and their people while a record
--   is not corrected; the owner corrects a record or its people, which marks it (corrected_at), and from then on
--   the helper can do nothing to it. Nobody deletes a record (the way back is the undo file).
--
--   Left out by design: a Social Security number, a tax ID, a card or account number. The helper keeps only a
--   fixed list of fields (helper/deals/guard.js) and drops a value with one of six number shapes; deal_text_ok()
--   below refuses the same six for both tables' text, so one that slipped past the helper is refused here too:
--     123-45-6789 (with dashes, spaces, dots, long dashes or a mix) · 123 456 789 (three threes) · 12-3456789 ·
--     nine digits standing alone · four groups of digits like a card · 12 or more digits in a row
--   (scripts/test-migrations.js runs one list of samples through guard.js and through these checks.)
--
--   Kept keys of deal_records.terms (guard.js TERM_KEYS): propertyName, shares, commonInterest, salePrice,
--   askingPrice, maintenance, commonCharges, taxes, assessment, flipTax, flipTaxPaidBy, commission, financingAmount,
--   financingContingency, financing, proposedClosing, inclusions, exclusions, mansionTax, capitalContribution,
--   listingNumber, exclusiveDate, referral, type, rooms, bedrooms, baths, acceptedOffer, transactionSheetOut,
--   dueDiligenceOut, contractsOut, signedContract, rfcDone, boardPackageSent, boardPackageSubmitted, interviewDate,
--   boardApproved, closingDate.
--
-- Needs 0008 (member_role) and 0025 (places, buildings). Safe to run more than once. Back up first
-- (node helper/backup.js). The way back is supabase/undo/0040_undo.sql (owner SQL, never a script).
-- A later file (0047) narrows who reads these two tables, by market: run it again after running this one.
-- ============================================================

-- ---------- who reads ----------
create or replace function public.may_read_deals() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'ops', 'helper'))
$$;
revoke execute on function public.may_read_deals() from public, anon;
grant  execute on function public.may_read_deals() to authenticated;

-- ---------- the number shapes the tables refuse ----------
-- false when the text holds one; the two tables' checks call it with their text columns joined by ' | '
create or replace function public.deal_text_ok(t text) returns boolean
language sql immutable set search_path = public as $$
  select t !~ '(^|[^0-9])[0-9]{3}[-. –—][0-9]{2}[-. –—][0-9]{4}([^0-9]|$)'
     and t !~ '(^|[^0-9])[0-9]{3}([-. –—])[0-9]{3}\2[0-9]{3}([^0-9]|$)'
     and t !~ '(^|[^0-9])[0-9]{2}-[0-9]{7}([^0-9]|$)'
     and t !~ '(^|[^0-9])[0-9]{9}([^0-9]|$)'
     and t !~ '(^|[^0-9])[0-9]{4}[- ][0-9]{4}[- ][0-9]{4}[- ][0-9]{3,4}([^0-9]|$)'
     and t !~ '[0-9]{12,}'
$$;
revoke execute on function public.deal_text_ok(text) from public, anon;
grant  execute on function public.deal_text_ok(text) to authenticated;

-- ---------- the records ----------
create table if not exists public.deal_records (
  id            uuid primary key default gen_random_uuid(),
  source        text not null check (source in ('nyc-progress', 'nyc-closed')),
  source_tab    text not null,
  source_hash   text,
  market        text not null default 'NYC' check (market in ('NYC', 'NJ', 'FL')),
  side          text check (side in ('list', 'buy', 'both')),
  address       text,
  unit          text,
  property_name text,
  kind          text check (kind in ('coop', 'condo')),
  sale_price    numeric,
  shares        numeric,
  closing_date  date,
  contract_date date,
  terms         jsonb not null default '{}'::jsonb check (jsonb_typeof(terms) = 'object'),
  place_id      uuid references public.places(id) on delete set null,
  building_id   uuid references public.buildings(id) on delete set null,
  property_id   uuid references public.properties(id) on delete set null,
  version       integer not null default 1,
  imported_at   timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references auth.users(id) on delete set null,
  corrected_at  timestamptz,
  gone_at       timestamptz,
  constraint deal_records_source_tab_key unique (source, source_tab),
  constraint deal_records_no_private_numbers check (public.deal_text_ok(
    coalesce(source_tab, '') || ' | ' || coalesce(address, '') || ' | ' || coalesce(unit, '') || ' | ' ||
    coalesce(property_name, '') || ' | ' || terms::text))
);
comment on table public.deal_records is
  'One row per tab of a team deal file (0040, D153). Read by the owner, admins, ops and the helper only. The helper imports; the owner corrects. Social Security numbers, tax IDs and account numbers are left out by design.';
create index if not exists deal_records_place_idx on public.deal_records (place_id) where place_id is not null;
create index if not exists deal_records_building_idx on public.deal_records (building_id) where building_id is not null;

-- ---------- the people on a record ----------
create table if not exists public.deal_parties (
  id        uuid primary key default gen_random_uuid(),
  deal_id   uuid not null references public.deal_records(id) on delete cascade,
  role      text not null check (role in ('seller', 'purchaser', 'seller_attorney', 'purchaser_attorney', 'seller_agent',
                                           'buyer_agent', 'manager', 'manager_assistant', 'closing_agent')),
  position  integer not null default 1,
  name      text,
  firm      text,
  address   text,
  office    text,
  cell      text,
  home      text,
  fax       text,
  phone     text,
  email     text,
  ours      boolean not null default false,
  constraint deal_parties_deal_role_position_key unique (deal_id, role, position),
  constraint deal_parties_no_private_numbers check (public.deal_text_ok(
    coalesce(name, '') || ' | ' || coalesce(firm, '') || ' | ' || coalesce(address, '') || ' | ' || coalesce(office, '') || ' | ' ||
    coalesce(cell, '') || ' | ' || coalesce(home, '') || ' | ' || coalesce(fax, '') || ' | ' || coalesce(phone, '') || ' | ' || coalesce(email, '')))
);
comment on table public.deal_parties is
  'The people and firms on a deal record (0040): sellers, purchasers, attorneys, agents, the managing agent and the closing agent. Read by the owner, admins, ops and the helper only.';

-- ---------- stamps ----------
-- A record: who changed it and when, a version, and the corrected mark when the owner is the one changing it.
-- Only his own statement counts (trigger depth 1): a place or building he deletes unlinks its records through the
-- foreign key, and that is not a correction.
create or replace function public.deal_record_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then new.version := old.version + 1; end if;
  if public.member_role() = 'owner' and pg_trigger_depth() = 1 then new.corrected_at := now(); end if;
  return new;
end $$;
drop trigger if exists deal_record_stamp on public.deal_records;
create trigger deal_record_stamp before insert or update on public.deal_records
  for each row execute function public.deal_record_stamp();

-- A people row the owner adds, changes or removes marks its record corrected.
create or replace function public.deal_party_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.member_role() = 'owner' then
    update public.deal_records set corrected_at = now()
     where id = coalesce(new.deal_id, old.deal_id);
    if tg_op = 'UPDATE' and new.deal_id is distinct from old.deal_id then
      update public.deal_records set corrected_at = now() where id = old.deal_id;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists deal_party_stamp on public.deal_parties;
create trigger deal_party_stamp after insert or update or delete on public.deal_parties
  for each row execute function public.deal_party_stamp();

-- ---------- row security ----------
alter table public.deal_records enable row level security;
alter table public.deal_parties enable row level security;

drop policy if exists "owner admin ops read deal records" on public.deal_records;
create policy "owner admin ops read deal records" on public.deal_records for select to authenticated
  using (public.may_read_deals());
drop policy if exists "helper adds deal records" on public.deal_records;
create policy "helper adds deal records" on public.deal_records for insert to authenticated
  with check (public.member_role() = 'helper' and corrected_at is null);
drop policy if exists "helper changes deal records" on public.deal_records;
create policy "helper changes deal records" on public.deal_records for update to authenticated
  using (public.member_role() = 'helper' and corrected_at is null)
  with check (public.member_role() = 'helper' and corrected_at is null);
drop policy if exists "owner corrects deal records" on public.deal_records;
create policy "owner corrects deal records" on public.deal_records for update to authenticated
  using (public.member_role() = 'owner') with check (public.member_role() = 'owner');
-- no delete policy: a record is never deleted from a signed-in session

drop policy if exists "owner admin ops read deal parties" on public.deal_parties;
create policy "owner admin ops read deal parties" on public.deal_parties for select to authenticated
  using (public.may_read_deals());
drop policy if exists "helper adds deal parties" on public.deal_parties;
create policy "helper adds deal parties" on public.deal_parties for insert to authenticated
  with check (public.member_role() = 'helper'
              and exists (select 1 from public.deal_records d where d.id = deal_id and d.corrected_at is null));
drop policy if exists "helper changes deal parties" on public.deal_parties;
create policy "helper changes deal parties" on public.deal_parties for update to authenticated
  using (public.member_role() = 'helper'
         and exists (select 1 from public.deal_records d where d.id = deal_id and d.corrected_at is null))
  with check (public.member_role() = 'helper'
              and exists (select 1 from public.deal_records d where d.id = deal_id and d.corrected_at is null));
drop policy if exists "helper removes deal parties" on public.deal_parties;
create policy "helper removes deal parties" on public.deal_parties for delete to authenticated
  using (public.member_role() = 'helper'
         and exists (select 1 from public.deal_records d where d.id = deal_id and d.corrected_at is null));
drop policy if exists "owner adds deal parties" on public.deal_parties;
create policy "owner adds deal parties" on public.deal_parties for insert to authenticated
  with check (public.member_role() = 'owner');
drop policy if exists "owner corrects deal parties" on public.deal_parties;
create policy "owner corrects deal parties" on public.deal_parties for update to authenticated
  using (public.member_role() = 'owner') with check (public.member_role() = 'owner');
drop policy if exists "owner removes deal parties" on public.deal_parties;
create policy "owner removes deal parties" on public.deal_parties for delete to authenticated
  using (public.member_role() = 'owner');

revoke all on public.deal_records from anon;
revoke all on public.deal_parties from anon;
revoke delete, truncate on public.deal_records from authenticated;
revoke truncate on public.deal_parties from authenticated;
