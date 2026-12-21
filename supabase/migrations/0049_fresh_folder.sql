-- ============================================================
-- 0049 — A FRESH FOLDER FOR A RELIST (R7; D166)
--
--   folder_requests   one more column, fresh_folder: true when the ask is for a new year folder ("2026 listing") inside
--                     the folder a home already has, with the listing pointed at it. Default false. Such an ask names its
--                     listing in property_id, and is never also an ask to start a new listing.
--                     The check does not require property_id: that column goes null when a listing is deleted, and
--                     requiring it would block the delete. The desktop app refuses an ask that names no listing.
--
-- The one-open-ask-per-place index, may_ask_folder(), may_read_folder_requests(), the four policies and the stamp are
-- unchanged. Needs 0044. Safe to run more than once. The way back is supabase/undo/0049_undo.sql.
-- Back up first (node helper/backup.js).
-- ============================================================

alter table public.folder_requests add column if not exists fresh_folder boolean not null default false;

alter table public.folder_requests drop constraint if exists folder_requests_fresh_folder_check;
alter table public.folder_requests add constraint folder_requests_fresh_folder_check
  check (not (fresh_folder and start_listing));

comment on column public.folder_requests.fresh_folder is 'True when the ask is for a new year folder inside the folder a home already has (0049). Such a row names its listing in property_id.';
