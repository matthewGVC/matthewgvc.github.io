-- ============================================================
-- 0029 UNDO — the way back from 0029 (stage 11): drops the StreetEasy links table.
-- Its links are lost; the backup taken before 0029 (and every nightly since) holds them.
-- Owner SQL, never a script. Safe to run more than once.
-- ============================================================
drop table if exists public.streeteasy;
