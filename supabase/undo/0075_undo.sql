-- ============================================================
-- 0075 UNDO — the way back from 0075 (a listing moved forward from the workspace)
--
--   Stop the desktop app first, run this, take the site's code off, then start the app from before the change.
--   Every forward move not finished is failed in plain words (no row is deleted), the switch row says off, and the function and its two
--   columns go. A move already made stays: it is where the task is in Asana. A half-done one may have reached Asana, so it says so.
--   Owner SQL. It lives in supabase/undo/, so no numbered run applies it. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================

update public.asana_writes set done_at = now(), status = 'failed',
  error = case status when 'working' then 'the desktop app restarted mid-change. Check Asana' else 'that change is switched off right now. Change it in Asana' end
 where field = 'stage' and status in ('waiting', 'working')
   and value in (to_jsonb('go-active'::text), to_jsonb('offer-in'::text), to_jsonb('signed'::text), to_jsonb('closed-open'::text), to_jsonb('closed-done'::text), to_jsonb('finished'::text));
update public.sync_state set detail = 'off', checked_at = now() where kind = 'stage-forward';
drop function if exists public.ask_forward(uuid, text, date, date);
alter table public.asana_writes drop column if exists stage_on;
alter table public.asana_writes drop column if exists stage_from;
notify pgrst, 'reload schema';
