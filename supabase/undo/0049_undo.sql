-- ============================================================
-- 0049 UNDO — the way back from 0049 (a fresh folder for a relist)
--
--   Drops folder_requests.fresh_folder and its check. The asks stay, as the plain folder asks they then are. Nothing on
--   a listing changes: one already on a year folder stays linked to it.
--   Take the site's code off first, and stop the desktop app: a page that still sends fresh_folder is refused once the
--   column is gone. Finish or clear any waiting ask first, or it would be read as a plain one.
--   Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in supabase/undo/, not
--   supabase/migrations/, so no numbered run applies it. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================

alter table public.folder_requests drop constraint if exists folder_requests_fresh_folder_check;
alter table public.folder_requests drop column if exists fresh_folder;
