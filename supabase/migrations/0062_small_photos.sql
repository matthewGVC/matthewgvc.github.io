-- ============================================================
-- 0062: SMALL PHOTOS FOR THE LISTS (2026-12-27)
--
--   the `covers` bucket   small copies of the open listings' photos (helper/de/cover-copies.js), drawn by assets/js/photo.js. It is public,
--                         because every photo in it is already public at Elliman's own address, and a public file can be kept by the
--                         browser. Nothing else is ever put in it: WebP only, 300 KB a file at most.
--   who may touch it      the desktop app's account alone lists, adds and clears files. Nobody signed in, and no stranger, can list it.
--
-- Needs 0004. Safe to run more than once. The way back is supabase/undo/0062_undo.sql. Back up first (node helper/backup.js).
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit) values ('covers', 'covers', true, 307200)
on conflict (id) do update set public = true, file_size_limit = 307200;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set allowed_mime_types = array['image/webp'] where id = 'covers'$q$;
  end if;
end $$;

drop policy if exists "helper keeps the small photos" on storage.objects;
create policy "helper keeps the small photos" on storage.objects for all to authenticated
  using (bucket_id = 'covers' and public.member_role() = 'helper')
  with check (bucket_id = 'covers' and public.member_role() = 'helper');
