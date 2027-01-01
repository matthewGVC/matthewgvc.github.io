-- ============================================================
-- 0076 UNDO: the way back from 0076 (never more than 50 at once)
--
--   Put the desktop app back on the code from before and restart it FIRST: the newer app sends nothing of its own without these functions.
--   The table stays, with what was counted. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================
drop function if exists public.take_notices(text, integer);
drop function if exists public.told_stop(bigint);
drop function if exists public.clear_stop(bigint);
