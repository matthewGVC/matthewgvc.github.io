-- ============================================================
-- 0041 UNDO — the way back from 0041 (the site role)
--
--   Drops site_board() and my_member(); puts is_member() and add_feedback() back as 0035 and 0034 left them; puts the
--   members and invites role checks and the invites email check back as 0034 left them. It FIRST deals with every 'site' row so the
--   old checks hold: TJ's invite and any members row he claimed (roster id tj-verdiglione) go back to admin, but only on a
--   team-domain email (markets {NJ} stay); every other site invite is deleted and every other site member is made inactive
--   with role team. An outside account is never made an admin. Owner SQL: Matt runs it in the Supabase SQL editor,
--   never a script or the helper. It lives in supabase/undo/, not supabase/migrations/, so no numbered run applies it.
--   Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================

drop function if exists public.site_board();
drop function if exists public.my_member();

-- TJ's own rows (roster id tj-verdiglione) go back to admin, and only when his email is on the team domain. Every other
-- site row, any outside account included, is switched off (members) or deleted (invites): never made an admin.
update public.members set role = 'admin'
 where role = 'site' and lower(email) in (select i.email from public.invites i
                                           where i.roster_id = 'tj-verdiglione' and i.email like '%@gvcrealestateteam.com');
update public.members set role = 'team', active = false where role = 'site';
update public.invites set role = 'admin' where role = 'site' and roster_id = 'tj-verdiglione' and email like '%@gvcrealestateteam.com';
delete from public.invites where role = 'site';

alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check
  check (role in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper', 'shared'));
alter table public.invites drop constraint if exists invites_role_check;
alter table public.invites add constraint invites_role_check
  check (role in ('admin', 'marketing', 'ops', 'team'));
alter table public.invites drop constraint if exists invites_email_check;
alter table public.invites add constraint invites_email_check
  check (email = lower(email) and email like '%@gvcrealestateteam.com');

-- 0004's rule, as 0035 left it
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid() and active)
$$;

-- 0034's add_feedback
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
