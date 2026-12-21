-- ============================================================
-- 0047 UNDO — the way back from 0047 (the track record)
--
--   Puts 0040's two read rules back (an ops manager reads every market's deal sheets again), then drops
--   deal_closings and deal_sold_list with every row, the two writers and may_read_deal_market().
--   Nothing is lost for good: both tables are rebuilt from the team's sold list, Asana and the deal sheets
--   (node helper/deals/closings.js --list "<file>" --apply).
--   Run this one BEFORE 0040's undo. Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the
--   helper. Safe to run more than once.
-- ============================================================

do $$
begin
  if to_regclass('public.deal_records') is not null then
    drop policy if exists "owner admin ops read deal records" on public.deal_records;
    create policy "owner admin ops read deal records" on public.deal_records for select to authenticated
      using (public.may_read_deals());
    drop policy if exists "owner admin ops read deal parties" on public.deal_parties;
    create policy "owner admin ops read deal parties" on public.deal_parties for select to authenticated
      using (public.may_read_deals());
  end if;
end $$;
drop table if exists public.deal_closings;
drop table if exists public.deal_sold_list;
drop function if exists public.replace_deal_closings(jsonb, boolean);
drop function if exists public.replace_deal_sold_list(jsonb, boolean);
drop function if exists public.may_read_deal_market(text);
