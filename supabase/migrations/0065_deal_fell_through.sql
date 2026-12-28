-- ============================================================
-- 0065: A DEAL THAT FALLS THROUGH, AND WHO OPENS FOLLOW UP BOSS (questions 16 and 17; Matt, 2026-12-28)
--
--   deal_records.fell_at, fell_from   when an in-progress deal sheet's deal fell through, and the listing that said so. Empty for every row
--                        until a listing moves: past deals are not touched.
--   properties_deal_fell the mark. A listing (ours to sell, never a rental or a purchase) that goes from Accepted offer or In contract back to
--                        Active (stored Live) marks the open list-side in-progress sheets at its place. The stage may come from the workspace
--                        or from Asana: both are the same change here. Nothing is marked while another listing at that place is still in a
--                        deal, because nobody can tell whose sheet it is. Going back into a deal within 2 hours was a wrong move put right,
--                        so the marks that listing made are cleared; later than that it is a new deal and the old one stays.
--                        Coming off the market from a deal marks nothing. It can never stop a stage from being saved: a fault is a warning.
--   deal_record_stamp    0040's, and: a change of the mark alone is not a correction (the importer must still be able to change the record), and a
--                        contract date later than the mark means the tab holds a new deal, so the mark goes.
--   deal_back(id)        the undo, for the people who read that deal sheet (never the desktop app).
--   lead_door_names()    0038's, and: a place's Follow Up Boss list address goes to the owner, to admins, and to an ops manager for the places in
--                        their own markets (it was the owner's alone). Everyone else still gets none. Nothing is written to Follow Up Boss.
--
-- Needs 0038, 0040 and 0048. Safe to run more than once; run it again after running 0038 or 0040 again. Back up first
-- (node helper/backup.js). The way back is supabase/undo/0065_undo.sql, only once the pages AND the desktop app are back on the older code.
-- ============================================================

alter table public.deal_records add column if not exists fell_at timestamptz;
alter table public.deal_records add column if not exists fell_from uuid references public.properties(id) on delete set null;
comment on column public.deal_records.fell_at is 'When this in-progress deal fell through (0065); empty while it is on.';

-- ---------- the mark ----------
create or replace function public.mark_deal_fell() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_deal   text[] := array['Accepted offer', 'In contract'];
  v_places uuid[] := array_remove(array[old.place_id, new.place_id], null);   -- the sync can change the stage and the place in one save
begin
  if new.side is not distinct from 'buy' or new.kind is not distinct from 'rental' then return null; end if;
  begin
    if old.stage = any (v_deal) and new.stage = 'Live' then
      if not exists (select 1 from public.properties p where p.id <> new.id and p.place_id = any (v_places) and p.stage = any (v_deal)
                        and p.side is distinct from 'buy' and p.kind is distinct from 'rental') then
        update public.deal_records set fell_at = now(), fell_from = new.id
         where place_id = any (v_places) and source = 'nyc-progress' and side in ('list', 'both') and gone_at is null and fell_at is null;
      end if;
    elsif old.stage = 'Live' and new.stage = any (v_deal) then
      update public.deal_records set fell_at = null, fell_from = null
       where fell_from = new.id and fell_at > now() - interval '2 hours';
    end if;
  exception when others then
    raise warning 'mark_deal_fell: %', sqlerrm;
  end;
  return null;
end $$;
revoke execute on function public.mark_deal_fell() from public, anon, authenticated;
drop trigger if exists properties_deal_fell on public.properties;
create trigger properties_deal_fell after update of stage on public.properties
  for each row when (old.stage is distinct from new.stage) execute function public.mark_deal_fell();

-- ---------- the stamp ----------
create or replace function public.deal_record_stamp() returns trigger
language plpgsql set search_path = public as $$
declare v_mark_only boolean := false;
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    v_mark_only := new.fell_at is distinct from old.fell_at
      and to_jsonb(new) - array['fell_at', 'fell_from', 'updated_at', 'updated_by', 'version'] = to_jsonb(old) - array['fell_at', 'fell_from', 'updated_at', 'updated_by', 'version'];
    if new.fell_at is not null and new.contract_date is distinct from old.contract_date
       and new.contract_date > (new.fell_at at time zone 'America/New_York')::date then
      new.fell_at := null; new.fell_from := null;
    end if;
  end if;
  if public.member_role() = 'owner' and pg_trigger_depth() = 1 and not v_mark_only then new.corrected_at := now(); end if;
  return new;
end $$;

-- ---------- the undo ----------
create or replace function public.deal_back(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_market text;
begin
  select market into v_market from public.deal_records where id = p_id;
  if v_market is null or public.may_read_deal_market(v_market) is not true or public.member_role() = 'helper' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.deal_records set fell_at = null, fell_from = null where id = p_id and fell_at is not null;
  return p_id;
end $$;
revoke execute on function public.deal_back(uuid) from public, anon;
grant  execute on function public.deal_back(uuid) to authenticated;

-- ---------- who gets a place's Follow Up Boss list ----------
create or replace function public.lead_door_names()
returns table (id uuid, label text, market text, dev_project_id uuid, fub_list_url text, paused boolean, unnamed boolean,
               last_lead_day date, lead_days_ever integer, usual_gap_days numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.member_role(); v_markets text[];
begin
  if not public.may_read_leads() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if v_role = 'ops' then select m.markets into v_markets from public.members m where m.user_id = auth.uid() and m.active; end if;
  return query
    select d.id, d.label, d.market, d.dev_project_id,
           case when v_role in ('owner', 'admin') or (v_role = 'ops' and d.market = any (v_markets)) then d.fub_list_url end,
           d.paused, d.unnamed, d.last_lead_day, d.lead_days_ever, d.usual_gap_days
      from public.lead_doors d
     order by d.sort, d.id;
end $$;
revoke execute on function public.lead_door_names() from public, anon;
grant  execute on function public.lead_door_names() to authenticated;
