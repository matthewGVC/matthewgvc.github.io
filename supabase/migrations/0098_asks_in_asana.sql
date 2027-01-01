-- ============================================================
-- 0098: an ask is also a task in Asana's Creative Requests, and Asana holds where it stands from then on.
--   piece_ask_tasks     one row an ask: waiting, sending, unsure, sent, lost, or none (it was taken or ended here first)
--   piece_ask_presses   a button pressed on an ask in Asana: take, back, done, undo. The desktop app sends it, and what Asana says back is copied
--   asks_word()         'on', 'late' (on, but the app hasn't said so for ten minutes) or 'off': the app's own word in sync_state, kind 'ask-tasks'
--   ask_view(ask)       the ask with its task and its latest press, as every page is given it
--   asks_tasks(asks)    the same for the Overview's card: { ask's id: its task }, for asks the caller may read
--   press_ask(ask, action, status, who has it)     a button: the owner, admins and marketing. It never changes the ask itself
--   want_ask(ask, wanted)      the asker's own mark, "no longer needed", kept here alone
--   claim_ask_task(), sent_ask(), claim_ask_press(), copy_ask(), lose_ask(), asks_to_read(), asks_half_done()     the desktop app's
--   ask_piece, work_piece_ask, asks_of (0097) and helper_look (0096) again, with the task in them; admins may work an ask too
-- Needs 0096 and 0097. Safe to run more than once. The way back is supabase/undo/0098_undo.sql, once the pages and the app are back.
-- ============================================================
alter table public.piece_asks add column if not exists unwanted_at timestamptz;
alter table public.piece_asks add column if not exists unwanted_name text;

create table if not exists public.piece_ask_tasks (
  ask_id       uuid primary key references public.piece_asks(id) on delete cascade,
  state        text not null default 'waiting' check (state in ('waiting', 'sending', 'unsure', 'sent', 'lost', 'none')),
  plain        boolean not null default false,      -- Asana refused it with the two sorting fields: once more without them
  task_gid     text unique,
  sent_at      timestamptz,
  looked_at    timestamptz,                         -- the last time the app searched Asana for it
  read_at      timestamptz,                         -- when the newest read copied here began, by the app's clock
  assignee_gid text,
  completed    boolean not null default false,
  say          text,
  check (state <> 'sent' or task_gid is not null)
);
create index if not exists piece_ask_tasks_state on public.piece_ask_tasks (state);
comment on table public.piece_ask_tasks is 'The Asana task of each ask (0098). Written by the desktop app, and by ask_piece() and work_piece_ask().';

create table if not exists public.piece_ask_presses (
  id         uuid primary key default gen_random_uuid(),
  ask_id     uuid not null references public.piece_asks(id) on delete cascade,
  action     text not null check (action in ('take', 'back', 'done', 'undo')),
  asked_by   uuid references auth.users(id) on delete set null,
  asked_name text not null,
  asked_at   timestamptz not null default now(),
  seen       jsonb not null,                        -- who had it and whether it was ticked, as last read
  want       jsonb,                                 -- what the app sent, written just before it was: none, and nothing was sent
  state      text not null default 'waiting' check (state in ('waiting', 'working', 'done', 'failed')),
  say        text,
  ended_at   timestamptz
);
create unique index if not exists piece_ask_presses_going on public.piece_ask_presses (ask_id) where state in ('waiting', 'working');
create index if not exists piece_ask_presses_ask on public.piece_ask_presses (ask_id, asked_at desc);
comment on table public.piece_ask_presses is 'Buttons pressed on an ask that is in Asana (0098), sent by the desktop app. Added through press_ask() only.';

alter table public.piece_ask_tasks enable row level security;
alter table public.piece_ask_presses enable row level security;
revoke all on public.piece_ask_tasks, public.piece_ask_presses from anon, authenticated;
grant select, update on public.piece_ask_tasks, public.piece_ask_presses to authenticated;
drop policy if exists "the app reads ask tasks" on public.piece_ask_tasks;
drop policy if exists "the app changes ask tasks" on public.piece_ask_tasks;
drop policy if exists "the app reads ask presses" on public.piece_ask_presses;
drop policy if exists "the app changes ask presses" on public.piece_ask_presses;
create policy "the app reads ask tasks" on public.piece_ask_tasks for select to authenticated using (public.member_role() = 'helper');
create policy "the app changes ask tasks" on public.piece_ask_tasks for update to authenticated using (public.member_role() = 'helper') with check (public.member_role() = 'helper');
create policy "the app reads ask presses" on public.piece_ask_presses for select to authenticated using (public.member_role() = 'helper');
create policy "the app changes ask presses" on public.piece_ask_presses for update to authenticated using (public.member_role() = 'helper') with check (public.member_role() = 'helper');

create or replace function public.asks_word() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select case when not ok or detail is distinct from 'on' then 'off' when checked_at > now() - interval '10 minutes' then 'on' else 'late' end
    from public.sync_state where kind = 'ask-tasks'), 'off')
$$;
revoke execute on function public.asks_word() from public, anon;
grant  execute on function public.asks_word() to authenticated;

-- a task the app has been making or looking for over a day is given as lost, and a press over ten minutes old as one that ended: nothing holds an ask up
create or replace function public.ask_view(a public.piece_asks) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(a) || jsonb_build_object('task', (
    select jsonb_build_object(
        'state', case when t.state in ('sending', 'unsure') and t.sent_at < now() - interval '1 day' then 'lost' else t.state end,
        'say', case when t.state in ('sending', 'unsure') and t.sent_at < now() - interval '1 day' then 'It may not be in Asana. Ask Matt or Sydney to look.' else t.say end,
        'read_at', t.read_at, 'mine', coalesce(a.taken_by = auth.uid(), false),
        'gid', case when public.member_role() in ('owner', 'admin', 'marketing') and t.say is distinct from 'This was deleted in Asana.' then t.task_gid end,
        'press', (select jsonb_build_object('action', p.action, 'by', p.asked_name, 'at', p.asked_at,
            'state', case when p.state in ('waiting', 'working') and p.asked_at < now() - interval '10 minutes' then 'failed' else p.state end,
            'say', case when p.asked_at < now() - interval '10 minutes' and p.state = 'waiting' then 'This didn''t go to Asana. Press again.'
                        when p.asked_at < now() - interval '10 minutes' and p.state = 'working' then 'Asana hasn''t confirmed this. Look before you press again.' else p.say end)
          from public.piece_ask_presses p where p.ask_id = a.id order by p.asked_at desc limit 1))
      from public.piece_ask_tasks t where t.ask_id = a.id and t.state <> 'none'))
$$;
revoke execute on function public.ask_view(public.piece_asks) from public, anon, authenticated;

create or replace function public.asks_tasks(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.id, public.ask_view(x) -> 'task'), '{}'::jsonb) from (
    select a.* from public.piece_asks a where a.id = any (p_ids) and public.is_member()
       and (public.member_role() in ('owner', 'admin', 'marketing') or (a.asked_by = auth.uid() and public.member_role() in ('ops', 'team'))) limit 300) x
$$;
revoke execute on function public.asks_tasks(uuid[]) from public, anon;
grant  execute on function public.asks_tasks(uuid[]) to authenticated;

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
    return jsonb_build_object('ask', public.ask_view(v));
  end if;
  if p_what <> 'other' then
    select * into v from public.piece_asks where asked_by = auth.uid() and status in ('open', 'taken') and what = p_what and change = p_change and unwanted_at is null
       and property_id is not distinct from p_property and pitch_id is not distinct from p_pitch and dev_project_id is not distinct from p_development
     order by asked_at limit 1;
    if v.id is not null then return jsonb_build_object('already', true, 'ask', public.ask_view(v)); end if;
  end if;
  if (select count(*) from public.piece_asks where asked_by = auth.uid() and asked_at > now() - interval '1 day') >= 20 then raise exception 'too many'; end if;
  insert into public.piece_asks (id, property_id, pitch_id, dev_project_id, job_name, what, change, note, need_by, asked_by, asked_name)
    values (p_id, p_property, p_pitch, p_development,
      coalesce((select label from public.properties where id = p_property), (select label from public.pitches where id = p_pitch), (select label from public.dev_projects where id = p_development)),
      p_what, p_change, v_note, p_need_by, auth.uid(), coalesce((select name from public.members where user_id = auth.uid()), 'Someone')) returning * into v;
  if public.asks_word() <> 'off' then insert into public.piece_ask_tasks (ask_id) values (v.id); end if;
  return jsonb_build_object('ask', public.ask_view(v));
end $$;
revoke execute on function public.ask_piece(uuid, uuid, uuid, uuid, text, boolean, text, date) from public, anon;
grant  execute on function public.ask_piece(uuid, uuid, uuid, uuid, text, boolean, text, date) to authenticated;

create or replace function public.work_piece_ask(p_id uuid, p_action text, p_answer text default null) returns jsonb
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
revoke execute on function public.work_piece_ask(uuid, text, text) from public, anon;
grant  execute on function public.work_piece_ask(uuid, text, text) to authenticated;

create or replace function public.asks_of(p_property uuid, p_pitch uuid, p_development uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.ask_view(x) order by (x.status in ('open', 'taken')) desc, x.asked_at desc), '[]'::jsonb) from (
    select a.* from public.piece_asks a
     where public.may_ask_on(p_property, p_pitch, p_development)
       and (a.property_id = p_property or a.pitch_id = p_pitch or a.dev_project_id = p_development
         or a.pitch_id in (select q.id from public.pitches q where q.won_property_id = p_property)
         or a.pitch_id in (select p.from_pitch_id from public.properties p where p.id = p_property and p.from_pitch_id is not null)
         or a.dev_project_id in (select d.id from public.dev_projects d where d.house_listing_id = p_property))
     order by (a.status in ('open', 'taken')) desc, a.asked_at desc limit 200) x
$$;
revoke execute on function public.asks_of(uuid, uuid, uuid) from public, anon;
grant  execute on function public.asks_of(uuid, uuid, uuid) to authenticated;

-- p_status and p_taken: how the page showed it, so nobody presses on something they haven't seen
-- a button on an ask that is in Asana → { ok, ask }; not ok: it doesn't fit how the ask stands, or another press is on its way. 'off': nothing is being sent
create or replace function public.press_ask(p_id uuid, p_action text, p_status text, p_taken text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.piece_asks%rowtype; t public.piece_ask_tasks%rowtype;
begin
  if p_action is null or p_action not in ('take', 'back', 'done', 'undo') then raise exception 'bad value'; end if;
  if not public.is_member() or coalesce(public.member_role(), '') not in ('owner', 'admin', 'marketing') then raise exception 'not allowed'; end if;
  select * into v from public.piece_asks where id = p_id for update;
  if v.id is null then raise exception 'not allowed'; end if;
  select * into t from public.piece_ask_tasks where ask_id = p_id for update;
  if public.asks_word() <> 'on' then raise exception 'off'; end if;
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

-- the asker: no longer needed, or needed after all. Nothing goes to Asana: marketing sees the mark and closes it
create or replace function public.want_ask(p_id uuid, p_wanted boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.piece_asks%rowtype;
begin
  if p_wanted is null then raise exception 'bad value'; end if;
  select * into v from public.piece_asks where id = p_id for update;
  if v.id is null or not public.is_member() or v.asked_by is distinct from auth.uid() then raise exception 'not allowed'; end if;
  if v.status not in ('open', 'taken') then return jsonb_build_object('ok', false, 'ask', public.ask_view(v)); end if;
  update public.piece_asks set unwanted_at = case when p_wanted then null else coalesce(unwanted_at, now()) end,
         unwanted_name = case when p_wanted then null else asked_name end where id = p_id returning * into v;
  return jsonb_build_object('ok', true, 'ask', public.ask_view(v));
end $$;
revoke execute on function public.want_ask(uuid, boolean) from public, anon;
grant  execute on function public.want_ask(uuid, boolean) to authenticated;

-- ---------- the desktop app's ----------
-- the next ask to send, now 'sending', or null. The ask is locked before its task, as work_piece_ask does: a Take or a Cancel goes wholly before this or after it
create or replace function public.claim_ask_task() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.piece_asks%rowtype; t public.piece_ask_tasks%rowtype; v_id uuid;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  for v_id in select k.ask_id from public.piece_ask_tasks k join public.piece_asks a on a.id = k.ask_id where k.state = 'waiting' order by a.asked_at limit 20 loop
    select * into v from public.piece_asks where id = v_id for update;
    select * into t from public.piece_ask_tasks where ask_id = v_id for update;
    continue when v.id is null or t.state is distinct from 'waiting';
    if v.status <> 'open' then update public.piece_ask_tasks set state = 'none' where ask_id = v_id; continue; end if;
    update public.piece_ask_tasks set state = 'sending', sent_at = now() where ask_id = v_id;
    return jsonb_build_object('ask', to_jsonb(v), 'plain', t.plain, 'path', coalesce((select '?listing=' || slug from public.properties where id = v.property_id),
      (select '?pitch=' || slug from public.pitches where id = v.pitch_id), (select '?dev=' || slug from public.dev_projects where id = v.dev_project_id)));
  end loop;
  return null;
end $$;

-- its task in Asana. One given up on here meanwhile only gets the link
create or replace function public.sent_ask(p_ask uuid, p_gid text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  if p_gid is null or p_gid !~ '^[0-9]+$' then raise exception 'bad value'; end if;
  perform 1 from public.piece_asks where id = p_ask for update;
  update public.piece_ask_tasks set task_gid = p_gid, state = case when state in ('sending', 'unsure') then 'sent' else state end,
         say = case when state in ('sending', 'unsure') then null else 'This is in Asana too, but a change to one doesn''t show on the other.' end where ask_id = p_ask and task_gid is null and state in ('sending', 'unsure', 'lost');
  return found;
end $$;

-- the asks in Asana whose state is still worth reading: going, or ended in the last 14 days. The one read longest ago first
create or replace function public.asks_to_read() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  return (select jsonb_build_object('asks', coalesce(jsonb_agg(jsonb_build_object('ask_id', x.ask_id, 'task_gid', x.task_gid)), '[]'::jsonb)) from (
    select t.ask_id, t.task_gid from public.piece_ask_tasks t join public.piece_asks a on a.id = t.ask_id
     where t.state = 'sent' and (a.status in ('open', 'taken') or a.ended_at > now() - interval '14 days') order by t.read_at nulls first limit 50) x);
end $$;

-- what was left part way: tasks being made or looked for, those given up on before the app had looked a day later, and presses being sent
create or replace function public.asks_half_done() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('ask_id', ask_id, 'state', state, 'sent_at', sent_at, 'looked_at', looked_at, 'late', sent_at < now() - interval '1 day')), '[]'::jsonb) from public.piece_ask_tasks
      where state in ('sending', 'unsure') or (state = 'lost' and task_gid is null and sent_at is not null and (looked_at is null or looked_at < sent_at + interval '1 day'))),
    'presses', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'ask_id', p.ask_id, 'want', p.want, 'task_gid', t.task_gid)), '[]'::jsonb)
      from public.piece_ask_presses p join public.piece_ask_tasks t on t.ask_id = p.ask_id where p.state = 'working'));
end $$;

-- the next press to send, now 'working', or null: with the task, and whether whoever pressed may still do so, and their email for Asana to know them by
create or replace function public.claim_ask_press() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.piece_ask_presses%rowtype; m public.members%rowtype;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  update public.piece_ask_presses set state = 'failed', ended_at = now(), say = 'This didn''t go to Asana. Press again.' where state = 'waiting' and asked_at < now() - interval '10 minutes';
  select * into p from public.piece_ask_presses where state = 'waiting' order by asked_at limit 1 for update skip locked;
  if p.id is null then return null; end if;
  update public.piece_ask_presses set state = 'working' where id = p.id returning * into p;
  select * into m from public.members where user_id = p.asked_by and active and role in ('owner', 'admin', 'marketing');
  return to_jsonb(p) || jsonb_build_object('age', extract(epoch from now() - p.asked_at), 'may', m.user_id is not null, 'email', m.email, 'task_gid', (select task_gid from public.piece_ask_tasks where ask_id = p.ask_id and state = 'sent'));
end $$;

-- what Asana says → whether it was newer than what is here. A press that it settles is ended in the same step. p_task: { completed, completed_at, completed_by,
-- by_app (ticked by the account the app signs in with), assignee_gid, assignee_name, assignee_email, due_on }
create or replace function public.copy_ask(p_ask uuid, p_task jsonb, p_read_at timestamptz, p_press uuid default null, p_state text default null, p_say text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v public.piece_asks%rowtype; t public.piece_ask_tasks%rowtype; m public.members%rowtype; v_last public.piece_ask_presses%rowtype; v_done boolean := (p_task ->> 'completed')::boolean; v_gid text := p_task ->> 'assignee_gid';
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  if v_done is null or p_read_at is null or (p_press is not null and coalesce(p_state, '') not in ('done', 'failed')) then raise exception 'bad value'; end if;
  select * into v from public.piece_asks where id = p_ask for update;
  select * into t from public.piece_ask_tasks where ask_id = p_ask for update;
  if p_press is not null then
    update public.piece_ask_presses set state = p_state, say = p_say, ended_at = now() where id = p_press and ask_id = p_ask and (state = 'working' or (state = 'failed' and p_state = 'done'));
  end if;
  if v.id is null or t.state is distinct from 'sent' or t.read_at >= p_read_at then return false; end if;
  update public.piece_ask_tasks set read_at = p_read_at, assignee_gid = v_gid, completed = v_done where ask_id = p_ask;
  if v_gid is not null then select * into m from public.members where active and lower(email) = lower(p_task ->> 'assignee_email'); end if;
  select * into v_last from public.piece_ask_presses where ask_id = p_ask and state = 'done' order by asked_at desc limit 1;
  update public.piece_asks set need_by = (p_task ->> 'due_on')::date, answer = null,
         status = case when v_done then 'done' when v_gid is not null then 'taken' else 'open' end,
         taken_by = case when v_gid is not null then m.user_id end,
         taken_name = case when v_gid is not null then coalesce(m.name, nullif(p_task ->> 'assignee_name', ''), 'somebody') end,
         taken_at = case when v_gid is null then null when v_gid is distinct from t.assignee_gid then now() else coalesce(taken_at, now()) end,
         ended_by = case when v_done and (p_task ->> 'by_app')::boolean and v_last.action = 'done' then v_last.asked_by end,
         ended_name = case when not v_done then null when (p_task ->> 'by_app')::boolean and v_last.action = 'done' then v_last.asked_name else nullif(p_task ->> 'completed_by', '') end,
         ended_at = case when v_done then coalesce((p_task ->> 'completed_at')::timestamptz, now()) end
   where id = p_ask;
  return true;
end $$;

-- the task is gone, or was never made: the ask goes on here alone
create or replace function public.lose_ask(p_ask uuid, p_from text[], p_say text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  perform 1 from public.piece_asks where id = p_ask for update;
  update public.piece_ask_tasks set state = 'lost', say = p_say where ask_id = p_ask and state = any (p_from);
  get diagnostics n = row_count;
  if n > 0 then update public.piece_ask_presses set state = 'failed', say = p_say, ended_at = now() where ask_id = p_ask and state in ('waiting', 'working'); end if;
  return n > 0;
end $$;
revoke execute on function public.sent_ask(uuid, text), public.asks_to_read(), public.asks_half_done(), public.claim_ask_task(), public.claim_ask_press(), public.copy_ask(uuid, jsonb, timestamptz, uuid, text, text), public.lose_ask(uuid, text[], text) from public, anon;
grant  execute on function public.sent_ask(uuid, text), public.asks_to_read(), public.asks_half_done(), public.claim_ask_task(), public.claim_ask_press(), public.copy_ask(uuid, jsonb, timestamptz, uuid, text, text), public.lose_ask(uuid, text[], text) to authenticated;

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
    'marks',   exists (select 1 from public.file_marks      where status in ('waiting', 'working')),
    'asks',    exists (select 1 from public.piece_ask_presses where state in ('waiting', 'working')) or (public.asks_word() <> 'off' and exists (select 1 from public.piece_ask_tasks where state = 'waiting'))
  ) end
$$;
revoke execute on function public.helper_look() from public, anon;
grant  execute on function public.helper_look() to authenticated;
notify pgrst, 'reload schema';
