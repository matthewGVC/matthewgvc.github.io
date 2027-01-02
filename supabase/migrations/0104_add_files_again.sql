-- ============================================================
-- 0104: ADD FILES, TWO THINGS MORE (the second check of everything live, 2027-01-02)
--
--   file_marks.label                the listing's name as the person saw it in the new file names. When the address is corrected before the files are
--                                   sorted, the app stops and says so instead of giving a name nobody saw (helper/file-marks-run.js)
--   mark_files(…, p_label)          takes it; a page from before this sends none, and is served as before
--   cancel_file_mark(id)            also ends one the office computer left half done more than five minutes ago, for whoever asked or the owner
--
-- Needs 0096. Safe to run more than once. The way back is supabase/undo/0104_undo.sql, once the pages and the app are back.
-- ============================================================
alter table public.file_marks add column if not exists label text;

drop function if exists public.mark_files(uuid, text, text, jsonb, jsonb);
create or replace function public.mark_files(p_property uuid, p_tool text, p_folder text, p_keep jsonb, p_move jsonb, p_label text default null) returns jsonb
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
  if length(p_label) > 120 then raise exception 'bad value'; end if;
  if coalesce(btrim(v_p.drive_folder), '') = '' then raise exception 'no folder'; end if;
  if public.folder_also_of(v_p.id) is not null then raise exception 'shared folder'; end if;

  perform pg_advisory_xact_lock(hashtext('file-marks')); perform pg_advisory_xact_lock(hashtext('pieces:' || v_p.id));
  perform public.file_marks_tidy(v_p.id);
  if exists (select 1 from public.file_marks where property_id = v_p.id and status in ('waiting', 'working')) then raise exception 'busy'; end if;
  if exists (select 1 from public.piece_requests where property_id = v_p.id and status in ('waiting', 'working')) then raise exception 'making'; end if;
  if exists (select 1 from public.folder_requests where property_id = v_p.id and status in ('waiting', 'working')) then raise exception 'folder busy'; end if;
  if (select count(*) from public.file_marks where asked_at > now() - interval '1 day') >= 60 then raise exception 'too many'; end if;
  insert into public.file_marks as f (property_id, tool, folder_id, keep, move, asked_by, asked_name, label)
    values (v_p.id, p_tool, p_folder, v_keep, v_move, auth.uid(), coalesce((select name from public.members where user_id = auth.uid()), 'Someone'), nullif(btrim(p_label), '')) returning to_jsonb(f) into v_row;
  return v_row;
end $$;
revoke execute on function public.mark_files(uuid, text, text, jsonb, jsonb, text) from public, anon;
grant  execute on function public.mark_files(uuid, text, text, jsonb, jsonb, text) to authenticated;

create or replace function public.cancel_file_mark(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.file_marks set status = 'cancelled', done_at = now()
   where id = p_id and status = 'waiting' and auth.uid() is not null and (asked_by = auth.uid() or public.member_role() = 'owner');
  if found then return true; end if;
  -- the office computer went off half way: whoever asked can stop waiting for it. It checks before each file it moves, so it stops there too
  update public.file_marks set status = 'failed', done_at = now(), error = 'Stopped partway. Some files may have moved: look in the folder and its Archive.'
   where id = p_id and status = 'working' and coalesce(beat_at, asked_at) < now() - interval '5 minutes' and auth.uid() is not null and (asked_by = auth.uid() or public.member_role() = 'owner');
  return found;
end $$;
notify pgrst, 'reload schema';
