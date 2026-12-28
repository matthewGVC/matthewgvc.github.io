-- ============================================================
-- 0069 UNDO: mark_deal_fell() and deal_back() as 0066 made them, deal_record_stamp() as 0065 did, word for word, and the column gone. Only once the import
--   (helper/deals/import.js) is back on the older code: it asks for the column. Run it before supabase/undo/0066_undo.sql if both go.
--   Owner SQL, in the Supabase SQL editor. Safe to run more than once. Back up first (node helper/backup.js).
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

create or replace function public.deal_record_stamp() returns trigger
language plpgsql set search_path = public as $$
declare v_mark_only boolean := false;
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    v_mark_only := new.fell_at is distinct from old.fell_at
      and to_jsonb(new) - array['fell_at', 'fell_from', 'updated_at', 'updated_by', 'version'] = to_jsonb(old) - array['fell_at', 'fell_from', 'updated_at', 'updated_by', 'version'];
  end if;
  if public.member_role() = 'owner' and pg_trigger_depth() = 1 and not v_mark_only then new.corrected_at := now(); end if;
  return new;
end $$;

alter table public.deal_records drop column if exists fell_before;
