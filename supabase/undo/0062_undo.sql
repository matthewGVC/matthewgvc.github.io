-- ============================================================
-- 0062 UNDO: the desktop app can no longer change the small photos, and the bucket is private, so every page shows the street-number tile.
-- The bucket and its files stay (Supabase only empties one through its Storage page).
-- ============================================================
drop policy if exists "helper keeps the small photos" on storage.objects;
update storage.buckets set public = false where id = 'covers';
