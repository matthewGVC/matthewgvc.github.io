-- 0093: starting a development says first how many Asana notices it could send (Matt, 2027-01-01: "yes, but with a clear warning secondary button").
-- notices_ok is true only when the page's second button was pressed. The desktop app makes nothing for an ask with a start day and no such mark
-- (helper/dev-make.js, helper/notices.js). Try again sets it afresh: it may be another person's press, and it can copy the template again. A page
-- opened before this doesn't send the mark, so the database turns it down and nothing is made, whichever app is running.
-- Run before the app and the page go live. Running it twice is fine; running 0054 or 0082 again brings the old function back beside this one, so
-- run this again after either. Needs 0054 and 0082. The way back: supabase/undo/0093_undo.sql.
alter table public.dev_requests add column if not exists notices_ok boolean not null default false;
comment on column public.dev_requests.notices_ok is 'The person was told how many Asana notices it could send, and pressed the second button (0093).';

-- The database refuses it too: a start with a day, or Try again on one, that doesn't carry the mark. dev_requests_warned comes after dev_requests_stamp by name.
create or replace function public.dev_requests_warned() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.start_on is not null and new.notices_ok is not true then raise exception 'notices not agreed'; end if;
  return new;
end $$;
revoke execute on function public.dev_requests_warned() from public, anon, authenticated;
drop trigger if exists dev_requests_warned on public.dev_requests;
create trigger dev_requests_warned before insert on public.dev_requests for each row execute function public.dev_requests_warned();

drop function if exists public.retry_dev_request(uuid);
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
notify pgrst, 'reload schema';
