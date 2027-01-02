-- The way back from 0108: retry_dev_request as 0095 had it, and the answers go. Safe to run more than once.
-- Put the pages and the desktop app back first: the ones that came with 0108 send and read these columns.
drop trigger if exists dev_requests_near on public.dev_requests;
drop function if exists public.dev_requests_near();
drop function if exists public.retry_dev_request(uuid, boolean, text[]);
create or replace function public.retry_dev_request(p_id uuid, p_notices_ok boolean default false) returns boolean
language plpgsql security definer set search_path = public as $$
declare v public.dev_requests%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('dev_requests'));
  select * into v from public.dev_requests where id = p_id for update;
  if not found or not public.may_start_dev(v.market) then raise exception 'not allowed'; end if;
  if v.status <> 'failed' or coalesce(v.step, 'check') in ('sending', 'making') then return false; end if;
  if v.start_on is not null and p_notices_ok is not true then raise exception 'notices not agreed'; end if;
  if v.dev_project_id is not null and exists (select 1 from public.dev_requests where dev_project_id = v.dev_project_id and id <> v.id
       and (status in ('waiting', 'working') or (step in ('sending', 'making') and status not in ('done', 'cleared')))) then
    raise exception 'another ask is open';
  end if;
  begin
    update public.dev_requests set status = 'waiting', step = null, message = null, started_at = null, finished_at = null, sent_name = null, team_gid = null, sent_at = null,
      job_gid = null, check_asked_at = null, checked_at = null, check_found = null, notices_ok = coalesce(p_notices_ok, false),
      asked_by = auth.uid(), asked_name = (select name from public.members where user_id = auth.uid()) where id = p_id;
  exception when unique_violation then raise exception 'another ask is open';
  end;
  return true;
end $$;
revoke execute on function public.retry_dev_request(uuid, boolean) from public, anon;
grant  execute on function public.retry_dev_request(uuid, boolean) to authenticated;
alter table public.folder_requests drop constraint if exists folder_requests_different_fits;
alter table public.dev_requests    drop constraint if exists dev_requests_different_fits;
alter table public.folder_requests drop column if exists different_from, drop column if exists same_folder;
alter table public.dev_requests    drop column if exists different_from, drop column if exists near_found;
notify pgrst, 'reload schema';
