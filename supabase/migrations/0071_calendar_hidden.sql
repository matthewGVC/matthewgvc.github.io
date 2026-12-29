-- ============================================================
-- 0071: A CALENDAR EVENT HIDDEN, NOT DELETED (2026-12-29)
--
--   calendar_events.hidden_at   set when a second reading of an event already on the page did not call it work. Nobody reads a hidden row
--                               through the workspace, the owner included: only the desktop app does. The event waits on Matt's own
--                               review list, and his "work" there shows it again (helper/calendar/job.js).
--   tv_board                    0037's, copied, with one line more: a hidden open house is not on the office screens.
--
-- Safe to run more than once. Runs before the desktop app that uses it. The way back is supabase/undo/0071_undo.sql.
-- ============================================================
alter table public.calendar_events add column if not exists hidden_at timestamptz;
comment on column public.calendar_events.hidden_at is 'Set: hidden from everyone but the desktop app, until Matt says on his review list that it is work (0071).';

drop policy if exists "hidden events stay hidden" on public.calendar_events;
create policy "hidden events stay hidden" on public.calendar_events as restrictive for select to authenticated
  using (hidden_at is null or (select public.member_role()) = 'helper');

create or replace function public.tv_board(p_market text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_props jsonb;
  v_pitch jsonb;
  v_devs  jsonb;
  v_evs   jsonb;
begin
  -- no null shortcut (unlike the may_* functions): nobody signed in is refused
  if auth.uid() is null
     or not (exists (select 1 from public.screen_logins where user_id = auth.uid())
             or exists (select 1 from public.members where user_id = auth.uid() and active and role = 'owner')) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if p_market is null or p_market not in ('NYC', 'NJ', 'FL') then
    raise exception 'The market must be NYC, NJ or FL.' using errcode = '22023';
  end if;

  -- the listings and Pitch-stage leads of the state: not our own purchases, never a development's units
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'slug', p.slug, 'label', p.label, 'kind', p.kind, 'market', p.market, 'stage', p.stage,
      'side', p.side, 'dev_project_id', p.dev_project_id, 'place_id', p.place_id, 'asana_gid', p.asana_gid,
      'match', null, 'scan', null, 'drive_folder', null, 'folder_state', null, 'asana', null, 'de_listing_id', null,
      'core', jsonb_strip_nulls(jsonb_build_object(
        'address', public.tv_scalar(p.core -> 'address'), 'unit', public.tv_scalar(p.core -> 'unit'),
        'city', public.tv_scalar(p.core -> 'city'), 'town', public.tv_scalar(p.core -> 'town'),
        'neighborhood', public.tv_scalar(p.core -> 'neighborhood'),
        'agentIds', public.tv_strings(p.core -> 'agentIds'), 'suggestedAgentIds', public.tv_strings(p.core -> 'suggestedAgentIds'),
        'price', public.tv_scalar(p.core -> 'price'), 'beds', public.tv_scalar(p.core -> 'beds'), 'baths', public.tv_scalar(p.core -> 'baths'))),
      'de', jsonb_strip_nulls(jsonb_build_object(
        'price', public.tv_scalar(p.de -> 'price'), 'beds', public.tv_scalar(p.de -> 'beds'), 'baths', public.tv_scalar(p.de -> 'baths'),
        'status', public.tv_scalar(p.de -> 'status'),
        -- 0037: the cover photo's address, only a plain https one of a sane length (the page draws nothing else)
        'cover', case when jsonb_typeof(p.de -> 'cover') = 'string' and p.de ->> 'cover' ~ '^https://[^[:space:]]+$'
                       and length(p.de ->> 'cover') <= 600 then p.de ->> 'cover' end)),
      -- each deal date as {on, planned} (or the bare date string an older row keeps), for the keys the page reads
      'milestones', (
        select coalesce(jsonb_object_agg(k, public.tv_date(p.milestones -> k)), '{}'::jsonb)
          from unnest(array['pitchedOn', 'listedOn', 'acceptedOfferOn', 'contractOn', 'ccOn', 'closedOn']) as k
         where public.tv_date(p.milestones -> k) is not null)
    ) order by p.label, p.id), '[]'::jsonb)
    into v_props
    from public.properties p
   where p.market = p_market
     and p.stage in ('Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract')
     and p.side is distinct from 'buy'
     and p.dev_project_id is null
     -- 0037: the sync-test listing ("1 Test St - 1A") is never on the office board
     and p.label not ilike '1 Test St%';

  -- open pitches
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'slug', q.slug, 'label', q.label, 'market', q.market, 'outcome', q.outcome, 'pitched_on', q.pitched_on,
      'version', null, 'folder_state', null, 'drive_folder', null
    ) order by q.label, q.id), '[]'::jsonb)
    into v_pitch
    from public.pitches q
   where q.market = p_market and q.outcome = 'open'
     and q.label not ilike '1 Test St%';   -- 0037: nor a pitch of the sync-test listing

  -- active developments (0036: not dormant or finished): its name, state, size, which milestones are done and turned
  -- down, its kind and its unit counts, the fields GVC_DEVMS.stageWord reads (never the schedule, hints, dates or facts)
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'slug', d.slug, 'label', d.label, 'market', d.market, 'archived_at', d.archived_at, 'size_band', d.size_band,
      'status', d.status,
      'milestones', (
        -- done as 0034 gives it; off and inProgress only when true, so an ordinary entry is still { done }
        select coalesce(jsonb_object_agg(k, jsonb_build_object('done', (d.milestones -> k -> 'done') = 'true'::jsonb)
                 || jsonb_strip_nulls(jsonb_build_object(
                      'off', case when (d.milestones -> k -> 'off') = 'true'::jsonb then true end,
                      'inProgress', case when (d.milestones -> k -> 'inProgress') = 'true'::jsonb then true end))), '{}'::jsonb)
          from unnest(array['agreement', 'landClosed', 'architecturals', 'permits', 'renders', 'finishes', 'floorplans', 'branding',
                            'listingAgreement', 'websiteLive', 'groundbreaking', 'launchEvent', 'showingAssets', 'listedUnits',
                            'construction', 'tco', 'contractsSales', 'closedOut']) as k
         where jsonb_typeof(d.milestones -> k) = 'object'),
      'facts', jsonb_strip_nulls(jsonb_build_object('kind', case when d.facts ->> 'kind' in ('sfh', 'multi') then d.facts ->> 'kind' end)),
      'overview', jsonb_build_object('units', (
        select coalesce(jsonb_object_agg(k, d.overview -> 'units' -> k), '{}'::jsonb)
          from unnest(array['total', 'seen', 'contract', 'sold']) as k
         where jsonb_typeof(d.overview -> 'units' -> k) = 'number'))
    ) order by d.label, d.id), '[]'::jsonb)
    into v_devs
    from public.dev_projects d
   where d.market = p_market and d.archived_at is null and d.status = 'active';

  -- open houses in the next two weeks (a few hours back, so one under way today still shows), on the deals above,
  -- matched on the DEAL's state (the event's own market can be null): when, all day or not, and the deal's name
  -- as plain text (the TV login can't read places or buildings). No title, location, agents or notes.
  select coalesce(jsonb_agg(jsonb_build_object(
      'starts_at', e.starts_at, 'all_day', e.all_day,
      'place', case when p.label is not null and p.asana_gid is not null then p.label
                    else coalesce(nullif(btrim(coalesce(p.core ->> 'address', '') || ' ' || coalesce(p.core ->> 'unit', '')), ''), p.label) end
    ) order by e.starts_at, p.label), '[]'::jsonb)
    into v_evs
    from public.calendar_events e
    join public.properties p on p.id = e.property_id
   where p.market = p_market
     and p.stage in ('Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract')
     and p.side is distinct from 'buy'
     and p.dev_project_id is null
     and p.label not ilike '1 Test St%'
     and e.kind = 'open_house'
     and not e.cancelled
     and e.hidden_at is null   -- 0071
     and e.starts_at >= now() - interval '6 hours'
     and e.starts_at <  now() + interval '14 days';

  return jsonb_build_object('properties', v_props, 'pitches', v_pitch, 'devProjects', v_devs, 'events', v_evs);
end $$;
revoke execute on function public.tv_board(text) from public, anon;
grant  execute on function public.tv_board(text) to authenticated;
