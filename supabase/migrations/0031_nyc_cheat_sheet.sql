-- ============================================================
-- 0031 — THE NYC CHEAT SHEET (stage 7; decisions 48-56, Matt 11-05)
--
--   deal_sellers          one row per NYC deal: the seller names (free text, one per line) and the
--                         seller's attorney (name, firm, phone, email). Read on screen by every personal
--                         sign-in (owner, admin, marketing, ops, team, helper); the shared password and
--                         anon read nothing. Never printed, never in Errors, emails, tiles, pieces or the
--                         TV. Nothing writes it directly: only save_deal_sellers.
--     deal_seller_changes its own log (who changed which field, when). Not `changes`: the Overview,
--                         Errors and the weekly email read that table, and names must never reach them.
--     cheat_sheet_market(m) true for NYC only. The one place SQL names the market; it mirrors
--                         GVC_MARKETS.cheatSheet (assets/js/markets.js).
--     save_deal_sellers()   owner, admin and ops write a deal's seller lines; NYC deals only; a stale
--                         version is a conflict (as save_job); one log row per changed field.
--
--   save_building()       0028's, with three more keys in its list: totalShares, buildingTaxBase and
--                         taxYear (the co-op pied-à-terre inputs, GVC_FACTS.BUILDING_FACTS). Nothing
--                         else in it changes.
--
-- Matt, 12-11. Needs 0028. Safe to run more than once. Back up first (node helper/backup.js).
-- The way back is supabase/undo/0031_undo.sql (owner SQL, never a script; not applied by any run).
-- ============================================================

-- ---------- the one place SQL names the market ----------
-- Mirrors GVC_MARKETS.cheatSheet(market) in assets/js/markets.js: change both together.
create or replace function public.cheat_sheet_market(p_market text) returns boolean
language sql immutable as $$
  select coalesce(p_market = 'NYC', false)
$$;
revoke execute on function public.cheat_sheet_market(text) from public, anon;
grant  execute on function public.cheat_sheet_market(text) to authenticated;

-- ---------- the seller table ----------
create table if not exists public.deal_sellers (
  property_id    uuid primary key references public.properties(id) on delete cascade,
  sellers        text,
  attorney_name  text,
  attorney_firm  text,
  attorney_phone text,
  attorney_email text,
  version        integer not null default 1,
  updated_at     timestamptz default now(),
  updated_by     uuid references auth.users(id) on delete set null
);
comment on table public.deal_sellers is
  'The sellers'' names and the seller''s attorney, for NYC deals (0031). On screen for personal sign-ins only; never printed or used elsewhere. Written only by save_deal_sellers.';

alter table public.deal_sellers enable row level security;
drop policy if exists "personal sign-ins read deal sellers" on public.deal_sellers;
create policy "personal sign-ins read deal sellers" on public.deal_sellers for select to authenticated
  using (public.member_role() in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper'));
-- no insert, update or delete policy: writes go only through save_deal_sellers
revoke all on public.deal_sellers from anon;
revoke insert, update, delete, truncate on public.deal_sellers from authenticated;

-- ---------- its log ----------
create table if not exists public.deal_seller_changes (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  at          timestamptz default now(),
  field       text,
  old_value   text,
  new_value   text,
  asked_by    text,
  user_id     uuid references auth.users(id) on delete set null
);
create index if not exists deal_seller_changes_property on public.deal_seller_changes (property_id, at desc);
comment on table public.deal_seller_changes is
  'Who changed which seller or attorney field, and when (0031). Not `changes`. Only save_deal_sellers adds rows; a row is never edited or removed.';

alter table public.deal_seller_changes enable row level security;
drop policy if exists "personal sign-ins read deal seller changes" on public.deal_seller_changes;
create policy "personal sign-ins read deal seller changes" on public.deal_seller_changes for select to authenticated
  using (public.member_role() in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper'));
-- no insert, update or delete policy: only the function adds a row, and a row is never edited or removed
revoke all on public.deal_seller_changes from anon;
revoke insert, update, delete, truncate on public.deal_seller_changes from authenticated;

-- ---------- save_deal_sellers ----------
-- p_set is { "<field>": "<text or null>" } over sellers, attorney_name, attorney_firm, attorney_phone and
-- attorney_email. A value is trimmed text; empty (or null) means none. The first save of a deal needs
-- p_version 0 and makes version 1; later saves need the row's current version (stale is `conflict`).
-- Returns the row.
create or replace function public.save_deal_sellers(p_property uuid, p_version integer, p_set jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_role   text;
  v_name   text;
  v_market text;
  v_keys   text[] := array['sellers', 'attorney_name', 'attorney_firm', 'attorney_phone', 'attorney_email'];
  v_key    text;
  v_val    jsonb;
  v_new    text;
  v_old    text;
  v_cur    public.deal_sellers;
  v_found  boolean;
  v_set    jsonb := coalesce(p_set, '{}'::jsonb);
  v_vals   jsonb := '{}'::jsonb;
  v_changed text[] := '{}';
  v_row    jsonb;
begin
  select role, name into v_role, v_name from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  if jsonb_typeof(v_set) <> 'object' then raise exception 'bad set'; end if;
  for v_key in select jsonb_object_keys(v_set) loop
    if not (v_key = any (v_keys)) then raise exception 'bad key %', v_key; end if;
  end loop;

  select market into v_market from public.properties where id = p_property;
  if not found then raise exception 'no such deal'; end if;
  if not public.cheat_sheet_market(v_market) then raise exception 'not an NYC deal'; end if;

  -- clean each value: trimmed text, empty is none
  for v_key, v_val in select * from jsonb_each(v_set) loop
    if jsonb_typeof(v_val) = 'null' then v_new := null;
    elsif jsonb_typeof(v_val) in ('string', 'number') then v_new := nullif(btrim(v_val #>> '{}'), '');
    else raise exception 'bad value for %', v_key; end if;
    v_vals := v_vals || jsonb_build_object(v_key, v_new);
  end loop;

  select * into v_cur from public.deal_sellers where property_id = p_property for update;
  v_found := found;

  if not v_found then
    if p_version is distinct from 0 then raise exception 'conflict' using errcode = 'P0001'; end if;
    if v_vals = '{}'::jsonb then return null; end if;
    insert into public.deal_sellers (property_id, sellers, attorney_name, attorney_firm, attorney_phone, attorney_email, version, updated_at, updated_by)
      values (p_property, nullif(v_vals ->> 'sellers', ''), nullif(v_vals ->> 'attorney_name', ''), nullif(v_vals ->> 'attorney_firm', ''),
              nullif(v_vals ->> 'attorney_phone', ''), nullif(v_vals ->> 'attorney_email', ''), 1, now(), auth.uid())
      on conflict (property_id) do nothing;
    if not found then raise exception 'conflict' using errcode = 'P0001'; end if;
    for v_key in select jsonb_object_keys(v_vals) loop
      v_new := v_vals ->> v_key;
      if v_new is not null then
        insert into public.deal_seller_changes (property_id, field, old_value, new_value, asked_by, user_id)
          values (p_property, v_key, null, v_new, v_name, auth.uid());
      end if;
    end loop;
  else
    if p_version is distinct from v_cur.version then raise exception 'conflict' using errcode = 'P0001'; end if;
    v_row := to_jsonb(v_cur);
    for v_key in select jsonb_object_keys(v_vals) loop
      v_new := v_vals ->> v_key;
      v_old := v_row ->> v_key;
      if v_new is distinct from v_old then
        v_changed := v_changed || v_key;
        insert into public.deal_seller_changes (property_id, field, old_value, new_value, asked_by, user_id)
          values (p_property, v_key, v_old, v_new, v_name, auth.uid());
      end if;
    end loop;
    if array_length(v_changed, 1) is not null then
      update public.deal_sellers t set
        sellers        = case when 'sellers'        = any (v_changed) then v_vals ->> 'sellers'        else t.sellers end,
        attorney_name  = case when 'attorney_name'  = any (v_changed) then v_vals ->> 'attorney_name'  else t.attorney_name end,
        attorney_firm  = case when 'attorney_firm'  = any (v_changed) then v_vals ->> 'attorney_firm'  else t.attorney_firm end,
        attorney_phone = case when 'attorney_phone' = any (v_changed) then v_vals ->> 'attorney_phone' else t.attorney_phone end,
        attorney_email = case when 'attorney_email' = any (v_changed) then v_vals ->> 'attorney_email' else t.attorney_email end,
        version = t.version + 1, updated_at = now(), updated_by = auth.uid()
       where t.property_id = p_property and t.version = p_version;
    end if;
  end if;

  select to_jsonb(t) into v_row from public.deal_sellers t where t.property_id = p_property;
  return v_row;
end $$;
revoke execute on function public.save_deal_sellers(uuid, integer, jsonb) from public, anon;
grant  execute on function public.save_deal_sellers(uuid, integer, jsonb) to authenticated;

-- ---------- save_building: three more keys ----------
-- 0028's function, unchanged except its key list: totalShares, buildingTaxBase and taxYear join
-- GVC_FACTS.BUILDING_FACTS (assets/js/job-facts.js); a test compares the two lists.
create or replace function public.save_building(p_id uuid, p_version integer, p_set jsonb, p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_role    text;
  v_name    text;
  v_keys    text[] := array[
    'petPolicy', 'subletPolicy', 'piedATerre', 'piedATerreTax', 'llcPurchase', 'trustPurchase', 'guarantors', 'gifting',
    'coPurchasing', 'parentPurchase', 'postClosingLiquidity', 'debtToIncome', 'boardInterview', 'washerDryer', 'alterationRules', 'moveFees',
    'assessmentBreakdown', 'assessmentPurpose', 'maintenanceSurcharge', 'taxDeduction', 'amenityFee', 'utilities',
    'totalShares', 'buildingTaxBase', 'taxYear',
    'buildingUnits', 'buildingStaff', 'storage', 'schoolDistrict', 'keys', 'managementContacts', 'buildingNotes'];
  v_key     text;
  v_val     jsonb;
  v_chg     jsonb;
  v_facts   jsonb;
  v_row     jsonb;
  v_set     jsonb := coalesce(p_set, '{}'::jsonb);
  v_changes jsonb := coalesce(p_changes, '[]'::jsonb);
begin
  select role, name into v_role, v_name from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  if jsonb_typeof(v_set) <> 'object' then raise exception 'bad set'; end if;
  for v_key in select jsonb_object_keys(v_set) loop
    if not (v_key = any (v_keys)) then raise exception 'bad key %', v_key; end if;
  end loop;

  if v_set <> '{}'::jsonb then
    select facts into v_facts from public.buildings where id = p_id and version = p_version for update;
    if not found then raise exception 'conflict' using errcode = 'P0001'; end if;
    for v_key, v_val in select * from jsonb_each(v_set) loop
      if jsonb_typeof(v_val) = 'null' then v_facts := v_facts - v_key;
      else v_facts := v_facts || jsonb_build_object(v_key, v_val); end if;
    end loop;
    update public.buildings t set facts = v_facts, version = t.version + 1, updated_at = now()
     where t.id = p_id and t.version = p_version returning to_jsonb(t) into v_row;
    if v_row is null then raise exception 'conflict' using errcode = 'P0001'; end if;
  else
    select to_jsonb(t) into v_row from public.buildings t where t.id = p_id;
    if v_row is null then raise exception 'conflict' using errcode = 'P0001'; end if;
  end if;

  for v_chg in select * from jsonb_array_elements(v_changes) loop
    insert into public.building_changes (building_id, field, old_value, new_value, note, asked_by, user_id)
      values (p_id, v_chg ->> 'field', v_chg -> 'old_value', v_chg -> 'new_value', v_chg ->> 'note',
              coalesce(v_chg ->> 'asked_by', v_name), auth.uid());
  end loop;

  return v_row;
end $$;
revoke execute on function public.save_building(uuid, integer, jsonb, jsonb) from public, anon;
grant  execute on function public.save_building(uuid, integer, jsonb, jsonb) to authenticated;
