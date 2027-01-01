-- ============================================================
-- 0078: a buyer's or a tenant's Asana task is for the owner, admins, ops and the desktop app (the number is a placeholder until it goes live)
--
--   Run AFTER 0077. Safe to run more than once. Back up first (node helper/backup.js). Way back: supabase/undo/0078_undo.sql
--
--   asana_tasks holds a copy of every task in the listings projects, our clients' purchases and rentals too, and its read rule was "any member"
--   (agents apart, 0058). Matt, 2026-12-31: a client's name on such a deal shows only to admin, ops and the deal's own agents. A task's name is
--   free text, so the row is what is kept back, not a column.
--     Everyone else gets a listing's task only when its Deal Side is one of ours: the same five as isGvcListing() in assets/js/asana-map.js
--     (scripts/test-client-tasks-db.js compares the two). A blank side or a word we don't know is kept back.
--     It looks at the side alone, never at property_id or ignored: those two can be written from a page (0035).
--     "for all", because a change that names no row needs no read: nobody changes what they can't see.
--   The other kinds (a development's tasks, the social posts) are as before, and an agent still reads only the posts (0058: both rules must say yes).
-- ============================================================
drop policy if exists "client deals for admin and ops" on public.asana_tasks;
create policy "client deals for admin and ops" on public.asana_tasks as restrictive for all to authenticated
  using (kind <> 'listing'
    or (select public.member_role()) in ('owner', 'admin', 'ops', 'helper')
    or coalesce(lower(btrim(fields ->> 'Deal Side')), '') in ('list side', 'list (direct)', 'direct', 'both sides', 'landlord'))
  with check (kind <> 'listing'
    or (select public.member_role()) in ('owner', 'admin', 'ops', 'helper')
    or coalesce(lower(btrim(fields ->> 'Deal Side')), '') in ('list side', 'list (direct)', 'direct', 'both sides', 'landlord'));
