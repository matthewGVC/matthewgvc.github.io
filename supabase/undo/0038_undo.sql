-- ============================================================
-- 0038 UNDO — the way back from 0038 (leads, counts only): everything it made is dropped
--
--   Drops the three lead tables (the counts and the list of places go with them) and the functions. Nothing else
--   in the database changes. Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper.
--   It lives in supabase/undo/, not supabase/migrations/, so no numbered run applies it. Safe to run more than once.
--   Back up first (node helper/backup.js).
-- ============================================================

drop function if exists public.set_lead_error(text);
drop function if exists public.confirm_lead_catch_up(integer);
drop function if exists public.store_lead_days(jsonb);
drop function if exists public.delete_lead_door(uuid);
drop function if exists public.save_lead_door(uuid, text, text, uuid, text[], text[], text, boolean);
drop function if exists public.lead_norm_names(text[]);
drop function if exists public.lead_clean_names(text[]);
drop function if exists public.lead_door_names();
drop function if exists public.lead_door_summary(uuid);
drop table if exists public.lead_days;
drop table if exists public.lead_doors;
drop table if exists public.lead_state;
drop function if exists public.may_read_leads();
