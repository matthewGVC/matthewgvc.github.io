-- ============================================================
-- 0033 — FOLDER REQUESTS: the desktop helper makes a property's Drive folder by the rule
--         (stage 9, docs/superpowers/plans/2026-12-11-stage-9-tiles-folders-cleanup.md; decisions 21-26)
--
--   *** 0033 is a placeholder number. The real number is taken at rebase, when stage 9 goes live. ***
--
--   folder_requests    one row per "make this property's folder" ask: the job page's Make its folder,
--                      the Add a property page, an Errors line (M35), or the nightly scan when the
--                      answer is certain (decision 25). The helper works through the waiting ones,
--                      oldest first. status: waiting -> working -> done | failed (message says why).
--                      One open (waiting or working) ask per place: asking again is refused (409).
--   may_ask_folder()   owner, ops and the helper may ask (Matt, 2026-12-11: "Me and ops, agents
--                      shouldn't need it"). Admin, marketing, team and the shared sign-in may not.
--   folder_requests_stamp  an ask from a person is always made in their own name, waiting, now; they
--                      can't set its outcome. The helper keeps the asked_name it gives ("Workspace").
--   Select is by role name (owner, admin, marketing, ops, team, helper, shared), not is_member(), as
--   0032's may_read_calendar() does, so a later role (stage 8's TV) reads nothing until it is added.
--   Update is the helper's. Delete is the owner's, on finished rows only (the rows are the record of
--   who asked for each folder).
--
-- Needs 0032 (and 0017's pattern). Safe to run more than once. Back up first (helper/backup.js).
-- Run it before the helper code that reads folder_requests is started (the helper waits quietly
-- while the table is missing).
-- ============================================================

create or replace function public.may_ask_folder() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'ops', 'helper'))
$$;
revoke execute on function public.may_ask_folder() from public, anon;
grant  execute on function public.may_ask_folder() to authenticated;

create or replace function public.may_read_folder_requests() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper', 'shared'))
$$;
revoke execute on function public.may_read_folder_requests() from public, anon;
grant  execute on function public.may_read_folder_requests() to authenticated;

create table if not exists public.folder_requests (
  id          uuid primary key default gen_random_uuid(),
  market      text not null check (market in ('NYC', 'NJ', 'FL')),
  type        text not null check (type in ('resale', 'rental')),
  address     text not null check (length(address) between 1 and 200),
  unit        text check (unit is null or length(unit) <= 60),
  town        text check (town is null or length(town) <= 80),
  property_id uuid references public.properties(id) on delete set null,
  status      text not null default 'waiting' check (status in ('waiting', 'working', 'done', 'failed')),
  asked_by    uuid references auth.users(id) on delete set null default auth.uid(),
  asked_name  text,
  asked_at    timestamptz not null default now(),
  started_at  timestamptz,
  finished_at timestamptz,
  message     text,
  result      jsonb
);
comment on table public.folder_requests is 'Asks for the desktop helper to make a property''s Drive folder by the rule (0033, stage 9). The helper works through the waiting ones. Rows are kept: a done row is the record of who asked for a folder and where it was made.';
comment on column public.folder_requests.result is 'What was made: {path, url, place_id, asana}. url is null when Drive''s id had not arrived.';
create unique index if not exists folder_requests_open_place on public.folder_requests (market, lower(address), coalesce(lower(unit), ''))
  where status in ('waiting', 'working');
create index if not exists folder_requests_waiting on public.folder_requests (asked_at) where status = 'waiting';
create index if not exists folder_requests_property on public.folder_requests (property_id, asked_at desc);

-- an ask from the site is always the asker's own, waiting, now: its outcome is the helper's.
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
  return new;
end $$;
drop trigger if exists folder_requests_stamp on public.folder_requests;
create trigger folder_requests_stamp before insert on public.folder_requests
  for each row execute function public.folder_requests_stamp();

alter table public.folder_requests enable row level security;
drop policy if exists "readers read folder requests"  on public.folder_requests;
drop policy if exists "askers add folder requests"    on public.folder_requests;
drop policy if exists "helper works folder requests"  on public.folder_requests;
drop policy if exists "owner clears folder requests"  on public.folder_requests;
create policy "readers read folder requests" on public.folder_requests for select to authenticated using (public.may_read_folder_requests());
create policy "askers add folder requests"   on public.folder_requests for insert to authenticated with check (public.may_ask_folder());
create policy "helper works folder requests" on public.folder_requests for update to authenticated
  using (public.member_role() = 'helper') with check (public.member_role() = 'helper');
-- only the owner deletes, and only a finished row
create policy "owner clears folder requests" on public.folder_requests for delete to authenticated
  using (public.member_role() = 'owner' and status in ('done', 'failed'));
