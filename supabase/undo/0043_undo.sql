-- ============================================================
-- 0043 UNDO — the way back from 0043 (say it once)
--
--   Puts the match_claims write policy back on can_fix_errors() as 0011 left it (owner, admin, marketing; an ops member
--   can no longer claim or fix a line), restores the table's comment, and drops can_fix_error() and ask_stage(). Claims
--   an ops member already made stay in match_claims, readable as before. Any stage row still waiting or being worked in
--   asana_writes is marked failed ("Switched off"), so nothing asked through ask_stage is written to Asana afterwards;
--   finished and failed stage rows stay as the record of what was asked. Stop the desktop app first.
--   Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in supabase/undo/, not
--   supabase/migrations/, so no numbered run applies it. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================

drop policy if exists "fixers write match claims" on public.match_claims;
create policy "fixers write match claims" on public.match_claims
  for all to authenticated using (public.can_fix_errors()) with check (public.can_fix_errors());
comment on table public.match_claims is
  'Who claimed an error on a job and who marked it fixed (Errors page). Owner, admin and marketing members write; the team reads.';

drop function if exists public.can_fix_error(text, uuid);
drop function if exists public.can_fix_error(uuid);   -- an earlier draft's, if it was ever run
drop function if exists public.ask_stage(uuid, text);

update public.asana_writes set status = 'failed', error = 'Switched off', done_at = now()
 where field = 'stage' and status in ('waiting', 'working');
