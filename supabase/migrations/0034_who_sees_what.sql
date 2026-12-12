-- ============================================================
-- 0034 — WHO SEES WHAT (stage 8; docs/superpowers/plans/2026-12-11-stage-8-who-sees-what.md)
--
-- In plain words. Each person sees their own part of the workspace; the pages decide that (assets/js/
-- who-sees.js). The database changes in this stage are only these, every one of them Matt's answer:
--
--   members.markets, invites.markets
--                     a person can have more than one state (James: NJ and FL). `market` stays as it is
--                     (what today's code reads); `markets` is the list. null = no own state set: owner,
--                     admin and marketing are every state because of their role, and an ops or team
--                     person with no state (Karen) sees no deals. Filled once, only where it is empty:
--                     an ops or team row with a market gets that market; James Huber's rows get {NJ,FL}.
--   claim_member()    0020's, and the new member gets the invite's markets too.
--   may_ask_piece()   0019's, but owner only: Make is Matt's alone (the helper only works requests; it
--                     never asks). Admin and marketing may no longer ask.
--   may_edit_facts(), may_edit_pitch_facts(), may_read_budgets(), queue_asana_write()
--                     each loses 'shared': the team's shared password sign-in is read-only now, and
--                     cannot read a development's budget.
--   the shared sign-in's write block
--                     every write policy that let any member write (properties, documents, photos,
--                     developments, pitches, dev_projects, sync_runs, floorplans, de_listings,
--                     asana_tasks, asana_people, the property-photos files, and adding to the change
--                     log) gets `and member_role() <> 'shared'`. Reads are unchanged. The fact guards
--                     only cover inserts and updates, so without this the shared sign-in could still
--                     delete a row or add a note.
--   add_feedback()    0032's, with an explicit refusal of the shared sign-in (it was refused only because
--                     it has no roster id). The feedback delete policy gets the same block.
--   screen_logins     the office TV logins: one Supabase account each (tv@gvcrealestateteam.com), with NO
--                     members row, so no table's read policy admits it. RLS on, no policy, no grant to
--                     anon or authenticated: only tv_board() (security definer) reads it. Filled by email,
--                     only where the account's email is confirmed, it has no Google (or other non-email)
--                     sign-in and it is not already a member; skipped, like 0004's seed, if the account
--                     doesn't exist yet. The same seed alone, for after Matt makes the account:
--                     exports/stage8-tv-seed-2026-12-12.sql.
--   tv_board(market)  the only thing a TV login can read. Callable by a screen_logins account or an active
--                     owner (so Matt can preview), for NYC, NJ or FL, and returns {properties, pitches,
--                     devProjects, events} built key by key from an allow-list: public asking prices only,
--                     never a closing or contract price, a seller, a note, a title, a Drive name or a link.
--                     A development's units never appear as listings (the development is one row).
--                     Every picked jsonb value is also checked for its kind (tv_scalar, tv_strings, tv_date,
--                     below), so an object or list stored under a picked key can never carry anything out.
--
-- Needs 0032. Re-running 0020, 0028 or 0029 alone puts 'shared' back in the lists above: run this again after
-- any of them. Safe to run more than once (the markets fill only touches rows that are still empty, so a
-- re-run never overwrites James's {NJ,FL}). Back up first (node helper/backup.js).
-- ============================================================

-- ---------- more than one market per person ----------
alter table public.members add column if not exists markets text[];
alter table public.invites add column if not exists markets text[];
-- an empty list is refused: null alone means "no own state set"
alter table public.members drop constraint if exists members_markets_check;
alter table public.members add constraint members_markets_check
  check (markets is null or (cardinality(markets) > 0 and markets <@ array['NYC', 'NJ', 'FL']));
alter table public.invites drop constraint if exists invites_markets_check;
alter table public.invites add constraint invites_markets_check
  check (markets is null or (cardinality(markets) > 0 and markets <@ array['NYC', 'NJ', 'FL']));
comment on column public.members.markets is 'The states this person works (0034). null = no own state set: every state for owner, admin and marketing (by role), no deals for ops or team. market is the first of these.';
comment on column public.invites.markets is 'The states this invite will work (0034); claim_member() copies it to the member.';

-- James Huber covers NJ and FL (Matt). By his invite email or his name, before the general fill so a re-run
-- (markets no longer null) leaves it alone.
update public.invites set markets = array['NJ', 'FL']
 where markets is null and (email = 'james@gvcrealestateteam.com' or (name = 'James Huber' and role = 'ops'));
update public.members set markets = array['NJ', 'FL']
 where markets is null and role = 'ops' and (lower(email) = 'james@gvcrealestateteam.com' or name = 'James Huber');
-- ops and team rows with a market get that market; owner, admin and marketing stay null (every state, by role);
-- a team or ops row with no market stays null and sees no deals (Karen)
update public.invites set markets = array[market] where markets is null and market is not null and role in ('ops', 'team');
update public.members set markets = array[market] where markets is null and market is not null and role in ('ops', 'team');

-- ---------- claim_member: 0020's, copying markets too ----------
create or replace function public.claim_member() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_email text;
  v_inv   public.invites%rowtype;
begin
  if v_uid is null then return null; end if;
  if exists (select 1 from public.members where user_id = v_uid) then
    return (select jsonb_build_object('role', role) from public.members where user_id = v_uid);
  end if;
  -- the email Google vouched for, never one typed into a password sign-up
  select lower(i.email) into v_email from auth.identities i
    where i.user_id = v_uid and i.provider = 'google' and i.email is not null limit 1;
  if v_email is null then return null; end if;
  select * into v_inv from public.invites where email = v_email;
  if not found then return null; end if;
  insert into public.members (user_id, name, initials, role, market, markets, email)
    values (v_uid, v_inv.name, v_inv.initials, v_inv.role, v_inv.market,
            -- an invite added with only a market (ops or team) still gets its one state, as the fill above does
            coalesce(v_inv.markets, case when v_inv.role in ('ops', 'team') and v_inv.market is not null then array[v_inv.market] end),
            v_inv.email)
    on conflict (user_id) do nothing;
  return jsonb_build_object('role', v_inv.role);
end $$;
revoke execute on function public.claim_member() from public, anon;
grant  execute on function public.claim_member() to authenticated;

-- ---------- Make is Matt's alone ----------
create or replace function public.may_ask_piece() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid() and active
                   and role = 'owner')
$$;
revoke execute on function public.may_ask_piece() from public, anon;
grant  execute on function public.may_ask_piece() to authenticated;

-- ---------- the shared sign-in leaves the fact and budget lists ----------
-- 0028's list, less 'shared'
create or replace function public.may_edit_facts() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'ops', 'helper'))
$$;
revoke execute on function public.may_edit_facts() from public, anon;
grant  execute on function public.may_edit_facts() to authenticated;

-- 0028's list, less 'shared'
create or replace function public.may_edit_pitch_facts() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper'))
$$;
revoke execute on function public.may_edit_pitch_facts() from public, anon;
grant  execute on function public.may_edit_pitch_facts() to authenticated;

-- 0020's list, less 'shared'
create or replace function public.may_read_budgets() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active and role in ('owner', 'admin', 'ops', 'helper'))
$$;
revoke execute on function public.may_read_budgets() from public, anon;
grant  execute on function public.may_read_budgets() to authenticated;

-- 0029's, less 'shared': a shared change row no longer queues an Asana write
create or replace function public.queue_asana_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_gid text; v_af text;
begin
  if new.source <> 'Matt' or new.property_id is null or new.field is null then return new; end if;
  -- Only an owner, admin or ops manager (the roles may_edit_facts() lets write facts, less the helper) may queue
  -- a write: any other member must not be able to reach Asana through this security definer trigger. A row with
  -- no user_id is SQL run with nobody signed in (the owner in the SQL editor): it still queues. A signed-in
  -- caller with no user_id cannot exist (the insert policy needs user_id = auth.uid()), but would not queue here.
  if new.user_id is null then
    if auth.uid() is not null then return new; end if;
  elsif not exists (select 1 from public.members where user_id = new.user_id and active
                      and role in ('owner', 'admin', 'ops')) then
    return new;
  end if;
  -- a cleared value leaves Asana's as it is
  if new.new_value is null or new.new_value = 'null'::jsonb then return new; end if;
  -- ...and so does an emptied agents list (the Point Person keeps what it holds)
  if new.field = 'agentIds' and jsonb_typeof(new.new_value) = 'array' and jsonb_array_length(new.new_value) = 0 then return new; end if;
  v_af := public.asana_field_of(new.field);
  if v_af is null then return new; end if;
  select asana_gid into v_gid from public.properties where id = new.property_id;
  if v_gid is null or v_gid = '' then return new; end if;
  -- a newer edit of the same field replaces one still waiting
  delete from public.asana_writes where property_id = new.property_id and field = new.field and status = 'waiting';
  insert into public.asana_writes (property_id, change_id, task_gid, field, asana_field, value, asked_by)
    values (new.property_id, new.id, v_gid, new.field, v_af, new.new_value, new.asked_by);
  return new;
end $$;
revoke execute on function public.queue_asana_write() from public, anon, authenticated;

-- ---------- the shared sign-in's write block ----------
-- Each "members write ..." policy (0004, 0005, 0006) was `for all ... using (is_member()) with check (is_member())`.
-- The same, and not the shared sign-in, on the using (update, delete) and with check (insert, update) sides.
-- The separate "members read ..." policies are untouched, so the shared sign-in reads as before.
drop policy if exists "members write properties" on public.properties;
create policy "members write properties" on public.properties for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members write documents" on public.documents;
create policy "members write documents" on public.documents for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members write photos" on public.photos;
create policy "members write photos" on public.photos for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members write developments" on public.developments;
create policy "members write developments" on public.developments for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members write pitches" on public.pitches;
create policy "members write pitches" on public.pitches for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members write dev projects" on public.dev_projects;
create policy "members write dev projects" on public.dev_projects for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members write sync runs" on public.sync_runs;
create policy "members write sync runs" on public.sync_runs for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members write floorplans" on public.floorplans;
create policy "members write floorplans" on public.floorplans for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members write de listings" on public.de_listings;
create policy "members write de listings" on public.de_listings for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members write asana tasks" on public.asana_tasks;
create policy "members write asana tasks" on public.asana_tasks for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

drop policy if exists "members write asana people" on public.asana_people;
create policy "members write asana people" on public.asana_people for all to authenticated
  using (public.is_member() and public.member_role() <> 'shared') with check (public.is_member() and public.member_role() <> 'shared');

-- the property photos' files (0004)
drop policy if exists "members write photo files" on storage.objects;
create policy "members write photo files" on storage.objects
  for all to authenticated
  using (bucket_id = 'property-photos' and public.is_member() and public.member_role() <> 'shared')
  with check (bucket_id = 'property-photos' and public.is_member() and public.member_role() <> 'shared');

-- adding to the change log (0005): only in your own name, and not the shared sign-in (save_job's note-only
-- branch for the other roles runs through this policy, so the shared sign-in can no longer add notes)
drop policy if exists "members add changes" on public.changes;
create policy "members add changes" on public.changes for insert to authenticated
  with check (public.is_member() and public.member_role() <> 'shared' and user_id = auth.uid());

-- ---------- showing feedback: not the shared sign-in ----------
-- 0032's delete policy, and the same block
drop policy if exists "writer or owner removes feedback" on public.showing_feedback;
create policy "writer or owner removes feedback" on public.showing_feedback for delete to authenticated
  using (((by_user = auth.uid() and public.may_read_calendar()) or public.member_role() = 'owner')
         and public.member_role() <> 'shared');

-- 0032's, plus an explicit refusal of the shared sign-in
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
  if v_role = 'shared' then
    raise exception 'The shared sign-in is read-only: sign in as yourself to add feedback.' using errcode = '42501';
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

-- ---------- the TV logins ----------
create table if not exists public.screen_logins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  label   text
);
comment on table public.screen_logins is
  'The office TV logins (0034): accounts with no members row that may call tv_board() and nothing else. Seeded by email, only for a confirmed email account; changed by SQL only.';
alter table public.screen_logins enable row level security;
-- no policy and no grant: only tv_board() (security definer) reads it
revoke all on public.screen_logins from anon, authenticated;

-- By email, so this file holds no ids. An account that doesn't exist yet is skipped (run this again, or
-- exports/stage8-tv-seed-2026-12-12.sql, after Matt makes it). Only a confirmed email-and-password account counts:
-- an unconfirmed one anyone could have signed up, and a Google (or other) sign-in is a person, not a screen.
-- An account that already has a members row is a person too, and is never listed as a screen.
insert into public.screen_logins (user_id, label)
select u.id, 'TV' from auth.users u
 where lower(u.email) = 'tv@gvcrealestateteam.com'
   and u.email_confirmed_at is not null
   and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email')
   and not exists (select 1 from public.members m where m.user_id = u.id)
on conflict (user_id) do nothing;

-- ---------- the kind of each picked value ----------
-- A key being on the list is not enough: a jsonb under a picked key can be an object or a list that carries more
-- than the page reads (core.price could hold {value, bySource}). These let a value through only as the kind the
-- page reads, and drop it otherwise. Used by tv_board alone; nobody signed in can run them.
create or replace function public.tv_scalar(j jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when jsonb_typeof(j) in ('string', 'number') then j end
$$;
-- a list, kept only as its text elements (the agents' ids)
create or replace function public.tv_strings(j jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when jsonb_typeof(j) = 'array'
              then (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(j) as e where jsonb_typeof(e) = 'string') end
$$;
-- a deal date: a date as text, or {on: a date as text, planned: true or false (or a date as text)}; nothing else survives
create or replace function public.tv_date(j jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case jsonb_typeof(j)
    when 'string' then case when (j #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9:.+Z-]*)?$' then j end
    when 'object' then nullif(jsonb_strip_nulls(jsonb_build_object(
      'on', case when jsonb_typeof(j -> 'on') = 'string' and (j ->> 'on') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9:.+Z-]*)?$' then j -> 'on' end,
      'planned', case when jsonb_typeof(j -> 'planned') = 'boolean'
                        or (jsonb_typeof(j -> 'planned') = 'string' and (j ->> 'planned') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9:.+Z-]*)?$') then j -> 'planned' end)), '{}'::jsonb)
  end
$$;
revoke execute on function public.tv_scalar(jsonb) from public, anon, authenticated;
revoke execute on function public.tv_strings(jsonb) from public, anon, authenticated;
revoke execute on function public.tv_date(jsonb) from public, anon, authenticated;

-- ---------- tv_board: the one thing a TV login reads ----------
-- Every jsonb below is built by picking keys, never by removing them, so a field added to a table later never
-- reaches a screen. No closing or contract price, no seller, no note, no title, no location text, no Drive name,
-- no link. Only public asking prices (core.price, de.price); a sold or contract price is never picked.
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
        'status', public.tv_scalar(p.de -> 'status'))),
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
     and p.dev_project_id is null;

  -- open pitches
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'slug', q.slug, 'label', q.label, 'market', q.market, 'outcome', q.outcome, 'pitched_on', q.pitched_on,
      'version', null, 'folder_state', null, 'drive_folder', null
    ) order by q.label, q.id), '[]'::jsonb)
    into v_pitch
    from public.pitches q
   where q.market = p_market and q.outcome = 'open';

  -- developments not archived: its name, state, size and which milestones are done (never the schedule or hints)
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'slug', d.slug, 'label', d.label, 'market', d.market, 'archived_at', d.archived_at, 'size_band', d.size_band,
      'milestones', (
        select coalesce(jsonb_object_agg(k, jsonb_build_object('done', (d.milestones -> k -> 'done') = 'true'::jsonb)), '{}'::jsonb)
          from unnest(array['agreement', 'landClosed', 'architecturals', 'permits', 'renders', 'finishes', 'floorplans', 'branding',
                            'listingAgreement', 'websiteLive', 'groundbreaking', 'launchEvent', 'showingAssets', 'listedUnits',
                            'construction', 'tco', 'contractsSales', 'closedOut']) as k
         where jsonb_typeof(d.milestones -> k) = 'object')
    ) order by d.label, d.id), '[]'::jsonb)
    into v_devs
    from public.dev_projects d
   where d.market = p_market and d.archived_at is null;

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
     and e.kind = 'open_house'
     and not e.cancelled
     and e.starts_at >= now() - interval '6 hours'
     and e.starts_at <  now() + interval '14 days';

  return jsonb_build_object('properties', v_props, 'pitches', v_pitch, 'devProjects', v_devs, 'events', v_evs);
end $$;
revoke execute on function public.tv_board(text) from public, anon;
grant  execute on function public.tv_board(text) to authenticated;
