-- ============================================================
-- 0029 — STREETEASY LINKS (stage 11; decision 55 as Matt left it, 2026-12-11)
--
--   streeteasy   one StreetEasy link per New York City job: property_id, url, who set it and when.
--                The page offers it on NYC listings only (GVC_MARKETS.hasStreetEasy); this table
--                doesn't know markets. Members read; whoever may edit a listing's facts
--                (may_edit_facts(), 0028: owner, admin, ops, helper, shared) adds, changes or
--                removes a link. Deleting the job deletes its link.
--
--   The scheduled StreetEasy read was tested on 2026-12-11 and met StreetEasy's robot check, so
--   nothing reads StreetEasy and nothing is compared (Matt chose the link only). A later
--   sanctioned read (an API or feed) would add its columns here, in its own migration.
--
-- Matt, 12-11. Needs 0028. Safe to run more than once. Back up first (node helper/backup.js).
-- The way back is supabase/undo/0029_undo.sql (owner SQL, never a script).
-- ============================================================

create table if not exists public.streeteasy (
  property_id  uuid primary key references public.properties(id) on delete cascade,
  url          text not null check (url ~ '^https://streeteasy\.com/'),
  set_by       text,
  set_at       timestamptz not null default now()
);
comment on table public.streeteasy is 'A New York City job''s StreetEasy link (0029). Link only: nothing reads StreetEasy (its robot check, 2026-12-11).';

alter table public.streeteasy enable row level security;

drop policy if exists "members read streeteasy links" on public.streeteasy;
create policy "members read streeteasy links" on public.streeteasy for select to authenticated
  using (public.is_member());
drop policy if exists "fact editors add streeteasy links" on public.streeteasy;
create policy "fact editors add streeteasy links" on public.streeteasy for insert to authenticated
  with check (public.may_edit_facts());
drop policy if exists "fact editors change streeteasy links" on public.streeteasy;
create policy "fact editors change streeteasy links" on public.streeteasy for update to authenticated
  using (public.may_edit_facts()) with check (public.may_edit_facts());
drop policy if exists "fact editors remove streeteasy links" on public.streeteasy;
create policy "fact editors remove streeteasy links" on public.streeteasy for delete to authenticated
  using (public.may_edit_facts());

grant select, insert, update, delete on public.streeteasy to authenticated;
