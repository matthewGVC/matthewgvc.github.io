-- ============================================================
-- 0042 UNDO — the way back from 0042 (bikes and waitlists)
--
--   Puts save_building() back as 0031 left it (32 keys: bikes and waitlists are refused again). Facts already saved under
--   those two keys stay in buildings.facts, unread by anything and never lost; the Cheat Sheet and the facts backup
--   simply stop showing them once the page code goes back too. Owner SQL: Matt runs it in the Supabase SQL editor, never a
--   script or the helper. It lives in supabase/undo/, not supabase/migrations/, so no numbered run applies it. Safe to
--   run more than once. Back up first (node helper/backup.js).
-- ============================================================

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
