-- Run 0098's undo and then 0097's first, if they are in: 0097's functions call this one's. Takes 0096 back, once the pages and the desktop app are on the older code. helper_look() goes back to 0073's. The asks go with the table: take a
-- backup first (node helper/backup.js). The pieces' records stay: an older page reads an added one as saved by hand. Safe to run more than once.
create or replace function public.helper_look() returns json
language sql stable security invoker set search_path = '' as $$
  select case when public.member_role() = 'helper' then json_build_object(
    'pieces',  exists (select 1 from public.piece_requests  where status = 'waiting'),
    'folders', exists (select 1 from public.folder_requests where status in ('waiting', 'working')),
    'devs',    exists (select 1 from public.dev_requests    where status in ('waiting', 'working')
                         or (status = 'failed' and check_asked_at is not null and (checked_at is null or checked_at <= check_asked_at)))
               or exists (select 1 from public.dev_asks     where status in ('waiting', 'working')),
    'writes',  exists (select 1 from public.asana_writes    where status in ('waiting', 'working')),
    'named',   exists (select 1 from public.changes where at > now() - interval '15 minutes' and field in ('label', 'asana name'))
  ) end
$$;
revoke execute on function public.helper_look() from public, anon;
grant  execute on function public.helper_look() to authenticated;
drop trigger if exists piece_requests_marks on public.piece_requests;
drop function if exists public.piece_requests_marks();
drop function if exists public.claim_file_mark();
drop function if exists public.note_file_mark(uuid, jsonb);
drop function if exists public.fail_file_mark(uuid, text);
drop function if exists public.finish_file_mark(uuid, jsonb, jsonb);
drop function if exists public.mark_files(uuid, text, text, jsonb, jsonb);
drop function if exists public.cancel_file_mark(uuid);
drop function if exists public.folder_also(uuid);
drop function if exists public.folder_also_of(uuid);
drop function if exists public.file_mark_list(jsonb, integer);
drop function if exists public.file_marks_tidy(uuid);
drop table if exists public.file_marks;
drop function if exists public.may_mark_files(text);
drop function if exists public.may_mark_files_as(uuid, text);
notify pgrst, 'reload schema';
