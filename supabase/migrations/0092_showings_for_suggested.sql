-- ============================================================
-- 0092: AN AGENT ASANA NAMES ON A LISTING CAN ADD ITS SHOWINGS (front end, step 7)
--
--   Until someone here confirms a listing's agents, the workspace goes by the ones its Asana task names
--   (core.suggestedAgentIds). The pages already call the listing theirs; now they can write on it too.
--
--   suggested_to_me()  true when the signed-in person is an agent, the listing has no confirmed agent, its suggestion names
--                      them, and it is open and one they may read (0058: in their own market, or a development's).
--                      Once anyone is confirmed the suggestion counts for nothing.
--   add_showing()      0047's, copied, with that one line added to who may.
--   add_feedback()     0047's, copied, the same; and an event taken off the calendar (hidden_at, 0071) takes no feedback from anyone,
--                      as nobody can see it there.
--
--   Nothing else moves: no table, no policy, nothing anyone can read, and nothing for an agent who is confirmed.
--
-- Safe to run more than once. The way back is supabase/undo/0092_undo.sql. Back up first (node helper/backup.js).
-- ============================================================

create or replace function public.suggested_to_me(p_property uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.member_role() = 'team' and public.my_roster_id() is not null and exists (
    select 1 from public.properties p
     where p.id = p_property
       and (p.core -> 'agentIds' is null or p.core -> 'agentIds' in ('null'::jsonb, '[]'::jsonb))
       and jsonb_typeof(p.core -> 'suggestedAgentIds') = 'array'
       and p.core -> 'suggestedAgentIds' @> jsonb_build_array(public.my_roster_id())
       and coalesce(p.stage, 'Archived') not in ('Archived', 'Off market', 'Not won', 'Sold', 'Rented')
       and (p.market = any (public.my_markets()) or p.dev_project_id is not null
         or exists (select 1 from public.dev_projects d where d.house_listing_id = p.id)))
$$;
revoke execute on function public.suggested_to_me(uuid) from public, anon, authenticated;

-- ---------- writing a showing down ----------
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
       or coalesce(v_roster is not null and jsonb_typeof(v_core -> 'agentIds') = 'array' and v_core -> 'agentIds' @> to_jsonb(v_roster), false)
       or public.suggested_to_me(p_property);   -- 0092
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

-- ---------- feedback ----------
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
  select property_id, agent_ids into v_property, v_agents from public.calendar_events where event_key = p_event_key and hidden_at is null;   -- 0071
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
                       and p.core -> 'agentIds' @> to_jsonb(v_roster))
         or public.suggested_to_me(v_property);   -- 0092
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
