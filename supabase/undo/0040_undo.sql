-- ============================================================
-- 0040 UNDO — the way back from 0040 (the team's deal records)
--
--   Drops deal_parties and deal_records with every row in them, the two stamp functions, deal_text_ok() and
--   may_read_deals().
--   Run 0047's undo first.
--   Nothing else in the database names them. BACK UP FIRST (node helper/backup.js): the rows are the import of
--   the team's deal files plus any correction the owner made, and the corrections exist nowhere else.
--   Owner SQL: Matt runs it in the Supabase SQL editor, never a script or the helper. It lives in supabase/undo/,
--   not supabase/migrations/, so no numbered run applies it. Safe to run more than once.
-- ============================================================

drop table if exists public.deal_parties;
drop table if exists public.deal_records;
drop function if exists public.deal_party_stamp();
drop function if exists public.deal_record_stamp();
drop function if exists public.deal_text_ok(text);
drop function if exists public.may_read_deals();
