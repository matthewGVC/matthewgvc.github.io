-- ============================================================
-- 0041 — A SITE LEAD'S ROLE: one screen and nothing else (R1b, docs/superpowers/plans/2026-12-18-0600-r1b-site-screen.md)
--
--   role 'site'     added to the members and invites role checks. A site lead is a builder's own person (TJ, who
--                   runs the New Jersey builds); the database treats him as a stranger except for two functions.
--   is_member()     false for role site. Almost every table's read policy is is_member(), so every one of them now
--                   refuses a site member with no policy touched; the policies that name roles already leave an
--                   unnamed role out. member_role() still returns 'site'.
--   my_member()     the caller's own active members row, five columns (name, initials, role, market, markets), so the
--                   page can say who is signed in. No policy is added to members.
--   add_feedback    0034's, copied; a site member is refused (it admits anyone whose roster id is on the showing).
--   invites         the email check becomes: the team domain, OR role site. An outside address can only be invited
--                   as site. claim_member() is unchanged.
--   TJ's invite     (the admin row 0020 seeded for roster id tj-verdiglione) becomes role site, market NJ, markets {NJ};
--                   a members row he has already claimed (found by that invite's email) changes the same way. Only
--                   where the role is still admin: a later deliberate change of his role is never undone by a re-run.
--   site_board()    the one thing a site member reads: for each active development in his states, its slug, label,
--                   market, town and the schedule's tasks cut down to name, section, parent, startOn, dueOn, completed,
--                   completedAt and milestone, plus when the schedule was last read. Allowed: site, owner, admin, ops.
--                   Tasks whose name or section is about money are left out (the list is this function's own guard, not a guarantee).
--
-- Safe to run more than once. The way back is supabase/undo/0041_undo.sql. Back up first (node helper/backup.js).
-- ============================================================

-- ---------- the role ----------
alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check
  check (role in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper', 'shared', 'site'));
alter table public.invites drop constraint if exists invites_role_check;
alter table public.invites add constraint invites_role_check
  check (role in ('admin', 'marketing', 'ops', 'team', 'site'));
alter table public.invites drop constraint if exists invites_email_check;
alter table public.invites add constraint invites_email_check
  check (email = lower(email) and (email like '%@gvcrealestateteam.com' or role = 'site'));

-- ---------- a site member is not a member ----------
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid() and active and role <> 'site')
$$;
-- (create or replace keeps its execute rights as they are)

-- ---------- the caller's own row, and nothing else ----------
create or replace function public.my_member() returns table (name text, initials text, role text, market text, markets text[])
language sql stable security definer set search_path = public as $$
  select m.name, m.initials, m.role, m.market, m.markets
    from public.members m
   where m.user_id = auth.uid() and m.active
$$;
revoke execute on function public.my_member() from public, anon;
grant  execute on function public.my_member() to authenticated;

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

-- ---------- TJ: admin to site lead ----------
-- By roster id, so this file holds no address. A members row he has claimed is found through that invite's email.
-- claim_member never overwrites a row, so one he claimed as admin is changed here the same way.
update public.invites set role = 'site', market = 'NJ', markets = array['NJ']
 where roster_id = 'tj-verdiglione' and role = 'admin';
update public.members set role = 'site', market = 'NJ', markets = array['NJ']
 where role = 'admin'
   and lower(email) in (select i.email from public.invites i where i.roster_id = 'tj-verdiglione');

-- ---------- site_board: the one thing a site member reads ----------
create or replace function public.site_board() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_role  text := public.member_role();
  v_mk    text[];
  v_read  timestamptz;
  v_devs  jsonb;
begin
  if auth.uid() is null or v_role is null or v_role not in ('site', 'owner', 'admin', 'ops') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select m.markets into v_mk from public.members m where m.user_id = auth.uid() and m.active;

  -- one value for the whole answer: the newest finished read of the Asana schedules
  select max(s.finished_at) into v_read from public.sync_runs s where s.kind = 'asana' and s.ok;

  select coalesce(jsonb_agg(jsonb_build_object(
      'slug', d.slug, 'label', d.label, 'market', d.market, 'town', coalesce(d.facts ->> 'town', ''),
      'tasks', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'name', t -> 'name', 'section', t -> 'section',
                 -- true when another task names this one as its parent (decided before the money filter)
                 'parent', exists (select 1 from jsonb_array_elements(tl.tasks) o
                                    where jsonb_typeof(o) = 'object' and t ->> 'gid' is not null and o ->> 'parentGid' = t ->> 'gid'),
                 'startOn', t -> 'startOn', 'dueOn', t -> 'dueOn', 'completed', t -> 'completed',
                 'completedAt', t -> 'completedAt', 'milestone', t -> 'milestone')), '[]'::jsonb)
          from (select case when jsonb_typeof(d.schedule -> 'tasks') = 'array' then d.schedule -> 'tasks' else '[]'::jsonb end as tasks) tl,
               jsonb_array_elements(tl.tasks) t
         where jsonb_typeof(t) = 'object'
           -- money words as whole words ("Drawings", "feet", "Wire the panel" and "Commissioning" stay), a dollar sign, and figures written 12,500 or 250k.
           -- This is a guard, not a guarantee: a task worded another way gets through, and the list is widened when one is seen.
           and (coalesce(t ->> 'name', '') || ' ' || coalesce(t ->> 'section', '')) !~*
               '(\m(pay\w*|paid|bank\w*|draws?|loans?|lend\w*|invoic\w*|deposits?|pric\w*|costs?|budgets?|fees?|escrow|mortgage|retainer|liens?|wire transfers?|financ\w*|refund\w*|reimburs\w*|commissions?)\M|\$|\m\d{1,3}(,\d{3})+\M|\m\d+(\.\d+)?[km]\M)'
      )
    ) order by d.label, d.id), '[]'::jsonb)
    into v_devs
    from public.dev_projects d
   where d.archived_at is null and d.status = 'active'
     and (v_role in ('owner', 'admin') or d.market = any (v_mk));

  return jsonb_build_object('read_at', v_read, 'developments', v_devs);
end $$;
revoke execute on function public.site_board() from public, anon;
grant  execute on function public.site_board() to authenticated;
