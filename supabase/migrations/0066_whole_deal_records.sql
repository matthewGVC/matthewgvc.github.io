-- ============================================================
-- 0066: A FALLEN DEAL'S RECORD IS NEVER MIXED OR HIDDEN (a fix to 0065; 2026-12-28)
--
--   mark_deal_fell()     0065's, with one test more: a listing back in a deal within 2 hours clears its marks only on records whose tab is still
--                        in the file. One already set aside for the next buyer (gone_at, helper/deals/import.js) keeps its mark: without it no page
--                        would show it.
--   deal_back(id)        0065's, with the same test, for the same reason.
--   save_deal_record()   the desktop app's import writes a record, its people and its hash in one go, and never one that has fallen through.
--
-- Needs 0040 and 0065. Safe to run more than once; run it again after running 0065 again. It goes on before the import that calls it
-- (helper/deals/import.js). The way back is supabase/undo/0066_undo.sql, once the import is back on the older code.
-- ============================================================
create or replace function public.mark_deal_fell() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_deal   text[] := array['Accepted offer', 'In contract'];
  v_places uuid[] := array_remove(array[old.place_id, new.place_id], null);   -- the sync can change the stage and the place in one save
begin
  if new.side is not distinct from 'buy' or new.kind is not distinct from 'rental' then return null; end if;
  begin
    if old.stage = any (v_deal) and new.stage = 'Live' then
      if not exists (select 1 from public.properties p where p.id <> new.id and p.place_id = any (v_places) and p.stage = any (v_deal)
                        and p.side is distinct from 'buy' and p.kind is distinct from 'rental') then
        update public.deal_records set fell_at = now(), fell_from = new.id
         where place_id = any (v_places) and source = 'nyc-progress' and side in ('list', 'both') and gone_at is null and fell_at is null;
      end if;
    elsif old.stage = 'Live' and new.stage = any (v_deal) then
      update public.deal_records set fell_at = null, fell_from = null
       where fell_from = new.id and gone_at is null and fell_at > now() - interval '2 hours';   -- one set aside is a finished story
    end if;
  exception when others then
    raise warning 'mark_deal_fell: %', sqlerrm;
  end;
  return null;
end $$;
revoke execute on function public.mark_deal_fell() from public, anon, authenticated;

create or replace function public.deal_back(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_market text;
begin
  select market into v_market from public.deal_records where id = p_id;
  if v_market is null or public.may_read_deal_market(v_market) is not true or public.member_role() = 'helper' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.deal_records set fell_at = null, fell_from = null where id = p_id and fell_at is not null and gone_at is null;
  return p_id;
end $$;
revoke execute on function public.deal_back(uuid) from public, anon;
grant  execute on function public.deal_back(uuid) to authenticated;

-- ---------- the import's one write of a record ----------
-- The record, its people and its hash, all or nothing: a run that stops, or a listing that falls through in the middle, never leaves one deal's
-- facts beside another's people. p_id null makes the record. A record changed since the import read it, corrected, or fallen through is refused whole.
create or replace function public.save_deal_record(p_id uuid, p_version integer, p_record jsonb, p_people jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v public.deal_records; v_id uuid := p_id;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_id is null then
    insert into public.deal_records (source, source_tab, market) values (p_record ->> 'source', p_record ->> 'source_tab', p_record ->> 'market') returning * into v;
    v_id := v.id;
  else
    select * into v from public.deal_records where id = v_id and version = p_version and fell_at is null and corrected_at is null
      and source = p_record ->> 'source' and source_tab = p_record ->> 'source_tab' for update;
    if not found then raise exception 'conflict'; end if;
  end if;
  delete from public.deal_parties where deal_id = v_id;
  insert into public.deal_parties (deal_id, role, position, name, firm, address, office, cell, home, fax, phone, email, ours)
    select v_id, p.role, coalesce(p.position, 1), p.name, p.firm, p.address, p.office, p.cell, p.home, p.fax, p.phone, p.email, coalesce(p.ours, false)
      from jsonb_populate_recordset(null::public.deal_parties, p_people) p;
  v := jsonb_populate_record(v, p_record);
  update public.deal_records set side = v.side, address = v.address, unit = v.unit, property_name = v.property_name, kind = v.kind,
    sale_price = v.sale_price, shares = v.shares, closing_date = v.closing_date, contract_date = v.contract_date, terms = v.terms,
    place_id = v.place_id, building_id = v.building_id, market = v.market, source_hash = v.source_hash, gone_at = null
   where id = v_id;
  return v_id;
end $$;
revoke execute on function public.save_deal_record(uuid, integer, jsonb, jsonb) from public, anon;
grant  execute on function public.save_deal_record(uuid, integer, jsonb, jsonb) to authenticated;
