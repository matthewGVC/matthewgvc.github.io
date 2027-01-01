-- The way back from 0088 (owner SQL, never a script): choosing the agent is as 0083 had it, and the last save wins. No choice is lost.
-- Put the page back first: the one that came with 0088 sends p_seen, which this function doesn't take.
drop function if exists public.set_client_deal_agents(uuid, text[], text[]);
create or replace function public.set_client_deal_agents(p_deal uuid, p_agents text[]) returns void
language plpgsql security definer set search_path = public as $$
declare d public.deal_closings%rowtype; who text; list text[];
begin
  if coalesce(public.member_role(), '') not in ('owner', 'admin', 'ops') then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct a), '{}') into list from unnest(coalesce(p_agents, '{}')) a;
  if cardinality(list) > 2 then raise exception 'two people at most'; end if;
  if array_position(list, null) is not null or exists (select 1 from unnest(list) a where a !~ '^[a-z][a-z0-9-]{1,59}$') then raise exception 'that is not somebody on the team list'; end if;
  lock table public.client_deal_agents in share row exclusive mode;
  select * into d from public.deal_closings where id = p_deal and state = 'contract' and stage is not null;
  if not found or not public.may_read_deal_market(d.market) then raise exception 'This deal has changed since the page opened. Reload the page.'; end if;
  if d.agents <> '{}' then raise exception 'Asana already names the agent. Reload the page.'; end if;
  if cardinality(d.asana_gids) = 0 then raise exception 'this deal has no Asana task'; end if;
  delete from public.client_deal_agents where asana_gids && d.asana_gids;
  if cardinality(list) = 0 then return; end if;
  select m.name into who from public.members m where m.user_id = auth.uid() and m.active limit 1;
  insert into public.client_deal_agents (market, kind, address, unit, asana_gids, agents, chosen_by)
    values (d.market, d.kind, d.address, d.unit, d.asana_gids, list, coalesce(nullif(btrim(who), ''), 'the team'));
end $$;
revoke execute on function public.set_client_deal_agents(uuid, text[]) from public, anon;
grant  execute on function public.set_client_deal_agents(uuid, text[]) to authenticated;
notify pgrst, 'reload schema';
