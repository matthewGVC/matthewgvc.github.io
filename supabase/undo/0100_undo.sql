-- Undo 0100: agents read our own purchases of a development's land again, and files can be filed on an archived listing.
drop policy if exists "our own purchases are not for agents" on public.properties;
create or replace function public.may_ask_on(p_property uuid, p_pitch uuid, p_development uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.member_role(); v_all boolean; v_mine text[] := public.my_markets();
begin
  if num_nonnulls(p_property, p_pitch, p_development) <> 1 or v_role is null or v_role not in ('owner', 'admin', 'marketing', 'ops', 'team') then return false; end if;
  v_all := v_role in ('owner', 'admin', 'marketing');
  if p_property is not null then
    return exists (select 1 from public.properties p where p.id = p_property and (v_all or (v_role = 'ops' and p.market = any (v_mine))
      or (v_role = 'team' and (p.dev_project_id is not null or exists (select 1 from public.dev_projects d where d.house_listing_id = p.id)
        or (p.market = any (v_mine) and coalesce(p.stage, 'Archived') not in ('Archived', 'Off market', 'Not won', 'Sold', 'Rented'))))));
  elsif p_pitch is not null then
    return exists (select 1 from public.pitches q where q.id = p_pitch and (v_all or (q.market = any (v_mine) and (v_role = 'ops' or q.outcome = 'open'))));
  end if;
  return exists (select 1 from public.dev_projects d where d.id = p_development
    and (v_all or (v_role = 'ops' and d.market = any (v_mine)) or (v_role = 'team' and d.status = 'active' and d.archived_at is null)));
end $$;
revoke execute on function public.may_ask_on(uuid, uuid, uuid) from public, anon, authenticated;
drop trigger if exists own_purchase_not_agents on public.job_video;
drop trigger if exists own_purchase_not_agents on public.typed_showings;
drop trigger if exists own_purchase_not_agents on public.showing_feedback;
drop function if exists public.own_purchase_not_agents();
drop trigger if exists file_marks_not_archived on public.file_marks;
drop function if exists public.file_marks_not_archived();
