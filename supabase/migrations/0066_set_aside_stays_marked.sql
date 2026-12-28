-- ============================================================
-- 0066: A DEAL RECORD THAT WAS SET ASIDE KEEPS ITS MARK (a fix to 0065; 2026-12-28)
--
--   mark_deal_fell() is 0065's, with one test more: a listing back in a deal within 2 hours clears its marks only on records whose tab is still
--   in the file. One already set aside for the next buyer (gone_at, helper/deals/import.js) keeps its mark: without it no page would show it.
--
-- Needs 0065. Safe to run more than once; run it again after running 0065 again. The way back is supabase/undo/0066_undo.sql.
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
