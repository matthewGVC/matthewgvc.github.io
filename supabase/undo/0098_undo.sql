-- Takes 0098 back, once the pages and the desktop app are on the older code. Asks go on here alone; the tasks already in Asana stay there. What was last read from
-- Asana stays on each ask. Take a backup first (node helper/backup.js). Safe to run more than once.
create or replace function public.ask_piece(p_id uuid, p_property uuid, p_pitch uuid, p_development uuid, p_what text, p_change boolean, p_note text, p_need_by date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.piece_asks%rowtype; v_note text := btrim(coalesce(p_note, ''), E' \t\r\n'); v_today date := (now() at time zone 'America/New_York')::date;
begin
  if not public.may_ask_on(p_property, p_pitch, p_development) then raise exception 'not allowed'; end if;
  if p_id is null or p_change is null or length(v_note) not between 1 and 500 or p_what is null
     or p_what not in ('showsheet', 'brochure', 'postcard-listed', 'postcard-sold', 'seller', 'signage', 'floorplan', 'photos', 'video', 'email', 'social', 'other')
     or (p_need_by is not null and p_need_by not between v_today and (v_today + interval '1 year')::date) then raise exception 'bad value'; end if;
  perform pg_advisory_xact_lock(hashtext('piece-asks:' || auth.uid()));
  select * into v from public.piece_asks where id = p_id;
  if v.id is not null then
    if v.asked_by is distinct from auth.uid() then raise exception 'bad value'; end if;
    return jsonb_build_object('ask', to_jsonb(v));
  end if;
  if p_what <> 'other' then
    select * into v from public.piece_asks where asked_by = auth.uid() and status in ('open', 'taken') and what = p_what and change = p_change
       and property_id is not distinct from p_property and pitch_id is not distinct from p_pitch and dev_project_id is not distinct from p_development
     order by asked_at limit 1;
    if v.id is not null then return jsonb_build_object('already', true, 'ask', to_jsonb(v)); end if;
  end if;
  if (select count(*) from public.piece_asks where asked_by = auth.uid() and asked_at > now() - interval '1 day') >= 20 then raise exception 'too many'; end if;
  insert into public.piece_asks (id, property_id, pitch_id, dev_project_id, job_name, what, change, note, need_by, asked_by, asked_name)
    values (p_id, p_property, p_pitch, p_development,
      coalesce((select label from public.properties where id = p_property), (select label from public.pitches where id = p_pitch), (select label from public.dev_projects where id = p_development)),
      p_what, p_change, v_note, p_need_by, auth.uid(), coalesce((select name from public.members where user_id = auth.uid()), 'Someone')) returning * into v;
  return jsonb_build_object('ask', to_jsonb(v));
end $$;
create or replace function public.work_piece_ask(p_id uuid, p_action text, p_answer text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.piece_asks%rowtype; v_role text := public.member_role(); v_name text; v_answer text := nullif(btrim(coalesce(p_answer, ''), E' \t\r\n'), '');
begin
  if p_action is null or p_action not in ('take', 'back', 'done', 'close', 'cancel') then raise exception 'bad value'; end if;
  select * into v from public.piece_asks where id = p_id for update;
  if v.id is null or not public.is_member()
     or not (case when p_action = 'cancel' then v.asked_by is not distinct from auth.uid() and v_role in ('owner', 'admin', 'marketing', 'ops', 'team')
                 else v_role in ('owner', 'marketing') end) then raise exception 'not allowed'; end if;
  if length(v_answer) > 300 or (p_action = 'close' and v_answer is null) then raise exception 'bad value'; end if;
  if v.status not in ('open', 'taken') or (p_action = 'take' and v.status <> 'open') or (p_action = 'back' and v.status <> 'taken') then
    return jsonb_build_object('ok', false, 'ask', to_jsonb(v));
  end if;
  v_name := (select name from public.members where user_id = auth.uid());
  if p_action = 'take' then
    update public.piece_asks set status = 'taken', taken_by = auth.uid(), taken_name = v_name, taken_at = now() where id = p_id returning * into v;
  elsif p_action = 'back' then
    update public.piece_asks set status = 'open', taken_by = null, taken_name = null, taken_at = null where id = p_id returning * into v;
  else
    update public.piece_asks set status = case p_action when 'done' then 'done' when 'close' then 'closed' else 'cancelled' end,
           answer = case when p_action = 'cancel' then null else v_answer end, ended_by = auth.uid(), ended_name = v_name, ended_at = now() where id = p_id returning * into v;
  end if;
  return jsonb_build_object('ok', true, 'ask', to_jsonb(v));
end $$;
create or replace function public.asks_of(p_property uuid, p_pitch uuid, p_development uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by (x.status in ('open', 'taken')) desc, x.asked_at desc), '[]'::jsonb) from (
    select a.* from public.piece_asks a
     where public.may_ask_on(p_property, p_pitch, p_development)
       and (a.property_id = p_property or a.pitch_id = p_pitch or a.dev_project_id = p_development
         or a.pitch_id in (select q.id from public.pitches q where q.won_property_id = p_property)
         or a.pitch_id in (select p.from_pitch_id from public.properties p where p.id = p_property and p.from_pitch_id is not null)
         or a.dev_project_id in (select d.id from public.dev_projects d where d.house_listing_id = p_property))
     order by (a.status in ('open', 'taken')) desc, a.asked_at desc limit 200) x
$$;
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
drop function if exists public.press_ask(uuid, text, text, text);
drop function if exists public.asks_tasks(uuid[]);
drop function if exists public.want_ask(uuid, boolean);
drop function if exists public.sent_ask(uuid, text);
drop function if exists public.asks_to_read();
drop function if exists public.asks_half_done();
drop function if exists public.claim_ask_task();
drop function if exists public.claim_ask_press();
drop function if exists public.copy_ask(uuid, jsonb, timestamptz, uuid, text, text);
drop function if exists public.lose_ask(uuid, text[], text);
drop function if exists public.ask_view(public.piece_asks);
drop function if exists public.asks_word();
drop table if exists public.piece_ask_presses;
drop table if exists public.piece_ask_tasks;
alter table public.piece_asks drop column if exists unwanted_at;
alter table public.piece_asks drop column if exists unwanted_name;
revoke execute on function public.ask_piece(uuid, uuid, uuid, uuid, text, boolean, text, date) from public, anon;
grant  execute on function public.ask_piece(uuid, uuid, uuid, uuid, text, boolean, text, date) to authenticated;
revoke execute on function public.work_piece_ask(uuid, text, text) from public, anon;
grant  execute on function public.work_piece_ask(uuid, text, text) to authenticated;
revoke execute on function public.asks_of(uuid, uuid, uuid) from public, anon;
grant  execute on function public.asks_of(uuid, uuid, uuid) to authenticated;
revoke execute on function public.helper_look() from public, anon;
grant  execute on function public.helper_look() to authenticated;
notify pgrst, 'reload schema';
