-- ============================================================
-- 0039 UNDO — the way back from 0039 (the pipeline list): the table is dropped
--
--   Drops dev_pipeline (the daily pipeline read stores into it again on its next run, once the table is back). It does NOT
--   change The Edge's status: 0039 set it to 'active' and the owner can set it back on the job page. Nothing else in the
--   database changes. Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in
--   supabase/undo/, not supabase/migrations/, so no numbered run applies it. Safe to run more than once.
--   Back up first (node helper/backup.js).
-- ============================================================

drop table if exists public.dev_pipeline;
