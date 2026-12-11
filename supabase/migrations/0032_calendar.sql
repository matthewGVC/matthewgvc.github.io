-- ============================================================
-- 0032 — THE CALENDAR, READ-ONLY (stage 10, docs/superpowers/plans/2026-12-11-stage-10-calendar.md; D143)
--
--   calendar_events    the work events the helper reads from the info@ Google calendars (showings, open
--                      houses, other work dates). One row per event (copies of one showing are one row).
--                      The helper writes it; the team reads it. Nothing in the workspace writes to Google.
--   showing_feedback   what the team types about a showing in the workspace. Added through add_feedback()
--                      only, removed by its writer or the owner, never edited. Keyed by the event's
--                      event_key (not a foreign key) so it outlives a removed event.
--   may_read_calendar()  who reads both tables: the roles by name (owner, admin, marketing, ops, team,
--                      helper, shared), not is_member(), so a later role (stage 8's TV) reads nothing
--                      until it is added here.
--   my_roster_id()     the signed-in member's roster id (invites is the owner's to read), so the page
--                      knows who sees the Add feedback box.
--   add_feedback()     owner, admin, ops, or an agent on the event or on its deal.
--   link_showing()     owner, admin, ops link an unmatched showing to a deal; its feedback follows.
--   move_feedback()    the helper's store step moves an event's feedback to the event's deal.
--
-- Needs 0031. Safe to run more than once. Back up first (helper/backup.js).
-- This is migration 0032; it needs 0031 (the NYC Cheat Sheet, which needs 0030, StreetEasy links) to have run first.
-- ============================================================

-- ---------- who may read ----------
create or replace function public.may_read_calendar() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper', 'shared'))
$$;
revoke execute on function public.may_read_calendar() from public, anon;
grant  execute on function public.may_read_calendar() to authenticated;

-- invites is readable by the owner only (0020), so the page asks through this
create or replace function public.my_roster_id() returns text
language sql stable security definer set search_path = public as $$
  select i.roster_id
    from public.members m
    join public.invites i on i.email = lower(m.email)
   where m.user_id = auth.uid() and m.active
   limit 1
$$;
revoke execute on function public.my_roster_id() from public, anon;
grant  execute on function public.my_roster_id() to authenticated;

-- ---------- the events ----------
create table if not exists public.calendar_events (
  id              uuid primary key default gen_random_uuid(),
  event_key       text not null unique,
  copies          jsonb not null default '[]'::jsonb,
  title           text not null,
  location        text,
  starts_at       timestamptz not null,
  ends_at         timestamptz,
  all_day         boolean not null default false,
  kind            text not null check (kind in ('listing_showing', 'buyer_showing', 'open_house', 'other_work')),
  cancelled       boolean not null default false,
  market          text check (market in ('NYC', 'NJ', 'FL')),
  agent_ids       text[] not null default '{}',
  place_id        uuid references public.places(id) on delete set null,
  property_id     uuid references public.properties(id) on delete set null,
  match_source    text check (match_source in ('claude', 'person')),
  matched_by      text,
  notes_feedback  jsonb not null default '[]'::jsonb,
  changed_at      timestamptz not null,
  read_at         timestamptz not null default now()
);
comment on table public.calendar_events is
  'Work events read from the info@ Google calendars (0032). Written only by the helper; personal events never reach it. event_key is set once and never changed.';
comment on column public.calendar_events.copies is '[{ calendar, eventId }]: the calendar names and Google event ids of the copies read as this one event.';
comment on column public.calendar_events.notes_feedback is '[{ text, at }]: showing-feedback lines from the event notes, filtered by the helper.';
create index if not exists calendar_events_starts_idx   on public.calendar_events (starts_at);
create index if not exists calendar_events_property_idx on public.calendar_events (property_id);
create index if not exists calendar_events_market_idx   on public.calendar_events (market, starts_at);

-- ---------- the feedback ----------
create table if not exists public.showing_feedback (
  id           uuid primary key default gen_random_uuid(),
  event_key    text not null,
  property_id  uuid references public.properties(id) on delete set null,
  text         text not null check (length(text) between 1 and 2000),
  by_initials  text not null,
  by_user      uuid not null default auth.uid(),
  created_at   timestamptz not null default now()
);
comment on table public.showing_feedback is
  'Showing feedback typed in the workspace (0032, D143: never written to Google). event_key is not a foreign key, so feedback outlives a removed event. Added only through add_feedback().';
create index if not exists showing_feedback_event_idx    on public.showing_feedback (event_key);
create index if not exists showing_feedback_property_idx on public.showing_feedback (property_id);

-- ---------- row security ----------
alter table public.calendar_events  enable row level security;
alter table public.showing_feedback enable row level security;

drop policy if exists "calendar readers" on public.calendar_events;
create policy "calendar readers" on public.calendar_events for select to authenticated using (public.may_read_calendar());
drop policy if exists "helper adds calendar events" on public.calendar_events;
create policy "helper adds calendar events" on public.calendar_events for insert to authenticated
  with check (public.member_role() = 'helper');
drop policy if exists "helper changes calendar events" on public.calendar_events;
create policy "helper changes calendar events" on public.calendar_events for update to authenticated
  using (public.member_role() = 'helper') with check (public.member_role() = 'helper');
drop policy if exists "helper removes calendar events" on public.calendar_events;
create policy "helper removes calendar events" on public.calendar_events for delete to authenticated
  using (public.member_role() = 'helper');

drop policy if exists "feedback readers" on public.showing_feedback;
create policy "feedback readers" on public.showing_feedback for select to authenticated using (public.may_read_calendar());
-- no insert or update policy: add_feedback() inserts, and a line is never edited (remove and re-add)
drop policy if exists "writer or owner removes feedback" on public.showing_feedback;
create policy "writer or owner removes feedback" on public.showing_feedback for delete to authenticated
  using ((by_user = auth.uid() and public.may_read_calendar()) or public.member_role() = 'owner');

-- ---------- adding feedback ----------
create or replace function public.add_feedback(p_event_key text, p_text text) returns public.showing_feedback
language plpgsql security definer set search_path = public as $$
declare
  v_role     text := public.member_role();
  v_roster   text := public.my_roster_id();
  v_ev       public.calendar_events%rowtype;
  v_initials text;
  v_ok       boolean;
  v_row      public.showing_feedback%rowtype;
begin
  if auth.uid() is null or v_role is null then
    raise exception 'Sign in to add feedback.' using errcode = '42501';
  end if;
  select * into v_ev from public.calendar_events where event_key = p_event_key;
  if not found then
    raise exception 'That showing is not on the calendar any more.' using errcode = 'P0002';
  end if;
  v_ok := v_role in ('owner', 'admin', 'ops');
  if not v_ok and v_roster is not null then
    v_ok := v_roster = any (v_ev.agent_ids)
         or exists (select 1 from public.properties p
                     where p.id = v_ev.property_id
                       and jsonb_typeof(p.core -> 'agentIds') = 'array'
                       and p.core -> 'agentIds' @> to_jsonb(v_roster));
  end if;
  if not v_ok then
    raise exception 'Only the owner, admins, ops managers and the showing''s agents can add feedback.' using errcode = '42501';
  end if;
  select initials into v_initials from public.members where user_id = auth.uid() and active;
  insert into public.showing_feedback (event_key, property_id, text, by_initials, by_user)
    values (p_event_key, v_ev.property_id, btrim(coalesce(p_text, '')), coalesce(v_initials, ''), auth.uid())
    returning * into v_row;
  return v_row;
end $$;
revoke execute on function public.add_feedback(text, text) from public, anon;
grant  execute on function public.add_feedback(text, text) to authenticated;

-- ---------- linking an unmatched showing by hand ----------
create or replace function public.link_showing(p_event uuid, p_property uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ev       public.calendar_events%rowtype;
  v_place    uuid;
  v_initials text;
begin
  if coalesce(public.member_role(), '') not in ('owner', 'admin', 'ops') then
    raise exception 'Only the owner, admins and ops managers can link a showing to a listing.' using errcode = '42501';
  end if;
  select * into v_ev from public.calendar_events where id = p_event;
  if not found then raise exception 'No such calendar event.' using errcode = 'P0002'; end if;
  if v_ev.kind not in ('listing_showing', 'open_house') then
    raise exception 'Only a showing of our listing or an open house can be linked to a listing.' using errcode = '22023';
  end if;
  select place_id into v_place from public.properties where id = p_property;
  if not found then raise exception 'No such listing.' using errcode = 'P0002'; end if;
  select initials into v_initials from public.members where user_id = auth.uid() and active;
  update public.calendar_events
     set property_id = p_property, place_id = v_place, match_source = 'person', matched_by = v_initials
   where id = p_event;
  -- the event's feedback follows its deal
  update public.showing_feedback set property_id = p_property where event_key = v_ev.event_key;
end $$;
revoke execute on function public.link_showing(uuid, uuid) from public, anon;
grant  execute on function public.link_showing(uuid, uuid) to authenticated;

-- ---------- the helper moves an event's feedback to its deal ----------
create or replace function public.move_feedback(p_event_key text, p_property uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if coalesce(public.member_role(), '') <> 'helper' then
    raise exception 'Only the helper can move feedback.' using errcode = '42501';
  end if;
  update public.showing_feedback set property_id = p_property where event_key = p_event_key;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.move_feedback(text, uuid) from public, anon;
grant  execute on function public.move_feedback(text, uuid) to authenticated;
