-- ============================================================
-- 0044 UNDO — the way back from 0044 (start a listing, part 1)
--
--   Drops the five columns 0044 added to folder_requests (start_listing, point_person, step, task_gid, listing_id)
--   with their checks, and puts folder_requests_stamp() back as 0033 wrote it (its execute rights stay as they are:
--   0035's revoke is not this file's to undo). An ask that was to start a listing stays in the table as the
--   folder-only ask it then is. deal_record_stamp() and deal_party_stamp() can be called through the API again, as
--   0040 left them.
--   Take the site's Start a listing code off first: a page that still sends start_listing is refused once the
--   column is gone.
--   Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in supabase/undo/,
--   not supabase/migrations/, so no numbered run applies it. Safe to run more than once. Back up first
--   (node helper/backup.js).
-- ============================================================

alter table public.folder_requests drop constraint if exists folder_requests_start_listing_check;
alter table public.folder_requests drop constraint if exists folder_requests_task_gid_check;
alter table public.folder_requests drop constraint if exists folder_requests_step_check;
alter table public.folder_requests drop constraint if exists folder_requests_point_person_check;
alter table public.folder_requests drop column if exists listing_id;
alter table public.folder_requests drop column if exists task_gid;
alter table public.folder_requests drop column if exists step;
alter table public.folder_requests drop column if exists point_person;
alter table public.folder_requests drop column if exists start_listing;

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
  return new;
end $$;

do $$ begin
  if to_regprocedure('public.deal_record_stamp()') is not null then
    grant execute on function public.deal_record_stamp() to public, anon, authenticated;
  end if;
  if to_regprocedure('public.deal_party_stamp()') is not null then
    grant execute on function public.deal_party_stamp() to public, anon, authenticated;
  end if;
end $$;
