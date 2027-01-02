-- Undo of 0107: contract_price as 0088 made it, and no length check.
alter table public.asana_writes drop constraint if exists asana_writes_fix_length;
create or replace function public.contract_price(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_p     public.properties%rowtype;
  v_since timestamptz;
  v_last  public.asana_writes%rowtype;
  v_try   public.asana_writes%rowtype;
begin
  select * into v_p from public.properties where id = p_property;
  if not found or public.may_read_deal_market(v_p.market) is not true or public.member_role() = 'helper' then return null; end if;
  select max(at) into v_since from public.changes
   where property_id = p_property and field = 'stage' and new_value in ('"Pitch"'::jsonb, '"Prep"'::jsonb, '"Live"'::jsonb, '"Off market"'::jsonb);
  select * into v_last from public.asana_writes where property_id = p_property and field = 'contract' and task_gid = v_p.asana_gid and status = 'done'
     and asked_at > coalesce(v_since, '-infinity') order by asked_at desc, id desc limit 1;
  select * into v_try from public.asana_writes where property_id = p_property and field = 'contract' and task_gid = v_p.asana_gid and status <> 'done' and error is distinct from 'Replaced'
     and asked_at > coalesce(v_since, '-infinity') and asked_at > coalesce(v_last.asked_at, '-infinity') order by asked_at desc, id desc limit 1;
  return jsonb_build_object(
    'last', case when v_last.id is not null then jsonb_build_object('to', v_last.value -> 'to', 'by', v_last.asked_by, 'at', coalesce(v_last.done_at, v_last.asked_at)) end,
    'tried', case when v_try.id is not null then jsonb_build_object('to', v_try.value -> 'to', 'from', v_try.value -> 'from', 'status', v_try.status, 'error', v_try.error,
       'seen', v_try.seen, 'asked_at', v_try.asked_at, 'done_at', v_try.done_at, 'by', v_try.asked_by) end,
    'older', exists (select 1 from public.asana_writes where property_id = p_property and field = 'contract' and task_gid = v_p.asana_gid and asked_at <= v_since
       and (status in ('done', 'working') or error in ('Asana did not answer. Check Asana', 'it took too long. Check Asana'))));
end $$;
revoke execute on function public.contract_price(uuid) from public, anon;
grant  execute on function public.contract_price(uuid) to authenticated;
notify pgrst, 'reload schema';
