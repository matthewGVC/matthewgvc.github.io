-- 0100 Our own land purchases are not for agents, and a file is never filed on an archived listing.
-- (0099, the development steps an agent sees, was put on and taken off on 2027-01-02; it comes back under a later number.)

-- An agent read every listing row joined to a development, our purchase of its land included: prices, dates and its history.
-- The land steps are not for agents (Matt, 2026-12-22). The other tables that hold a listing's rows ask this one, so they follow it.
-- Its own policy, so the rule on which listings an agent reads stays as it is.
drop policy if exists "our own purchases are not for agents" on public.properties;
create policy "our own purchases are not for agents" on public.properties as restrictive for select to authenticated
  using ((select public.member_role()) <> 'team' or side is distinct from 'buy');

-- ...and an agent can't ask for a piece on one either (0097's rule, with that one line added)
create or replace function public.may_ask_on(p_property uuid, p_pitch uuid, p_development uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.member_role(); v_all boolean; v_mine text[] := public.my_markets();
begin
  if num_nonnulls(p_property, p_pitch, p_development) <> 1 or v_role is null or v_role not in ('owner', 'admin', 'marketing', 'ops', 'team') then return false; end if;
  v_all := v_role in ('owner', 'admin', 'marketing');
  if p_property is not null then
    return exists (select 1 from public.properties p where p.id = p_property and (v_all or (v_role = 'ops' and p.market = any (v_mine))
      or (v_role = 'team' and p.side is distinct from 'buy' and (p.dev_project_id is not null or exists (select 1 from public.dev_projects d where d.house_listing_id = p.id)
        or (p.market = any (v_mine) and coalesce(p.stage, 'Archived') not in ('Archived', 'Off market', 'Not won', 'Sold', 'Rented'))))));
  elsif p_pitch is not null then
    return exists (select 1 from public.pitches q where q.id = p_pitch and (v_all or (q.market = any (v_mine) and (v_role = 'ops' or q.outcome = 'open'))));
  end if;
  return exists (select 1 from public.dev_projects d where d.id = p_development
    and (v_all or (v_role = 'ops' and d.market = any (v_mine)) or (v_role = 'team' and d.status = 'active' and d.archived_at is null)));
end $$;
revoke execute on function public.may_ask_on(uuid, uuid, uuid) from public, anon, authenticated;

-- ...nor write on one: its video, a showing, a showing's feedback. Those go through functions that don't ask the read rule, and an agent can be named on it
create or replace function public.own_purchase_not_agents() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.member_role() = 'team' and exists (select 1 from public.properties where id = new.property_id and side = 'buy') then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return new;
end $$;
revoke execute on function public.own_purchase_not_agents() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['job_video', 'typed_showings', 'showing_feedback'] loop
    execute format('drop trigger if exists own_purchase_not_agents on public.%I', t);
    execute format('create trigger own_purchase_not_agents before insert or update on public.%I for each row execute function public.own_purchase_not_agents()', t);
  end loop;
end $$;

-- Add files and "the current one" are for a listing still on the books: the page shows neither on an archived one, and now the database refuses it too
create or replace function public.file_marks_not_archived() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.properties where id = new.property_id and stage = 'Archived') then raise exception 'not this'; end if;
  return new;
end $$;
revoke execute on function public.file_marks_not_archived() from public, anon, authenticated;
drop trigger if exists file_marks_not_archived on public.file_marks;
create trigger file_marks_not_archived before insert on public.file_marks for each row execute function public.file_marks_not_archived();
