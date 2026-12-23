-- ============================================================
-- 0058 UNDO: the pages' rules are the pages' alone again. The read rules are 0004's to 0006's (every member reads every row, asked once
-- a query, which is the same answer), and any member may write a photo file, as 0034 had it. No row changes.
-- Safe to run more than once. Back up first (node helper/backup.js).
-- ============================================================
drop trigger if exists properties_member on public.properties;
drop trigger if exists dev_projects_member on public.dev_projects;
drop trigger if exists asana_tasks_member on public.asana_tasks;
drop trigger if exists de_listings_member on public.de_listings;
drop trigger if exists a_changes_rows on public.changes;
drop function if exists public.guard_member_writes();
drop function if exists public.guard_change_rows();

do $$
declare p record;
begin
  for p in select schemaname, tablename, policyname from pg_policies where policyname in ('agents read their own', 'agents read no sync runs', 'agents read their own photo files') loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;
drop function if exists public.my_markets();

drop policy if exists "owner and helper write photo files" on storage.objects;
drop policy if exists "members write photo files" on storage.objects;
create policy "members write photo files" on storage.objects
  for all to authenticated
  using (bucket_id = 'property-photos' and public.is_member() and public.member_role() <> 'shared')
  with check (bucket_id = 'property-photos' and public.is_member() and public.member_role() <> 'shared');
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute 'update storage.buckets set allowed_mime_types = null where id = ''property-photos''';
  end if;
end $$;
