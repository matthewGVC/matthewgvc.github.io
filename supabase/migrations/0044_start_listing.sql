-- ============================================================
-- 0044 — START A LISTING, part 1 (R6, docs/superpowers/plans/2026-12-18-2300-r6-born-in-the-workspace.md; D163)
--
--   folder_requests   five more columns, so one ask can carry "and start the listing" once the desktop app can make
--                     the listing's Asana task (part 2, not built yet: until then nothing sets or reads them but the
--                     folder maker, which treats such a row as a folder-only ask).
--                       start_listing   true when the ask is for a new listing, not a folder alone. Default false.
--                       point_person    the listing's lead agent, a roster id (assets/js/roster.js).
--                       step            how far the desktop app has got: null, 'folder', 'sending', 'task', 'listing'.
--                       task_gid        the Asana task the desktop app made for it.
--                       listing_id      the properties row the sync made from that task (no foreign key: the row is
--                                       the sync's, and a request is a record that outlives it).
--                     A start_listing row has no property_id (a deal that exists is not started again) and has a
--                     point_person. type keeps saying resale or rental. Failure text stays in message.
--   folder_requests_stamp   0033's stamp, which also empties step, task_gid and listing_id on every insert made
--                     through the API: only the desktop app fills them, by update, so an asker can never hand it an
--                     Asana task of their choosing. Its execute rights stay as 0035 left them (create or replace
--                     keeps them).
--   deal_record_stamp, deal_party_stamp   0040's two trigger functions can no longer be called through the API
--                     (0035's pattern for a function only a trigger runs; the triggers still fire).
--
-- The one-open-ask-per-place index, may_ask_folder(), may_read_folder_requests() and the four policies are unchanged:
-- an asker could already read every column of a request, so the page can follow the new ones.
-- Needs 0033 and 0040. Safe to run more than once. The way back is supabase/undo/0044_undo.sql.
-- Back up first (node helper/backup.js).
-- ============================================================

alter table public.folder_requests add column if not exists start_listing boolean not null default false;
alter table public.folder_requests add column if not exists point_person  text;
alter table public.folder_requests add column if not exists step          text;
alter table public.folder_requests add column if not exists task_gid      text;
alter table public.folder_requests add column if not exists listing_id    uuid;

alter table public.folder_requests drop constraint if exists folder_requests_point_person_check;
alter table public.folder_requests add constraint folder_requests_point_person_check
  check (point_person is null or point_person ~ '^[a-z0-9][a-z0-9-]{0,79}$');
alter table public.folder_requests drop constraint if exists folder_requests_step_check;
alter table public.folder_requests add constraint folder_requests_step_check
  check (step is null or step in ('folder', 'sending', 'task', 'listing'));
alter table public.folder_requests drop constraint if exists folder_requests_task_gid_check;
alter table public.folder_requests add constraint folder_requests_task_gid_check
  check (task_gid is null or task_gid ~ '^[0-9]{1,30}$');
alter table public.folder_requests drop constraint if exists folder_requests_start_listing_check;
alter table public.folder_requests add constraint folder_requests_start_listing_check
  check (not start_listing or (property_id is null and point_person is not null));

comment on column public.folder_requests.start_listing is 'True when the ask is to start a new listing, not to make a folder alone (0044). Such a row has no property_id and has a point_person.';
comment on column public.folder_requests.point_person is 'The new listing''s lead agent, a roster id (0044).';
comment on column public.folder_requests.step is 'How far the desktop app has got with a start_listing ask: folder, sending, task, listing (0044). Only the desktop app sets it.';
comment on column public.folder_requests.task_gid is 'The Asana task the desktop app made for a start_listing ask (0044). Only the desktop app sets it.';
comment on column public.folder_requests.listing_id is 'The properties row the sync made from task_gid (0044). Only the desktop app sets it.';

-- an ask from the site is always the asker's own, waiting, now: its outcome and its progress are the desktop app's.
-- The helper (the nightly scan) keeps the name it gives, "Workspace".
create or replace function public.folder_requests_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- the SQL Editor, a restore
  new.asked_by := auth.uid();
  if public.member_role() = 'helper' then
    new.asked_name := coalesce(nullif(btrim(new.asked_name), ''), 'Workspace');
  else
    new.asked_name := (select name from public.members where user_id = auth.uid());
  end if;
  new.asked_at := now();
  new.status := 'waiting';
  new.started_at := null; new.finished_at := null; new.message := null; new.result := null;
  new.step := null; new.task_gid := null; new.listing_id := null;
  return new;
end $$;

-- ---------- functions only a trigger runs ----------
-- a trigger still fires without this privilege (0035 did the same for the three stamp functions before these two)
revoke execute on function public.deal_record_stamp() from public, anon, authenticated;
revoke execute on function public.deal_party_stamp() from public, anon, authenticated;
