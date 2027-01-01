-- ============================================================
-- 0076: NEVER MORE THAN 50 EMAILS OR NOTICES AT ONCE (Matt, 2026-12-31)
--
--   notices                the desktop app's own work and its scripts: how many people each could tell, and every stop
--   take_notices(job, n)   asked before anything is sent: { ok, stopped }. Over 50 in an hour puts a stop on, and it stays on until the owner
--                          clears it. A refusal is an answer, never an error: an error would undo the stop it has just written
--   told_stop(id)          the desktop app's: the owner has been emailed about it
--   clear_stop(id)         the owner's: that one stop, by its id, so an old page never clears a newer one; the hour starts again
--
--   A person's own press is not in here: it never waits for the hour (helper/notices.js checks it by itself).
--   No names of people told and no subjects are kept. Takes go after 30 days; a stop nobody cleared never does.
--   Safe to run more than once. The way back is supabase/undo/0076_undo.sql, once the desktop app is back on the older code.
-- ============================================================
create table if not exists public.notices (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  job        text not null check (length(job) between 2 and 60),
  n          integer not null check (n > 0),
  stop       boolean not null default false,
  told_at    timestamptz,
  cleared_at timestamptz,
  cleared_by text,
  check (stop or (told_at is null and cleared_at is null and cleared_by is null))
);
comment on table public.notices is
  'How many people the desktop app''s own work could have told, and each stop at 50 in an hour (0076). Written by its functions only.';
create index if not exists notices_at on public.notices (at);
create unique index if not exists notices_one_stop on public.notices (stop) where stop and cleared_at is null;   -- one stop at a time

alter table public.notices enable row level security;
drop policy if exists "owner and helper read the notices" on public.notices;
create policy "owner and helper read the notices" on public.notices for select to authenticated
  using ((select public.member_role()) in ('owner', 'helper'));
revoke all on public.notices from public, anon, authenticated;
grant select on public.notices to authenticated;

create or replace function public.take_notices(p_job text, p_n integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz;
  v_had bigint;
begin
  if coalesce(public.member_role(), '') <> 'helper' then raise exception 'not allowed'; end if;
  if p_n is null or p_n < 0 or length(coalesce(p_job, '')) not between 2 and 60 then raise exception 'not a count'; end if;
  perform pg_advisory_xact_lock(hashtext('notices'));
  v_now := clock_timestamp();   -- after the wait for the lock, so the one before it is always in the hour
  if exists (select 1 from public.notices where stop and cleared_at is null) then return jsonb_build_object('ok', false, 'stopped', true); end if;
  if p_n = 0 then return jsonb_build_object('ok', true, 'stopped', false); end if;
  delete from public.notices where at < v_now - interval '30 days';
  select coalesce(sum(n), 0) into v_had from public.notices
   where not stop and at > v_now - interval '1 hour'
     and at > coalesce((select max(cleared_at) from public.notices where stop), '-infinity');
  if v_had + p_n > 50 then
    insert into public.notices (at, job, n, stop) values (v_now, p_job, p_n, true);
    return jsonb_build_object('ok', false, 'stopped', true);
  end if;
  insert into public.notices (at, job, n) values (v_now, p_job, p_n);
  return jsonb_build_object('ok', true, 'stopped', false);
end $$;

create or replace function public.told_stop(p_id bigint) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.member_role(), '') <> 'helper' then raise exception 'not allowed'; end if;
  update public.notices set told_at = clock_timestamp() where id = p_id and stop and told_at is null;
  return found;
end $$;

create or replace function public.clear_stop(p_id bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  select name into v_name from public.members where user_id = auth.uid() and active and role = 'owner';
  if v_name is null then raise exception 'not allowed'; end if;
  perform pg_advisory_xact_lock(hashtext('notices'));
  update public.notices set cleared_at = clock_timestamp(), cleared_by = v_name where id = p_id and stop and cleared_at is null;
  return found;
end $$;

revoke execute on function public.take_notices(text, integer), public.told_stop(bigint), public.clear_stop(bigint) from public, anon;
grant execute on function public.take_notices(text, integer), public.told_stop(bigint), public.clear_stop(bigint) to authenticated;
