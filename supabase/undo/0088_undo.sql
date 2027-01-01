-- The way back from 0088: no price is asked for from a page any more. Run it before 0087's.
-- First take "prices": true out of fix-write.json (Matt's file), and put the pages and the app back on the older code.
-- Anything still on its way is stopped first; the rows stay as the record. The read rule on contract prices is kept on purpose: the rows are still there.
update public.asana_writes set status = 'failed', error = 'Replaced', done_at = now() where field in ('price', 'contract') and status = 'waiting';
update public.asana_writes set status = 'failed', error = 'it took too long. Check Asana', done_at = now() where field in ('price', 'contract') and status = 'working';
delete from public.sync_state where kind = 'price-write';
drop function if exists public.ask_price(uuid, text, numeric, numeric);
drop function if exists public.contract_price(uuid);
drop function if exists public.asana_price(jsonb, text);
-- one_ask_at_a_time as 0084 left it
create or replace function public.one_ask_at_a_time() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_other text;
begin
  if new.property_id is null or new.status is distinct from 'waiting' or new.field not in ('stage', 'fix', 'name') then return new; end if;
  perform pg_advisory_xact_lock(hashtext('one_ask:' || new.property_id::text));
  select field into v_other from public.asana_writes where property_id = new.property_id and field in ('stage', 'fix', 'name') and field <> new.field
     and status in ('waiting', 'working') and asked_at > now() - interval '10 minutes' order by asked_at desc limit 1;
  if v_other is not null then raise exception 'busy with the %', v_other; end if;   -- asana-fix.js: onItsWay says which; a page from before reads 'busy'
  return new;
end $$;
revoke execute on function public.one_ask_at_a_time() from public, anon, authenticated;
notify pgrst, 'reload schema';
