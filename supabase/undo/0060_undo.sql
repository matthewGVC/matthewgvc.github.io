-- ============================================================
-- 0060 UNDO: nobody can ask whether the desktop app is running. Switch the watch off first (.github/workflows/watch.yml), or it says 'quiet'.
-- ============================================================
drop function if exists public.helper_pulse();
