-- 0092: an agent reads the folder and pitch requests of their own state only.
-- may_read_folder_requests() (0033) asks the role and never the state, so an agent's sign-in could read the address, point person and
-- status of another state's pitch straight from the database; no page shows them. The same rule as on pitches (0058), on top of the one
-- there ("as restrictive": both must say yes). Everyone else reads what they read before. (select f()) is worked out once a query.
-- No page or desktop app change. Running it twice is fine. The way back: supabase/undo/0092_undo.sql.
-- Undoing 0058 takes this rule off too: if 0058 is ever run again, run this after it.
drop policy if exists "agents read their own" on public.folder_requests;
create policy "agents read their own" on public.folder_requests as restrictive for select to authenticated
  using ((select public.member_role()) <> 'team' or market = any ((select public.my_markets())::text[]));
