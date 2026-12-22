-- ============================================================
-- 0050 — THE TRACK RECORD FOR THE WHOLE TEAM (stage R5; Matt 2026-12-21, "yES")
--
--   team_track_record()   every closed deal for the people who may not see a price: agents and marketing. It answers
--                         market, kind, side, address, unit, town, building, year and agents, and that is all it can
--                         answer: a price, the day, a deal sheet or whether there is one, an Asana number, and a deal
--                         still under contract are not in its columns, so no page can show them by mistake.
--
--   Who gets rows: an active owner, admin, marketing or team member, every market; an ops manager, their own markets
--   (may_read_deal_market, 0048). The site lead, the shared sign-in, the TV login, the helper and a stranger get none.
--   deal_closings itself stays closed to agents and marketing: this function is their only way to it.
--
-- Needs 0048. Safe to run more than once. The way back is supabase/undo/0050_undo.sql; run it before 0048's.
-- ============================================================
create or replace function public.team_track_record()
returns table (market text, kind text, side text, address text, unit text, town text, building text, year integer, agents text[])
language sql stable security definer set search_path = public as $$
  select c.market, c.kind, c.side, c.address, c.unit, c.town, b.label, extract(year from c.closed_on)::integer, c.agents
    from public.deal_closings c
    left join public.buildings b on b.id = c.building_id
   where c.state = 'closed'
     and exists (select 1 from public.members m where m.user_id = auth.uid() and m.active
                    and (m.role in ('owner', 'admin', 'marketing', 'team') or (m.role = 'ops' and public.may_read_deal_market(c.market))))
   order by extract(year from c.closed_on) desc nulls last, c.address, c.unit nulls first, c.id
$$;
revoke execute on function public.team_track_record() from public, anon;
grant  execute on function public.team_track_record() to authenticated;
