-- ============================================================
-- 0089: A COMMENT IN ASANA AND WHO HAS A TASK, SAVED FROM THE LISTING'S PAGE (the number is taken again just before it goes live)
--
--   ask_assign(listing, step, from, to)   one asana_writes row (field 'assign', value { from, to }, Asana account ids, null for nobody) for the
--                                         desktop app to give a listing's task, or one step of its checklist (step null = the listing's task).
--   ask_comment(listing, text)            one asana_writes row (field 'comment', value { text, print }) for the desktop app to post on the
--                                         listing's task. The text has the writer's name in front unless the owner wrote it; print is its sha-256.
--   The rules and the sentences are assets/js/talk-fix.js (helper/talk-write.js sends); this holds an SQL copy of who, which listings, who can be
--   picked and what a comment may be. A person presses, every time.
--
--   asked_uid   the sign-in that asked, filled by these two functions alone (a row's is never changed afterwards).
--   asana_users the team's Asana accounts, written by the desktop app once a day.
--   A comment's text is kept only while it waits: the moment its row is anything else, whoever changed it, the value keeps print alone.
--   A comment's row is read by its writer, the owner, admins and the desktop app, by nobody else.
--   Neither kind waits for another, and nothing waits for them (they are not in one_ask_at_a_time).
--
-- Needs 0051 and 0084. Safe to run more than once. Back up first (node helper/backup.js).
-- The way back: supabase/undo/0089_undo.sql.
-- ============================================================
alter table public.asana_writes add column if not exists asked_uid uuid;

create table if not exists public.asana_users (
  gid     text primary key,
  name    text not null,
  short   text,                   -- the part of the address before the @, only where two accounts have one name
  seen_at timestamptz not null
);
comment on table public.asana_users is 'The team''s Asana accounts (0089), written by the desktop app once a day.';
alter table public.asana_users enable row level security;
drop policy if exists "members read asana users" on public.asana_users;
drop policy if exists "helper writes asana users" on public.asana_users;
create policy "members read asana users" on public.asana_users for select to authenticated using ((select public.is_member()));
create policy "helper writes asana users" on public.asana_users for all to authenticated
  using (public.member_role() = 'helper') with check (public.member_role() = 'helper');

-- a comment's text goes as soon as the row stops waiting or being sent; a row keeps its kind and who asked
create or replace function public.forget_comment_text() returns trigger
language plpgsql set search_path = public as $$
declare v_print jsonb;
begin
  if tg_op = 'UPDATE' then
    new.asked_uid := old.asked_uid;
    if old.field = 'comment' or new.field = 'comment' then new.field := old.field; end if;
    v_print := old.value -> 'print';
  end if;
  if new.field = 'comment' and new.status not in ('waiting', 'working') then
    new.value := jsonb_strip_nulls(jsonb_build_object('print', coalesce(v_print, new.value -> 'print')));
  end if;
  return new;
end $$;
revoke execute on function public.forget_comment_text() from public, anon, authenticated;
drop trigger if exists forget_comment_text on public.asana_writes;
create trigger forget_comment_text before insert or update on public.asana_writes for each row execute function public.forget_comment_text();

create or replace function public.may_read_comment(p_asked uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from public.members where user_id = auth.uid() and active and (role in ('owner', 'admin', 'helper') or user_id = p_asked));
end $$;
revoke execute on function public.may_read_comment(uuid) from public, anon;
grant  execute on function public.may_read_comment(uuid) to authenticated;
drop policy if exists "comments stay with their writer" on public.asana_writes;
create policy "comments stay with their writer" on public.asana_writes as restrictive for select to authenticated
  using (field <> 'comment' or public.may_read_comment(asked_uid));

create or replace function public.ask_assign(p_property uuid, p_step text, p_from text, p_to text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role    text;
  v_name    text;
  v_markets text[];
  v_p       public.properties%rowtype;
  v_a       jsonb;
  v_step    jsonb;
  v_gid     text;
  v_from    text := nullif(p_from, '');
  v_to      text := nullif(p_to, '');
  v_key     text := case when p_step is null then 'assigneeGid' else 'whoGid' end;
  v_at      jsonb;
  v_detail  text;
  v_row     jsonb;
begin
  -- 1. who
  select role, name, markets into v_role, v_name, v_markets from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;

  -- 2. which listings (talk-fix.js: fits). Our own purchases pass
  select * into v_p from public.properties where id = p_property;
  v_a := v_p.asana;
  if v_p.id is null or coalesce(v_p.market, '') = '' or coalesce(v_p.stage, 'Archived') in ('', 'Archived') or coalesce(v_p.asana_gid, '') = ''
     or (v_a ->> 'gid') is distinct from v_p.asana_gid
     or coalesce(v_a ->> 'gone', '') not in ('', 'false') or coalesce(v_a ->> 'completed', '') not in ('', 'false')
     or coalesce(v_a ->> 'name', '') ~* '\[\s*duplicate\s*\]'
     or coalesce(nullif(v_a ->> 'section', ''), case when v_p.dev_project_id is not null and v_p.stage = 'Prep' then 'TJ New Dev' end, '') ~* 'TJ New Dev' then
    raise exception 'not this listing';
  end if;
  if v_role = 'ops' and (v_p.market = any (v_markets)) is not true then raise exception 'not your market'; end if;
  if v_to is not distinct from v_from then raise exception 'bad value'; end if;

  -- 3. a step: in this listing's checklist, open, not an approval or in another project, and read since account ids were kept
  if p_step is null then
    v_gid := v_p.asana_gid;
    v_at := v_a;
  else
    select s into v_step from jsonb_array_elements(case when jsonb_typeof(v_a -> 'checklist') = 'array' then v_a -> 'checklist' else '[]'::jsonb end) b,
      jsonb_array_elements(case when jsonb_typeof(b -> 'steps') = 'array' then b -> 'steps' else '[]'::jsonb end) s where s ->> 'gid' = p_step limit 1;
    if v_step is null or p_step = '' or coalesce(v_step ->> 'done', '') not in ('', 'false') or coalesce(v_step ->> 'fixed', '') not in ('', 'false') or not v_step ? 'whoGid' then
      raise exception 'not this step';
    end if;
    v_gid := p_step;
    v_at := v_step;
  end if;

  -- 4. who can be picked (talk-fix.js: people): seen within three days of the newest account seen. Nobody always can
  if v_to is not null and not exists (select 1 from public.asana_users u where u.gid = v_to and u.name <> ''
       and u.seen_at > (select max(seen_at) from public.asana_users where gid <> '' and name <> '') - interval '72 hours') then
    raise exception 'not this person';
  end if;

  -- 5. the switch: on for this market, and heard from in the last 15 minutes
  select detail into v_detail from public.sync_state
   where kind = 'assign-write' and ok and detail like 'on:%' and checked_at > now() - interval '15 minutes';
  if v_detail is null or (v_p.market = any (string_to_array(substr(v_detail, 4), ','))) is not true then raise exception 'switched off'; end if;

  -- 6. one at a time for one task
  perform pg_advisory_xact_lock(hashtext('assign:' || v_gid));
  if exists (select 1 from public.asana_writes where field = 'assign' and task_gid = v_gid and status in ('waiting', 'working') and asked_at > now() - interval '10 minutes') then
    raise exception 'busy';
  end if;

  -- 7. `from` is who our copy says has it, or who a change saved here in the last ten minutes gave it to
  if not v_at ? v_key then raise exception 'changed'; end if;
  if nullif(v_at ->> v_key, '') is distinct from v_from and not exists (select 1 from public.asana_writes where field = 'assign' and task_gid = v_gid and status = 'done'
       and coalesce(done_at, asked_at) > now() - interval '10 minutes' and jsonb_typeof(value) = 'object' and value ? 'to' and nullif(value ->> 'to', '') is not distinct from v_from) then
    raise exception 'changed';
  end if;

  -- 8. thirty an hour for one person
  if (select count(*) from public.asana_writes where field = 'assign' and asked_uid = auth.uid() and asked_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many';
  end if;

  insert into public.asana_writes as w (property_id, change_id, task_gid, field, asana_field, value, asked_by, asked_uid)
    values (p_property, null, v_gid, 'assign', case when p_step is null then 'Assignee' else coalesce(v_step ->> 'name', '') end,
      jsonb_build_object('from', v_from, 'to', v_to), v_name, auth.uid())
    returning to_jsonb(w) into v_row;
  return v_row;
end $$;
revoke execute on function public.ask_assign(uuid, text, text, text) from public, anon;
grant  execute on function public.ask_assign(uuid, text, text, text) to authenticated;

create or replace function public.ask_comment(p_property uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c_edge    constant text := E' \t\n\u00a0\u200b\ufeff';   -- talk-fix.js trims the same six
  v_role    text;
  v_name    text;
  v_markets text[];
  v_p       public.properties%rowtype;
  v_a       jsonb;
  v_text    text;
  v_link    text[];
  v_print   text;
  v_detail  text;
  v_row     jsonb;
begin
  -- 1. who
  select role, name, markets into v_role, v_name, v_markets from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;

  -- 2. which listings (talk-fix.js: fits). Our own purchases pass
  select * into v_p from public.properties where id = p_property;
  v_a := v_p.asana;
  if v_p.id is null or coalesce(v_p.market, '') = '' or coalesce(v_p.stage, 'Archived') in ('', 'Archived') or coalesce(v_p.asana_gid, '') = ''
     or (v_a ->> 'gid') is distinct from v_p.asana_gid
     or coalesce(v_a ->> 'gone', '') not in ('', 'false') or coalesce(v_a ->> 'completed', '') not in ('', 'false')
     or coalesce(v_a ->> 'name', '') ~* '\[\s*duplicate\s*\]'
     or coalesce(nullif(v_a ->> 'section', ''), case when v_p.dev_project_id is not null and v_p.stage = 'Prep' then 'TJ New Dev' end, '') ~* 'TJ New Dev' then
    raise exception 'not this listing';
  end if;
  if v_role = 'ops' and (v_p.market = any (v_markets)) is not true then raise exception 'not your market'; end if;

  -- 3. the text (talk-fix.js: clean, read): one kind of line end, trimmed, 1 to 1,000 characters
  v_text := btrim(replace(replace(coalesce(p_text, ''), E'\r\n', E'\n'), E'\r', E'\n'), c_edge);
  if v_text = '' or char_length(v_text) > 1000 then raise exception 'bad comment'; end if;
  -- from Asana, only a link to a task or a project (talk-fix.js: badLink): a link to a person may tag them
  for v_link in select regexp_matches(v_text, E'[aA][pP][pP]\\.[aA][sS][aA][nN][aA]\\.[cC][oO][mM]([^] \t\n<>"'')]*)', 'g') loop
    if v_link[1] !~ E'^/(0/[0-9]+/[0-9]+(/f)?|1/[0-9]+/(project/[0-9]+(/task/[0-9]+)?|task/[0-9]+))/?([?#][^\u2028\u2029]*)?[.,;:!?]*$' then
      raise exception 'bad comment';
    end if;
  end loop;
  if v_role <> 'owner' then v_text := v_name || ' (from the workspace): ' || v_text; end if;
  v_print := encode(sha256(convert_to(v_text, 'UTF8')), 'hex');

  -- 4. the switch: on for this market, and heard from in the last 15 minutes
  select detail into v_detail from public.sync_state
   where kind = 'comment-write' and ok and detail like 'on:%' and checked_at > now() - interval '15 minutes';
  if v_detail is null or (v_p.market = any (string_to_array(substr(v_detail, 4), ','))) is not true then raise exception 'switched off'; end if;

  -- 5. not the same one twice in ten minutes: waiting, being sent, sent, or "nobody knows". Any other failure sent nothing
  perform pg_advisory_xact_lock(hashtext('comment:' || p_property::text || ':' || auth.uid()::text));
  if exists (select 1 from public.asana_writes where property_id = p_property and field = 'comment' and asked_uid = auth.uid() and value ->> 'print' = v_print
       and asked_at > now() - interval '10 minutes'
       and (status in ('waiting', 'working', 'done') or rtrim(coalesce(error, ''), E'. \t\n') in ('Asana did not answer. Check Asana', 'it took too long. Check Asana'))) then
    raise exception 'just sent';
  end if;

  -- 6. thirty an hour for one person
  if (select count(*) from public.asana_writes where field = 'comment' and asked_uid = auth.uid() and asked_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many';
  end if;

  insert into public.asana_writes as w (property_id, change_id, task_gid, field, asana_field, value, asked_by, asked_uid)
    values (p_property, null, v_p.asana_gid, 'comment', 'Comment', jsonb_build_object('text', v_text, 'print', v_print), v_name, auth.uid())
    returning to_jsonb(w) into v_row;
  return v_row;
end $$;
revoke execute on function public.ask_comment(uuid, text) from public, anon;
grant  execute on function public.ask_comment(uuid, text) to authenticated;
notify pgrst, 'reload schema';
