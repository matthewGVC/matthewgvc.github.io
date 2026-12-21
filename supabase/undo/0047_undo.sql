-- ============================================================
-- 0047 UNDO: the way back from 0047 (showings written down)
--
--   Puts add_feedback() back as 0041 wrote it (copied word for word), then removes the written showings, their feedback
--   lines, the two functions and the table. THE WRITTEN SHOWINGS ARE LOST: back up first (node helper/backup.js).
--   Owner SQL: run in the Supabase SQL editor, never by a script or the helper. It lives in supabase/undo/, not
--   supabase/migrations/, so no numbered run applies it. Safe to run more than once.
-- ============================================================

-- ---------- add_feedback: 0034's, a site member refused ----------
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
  -- 0041: a site lead has a roster id, so the showing's-agents rule below would let him in
  if v_role = 'site' then
    raise exception 'Not allowed.' using errcode = '42501';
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

delete from public.showing_feedback where event_key like 'typed:%';
drop function if exists public.add_showing(uuid, date, text, text, boolean);
drop function if exists public.remove_showing(uuid);
drop table if exists public.typed_showings;
drop function if exists public.typed_showing_gone();
