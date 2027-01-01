-- ============================================================
-- 0080: a sign-out the server never heard is finished the next time the workspace opens on that device (the number is a placeholder until it goes live)
--
--   Run AFTER 0079, and before the page that uses it. Safe to run more than once. Back up first (node helper/backup.js). Way back: supabase/undo/0080_undo.sql
--
--   end_sign_in(p_session)   ends one sign-in, named by its own id, and its refresh tokens go with it (auth's own foreign key).
--     Signing out keeps nothing on the device that could sign anyone in, so the one thing it may keep is that id (the session_id in the sign-in's
--     pass): it opens nothing and can only end that one sign-in. Nobody is signed in by then, so anyone may ask. An id is a random uuid, never listed
--     or shown anywhere, and the answer is empty whether it was there or not, so asking finds nothing out.
--   As with Supabase's own sign-out, a pass already handed out runs to the end of its hour.
-- ============================================================
create or replace function public.end_sign_in(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.sessions where id = p_session;
end $$;
revoke all on function public.end_sign_in(uuid) from public;
grant execute on function public.end_sign_in(uuid) to anon, authenticated;
