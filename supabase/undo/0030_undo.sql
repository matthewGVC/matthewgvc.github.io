-- ============================================================
-- 0030 UNDO — the way back from 0030 (stage 11): drops the StreetEasy links table.
-- Its links are lost; the backup taken before 0030 (and every nightly since) holds them.
-- Owner SQL, never a script. Safe to run more than once.
-- ============================================================
drop table if exists public.streeteasy;
