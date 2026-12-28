-- ============================================================
-- 0065 UNDO: deals are no longer marked as fallen through (the marks are lost; the records stay), and a place's Follow Up Boss
-- list address is the owner's alone again. deal_record_stamp (0040) and lead_door_names (0038) go back word for word.
--   Run it only once the pages AND the desktop app are back on the older code and the app has been restarted: both ask for fell_at.
--   Owner SQL, in the Supabase SQL editor. Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================
drop trigger if exists properties_deal_fell on public.properties;
drop function if exists public.mark_deal_fell();
drop function if exists public.deal_back(uuid);

create or replace function public.deal_record_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then new.version := old.version + 1; end if;
  if public.member_role() = 'owner' and pg_trigger_depth() = 1 then new.corrected_at := now(); end if;
  return new;
end $$;

alter table public.deal_records drop column if exists fell_from;
alter table public.deal_records drop column if exists fell_at;

create or replace function public.lead_door_names()
returns table (id uuid, label text, market text, dev_project_id uuid, fub_list_url text, paused boolean, unnamed boolean,
               last_lead_day date, lead_days_ever integer, usual_gap_days numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.may_read_leads() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
    select d.id, d.label, d.market, d.dev_project_id,
           case when public.member_role() = 'owner' then d.fub_list_url end,
           d.paused, d.unnamed, d.last_lead_day, d.lead_days_ever, d.usual_gap_days
      from public.lead_doors d
     order by d.sort, d.id;
end $$;
revoke execute on function public.lead_door_names() from public, anon;
grant  execute on function public.lead_door_names() to authenticated;
