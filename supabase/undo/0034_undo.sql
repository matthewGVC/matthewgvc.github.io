-- ============================================================
-- 0034 UNDO — the way back from 0034 (stage 8, who sees what)
--
--   the shared sign-in   goes back into may_edit_facts, may_edit_pitch_facts (0028's lists), may_read_budgets
--                        (0020's list) and queue_asana_write (0029's), and its write block comes off every
--                        "members write ..." policy, "members add changes" and the feedback delete policy
--                        (0004, 0005, 0006 and 0032's own text). add_feedback is 0032's again.
--   may_ask_piece        0019's again: owner, admin and marketing may ask for a piece.
--   claim_member         0020's again (it no longer copies markets).
--   dropped              tv_board, tv_scalar, tv_strings, tv_date, the screen_logins table (the list of TV
--                        logins is lost; the TV accounts themselves stay in Authentication) and the
--                        markets columns on members and invites (every person's list of states is lost;
--                        market, the first state, stays and is what the code read before 0034).
--
-- Re-running 0020, 0028 or 0029 on their own also puts 'shared' back in those lists: that is what this file
-- does too, so after any of them run 0034 again if the shared sign-in should stay read-only.
--
-- Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in
-- supabase/undo/, not supabase/migrations/, so neither scripts/test-migrations.js's numbered run nor a
-- Supabase CLI push applies it. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================

-- ---------- the TV board (0034) ----------
drop function if exists public.tv_board(text);
drop function if exists public.tv_scalar(jsonb);
drop function if exists public.tv_strings(jsonb);
drop function if exists public.tv_date(jsonb);
drop table if exists public.screen_logins;

-- ---------- claim_member (0020) ----------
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
  insert into public.members (user_id, name, initials, role, market, email)
    values (v_uid, v_inv.name, v_inv.initials, v_inv.role, v_inv.market, v_inv.email)
    on conflict (user_id) do nothing;
  return jsonb_build_object('role', v_inv.role);
end $$;
revoke execute on function public.claim_member() from public, anon;
grant  execute on function public.claim_member() to authenticated;

-- ---------- the markets columns (0034) ----------
alter table public.members drop constraint if exists members_markets_check;
alter table public.invites drop constraint if exists invites_markets_check;
alter table public.members drop column if exists markets;
alter table public.invites drop column if exists markets;

-- ---------- Make (0019) ----------
create or replace function public.may_ask_piece() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'marketing'))
$$;
revoke execute on function public.may_ask_piece() from public, anon;
grant  execute on function public.may_ask_piece() to authenticated;

-- ---------- the fact and budget lists, with 'shared' ----------
-- 0028's
create or replace function public.may_edit_facts() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'ops', 'helper', 'shared'))
$$;
revoke execute on function public.may_edit_facts() from public, anon;
grant  execute on function public.may_edit_facts() to authenticated;

-- 0028's
create or replace function public.may_edit_pitch_facts() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active
                   and role in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper', 'shared'))
$$;
revoke execute on function public.may_edit_pitch_facts() from public, anon;
grant  execute on function public.may_edit_pitch_facts() to authenticated;

-- 0020's
create or replace function public.may_read_budgets() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null
      or exists (select 1 from public.members where user_id = auth.uid() and active and role in ('owner', 'admin', 'ops', 'helper', 'shared'))
$$;
revoke execute on function public.may_read_budgets() from public, anon;
grant  execute on function public.may_read_budgets() to authenticated;

-- 0029's
create or replace function public.queue_asana_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_gid text; v_af text;
begin
  if new.source <> 'Matt' or new.property_id is null or new.field is null then return new; end if;
  -- Only an owner, admin, ops manager or the shared sign-in (the roles may_edit_facts() lets write facts, less the
  -- helper) may queue a write: a marketing or team member can insert a changes row (RLS: any member, own user_id) and
  -- must not be able to reach Asana through this security definer trigger. A row with no user_id is SQL run with
  -- nobody signed in (the owner in the SQL editor): it still queues. A signed-in caller with no user_id cannot exist
  -- (the insert policy needs user_id = auth.uid()), but would not queue here.
  if new.user_id is null then
    if auth.uid() is not null then return new; end if;
  elsif not exists (select 1 from public.members where user_id = new.user_id and active
                      and role in ('owner', 'admin', 'ops', 'shared')) then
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

-- ---------- the write policies, without the shared sign-in's block (0004, 0005, 0006) ----------
drop policy if exists "members write properties" on public.properties;
create policy "members write properties" on public.properties for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write documents" on public.documents;
create policy "members write documents" on public.documents for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write photos" on public.photos;
create policy "members write photos" on public.photos for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write developments" on public.developments;
create policy "members write developments" on public.developments for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write pitches" on public.pitches;
create policy "members write pitches" on public.pitches for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write dev projects" on public.dev_projects;
create policy "members write dev projects" on public.dev_projects for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write sync runs" on public.sync_runs;
create policy "members write sync runs" on public.sync_runs for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write floorplans" on public.floorplans;
create policy "members write floorplans" on public.floorplans for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write de listings" on public.de_listings;
create policy "members write de listings" on public.de_listings for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write asana tasks" on public.asana_tasks;
create policy "members write asana tasks" on public.asana_tasks for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write asana people" on public.asana_people;
create policy "members write asana people" on public.asana_people for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members write photo files" on storage.objects;
create policy "members write photo files" on storage.objects
  for all to authenticated
  using (bucket_id = 'property-photos' and public.is_member())
  with check (bucket_id = 'property-photos' and public.is_member());

drop policy if exists "members add changes" on public.changes;
create policy "members add changes" on public.changes for insert to authenticated
  with check (public.is_member() and user_id = auth.uid());   -- only in your own name

-- ---------- showing feedback (0032) ----------
drop policy if exists "writer or owner removes feedback" on public.showing_feedback;
create policy "writer or owner removes feedback" on public.showing_feedback for delete to authenticated
  using ((by_user = auth.uid() and public.may_read_calendar()) or public.member_role() = 'owner');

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
