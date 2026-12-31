-- Takes 0073 back, once the pages and the desktop app are on the older code. helper_look() goes back to 0064's. The asks themselves go with the table:
-- take a backup first (node helper/backup.js). Safe to run more than once.
create or replace function public.helper_look() returns json
language sql stable security invoker set search_path = '' as $$
  select case when public.member_role() = 'helper' then json_build_object(
    'pieces',  exists (select 1 from public.piece_requests  where status = 'waiting'),
    'folders', exists (select 1 from public.folder_requests where status in ('waiting', 'working')),
    'devs',    exists (select 1 from public.dev_requests    where status in ('waiting', 'working')
                         or (status = 'failed' and check_asked_at is not null and (checked_at is null or checked_at <= check_asked_at))),
    'writes',  exists (select 1 from public.asana_writes    where status in ('waiting', 'working')),
    'named',   exists (select 1 from public.changes where at > now() - interval '15 minutes' and field in ('label', 'asana name'))
  ) end
$$;
revoke execute on function public.helper_look() from public, anon;
grant  execute on function public.helper_look() to authenticated;
drop function if exists public.ask_dev(text, uuid, text, jsonb, jsonb);
drop function if exists public.dev_ask_day(jsonb);
drop table if exists public.dev_asks;
delete from public.sync_state where kind = 'dev-asks';
notify pgrst, 'reload schema';
