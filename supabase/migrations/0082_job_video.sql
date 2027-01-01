-- ============================================================
-- 0082 (a placeholder until go-live): THE SHOOT AND VIDEO LINE ON A LISTING
--
--   job_video          one row a listing: where the raw footage is, a note, and who OK'd the video on which day. A record: no stage
--                      waits on it, nobody is told, nothing goes to Asana. The shoot's day is the calendar's, never kept here
--   job_video_changes  what the row said before each change, so nothing typed is lost. The owner and the desktop app (the backup) read it
--   may_note_video()   the owner, admins and marketing; ops in their own markets; the listing's own agents, on a listing they can open
--   set_job_video()    the only way in. → { ok, row }; not ok: somebody changed it since the page read it, and row is how it stands
--
-- Safe to run more than once. The way back is supabase/undo/0082_undo.sql. Back up first (node helper/backup.js).
-- ============================================================

create table if not exists public.job_video (
  property_id  uuid primary key references public.properties(id) on delete cascade,
  footage      text check (length(footage) between 1 and 200),
  footage_at   timestamptz,   -- when the footage line itself was last written: a home that comes back shows which lines are from before
  note         text check (length(note) between 1 and 300),
  note_at      timestamptz,
  ok_by        text check (ok_by ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(ok_by) <= 60),   -- an id in assets/js/roster.js
  ok_on        date,
  ok_noted_by  text,   -- who wrote the OK down, whoever changed the rest since
  by_initials  text not null,
  by_user      uuid not null,
  updated_at   timestamptz not null default clock_timestamp(),
  check ((ok_by is null) = (ok_on is null))
);
comment on table public.job_video is 'Where a listing''s raw footage is, a note, and who OK''d its video (0082). Written through set_job_video() only.';
create table if not exists public.job_video_changes (
  id           bigint generated always as identity primary key,
  property_id  uuid not null references public.properties(id) on delete cascade,
  was          jsonb not null,
  by_user      uuid not null,
  changed_at   timestamptz not null default clock_timestamp()
);
comment on table public.job_video_changes is 'What job_video said before each change (0082).';
create index if not exists job_video_changes_listing on public.job_video_changes (property_id, changed_at desc);

alter table public.job_video enable row level security;
alter table public.job_video_changes enable row level security;
revoke all on public.job_video, public.job_video_changes from anon, authenticated;
grant select on public.job_video, public.job_video_changes to authenticated;
-- the listing's own read rules decide: an agent's closed and other-state listings stay closed here too
drop policy if exists "job video: with its listing" on public.job_video;
create policy "job video: with its listing" on public.job_video for select to authenticated
  using (public.is_member() and property_id in (select p.id from public.properties p));
drop policy if exists "job video changes: the owner and the app" on public.job_video_changes;
create policy "job video changes: the owner and the app" on public.job_video_changes for select to authenticated
  using (coalesce(public.member_role() in ('owner', 'helper'), false));

create or replace function public.may_note_video(p_property uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.member_role(); v_me text := public.my_roster_id(); v_mine text[] := public.my_markets();
begin
  if p_property is null or v_role is null or v_role not in ('owner', 'admin', 'marketing', 'ops', 'team') then return false; end if;
  return exists (select 1 from public.properties p where p.id = p_property and (v_role in ('owner', 'admin', 'marketing')
    or (v_role = 'ops' and p.market = any (v_mine))
    or (v_role = 'team' and v_me is not null and jsonb_typeof(p.core -> 'agentIds') = 'array' and p.core -> 'agentIds' @> to_jsonb(v_me)
      and (p.dev_project_id is not null or exists (select 1 from public.dev_projects d where d.house_listing_id = p.id)
        or (p.market = any (v_mine) and coalesce(p.stage, 'Archived') not in ('Archived', 'Off market', 'Not won', 'Sold', 'Rented'))))));
end $$;
revoke execute on function public.may_note_video(uuid) from public, anon, authenticated;

create or replace function public.set_job_video(p_property uuid, p_footage text, p_note text, p_ok_by text, p_ok_on date, p_seen timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.job_video%rowtype; v_today date := (now() at time zone 'America/New_York')::date; v_who text;
  v_footage text := nullif(btrim(coalesce(p_footage, ''), E' \t\r\n'), ''); v_note text := nullif(btrim(coalesce(p_note, ''), E' \t\r\n'), ''); v_ok text := nullif(btrim(coalesce(p_ok_by, '')), '');
begin
  if not public.may_note_video(p_property) then raise exception 'not allowed'; end if;
  if length(v_footage) > 200 or length(v_note) > 300 or (v_ok is null) <> (p_ok_on is null) or length(v_ok) > 60 or v_ok !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     then raise exception 'bad value'; end if;
  perform pg_advisory_xact_lock(hashtext('job-video:' || p_property));   -- two first saves: there is no row to lock yet
  select * into v from public.job_video where property_id = p_property;
  -- saying what is there already is no clash: a save whose answer was lost is sent again
  if (v.footage, v.note, v.ok_by, v.ok_on) is not distinct from (v_footage, v_note, v_ok, p_ok_on) then return jsonb_build_object('ok', true, 'row', case when v.property_id is null then null else to_jsonb(v) end); end if;
  if v.updated_at is distinct from p_seen then return jsonb_build_object('ok', false, 'row', case when v.property_id is null then null else to_jsonb(v) end); end if;
  -- a day is only checked when it is a new one: an old OK stays as it was while a note is added
  if p_ok_on is distinct from v.ok_on and p_ok_on not between (v_today - interval '1 year')::date and v_today then raise exception 'bad value'; end if;
  if v.property_id is not null then
    insert into public.job_video_changes (property_id, was, by_user) values (p_property, to_jsonb(v), auth.uid());
  end if;
  if v_footage is null and v_note is null and v_ok is null then
    delete from public.job_video where property_id = p_property;
    return jsonb_build_object('ok', true, 'row', null);
  end if;
  v_who := coalesce((select initials from public.members where user_id = auth.uid()), '');
  insert into public.job_video as j (property_id, footage, footage_at, note, note_at, ok_by, ok_on, ok_noted_by, by_initials, by_user)
    values (p_property, v_footage, case when v_footage is not null then clock_timestamp() end, v_note, case when v_note is not null then clock_timestamp() end, v_ok, p_ok_on, case when v_ok is not null then v_who end, v_who, auth.uid())
    on conflict (property_id) do update set footage = excluded.footage, note = excluded.note, ok_by = excluded.ok_by, ok_on = excluded.ok_on,
      footage_at = case when j.footage is not distinct from excluded.footage then j.footage_at else excluded.footage_at end,
      note_at = case when j.note is not distinct from excluded.note then j.note_at else excluded.note_at end,
      ok_noted_by = case when (j.ok_by, j.ok_on) is not distinct from (excluded.ok_by, excluded.ok_on) then j.ok_noted_by else excluded.ok_noted_by end,
      by_initials = excluded.by_initials, by_user = excluded.by_user, updated_at = clock_timestamp()
    returning * into v;
  return jsonb_build_object('ok', true, 'row', to_jsonb(v));
end $$;
revoke execute on function public.set_job_video(uuid, text, text, text, date, timestamptz) from public, anon;
grant  execute on function public.set_job_video(uuid, text, text, text, date, timestamptz) to authenticated;

notify pgrst, 'reload schema';
