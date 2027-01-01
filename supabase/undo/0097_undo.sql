-- Takes 0097 back, once the pages and the desktop app are on the older code. Only the owner may ask for a make again. A waiting request that isn't the
-- owner's is closed first: the older app would make it without checking which files move. The asks go with the table: take a backup first
-- (node helper/backup.js). Safe to run more than once.
update public.piece_requests r set status = 'failed', finished_at = now(), message = 'This was taken back before it was made. Nothing was moved.'
 where r.status in ('waiting', 'working') and not exists (select 1 from public.members m where m.user_id = r.asked_by and m.role = 'owner');
drop policy if exists "askers add piece requests" on public.piece_requests;
create policy "askers add piece requests" on public.piece_requests for insert to authenticated with check (public.may_ask_piece());
create or replace function public.piece_requests_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- the SQL Editor, a restore
  new.asked_by := auth.uid();
  new.asked_name := (select name from public.members where user_id = auth.uid());
  new.asked_at := now();
  new.status := 'waiting';
  new.started_at := null; new.finished_at := null; new.message := null; new.result := null;
  return new;
end $$;
drop trigger if exists piece_requests_ended on public.piece_requests;
drop function if exists public.piece_requests_ended();
alter table public.piece_requests drop column if exists seen;
drop function if exists public.may_make_piece_for(uuid);
drop function if exists public.piece_request_age(uuid);
drop function if exists public.may_make_piece(uuid, uuid, text);
drop function if exists public.may_make_piece_as(uuid, uuid, uuid, text);
drop function if exists public.asks_of(uuid, uuid, uuid);
drop function if exists public.work_piece_ask(uuid, text, text);
drop function if exists public.ask_piece(uuid, uuid, uuid, uuid, text, boolean, text, date);
drop function if exists public.may_ask_on(uuid, uuid, uuid);
drop table if exists public.piece_asks;
notify pgrst, 'reload schema';
