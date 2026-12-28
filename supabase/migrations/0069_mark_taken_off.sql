-- ============================================================
-- 0069: A MARK TAKEN OFF IS REMEMBERED (2026-12-28; it closes 0065's two-hour gap)
--
--   A deal falls through, another offer is accepted within 2 hours, and the mark comes off as a wrong move put right. The deal's tab may then name
--   another buyer, and the import would have written them over the first.
--   deal_records.fell_before   when the mark that was taken off had been set, by mark_deal_fell() or by a person (deal_back). The import
--                              (helper/deals/import.js) reads it: the tab's buyers written any differently, and the record is marked again with that
--                              day and set aside whole. Nothing else reads it.
--   mark_deal_fell() and deal_back() are 0066's with that one column kept; deal_record_stamp() is 0065's, where a mark's own columns changing is no
--   correction, with the column among them.
--
-- Needs 0065 and 0066. Safe to run more than once; run it again after running 0040, 0065 or 0066 again. It goes on before the import that reads the column.
-- The way back is supabase/undo/0069_undo.sql, once the import is back on the older code.
-- ============================================================
alter table public.deal_records add column if not exists fell_before timestamptz;
comment on column public.deal_records.fell_before is 'When a mark that was taken off again had been set (0069); the import sets the record aside if its tab then names another buyer.';

create or replace function public.deal_record_stamp() returns trigger
language plpgsql set search_path = public as $$
declare v_mark_only boolean := false;
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    v_mark_only := new.fell_at is distinct from old.fell_at
      and to_jsonb(new) - array['fell_at', 'fell_from', 'fell_before', 'updated_at', 'updated_by', 'version'] = to_jsonb(old) - array['fell_at', 'fell_from', 'fell_before', 'updated_at', 'updated_by', 'version'];
  end if;
  if public.member_role() = 'owner' and pg_trigger_depth() = 1 and not v_mark_only then new.corrected_at := now(); end if;
  return new;
end $$;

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
        update public.deal_records set fell_at = now(), fell_from = new.id, fell_before = null
         where place_id = any (v_places) and source = 'nyc-progress' and side in ('list', 'both') and gone_at is null and fell_at is null;
      end if;
    elsif old.stage = 'Live' and new.stage = any (v_deal) then
      update public.deal_records set fell_before = fell_at, fell_at = null, fell_from = null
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
  update public.deal_records set fell_before = fell_at, fell_at = null, fell_from = null where id = p_id and fell_at is not null and gone_at is null;
  return p_id;
end $$;
revoke execute on function public.deal_back(uuid) from public, anon;
grant  execute on function public.deal_back(uuid) to authenticated;
