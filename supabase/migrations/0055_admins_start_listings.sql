-- ============================================================
-- 0055 — ADMINS START LISTINGS (Matt, 2026-12-22)
--
--   may_ask_folder_for(p_market, p_property_id)   replaces 0052's. Same signature, same security definer and search path, same
--                     grants. One change: an admin may ask for a Drive folder, start a listing and start a fresh folder in every
--                     market, as the owner may. An ops manager is still held to their own markets, a listing named must still be
--                     there and in the market the row says, and nobody else is let in.
--
--   The insert policy of folder_requests (0052) already asks this function, admins could already read the requests (0033), and the
--   stamp and the checks of 0044 and 0049 look at no role, so nothing else changes. may_ask_folder() (0033) stays as it was, for
--   0052's way back. who-sees.js says the same (`folders`).
--
-- No table, column or policy changes. Needs 0052; if 0052 is ever run again, run this after it. Run it before the pages of the same
-- change, or an admin sees the form and is refused. Safe to run more than once. The way back is supabase/undo/0055_undo.sql (before
-- 0052's, if both go). Back up first (node helper/backup.js).
-- ============================================================

create or replace function public.may_ask_folder_for(p_market text, p_property_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when m.role = 'helper' then true
      when m.role not in ('owner', 'admin', 'ops') then false
      when m.role = 'ops' and (p_market = any (case when cardinality(m.markets) > 0 then m.markets else array[m.market] end)) is not true then false
      when p_property_id is null then true
      else exists (select 1 from public.properties p where p.id = p_property_id and p.market = p_market)
    end
    from public.members m where m.user_id = auth.uid() and m.active), false)
$$;
revoke execute on function public.may_ask_folder_for(text, uuid) from public, anon;
grant  execute on function public.may_ask_folder_for(text, uuid) to authenticated;
