-- ============================================================
-- 0107: TWO SMALL RULES FROM THE LISTINGS AUDIT (2027-01-02; the number is taken again just before it goes live)
--
--   contract_price      a contract price saved before the day of the offer Asana has now, or before the listing went back from In contract or Sold to
--                       Accepted offer, is an older deal's too, as one from before Pitch, Prep, Active or Off market is (0088). New York
--                       only for the day: New Jersey's and Florida's Asana have no AO Date
--   asana_writes        a fix is 2,000 characters at most: a link of any length could be stored by a direct call
--
-- Needs 0088 (run 0088 again and this one goes after it). Safe to run more than once. Back up first (node helper/backup.js). The way back: supabase/undo/0107_undo.sql.
-- ============================================================
create or replace function public.contract_price(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_p     public.properties%rowtype;
  v_since timestamptz;
  v_ao    text;
  v_last  public.asana_writes%rowtype;
  v_try   public.asana_writes%rowtype;
begin
  select * into v_p from public.properties where id = p_property;
  if not found or public.may_read_deal_market(v_p.market) is not true or public.member_role() = 'helper' then return null; end if;
  select max(c.at) into v_since from public.changes c
   where c.property_id = p_property and c.field = 'stage' and (c.new_value in ('"Pitch"'::jsonb, '"Prep"'::jsonb, '"Live"'::jsonb, '"Off market"'::jsonb)
     -- a step back to Accepted offer, unless the stage it left was entered within the two hours before: a wrong move put right
     or (c.new_value = '"Accepted offer"'::jsonb and c.old_value in ('"In contract"'::jsonb, '"Sold"'::jsonb) and not exists (select 1 from public.changes e
       where e.property_id = p_property and e.field = 'stage' and e.new_value = c.old_value and e.at < c.at and e.at >= c.at - interval '2 hours')))
     -- nor any of these when the listing went straight back, within two hours, to the deal stage it had left: a wrong move put right as well
     and not exists (select 1 from public.changes b where b.property_id = p_property and b.field = 'stage' and b.new_value = c.old_value and b.at > c.at and b.at <= c.at + interval '2 hours'
       and b.new_value in ('"Accepted offer"'::jsonb, '"In contract"'::jsonb, '"Sold"'::jsonb));
  -- the deal fell through and a new offer was taken between two reads of Asana: no stage in between was ever seen, but the offer's day is the new one's
  v_ao := v_p.asana -> 'fields' ->> '🗓️ AO Date';
  if v_ao ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' and v_ao <= to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD') then
    v_since := greatest(v_since, v_ao::timestamp at time zone 'America/New_York');
  end if;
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

alter table public.asana_writes drop constraint if exists asana_writes_fix_length;
alter table public.asana_writes add constraint asana_writes_fix_length check (field <> 'fix' or length(value::text) <= 2000);
notify pgrst, 'reload schema';
