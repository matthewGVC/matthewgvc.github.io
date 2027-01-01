-- ============================================================
-- 0096 (a placeholder until go-live): A PERSON ADDS A FILE TO A LISTING'S PIECE (Matt, 2026-12-31: the workspace as the front end to Drive)
--
--   file_marks       one row an ask: "these files in the piece's own Drive folder are the current version; move these others to Archive".
--                    Files are known by their Drive id. No file passes through the database.
--   mark_files(listing, tool, folder, keep, move)   the only way in: the owner, admins, marketing, and an ops manager in their own markets
--   cancel_file_mark(id)                            the asker or the owner, while it waits
--   claim_file_mark(), note_file_mark(), fail_file_mark(), finish_file_mark()   the desktop app's alone (helper/file-marks-run.js).
--                    finish writes the piece's record and closes the ask in one go
--   piece_requests   a make is refused while a mark is open for that listing, and the reverse
--   helper_look()    (0064, 0073) also says yes under `marks`
--
-- Nothing stuck can block a listing: an ask nobody started within an hour, or one the app has tried three times and left alone for five
-- minutes, is closed by the next ask for that listing, the next make, or the app itself.
-- Needs 0017, 0033 and 0073. Safe to run more than once. The way back is supabase/undo/0096_undo.sql, once the pages and the app are back.
-- ============================================================
create table if not exists public.file_marks (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  tool        text not null check (tool in ('showsheet', 'brochure', 'postcard-listed', 'postcard-sold', 'signage')),
  folder_id   text not null,
  keep        jsonb not null,
  move        jsonb not null,
  plan        jsonb,
  status      text not null default 'waiting' check (status in ('waiting', 'working', 'done', 'failed', 'cancelled')),
  result      jsonb,
  error       text,
  asked_by    uuid references auth.users(id) on delete set null,
  asked_name  text not null,
  asked_at    timestamptz not null default now(),
  beat_at     timestamptz,
  done_at     timestamptz,
  tries       integer not null default 0
);
create unique index if not exists file_marks_open on public.file_marks (property_id) where status in ('waiting', 'working');
create index if not exists file_marks_listing on public.file_marks (property_id, asked_at desc);
create index if not exists file_marks_when on public.file_marks (asked_at);
comment on table public.file_marks is 'Asks to make files a person put in a piece''s Drive folder the current version (0096). Worked by the desktop app, through functions only.';

-- who may ask, for a given sign-in: the page asks about itself, the app asks again about the asker before it starts
create or replace function public.may_mark_files_as(p_user uuid, p_market text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select m.role in ('owner', 'admin', 'marketing')
      or (m.role = 'ops' and (p_market = any (case when cardinality(m.markets) > 0 then m.markets else array[m.market] end)) is true)
    from public.members m where m.user_id = p_user and m.active), false)
$$;
revoke execute on function public.may_mark_files_as(uuid, text) from public, anon, authenticated;
create or replace function public.may_mark_files(p_market text) returns boolean
language sql stable security definer set search_path = public as $$ select public.may_mark_files_as(auth.uid(), p_market) $$;
revoke execute on function public.may_mark_files(text) from public, anon;
grant  execute on function public.may_mark_files(text) to authenticated;

alter table public.file_marks enable row level security;
revoke all on public.file_marks from anon, authenticated;
grant select on public.file_marks to authenticated;
drop policy if exists "askers read file marks" on public.file_marks;
create policy "askers read file marks" on public.file_marks for select to authenticated
  using (public.member_role() = 'helper' or exists (select 1 from public.properties p where p.id = property_id and public.may_mark_files(p.market)));

-- closes what is stuck: for one listing, or all of them
create or replace function public.file_marks_tidy(p_property uuid) returns void
language sql security definer set search_path = public as $$
  update public.file_marks set status = 'failed', done_at = now(),
         error = case when status = 'waiting' then 'The office computer was off, so nothing was moved. Press again.'
                      else 'The office computer stopped before this was finished. Look in the folder, then press again.' end
   where (p_property is null or property_id = p_property)
     and ((status = 'waiting' and asked_at < now() - interval '1 hour')
       or (status = 'working' and tries >= 3 and coalesce(beat_at, asked_at) < now() - interval '5 minutes'))
$$;
revoke execute on function public.file_marks_tidy(uuid) from public, anon, authenticated;

-- a list of files as the page sends it: [{id, name}], each id once
create or replace function public.file_mark_list(p jsonb, p_max integer) returns jsonb
language plpgsql immutable set search_path = public as $$
declare v jsonb;
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) > p_max then raise exception 'bad value'; end if;
  if exists (select 1 from jsonb_array_elements(p) x where jsonb_typeof(x) <> 'object' or jsonb_typeof(x -> 'id') is distinct from 'string'
               or jsonb_typeof(x -> 'name') is distinct from 'string' or x ->> 'id' !~ '^[A-Za-z0-9_-]{10,120}$' or length(x ->> 'name') not between 1 and 300) then raise exception 'bad value'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x ->> 'id', 'name', x ->> 'name')), '[]'::jsonb) into v from jsonb_array_elements(p) x;
  return v;
end $$;
revoke execute on function public.file_mark_list(jsonb, integer) from public, anon, authenticated;

-- another open job that keeps its files in this listing's folder: its name, or null. The same rule as sharedFolder() in helper/piece.js, which keeps a
-- rental's make off the sale's files: one off the market still counts when it is the other kind (it may come back), and so does an open pitch that isn't this listing's own
create or replace function public.folder_also_of(p_property uuid) returns text
language sql stable security definer set search_path = public as $$
  with me as (select id, kind, asana_gid, lower(btrim(replace(drive_folder, '\', '/'), '/ ')) as f from public.properties where id = p_property and coalesce(btrim(drive_folder), '') <> '')
  select x.label from (
    select o.label from me join public.properties o on o.id <> me.id and lower(btrim(replace(o.drive_folder, '\', '/'), '/ ')) = me.f
     where o.side is distinct from 'buy' and coalesce(o.stage, '') not in ('Archived', 'Sold', 'Rented') and not (o.stage is not distinct from 'Off market' and o.kind is not distinct from me.kind)
    union all
    select t.label from me join public.pitches t on lower(btrim(replace(t.drive_folder, '\', '/'), '/ ')) = me.f
     where t.outcome = 'open' and not (t.asana_gid is not null and t.asana_gid is not distinct from me.asana_gid)
  ) x order by x.label limit 1
$$;
revoke execute on function public.folder_also_of(uuid) from public, anon, authenticated;
-- for the page, which says whose folder it is before anything is pressed
create or replace function public.folder_also(p_property uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.may_mark_files((select market from public.properties where id = p_property)), false) then raise exception 'not allowed'; end if;
  return public.folder_also_of(p_property);
end $$;
revoke execute on function public.folder_also(uuid) from public, anon;
grant  execute on function public.folder_also(uuid) to authenticated;

create or replace function public.mark_files(p_property uuid, p_tool text, p_folder text, p_keep jsonb, p_move jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_p public.properties%rowtype; v_keep jsonb; v_move jsonb; v_row jsonb;
begin
  select * into v_p from public.properties where id = p_property;
  if v_p.id is null or not public.may_mark_files(v_p.market) then raise exception 'not allowed'; end if;
  if p_tool is null or p_tool not in ('showsheet', 'brochure', 'postcard-listed', 'postcard-sold', 'signage') then raise exception 'bad value'; end if;
  -- what the listing can have: pieceTools in assets/js/job-page/kit.js
  if v_p.side is not distinct from 'buy' or (v_p.kind is not distinct from 'rental' and p_tool not in ('showsheet', 'brochure'))
     or (p_tool = 'signage' and v_p.market = 'NYC') then raise exception 'not this'; end if;
  if p_folder is null or p_folder !~ '^[A-Za-z0-9_-]{10,120}$' then raise exception 'bad value'; end if;
  v_keep := public.file_mark_list(p_keep, 6); v_move := public.file_mark_list(p_move, 200);
  if jsonb_array_length(v_keep) = 0
     or (select count(*) <> count(distinct x ->> 'id') from jsonb_array_elements(v_keep || v_move) x) then raise exception 'bad value'; end if;
  if coalesce(btrim(v_p.drive_folder), '') = '' then raise exception 'no folder'; end if;
  if public.folder_also_of(v_p.id) is not null then raise exception 'shared folder'; end if;

  perform pg_advisory_xact_lock(hashtext('file-marks')); perform pg_advisory_xact_lock(hashtext('pieces:' || v_p.id));
  perform public.file_marks_tidy(v_p.id);
  if exists (select 1 from public.file_marks where property_id = v_p.id and status in ('waiting', 'working')) then raise exception 'busy'; end if;
  if exists (select 1 from public.piece_requests where property_id = v_p.id and status in ('waiting', 'working')) then raise exception 'making'; end if;
  if exists (select 1 from public.folder_requests where property_id = v_p.id and status in ('waiting', 'working')) then raise exception 'folder busy'; end if;
  if (select count(*) from public.file_marks where asked_at > now() - interval '1 day') >= 60 then raise exception 'too many'; end if;
  insert into public.file_marks as f (property_id, tool, folder_id, keep, move, asked_by, asked_name)
    values (v_p.id, p_tool, p_folder, v_keep, v_move, auth.uid(), coalesce((select name from public.members where user_id = auth.uid()), 'Someone')) returning to_jsonb(f) into v_row;
  return v_row;
end $$;
revoke execute on function public.mark_files(uuid, text, text, jsonb, jsonb) from public, anon;
grant  execute on function public.mark_files(uuid, text, text, jsonb, jsonb) to authenticated;

create or replace function public.cancel_file_mark(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.file_marks set status = 'cancelled', done_at = now()
   where id = p_id and status = 'waiting' and auth.uid() is not null and (asked_by = auth.uid() or public.member_role() = 'owner');
  return found;
end $$;
revoke execute on function public.cancel_file_mark(uuid) from public, anon;
grant  execute on function public.cancel_file_mark(uuid) to authenticated;

-- a make waits for a mark on the same listing, as a mark waits for a make
create or replace function public.piece_requests_marks() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.property_id is null or auth.uid() is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('pieces:' || new.property_id));
  perform public.file_marks_tidy(new.property_id);
  if exists (select 1 from public.file_marks where property_id = new.property_id and status in ('waiting', 'working')) then raise exception 'files being filed'; end if;
  return new;
end $$;
revoke execute on function public.piece_requests_marks() from public, anon, authenticated;
drop trigger if exists piece_requests_marks on public.piece_requests;
create trigger piece_requests_marks before insert on public.piece_requests for each row execute function public.piece_requests_marks();

-- ---------- the desktop app ----------
create or replace function public.claim_file_mark() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.file_marks%rowtype; v_p public.properties%rowtype;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  perform public.file_marks_tidy(null);
  loop
    select * into v from public.file_marks where status = 'waiting' or (status = 'working' and coalesce(beat_at, asked_at) < now() - interval '5 minutes')
      order by asked_at limit 1 for update skip locked;
    if v.id is null then return null; end if;
    select * into v_p from public.properties where id = v.property_id;
    -- one that has already moved files is finished whoever asked
    exit when v.plan is not null or public.may_mark_files_as(v.asked_by, v_p.market);
    update public.file_marks set status = 'failed', done_at = now(), error = 'Whoever asked can''t do this any more. Nothing was moved.' where id = v.id;
  end loop;
  update public.file_marks set status = 'working', beat_at = now(), tries = tries + 1 where id = v.id returning * into v;
  return to_jsonb(v);
end $$;
create or replace function public.note_file_mark(p_id uuid, p_plan jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  update public.file_marks set beat_at = now(), plan = coalesce(p_plan, plan) where id = p_id and status = 'working';
  return found;
end $$;
create or replace function public.fail_file_mark(p_id uuid, p_error text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  update public.file_marks set status = 'failed', done_at = now(), error = left(coalesce(nullif(btrim(p_error), ''), 'It stopped.'), 500) where id = p_id and status = 'working';
  return found;
end $$;
create or replace function public.finish_file_mark(p_id uuid, p_output jsonb, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.file_marks%rowtype; v_out jsonb; v_row jsonb;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  select * into v from public.file_marks where id = p_id for update;
  if v.id is null or v.status <> 'working' then raise exception 'no such ask'; end if;
  if jsonb_typeof(p_output) is distinct from 'object' or coalesce(p_output ->> 'name', '') = '' or coalesce(p_output ->> 'path', '') = ''
     or jsonb_typeof(p_output -> 'files') is distinct from 'array' then raise exception 'bad value'; end if;
  v_out := p_output || jsonb_build_object('via', 'added', 'by', v.asked_name, 'madeAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  perform set_config('gvc.piece_build', 'on', true);   -- this transaction only (documents_record_owner)
  if not exists (select 1 from public.documents where property_id = v.property_id and tool = v.tool) then
    insert into public.documents (property_id, tool, state, version, saved_at) values (v.property_id, v.tool, '{}'::jsonb, 1, now());
  end if;
  -- the saved work in the tool is left as it is: only what the piece is now changes
  update public.documents set built_from = null, output = v_out, built_at = now(), built_by = auth.uid(), outputs = jsonb_build_array(v_out) || coalesce(outputs, '[]'::jsonb)
   where property_id = v.property_id and tool = v.tool returning to_jsonb(documents.*) into v_row;
  insert into public.changes (property_id, field, new_value, note, asked_by, source)
    values (v.property_id, 'piece:' || v.tool, to_jsonb(p_output ->> 'name'), case v.tool when 'signage' then 'Sign' else public.piece_label(v.tool) end || ' added', v.asked_name, 'Helper');
  update public.file_marks set status = 'done', done_at = now(), error = null, result = p_result where id = p_id;
  perform set_config('gvc.piece_build', 'off', true);
  return v_row;
end $$;
revoke execute on function public.claim_file_mark() from public, anon;
revoke execute on function public.note_file_mark(uuid, jsonb) from public, anon;
revoke execute on function public.fail_file_mark(uuid, text) from public, anon;
revoke execute on function public.finish_file_mark(uuid, jsonb, jsonb) from public, anon;
grant  execute on function public.claim_file_mark() to authenticated;
grant  execute on function public.note_file_mark(uuid, jsonb) to authenticated;
grant  execute on function public.fail_file_mark(uuid, text) to authenticated;
grant  execute on function public.finish_file_mark(uuid, jsonb, jsonb) to authenticated;

-- 0073's, with `marks`. At go-live: built again from whatever main has then
create or replace function public.helper_look() returns json
language sql stable security invoker set search_path = '' as $$
  select case when public.member_role() = 'helper' then json_build_object(
    'pieces',  exists (select 1 from public.piece_requests  where status = 'waiting'),
    'folders', exists (select 1 from public.folder_requests where status in ('waiting', 'working')),
    'devs',    exists (select 1 from public.dev_requests    where status in ('waiting', 'working')
                         or (status = 'failed' and check_asked_at is not null and (checked_at is null or checked_at <= check_asked_at)))
               or exists (select 1 from public.dev_asks     where status in ('waiting', 'working')),
    'writes',  exists (select 1 from public.asana_writes    where status in ('waiting', 'working')),
    'named',   exists (select 1 from public.changes where at > now() - interval '15 minutes' and field in ('label', 'asana name')),
    'marks',   exists (select 1 from public.file_marks      where status in ('waiting', 'working'))
  ) end
$$;
revoke execute on function public.helper_look() from public, anon;
grant  execute on function public.helper_look() to authenticated;
notify pgrst, 'reload schema';
