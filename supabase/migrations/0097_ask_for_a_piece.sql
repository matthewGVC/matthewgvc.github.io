-- ============================================================
-- 0097 (a placeholder until go-live): ASK FOR A PIECE, AND SHOWSHEETS MADE BY OPS (Matt, 2026-12-31: "I'll allow showsheets to ops for now")
--
--   may_make_piece(listing, pitch, tool)   who may have the app make a piece: the owner, and an ops manager for a showsheet of a live listing
--                    in their own markets, with a Drive folder of its own. In place of may_ask_piece() in the insert rule.
--   may_make_piece_for(request)            the app asks again when it picks a request up: it may have waited for days
--   piece_request_age(request)             how many seconds ago it was pressed: the app leaves alone what was saved in that folder since
--   piece_requests.seen                    the files the person was told would move to Archive, sent as [{id, name}] and kept as [{id}]: everyone on the team
--                    can read a request, and a file's name is for those who can open the folder. Required from anyone but the owner;
--                    emptied when the request ends. 30 requests a day a person, the owner apart
--   piece_asks       what people ask a person for: a piece, or a change to one. Never deleted by the site
--   ask_piece(), work_piece_ask()          the only ways in: asking; take, give back, done, can't do, cancel
--   asks_of(listing, pitch, development)   a job's asks, for whoever may ask on that job
--
-- Needs 0058 and the add-files migration (file_mark_list). Safe to run more than once. The way back is supabase/undo/0097_undo.sql, once the
-- pages and the app are back.
-- ============================================================

-- ---------- A. a showsheet made by ops ----------
create or replace function public.may_make_piece_as(p_user uuid, p_property uuid, p_pitch uuid, p_tool text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select m.role = 'owner' or (m.role = 'ops' and p_tool = 'showsheet' and p_pitch is null and exists (
      select 1 from public.properties p
       where p.id = p_property and p.market = any (case when cardinality(m.markets) > 0 then m.markets else array[m.market] end)
         and p.side is distinct from 'buy' and coalesce(p.stage, 'Archived') not in ('Archived', 'Sold', 'Rented', 'Off market')
         and coalesce(btrim(p.drive_folder), '') <> ''
         -- a folder another live listing shares: as in mark_files()
         and not exists (select 1 from public.properties o where o.id <> p.id and o.side is distinct from 'buy' and o.stage not in ('Archived', 'Sold', 'Rented', 'Off market')
                           and lower(btrim(replace(o.drive_folder, '\', '/'), '/ ')) = lower(btrim(replace(p.drive_folder, '\', '/'), '/ ')))))
    from public.members m where m.user_id = p_user and m.active), false)
$$;
revoke execute on function public.may_make_piece_as(uuid, uuid, uuid, text) from public, anon, authenticated;
create or replace function public.may_make_piece(p_property uuid, p_pitch uuid, p_tool text) returns boolean
language sql stable security definer set search_path = public as $$ select public.may_make_piece_as(auth.uid(), p_property, p_pitch, p_tool) $$;
revoke execute on function public.may_make_piece(uuid, uuid, text) from public, anon;
grant  execute on function public.may_make_piece(uuid, uuid, text) to authenticated;
create or replace function public.may_make_piece_for(p_request uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  return coalesce((select public.may_make_piece_as(r.asked_by, r.property_id, r.pitch_id, r.tool) from public.piece_requests r where r.id = p_request), false);
end $$;
revoke execute on function public.may_make_piece_for(uuid) from public, anon;
grant  execute on function public.may_make_piece_for(uuid) to authenticated;

create or replace function public.piece_request_age(p_request uuid) returns double precision
language plpgsql volatile security definer set search_path = public as $$
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  return (select extract(epoch from clock_timestamp() - r.asked_at)::double precision from public.piece_requests r where r.id = p_request);
end $$;
revoke execute on function public.piece_request_age(uuid) from public, anon;
grant  execute on function public.piece_request_age(uuid) to authenticated;

alter table public.piece_requests add column if not exists seen jsonb;
comment on column public.piece_requests.seen is 'The files the person was told would move to Archive, [{id}]: no names, as every member can read a request (0097). Null for the owner, and once the request has ended.';

drop policy if exists "askers add piece requests" on public.piece_requests;
create policy "askers add piece requests" on public.piece_requests for insert to authenticated with check (public.may_make_piece(property_id, pitch_id, tool));

create or replace function public.piece_requests_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- the SQL Editor, a restore
  new.asked_by := auth.uid();
  new.asked_name := (select name from public.members where user_id = auth.uid());
  new.asked_at := now();
  new.status := 'waiting';
  new.started_at := null; new.finished_at := null; new.message := null; new.result := null;
  if public.member_role() is not distinct from 'owner' then new.seen := null; return new; end if;
  if not public.may_make_piece(new.property_id, new.pitch_id, new.tool) then new.seen := null; return new; end if;   -- the insert rule refuses it
  new.seen := public.file_mark_list(new.seen, 200);   -- 'bad value' when it is missing
  new.seen := (select coalesce(jsonb_agg(jsonb_build_object('id', x ->> 'id')), '[]'::jsonb) from jsonb_array_elements(new.seen) x);
  perform pg_advisory_xact_lock(hashtext('piece-requests:' || auth.uid()));
  if (select count(*) from public.piece_requests where asked_by = auth.uid() and asked_at > now() - interval '1 day') >= 30 then raise exception 'too many'; end if;
  return new;
end $$;

create or replace function public.piece_requests_ended() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status in ('done', 'failed') then new.seen := null; end if;
  return new;
end $$;
revoke execute on function public.piece_requests_ended() from public, anon, authenticated;
drop trigger if exists piece_requests_ended on public.piece_requests;
create trigger piece_requests_ended before update on public.piece_requests for each row execute function public.piece_requests_ended();

-- ---------- B. asking a person ----------
create table if not exists public.piece_asks (
  id             uuid primary key,                -- made by the page, so the same press sent twice is one ask
  property_id    uuid references public.properties(id) on delete cascade,
  pitch_id       uuid references public.pitches(id) on delete cascade,
  dev_project_id uuid references public.dev_projects(id) on delete cascade,
  job_name       text not null,
  what           text not null check (what in ('showsheet', 'brochure', 'postcard-listed', 'postcard-sold', 'seller', 'signage', 'floorplan', 'photos', 'video', 'email', 'social', 'other')),
  change         boolean not null default false,
  note           text not null check (length(note) between 1 and 500),
  need_by        date,
  asked_by       uuid references auth.users(id) on delete set null,
  asked_name     text not null,
  asked_at       timestamptz not null default now(),
  status         text not null default 'open' check (status in ('open', 'taken', 'done', 'closed', 'cancelled')),
  taken_by       uuid references auth.users(id) on delete set null,
  taken_name     text,
  taken_at       timestamptz,
  ended_by       uuid references auth.users(id) on delete set null,
  ended_name     text,
  ended_at       timestamptz,
  answer         text check (length(answer) <= 300),
  check (num_nonnulls(property_id, pitch_id, dev_project_id) = 1),
  check (status <> 'closed' or coalesce(answer, '') <> '')
);
create index if not exists piece_asks_listing on public.piece_asks (property_id) where property_id is not null;
create index if not exists piece_asks_pitch   on public.piece_asks (pitch_id) where pitch_id is not null;
create index if not exists piece_asks_dev     on public.piece_asks (dev_project_id) where dev_project_id is not null;
create index if not exists piece_asks_asker   on public.piece_asks (asked_by, asked_at desc);
create index if not exists piece_asks_going   on public.piece_asks (status) where status in ('open', 'taken');
create index if not exists piece_asks_ended   on public.piece_asks (ended_at);
comment on table public.piece_asks is 'What people ask a person for on a job: a piece, or a change to one (0097). Written through ask_piece() and work_piece_ask() only.';

alter table public.piece_asks enable row level security;
revoke all on public.piece_asks from anon, authenticated;
grant select on public.piece_asks to authenticated;
drop policy if exists "asks: marketing all, others their own" on public.piece_asks;
create policy "asks: marketing all, others their own" on public.piece_asks for select to authenticated
  using ((select public.is_member()) and ((select public.member_role()) in ('owner', 'admin', 'marketing', 'helper')
      or (asked_by = (select auth.uid()) and (select public.member_role()) in ('ops', 'team'))));

-- who may ask on a job, and so read its asks: the owner, admin and marketing any; ops in their markets; an agent what 0058 lets them open, or a going development
create or replace function public.may_ask_on(p_property uuid, p_pitch uuid, p_development uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.member_role(); v_all boolean; v_mine text[] := public.my_markets();
begin
  if num_nonnulls(p_property, p_pitch, p_development) <> 1 or v_role is null or v_role not in ('owner', 'admin', 'marketing', 'ops', 'team') then return false; end if;
  v_all := v_role in ('owner', 'admin', 'marketing');
  if p_property is not null then
    return exists (select 1 from public.properties p where p.id = p_property and (v_all or (v_role = 'ops' and p.market = any (v_mine))
      or (v_role = 'team' and (p.dev_project_id is not null or exists (select 1 from public.dev_projects d where d.house_listing_id = p.id)
        or (p.market = any (v_mine) and coalesce(p.stage, 'Archived') not in ('Archived', 'Off market', 'Not won', 'Sold', 'Rented'))))));
  elsif p_pitch is not null then
    return exists (select 1 from public.pitches q where q.id = p_pitch and (v_all or (q.market = any (v_mine) and (v_role = 'ops' or q.outcome = 'open'))));
  end if;
  return exists (select 1 from public.dev_projects d where d.id = p_development
    and (v_all or (v_role = 'ops' and d.market = any (v_mine)) or (v_role = 'team' and d.status = 'active' and d.archived_at is null)));
end $$;
revoke execute on function public.may_ask_on(uuid, uuid, uuid) from public, anon, authenticated;

-- → { ask } or, when the same person has the same thing open on the same job, { already: true, ask }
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
revoke execute on function public.ask_piece(uuid, uuid, uuid, uuid, text, boolean, text, date) from public, anon;
grant  execute on function public.ask_piece(uuid, uuid, uuid, uuid, text, boolean, text, date) to authenticated;

-- take, back, done, close (can't do): the owner and marketing. cancel: the asker. → { ok, ask }; not ok: somebody got there first, and ask is what it is now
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
revoke execute on function public.work_piece_ask(uuid, text, text) from public, anon;
grant  execute on function public.work_piece_ask(uuid, text, text) to authenticated;

-- a listing's page shows the asks of the pitch it was won from too, and of the development whose own house listing it is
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
revoke execute on function public.asks_of(uuid, uuid, uuid) from public, anon;
grant  execute on function public.asks_of(uuid, uuid, uuid) to authenticated;
notify pgrst, 'reload schema';
