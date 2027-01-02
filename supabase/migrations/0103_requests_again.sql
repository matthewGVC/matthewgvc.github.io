-- ============================================================
-- 0103: REQUESTS, AFTER A SECOND WALK THROUGH THEM (2027-01-02). The same functions as 0098, with these changed:
--   ask_piece        the same request on the pitch a listing came from, or on a house and its development, is "already requested"; no sign for a
--                    New York home; the rental of a home that is for sale too is called that
--   work_piece_ask   told how the page showed the request, so a page left open never acts over a teammate
--   press_ask        says 'off', with the hint 'late' when it is the office computer that isn't answering
--   copy_ask         a task marked a duplicate closes the request and never says it was done; one moved out of Creative Requests is said
-- Needs 0098. Safe to run more than once. The way back is supabase/undo/0103_undo.sql, once the pages and the app are back.
-- ============================================================
create or replace function public.ask_piece(p_id uuid, p_property uuid, p_pitch uuid, p_development uuid, p_what text, p_change boolean, p_note text, p_need_by date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.piece_asks%rowtype; v_note text := btrim(coalesce(p_note, ''), E' \t\r\n'); v_today date := (now() at time zone 'America/New_York')::date;
  v_name text; v_market text; v_props uuid[]; v_pitches uuid[]; v_devs uuid[];
begin
  if not public.may_ask_on(p_property, p_pitch, p_development) then raise exception 'not allowed'; end if;
  if p_id is null or p_change is null or length(v_note) not between 1 and 500 or p_what is null
     or p_what not in ('showsheet', 'brochure', 'postcard-listed', 'postcard-sold', 'seller', 'signage', 'floorplan', 'photos', 'video', 'email', 'social', 'other')
     or (p_need_by is not null and p_need_by not between v_today and (v_today + interval '1 year')::date) then raise exception 'bad value'; end if;
  select label, market into v_name, v_market from (select label, market from public.properties where id = p_property
    union all select label, market from public.pitches where id = p_pitch union all select label, market from public.dev_projects where id = p_development) j;
  if p_what = 'signage' and v_market = 'NYC' then raise exception 'bad value'; end if;   -- no yard signs there (markets.js)
  -- a home for sale and for rent at once is two jobs of one name: the rental's says so, here and in its task in Asana
  if exists (select 1 from public.properties r join public.properties s on s.label = r.label and s.market is not distinct from r.market and s.id <> r.id
      where r.id = p_property and r.kind = 'rental' and s.kind is distinct from 'rental' and s.side is distinct from 'buy') then v_name := v_name || ', rental'; end if;
  -- one job under two records (a pitch and the listing it became, a house and its development), as asks_of() reads them
  v_props := array(select p_property where p_property is not null union select q.won_property_id from public.pitches q where q.id = p_pitch and q.won_property_id is not null
    union select p.id from public.properties p where p.from_pitch_id = p_pitch union select d.house_listing_id from public.dev_projects d where d.id = p_development and d.house_listing_id is not null);
  v_pitches := array(select p_pitch where p_pitch is not null union select q.id from public.pitches q where q.won_property_id = any (v_props)
    union select p.from_pitch_id from public.properties p where p.id = any (v_props) and p.from_pitch_id is not null);
  v_devs := array(select p_development where p_development is not null union select d.id from public.dev_projects d where d.house_listing_id = any (v_props));
  perform pg_advisory_xact_lock(hashtext('piece-asks:' || auth.uid()));
  select * into v from public.piece_asks where id = p_id;
  if v.id is not null then
    if v.asked_by is distinct from auth.uid() then raise exception 'bad value'; end if;
    return jsonb_build_object('ask', public.ask_view(v));
  end if;
  if p_what <> 'other' then
    select * into v from public.piece_asks where asked_by = auth.uid() and status in ('open', 'taken') and what = p_what and change = p_change and unwanted_at is null
       and (property_id = any (v_props) or pitch_id = any (v_pitches) or dev_project_id = any (v_devs))
     order by asked_at limit 1;
    if v.id is not null then return jsonb_build_object('already', true, 'ask', public.ask_view(v)); end if;
  end if;
  if (select count(*) from public.piece_asks where asked_by = auth.uid() and asked_at > now() - interval '1 day') >= 20 then raise exception 'too many'; end if;
  insert into public.piece_asks (id, property_id, pitch_id, dev_project_id, job_name, what, change, note, need_by, asked_by, asked_name)
    values (p_id, p_property, p_pitch, p_development,
      v_name,
      p_what, p_change, v_note, p_need_by, auth.uid(), coalesce((select name from public.members where user_id = auth.uid()), 'Someone')) returning * into v;
  if public.asks_word() <> 'off' then insert into public.piece_ask_tasks (ask_id) values (v.id); end if;
  return jsonb_build_object('ask', public.ask_view(v));
end $$;
revoke execute on function public.ask_piece(uuid, uuid, uuid, uuid, text, boolean, text, date) from public, anon;
grant  execute on function public.ask_piece(uuid, uuid, uuid, uuid, text, boolean, text, date) to authenticated;

drop function if exists public.work_piece_ask(uuid, text, text);
-- p_status and p_taken: how the page showed it, as in press_ask(). A page opened before this sends neither: it may do nothing to one somebody else has
create or replace function public.work_piece_ask(p_id uuid, p_action text, p_answer text default null, p_status text default null, p_taken text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.piece_asks%rowtype; v_role text := public.member_role(); v_name text; t public.piece_ask_tasks%rowtype; v_answer text := nullif(btrim(coalesce(p_answer, ''), E' \t\r\n'), '');
begin
  if p_action is null or p_action not in ('take', 'back', 'done', 'close', 'cancel') then raise exception 'bad value'; end if;
  select * into v from public.piece_asks where id = p_id for update;
  if v.id is null or not public.is_member()
     or not (case when p_action = 'cancel' then v.asked_by is not distinct from auth.uid() and v_role in ('owner', 'admin', 'marketing', 'ops', 'team')
                 else v_role in ('owner', 'admin', 'marketing') end) then raise exception 'not allowed'; end if;
  if length(v_answer) > 300 or (p_action = 'close' and v_answer is null) then raise exception 'bad value'; end if;
  select * into t from public.piece_ask_tasks where ask_id = p_id for update;
  if t.state in ('sending', 'unsure') and t.sent_at < now() - interval '1 day' then
    update public.piece_ask_tasks set state = 'lost', say = coalesce(say, 'It may not be in Asana. Ask Matt or Sydney to look.') where ask_id = p_id returning * into t;
  end if;
  if t.state in ('sending', 'unsure', 'sent') then return jsonb_build_object('ok', false, 'ask', public.ask_view(v)); end if;
  if v.status not in ('open', 'taken') or (p_action = 'take' and v.status <> 'open') or (p_action = 'back' and v.status <> 'taken') then
    return jsonb_build_object('ok', false, 'ask', public.ask_view(v));
  end if;
  if (case when p_status is null then p_action <> 'cancel' and v.status = 'taken' and v.taken_by is distinct from auth.uid() else v.status <> p_status or v.taken_name is distinct from p_taken end) then
    return jsonb_build_object('ok', false, 'ask', public.ask_view(v));
  end if;
  if t.state = 'waiting' then update public.piece_ask_tasks set state = 'none' where ask_id = p_id; end if;   -- it is worked on here from now on
  v_name := (select name from public.members where user_id = auth.uid());
  if p_action = 'take' then
    update public.piece_asks set status = 'taken', taken_by = auth.uid(), taken_name = v_name, taken_at = now() where id = p_id returning * into v;
  elsif p_action = 'back' then
    update public.piece_asks set status = 'open', taken_by = null, taken_name = null, taken_at = null where id = p_id returning * into v;
  else
    update public.piece_asks set status = case p_action when 'done' then 'done' when 'close' then 'closed' else 'cancelled' end,
           answer = case when p_action = 'cancel' then null else v_answer end, ended_by = auth.uid(), ended_name = v_name, ended_at = now() where id = p_id returning * into v;
  end if;
  return jsonb_build_object('ok', true, 'ask', public.ask_view(v));
end $$;
revoke execute on function public.work_piece_ask(uuid, text, text, text, text) from public, anon;
grant  execute on function public.work_piece_ask(uuid, text, text, text, text) to authenticated;

create or replace function public.press_ask(p_id uuid, p_action text, p_status text, p_taken text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.piece_asks%rowtype; t public.piece_ask_tasks%rowtype;
begin
  if p_action is null or p_action not in ('take', 'back', 'done', 'undo') then raise exception 'bad value'; end if;
  if not public.is_member() or coalesce(public.member_role(), '') not in ('owner', 'admin', 'marketing') then raise exception 'not allowed'; end if;
  select * into v from public.piece_asks where id = p_id for update;
  if v.id is null then raise exception 'not allowed'; end if;
  select * into t from public.piece_ask_tasks where ask_id = p_id for update;
  if public.asks_word() <> 'on' then raise exception 'off' using hint = public.asks_word(); end if;   -- the hint is 'late' when the office computer isn't answering; a page opened before this reads only 'off'
  update public.piece_ask_presses set state = 'failed', ended_at = now(),
         say = case state when 'waiting' then 'This didn''t go to Asana. Press again.' else 'Asana hasn''t confirmed this. Look before you press again.' end
   where ask_id = p_id and state in ('waiting', 'working') and asked_at < now() - interval '10 minutes';
  if t.state is distinct from 'sent' or v.status is distinct from p_status or v.taken_name is distinct from p_taken or exists (select 1 from public.piece_ask_presses where ask_id = p_id and state in ('waiting', 'working'))
     or not (case p_action when 'take' then not t.completed and t.assignee_gid is null
                           when 'back' then not t.completed and v.taken_by is not distinct from auth.uid()
                           when 'done' then not t.completed
                           else t.completed and v.ended_at > now() - interval '14 days' end) then
    return jsonb_build_object('ok', false, 'ask', public.ask_view(v));
  end if;
  delete from public.piece_ask_presses where state in ('done', 'failed') and asked_at < now() - interval '30 days';
  insert into public.piece_ask_presses (ask_id, action, asked_by, asked_name, seen)
    values (p_id, p_action, auth.uid(), coalesce((select name from public.members where user_id = auth.uid()), 'Someone'), jsonb_build_object('gid', t.assignee_gid, 'completed', t.completed));
  return jsonb_build_object('ok', true, 'ask', public.ask_view(v));
end $$;
revoke execute on function public.press_ask(uuid, text, text, text) from public, anon;
grant  execute on function public.press_ask(uuid, text, text, text) to authenticated;

create or replace function public.copy_ask(p_ask uuid, p_task jsonb, p_read_at timestamptz, p_press uuid default null, p_state text default null, p_say text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v public.piece_asks%rowtype; t public.piece_ask_tasks%rowtype; m public.members%rowtype; v_last public.piece_ask_presses%rowtype; v_done boolean := (p_task ->> 'completed')::boolean; v_gid text := p_task ->> 'assignee_gid';
  v_twin boolean := coalesce((p_task ->> 'duplicate')::boolean, false);   -- ticked as another task's double: nobody did the work
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  if v_done is null or p_read_at is null or (p_press is not null and coalesce(p_state, '') not in ('done', 'failed')) then raise exception 'bad value'; end if;
  select * into v from public.piece_asks where id = p_ask for update;
  select * into t from public.piece_ask_tasks where ask_id = p_ask for update;
  if p_press is not null then
    update public.piece_ask_presses set state = p_state, say = p_say, ended_at = now() where id = p_press and ask_id = p_ask and (state = 'working' or (state = 'failed' and p_state = 'done'));
  end if;
  if v.id is null or t.state is distinct from 'sent' or t.read_at >= p_read_at then return false; end if;
  update public.piece_ask_tasks set read_at = p_read_at, assignee_gid = v_gid, completed = v_done,
         say = case when (p_task ->> 'elsewhere')::boolean then 'It isn''t in Creative Requests any more.' end where ask_id = p_ask;
  if v_gid is not null then select * into m from public.members where active and lower(email) = lower(p_task ->> 'assignee_email'); end if;
  select * into v_last from public.piece_ask_presses where ask_id = p_ask and state = 'done' order by asked_at desc limit 1;
  update public.piece_asks set need_by = (p_task ->> 'due_on')::date, answer = case when v_done and v_twin then 'It was marked a duplicate in Asana.' end,
         status = case when v_done and v_twin then 'closed' when v_done then 'done' when v_gid is not null then 'taken' else 'open' end,
         taken_by = case when v_gid is not null then m.user_id end,
         taken_name = case when v_gid is not null then coalesce(m.name, nullif(p_task ->> 'assignee_name', ''), 'somebody') end,
         taken_at = case when v_gid is null then null when v_gid is distinct from t.assignee_gid then now() else coalesce(taken_at, now()) end,
         ended_by = case when v_done and (p_task ->> 'by_app')::boolean and v_last.action = 'done' then v_last.asked_by end,
         ended_name = case when not v_done then null when (p_task ->> 'by_app')::boolean and v_last.action = 'done' then v_last.asked_name else nullif(p_task ->> 'completed_by', '') end,
         ended_at = case when v_done then coalesce((p_task ->> 'completed_at')::timestamptz, now()) end
   where id = p_ask;
  return true;
end $$;

notify pgrst, 'reload schema';
