-- ============================================================
-- 0078 UNDO: every member but an agent reads every listing's task again, buyers' and tenants' too. Safe to run more than once.
-- ============================================================
drop policy if exists "client deals for admin and ops" on public.asana_tasks;
