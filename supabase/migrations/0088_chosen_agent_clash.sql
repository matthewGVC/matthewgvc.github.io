-- 0088: two people choosing the agent of one deal (a placeholder number: take the next free one just before it goes live).
-- "Choose the agent" on the Track record (0083) kept whatever was saved last, with no word to either person. Now a save says what its page
-- showed (p_seen). If somebody has changed it since, nothing is written and the page is told. A page opened before this sends no p_seen,
-- which counts as having seen nobody: it can still choose for a deal without one, and can't write over anybody's choice.
-- Run before the page goes live. Running it twice is fine; running 0083 again
-- brings the old function back beside this one, so run this again after it. The way back: supabase/undo/0088_undo.sql.
drop function if exists public.set_client_deal_agents(uuid, text[]);
create or replace function public.set_client_deal_agents(p_deal uuid, p_agents text[], p_seen text[] default null) returns void
language plpgsql security definer set search_path = public as $$
declare d public.deal_closings%rowtype; who text; list text[]; seen text[]; now_is text[];
begin
  if coalesce(public.member_role(), '') not in ('owner', 'admin', 'ops') then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct a order by a), '{}') into list from unnest(coalesce(p_agents, '{}')) a;
  select coalesce(array_agg(distinct a order by a), '{}') into seen from unnest(coalesce(p_seen, '{}')) a;
  if cardinality(list) > 2 then raise exception 'two people at most'; end if;
  if array_position(list, null) is not null or exists (select 1 from unnest(list) a where a !~ '^[a-z][a-z0-9-]{1,59}$') then raise exception 'that is not somebody on the team list'; end if;
  lock table public.client_deal_agents in share row exclusive mode;   -- two saves at once wait for each other, so the second sees the first
  select * into d from public.deal_closings where id = p_deal and state = 'contract' and stage is not null;
  if not found or not public.may_read_deal_market(d.market) then raise exception 'This deal has changed since the page opened. Reload the page.'; end if;
  if d.agents <> '{}' then raise exception 'Asana already names the agent. Reload the page.'; end if;
  if cardinality(d.asana_gids) = 0 then raise exception 'this deal has no Asana task'; end if;
  -- the choice that counts now: the same rule as client_deals()
  select coalesce(array_agg(distinct a order by a), '{}') into now_is
    from public.client_deal_agents w cross join lateral unnest(w.agents) a
   where d.asana_gids <@ w.asana_gids and w.market = d.market and w.kind = d.kind and w.address = d.address and w.unit is not distinct from d.unit;
  if cardinality(list) > 0 and list = now_is then return; end if;   -- it says that already: a second try after a lost answer, or two people who agree
  if seen <> now_is and list <> now_is then
    if p_seen is null then raise exception 'Reload the page to change the agent.'; end if;   -- a page opened before this: it can't say what it showed
    raise exception 'The agent was changed after this page was opened. Reload the page.';
  end if;
  delete from public.client_deal_agents where asana_gids && d.asana_gids;
  if cardinality(list) = 0 then return; end if;
  select m.name into who from public.members m where m.user_id = auth.uid() and m.active limit 1;
  insert into public.client_deal_agents (market, kind, address, unit, asana_gids, agents, chosen_by)
    values (d.market, d.kind, d.address, d.unit, d.asana_gids, list, coalesce(nullif(btrim(who), ''), 'the team'));
end $$;
revoke execute on function public.set_client_deal_agents(uuid, text[], text[]) from public, anon;
grant  execute on function public.set_client_deal_agents(uuid, text[], text[]) to authenticated;
notify pgrst, 'reload schema';
