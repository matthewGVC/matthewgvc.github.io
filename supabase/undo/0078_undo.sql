-- ============================================================
-- 0078 UNDO - the way back from 0078 (a new house is ready to list)
--
--   Stop the desktop app first, run this, take the site's code off, then start the app from before the change.
--   Every move not finished is failed in plain words (no row is deleted) and the function goes. A house already moved stays where it is in
--   Asana. A half-done one may have reached Asana, so it says so.
--   Owner SQL. It lives in supabase/undo/, so no numbered run applies it. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================

update public.asana_writes set done_at = now(), status = 'failed',
  error = case status when 'working' then 'the desktop app restarted mid-change. Check Asana' else 'that change is switched off right now. Change it in Asana' end
 where field = 'stage' and status in ('waiting', 'working')
   and value in (to_jsonb('ready-to-list'::text), to_jsonb('still-building'::text));
drop function if exists public.ask_house(uuid, text);
notify pgrst, 'reload schema';
