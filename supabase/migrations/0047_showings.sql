-- ============================================================
-- 0047: SHOWINGS WRITTEN DOWN (stage 11d, part 2)
--
--   typed_showings    a showing a person writes down on a listing's page, for the ones the calendar doesn't hold: the day,
--                     who showed it, who wrote it. No buyer's name is asked for. event_key is 'typed:' || id, so its
--                     feedback lives in showing_feedback beside the calendar's. separate = the writer said it is a
--                     different showing from the one already on that day (assets/js/showings.js pairs the two kinds).
--   add_showing()     writes one, with its first feedback line, in one step. Who may: the same as add_feedback: the
--                     owner, admins, ops, and an agent whose roster id is in the listing's core.agentIds.
--   remove_showing()  its writer or the owner; its feedback goes with it. A writer can't take someone else's line away.
--   add_feedback()    0041's, copied, and it now takes a written showing too.
--
-- Safe to run more than once. The way back is supabase/undo/0047_undo.sql. Back up first (node helper/backup.js).
-- ============================================================

create table if not exists public.typed_showings (
  id           uuid primary key default gen_random_uuid(),
  event_key    text not null unique,
  property_id  uuid not null references public.properties(id) on delete cascade,
  shown_on     date not null,
  shown_by     text check (length(shown_by) <= 120),
  separate     boolean not null default false,
  by_initials  text not null,
  by_user      uuid not null,
  created_at   timestamptz not null default now(),
  check (event_key = 'typed:' || id::text)
);
comment on table public.typed_showings is
  'Showings a person wrote down on a listing''s page (0047). Added only through add_showing() and removed only through remove_showing().';
create index if not exists typed_showings_property_idx on public.typed_showings (property_id);
create index if not exists typed_showings_day_idx      on public.typed_showings (shown_on);

alter table public.typed_showings enable row level security;
revoke all on public.typed_showings from anon;
revoke insert, update, delete, truncate on public.typed_showings from authenticated;
grant select on public.typed_showings to authenticated;
drop policy if exists "calendar readers" on public.typed_showings;
create policy "calendar readers" on public.typed_showings for select to authenticated using (public.may_read_calendar());

-- ---------- a removed showing (or its listing) takes its feedback along ----------
create or replace function public.typed_showing_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.showing_feedback where event_key = old.event_key;
  return old;
end $$;
revoke execute on function public.typed_showing_gone() from public, anon, authenticated;
drop trigger if exists typed_showing_gone on public.typed_showings;
create trigger typed_showing_gone after delete on public.typed_showings for each row execute function public.typed_showing_gone();

-- ---------- writing one down ----------
create or replace function public.add_showing(p_property uuid, p_day date, p_shown_by text, p_text text, p_separate boolean default false)
returns public.typed_showings
language plpgsql security definer set search_path = public as $$
declare
  v_role     text := public.member_role();
  v_roster   text := public.my_roster_id();
  v_core     jsonb;
  v_initials text;
  v_ok       boolean;
  v_id       uuid := gen_random_uuid();
  v_today    date := (now() at time zone 'America/New_York')::date;
  v_row      public.typed_showings%rowtype;
begin
  if auth.uid() is null or v_role is null then
    raise exception 'Sign in to add a showing.' using errcode = '42501';
  end if;
  if v_role = 'shared' then
    raise exception 'The shared sign-in is read-only: sign in as yourself to add a showing.' using errcode = '42501';
  end if;
  if v_role = 'site' then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select core into v_core from public.properties where id = p_property;
  if not found then
    raise exception 'That listing is not in the workspace any more.' using errcode = 'P0002';
  end if;
  v_ok := v_role in ('owner', 'admin', 'ops')
       or coalesce(v_roster is not null and jsonb_typeof(v_core -> 'agentIds') = 'array' and v_core -> 'agentIds' @> to_jsonb(v_roster), false);
  if not v_ok then
    raise exception 'Only the owner, admins, ops managers and the listing''s agents can add a showing.' using errcode = '42501';
  end if;
  if p_day is null or p_day > v_today or p_day < v_today - 60 then
    raise exception 'Pick a day in the last 60 days.' using errcode = '22023';
  end if;
  select initials into v_initials from public.members where user_id = auth.uid() and active;
  insert into public.typed_showings (id, event_key, property_id, shown_on, shown_by, separate, by_initials, by_user)
    values (v_id, 'typed:' || v_id::text, p_property, p_day, nullif(btrim(coalesce(p_shown_by, '')), ''), coalesce(p_separate, false), coalesce(v_initials, ''), auth.uid())
    returning * into v_row;
  if btrim(coalesce(p_text, '')) <> '' then
    insert into public.showing_feedback (event_key, property_id, text, by_initials, by_user)
      values (v_row.event_key, p_property, btrim(p_text), coalesce(v_initials, ''), auth.uid());
  end if;
  return v_row;
end $$;
revoke execute on function public.add_showing(uuid, date, text, text, boolean) from public, anon;
grant  execute on function public.add_showing(uuid, date, text, text, boolean) to authenticated;

-- ---------- taking one back ----------
create or replace function public.remove_showing(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.member_role();
  v_row  public.typed_showings%rowtype;
begin
  if auth.uid() is null or v_role is null or v_role in ('shared', 'site') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select * into v_row from public.typed_showings where id = p_id for update;
  if not found then
    raise exception 'That showing is already gone.' using errcode = 'P0002';
  end if;
  if v_role <> 'owner' then
    if v_row.by_user <> auth.uid() then
      raise exception 'Only the person who wrote it down, or the owner, can remove a showing.' using errcode = '42501';
    end if;
    if exists (select 1 from public.showing_feedback f where f.event_key = v_row.event_key and f.by_user <> auth.uid()) then
      raise exception 'Someone else has added feedback to this showing.' using errcode = '42501';
    end if;
  end if;
  delete from public.typed_showings where id = p_id;
end $$;
revoke execute on function public.remove_showing(uuid) from public, anon;
grant  execute on function public.remove_showing(uuid) to authenticated;

-- ---------- add_feedback: 0041's, and a written showing counts ----------
create or replace function public.add_feedback(p_event_key text, p_text text) returns public.showing_feedback
language plpgsql security definer set search_path = public as $$
declare
  v_role     text := public.member_role();
  v_roster   text := public.my_roster_id();
  v_property uuid;
  v_agents   text[];
  v_initials text;
  v_ok       boolean;
  v_row      public.showing_feedback%rowtype;
begin
  if auth.uid() is null or v_role is null then
    raise exception 'Sign in to add feedback.' using errcode = '42501';
  end if;
  if v_role = 'shared' then
    raise exception 'The shared sign-in is read-only: sign in as yourself to add feedback.' using errcode = '42501';
  end if;
  -- 0041: a site lead has a roster id, so the showing's-agents rule below would let him in
  if v_role = 'site' then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select property_id, agent_ids into v_property, v_agents from public.calendar_events where event_key = p_event_key;
  if not found then
    -- 0047: a showing written down on the listing's page; it has no agents of its own, so the listing's decide
    select property_id, '{}'::text[] into v_property, v_agents from public.typed_showings where event_key = p_event_key;
  end if;
  if not found then
    raise exception 'That showing is not on the calendar any more.' using errcode = 'P0002';
  end if;
  v_ok := v_role in ('owner', 'admin', 'ops');
  if not v_ok and v_roster is not null then
    v_ok := v_roster = any (v_agents)
         or exists (select 1 from public.properties p
                     where p.id = v_property
                       and jsonb_typeof(p.core -> 'agentIds') = 'array'
                       and p.core -> 'agentIds' @> to_jsonb(v_roster));
  end if;
  if not v_ok then
    raise exception 'Only the owner, admins, ops managers and the showing''s agents can add feedback.' using errcode = '42501';
  end if;
  select initials into v_initials from public.members where user_id = auth.uid() and active;
  insert into public.showing_feedback (event_key, property_id, text, by_initials, by_user)
    values (p_event_key, v_property, btrim(coalesce(p_text, '')), coalesce(v_initials, ''), auth.uid())
    returning * into v_row;
  return v_row;
end $$;
revoke execute on function public.add_feedback(text, text) from public, anon;
grant  execute on function public.add_feedback(text, text) to authenticated;
