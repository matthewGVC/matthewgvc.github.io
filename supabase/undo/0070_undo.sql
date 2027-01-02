-- ============================================================
-- Run 0101_undo.sql first if 0101 is on: one of its rules reads the column that goes here.
-- 0070 UNDO: no more ticks. The functions, a development's rows, its column and the rule that one owner is set all go, and an agent's rule for
--   asana_writes is 0058's again. A listing's folder ticks stay as plain finished rows. Only once the pages and the desktop app are back on the
--   older code. Owner SQL, in the Supabase SQL editor. Safe to run more than once. Back up first (node helper/backup.js): the rows of developments
--   are deleted; Asana keeps every tick.
-- ============================================================
drop function if exists public.ask_step(uuid, text);
drop function if exists public.undo_step(uuid);
drop function if exists public.queue_folder_step(uuid, text, text);
drop function if exists public.may_tick(text);
update public.asana_writes set status = 'failed', done_at = now(), error = 'this is switched off right now. Change it in Asana' where field = 'step' and status in ('waiting', 'working');
delete from public.asana_writes where property_id is null;
alter table public.asana_writes drop constraint if exists asana_writes_one_owner;
drop index if exists public.asana_writes_dev;
drop index if exists public.asana_writes_step;
drop policy if exists "agents read their own" on public.asana_writes;
create policy "agents read their own" on public.asana_writes as restrictive for select to authenticated
  using ((select public.member_role()) <> 'team' or ((property_id is null or property_id in (select p.id from public.properties p))));
alter table public.asana_writes drop column if exists dev_project_id;
alter table public.asana_writes alter column property_id set not null;
