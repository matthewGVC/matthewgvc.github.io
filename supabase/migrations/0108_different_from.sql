-- 0108: what a person said a new home or development is NOT, kept with what they asked for (Matt's audit, 2027-01-02: a home we already have could be started twice
-- when its address was typed another way). The form and the desktop app ask the same question of everything near the address (assets/js/near-home.js); the app
-- makes nothing until each one found has been answered, and the answers ride on the request, so they are also the record of who said so.
--   folder_requests.different_from   what it isn't: 'listing:<id>', 'pitch:<id>', 'dev:<id>', 'line:<gid>', 'task:<gid>', 'folder:<path>'
--   folder_requests.same_folder      the one folder they said is this home's: its new year folder goes inside it
--   dev_requests.different_from      the same, for a development, and 'project:<gid>'
--   dev_requests.near_found          what the app stopped at, for the page to ask about (a folder request keeps it in result.near)
--   retry_dev_request                Try again can carry the answers
-- Run before the app and the pages go live: the old ones never send or read these. Needs 0033, 0054 and 0095. Running it twice is fine; after running 0095 again,
-- run this again. The way back: supabase/undo/0108_undo.sql.
alter table public.folder_requests add column if not exists different_from text[] not null default '{}';
alter table public.folder_requests add column if not exists same_folder text;
alter table public.dev_requests    add column if not exists different_from text[] not null default '{}';
alter table public.dev_requests    add column if not exists near_found jsonb;
alter table public.folder_requests drop constraint if exists folder_requests_different_fits;
alter table public.folder_requests add  constraint folder_requests_different_fits check (cardinality(different_from) <= 40 and length(array_to_string(different_from, '')) <= 16000 and (same_folder is null or length(same_folder) between 1 and 400));
alter table public.dev_requests    drop constraint if exists dev_requests_different_fits;
alter table public.dev_requests    add  constraint dev_requests_different_fits check (cardinality(different_from) <= 40 and length(array_to_string(different_from, '')) <= 16000);
comment on column public.folder_requests.different_from is 'What the person said this home is not, each as near-home.js names it (0108). The desktop app makes nothing while one it finds near is not here.';
comment on column public.folder_requests.same_folder is 'The folder the person said is this home''s, though its name isn''t the rule''s (0108).';
comment on column public.dev_requests.different_from is 'What the person said this development is not (0108), as on folder_requests.';
comment on column public.dev_requests.near_found is 'What the desktop app found near it and stopped at (0108): [{ key, sort, label, slug }].';

-- how it goes is the app's to say: a person's insert can't fill near_found (dev_requests_stamp does this for the older columns)
create or replace function public.dev_requests_near() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null then new.near_found := null; end if;
  return new;
end $$;
revoke execute on function public.dev_requests_near() from public, anon, authenticated;
drop trigger if exists dev_requests_near on public.dev_requests;
create trigger dev_requests_near before insert on public.dev_requests for each row execute function public.dev_requests_near();

drop function if exists public.retry_dev_request(uuid, boolean);
create or replace function public.retry_dev_request(p_id uuid, p_notices_ok boolean default false, p_different text[] default '{}') returns boolean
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
      job_gid = null, check_asked_at = null, checked_at = null, check_found = null, notices_ok = coalesce(p_notices_ok, false), near_found = null,
      different_from = array(select distinct k from unnest(v.different_from || coalesce(p_different, '{}')) k where k is not null limit 40),
      asked_by = auth.uid(), asked_name = (select name from public.members where user_id = auth.uid()) where id = p_id;
  exception when unique_violation then raise exception 'another ask is open';
  end;
  return true;
end $$;
revoke execute on function public.retry_dev_request(uuid, boolean, text[]) from public, anon;
grant  execute on function public.retry_dev_request(uuid, boolean, text[]) to authenticated;
notify pgrst, 'reload schema';
