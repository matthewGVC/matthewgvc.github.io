-- ============================================================
-- 0055 UNDO — the way back from 0055 (admins start listings)
--
--   may_ask_folder_for() is 0052's again, word for word: the owner in every market, an ops manager in their own, no admin. An
--   admin's request that is already in the table stays, and the desktop app still works it.
--   Take the site's code off first: a page of the newer code shows an admin a form the database then refuses. If 0052 is ever
--   undone, this is run before it (0052's undo takes the function away, and this one would put it back, used by nothing).
--   Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the desktop app. It lives in supabase/undo/, not
--   supabase/migrations/, so no numbered run applies it. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================

create or replace function public.may_ask_folder_for(p_market text, p_property_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when m.role = 'helper' then true
      when m.role not in ('owner', 'ops') then false
      when m.role = 'ops' and (p_market = any (case when cardinality(m.markets) > 0 then m.markets else array[m.market] end)) is not true then false
      when p_property_id is null then true
      else exists (select 1 from public.properties p where p.id = p_property_id and p.market = p_market)
    end
    from public.members m where m.user_id = auth.uid() and m.active), false)
$$;
revoke execute on function public.may_ask_folder_for(text, uuid) from public, anon;
grant  execute on function public.may_ask_folder_for(text, uuid) to authenticated;
