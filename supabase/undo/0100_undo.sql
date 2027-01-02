-- The way back from 0100: agents and the shared sign-in read dev_projects itself again, and the three functions are as 0051, 0041 and 0082 had them.
-- Put the page from before 0100 back first: the one that came with it reads the view. Safe to run more than once.
drop policy if exists "agents read the cleaned copy" on public.dev_projects;
drop policy if exists "land steps stay with the office" on public.changes;
drop policy if exists "the shared sign-in reads no development steps" on public.asana_tasks;
drop policy if exists "the shared sign-in reads listings lines" on public.asana_writes;
do $$
declare v_not_agent constant text := '(select public.member_role()) <> ''team''';
begin
  drop policy if exists "agents read their own" on public.properties;
  execute 'create policy "agents read their own" on public.properties as restrictive for select to authenticated using (' || v_not_agent || '
    or dev_project_id is not null or id in (select d.house_listing_id from public.dev_projects d)
    or (market = any ((select public.my_markets())::text[]) and coalesce(stage, ''Archived'') not in (''Archived'', ''Off market'', ''Not won'', ''Sold'', ''Rented'')))';
  drop policy if exists "agents read their own photo files" on storage.objects;
  execute 'create policy "agents read their own photo files" on storage.objects as restrictive for select to authenticated using (bucket_id <> ''property-photos'' or ' || v_not_agent || '
    or split_part(name, ''/'', 1) in (select p.id::text from public.properties p union all select q.id::text from public.pitches q union all select d.id::text from public.dev_projects d))';
end $$;
create or replace function public.save_job(p_table text, p_id uuid, p_version integer,
                                           p_set jsonb, p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_role    text;
  v_name    text;
  v_allowed text[];
  v_owner   text;
  v_key     text;
  v_val     jsonb;
  v_chg     jsonb;
  v_sets    text[] := '{}';
  v_cur     public.properties%rowtype;
  v_snap    jsonb;
  v_to      text;
  v_row     jsonb;
  v_set     jsonb := coalesce(p_set, '{}'::jsonb);
  v_changes jsonb := coalesce(p_changes, '[]'::jsonb);
begin
  if p_table = 'properties' then
    v_allowed := array['core', 'extras', 'details_doc', 'photo_hero', 'photo_order', 'stage'];
    v_owner := 'property_id';
  elsif p_table = 'pitches' then
    v_allowed := array['core'];
    v_owner := 'pitch_id';
  elsif p_table = 'dev_projects' then
    v_allowed := array['milestones', 'archived', 'facts', 'status'];   -- 0036: facts and status, the owner's alone
    v_owner := 'dev_project_id';
  else
    raise exception 'bad table';
  end if;

  select role, name into v_role, v_name from public.members where user_id = auth.uid() and active;
  if v_role is null then raise exception 'not allowed'; end if;

  if v_role in ('admin', 'ops') or (p_table <> 'properties' and v_role in ('marketing', 'team')) then
    -- an admin or an ops manager (0020) writes a listing's facts (core) and notes; marketing and team
    -- keep 0021's rights on a pitch (decision 43 names facts on deals only); the stage, photos, the
    -- details doc and a development's milestones stay the owner's
    if p_table = 'dev_projects' and v_set <> '{}'::jsonb then raise exception 'not allowed'; end if;
    for v_key in select jsonb_object_keys(v_set) loop
      if v_key <> 'core' then raise exception 'not allowed'; end if;
    end loop;
    -- 0051: an ops manager changes the facts of listings in their own markets only (a null on either side means no); a plain note is as it was
    if v_role = 'ops' and p_table = 'properties'
       and (v_set <> '{}'::jsonb or exists (select 1 from jsonb_array_elements(v_changes) c where jsonb_typeof(c) <> 'object' or c ?| array['field', 'old_value', 'new_value', 'no_rebuild']))
       and not exists (select 1 from public.members m, public.properties p where m.user_id = auth.uid() and p.id = p_id and (p.market = any (m.markets)) is true) then
      raise exception 'not allowed';
    end if;
  elsif v_role <> 'owner' then
    -- anyone else (marketing and team on a listing, the shared sign-in): a note only (no fact, no field, no values)
    if v_set <> '{}'::jsonb then raise exception 'not allowed'; end if;
    for v_chg in select * from jsonb_array_elements(v_changes) loop
      if jsonb_typeof(v_chg) <> 'object'
         or coalesce(btrim(v_chg ->> 'note'), '') = ''
         or v_chg ?| array['field', 'old_value', 'new_value', 'no_rebuild'] then
        raise exception 'not allowed';
      end if;
    end loop;
  end if;

  for v_key in select jsonb_object_keys(v_set) loop
    if not (v_key = any (v_allowed)) then raise exception 'bad key %', v_key; end if;
  end loop;

  if v_set <> '{}'::jsonb then
    -- the row as the page loaded it, before any other rule: a stale save is a conflict
    execute format('select to_jsonb(t) from public.%I t where id = $1 and version = $2', p_table)
      into v_row using p_id, p_version;
    if v_row is null then
      raise exception 'conflict' using errcode = 'P0001';
    end if;

    for v_key, v_val in select * from jsonb_each(v_set) loop
      if p_table = 'properties' and v_key = 'stage' then
        select * into v_cur from public.properties where id = p_id;
        v_to := v_val #>> '{}';
        v_snap := coalesce(v_cur.asana, '{}'::jsonb);
        if v_to = 'Archived' then
          v_sets := v_sets || format('stage = %L, stage_source = %L', 'Archived', 'Matt');
        elsif v_cur.stage = 'Archived'
              and v_to = coalesce(nullif(v_snap ->> 'stageFromStatus', ''), nullif(v_snap ->> 'stageFromSection', ''), 'Prep') then
          v_sets := v_sets || format('stage = %L, stage_source = %L', v_to, 'Asana');
        else
          raise exception 'bad stage %', v_to;
        end if;
      elsif p_table = 'dev_projects' and v_key = 'archived' then
        -- 0018: true archives the development (now), false brings it back
        if jsonb_typeof(v_val) <> 'boolean' then raise exception 'bad archived'; end if;
        v_sets := v_sets || case when (v_val #>> '{}')::boolean then 'archived_at = now()' else 'archived_at = null' end;
      else
        v_sets := v_sets || format('%I = (jsonb_populate_record(null::public.%I, jsonb_build_object(%L, %L::jsonb))).%I',
                                   v_key, p_table, v_key, v_val::text, v_key);
      end if;
    end loop;

    execute format('update public.%I t set %s where id = $1 and version = $2 returning to_jsonb(t)',
                   p_table, array_to_string(v_sets, ', '))
      into v_row using p_id, p_version;
    if v_row is null then
      raise exception 'conflict' using errcode = 'P0001';
    end if;
  else
    execute format('select to_jsonb(t) from public.%I t where id = $1', p_table) into v_row using p_id;
    if v_row is null then raise exception 'conflict' using errcode = 'P0001'; end if;
  end if;

  for v_chg in select * from jsonb_array_elements(v_changes) loop
    -- who: the page's name for them, else the signed-in member's (0021)
    execute format('insert into public.changes (%I, field, old_value, new_value, note, asked_by, no_rebuild, source, user_id)
                    values ($1, $2, $3, $4, $5, $6, $7, ''Matt'', $8)', v_owner)
      using p_id, v_chg ->> 'field', v_chg -> 'old_value', v_chg -> 'new_value', v_chg ->> 'note',
            coalesce(v_chg ->> 'asked_by', v_name), coalesce((v_chg ->> 'no_rebuild')::boolean, false), auth.uid();
    -- "Typo, no rebuild" (0009, S16; 0010 for a pitch's pieces too): the printed pieces take the
    -- new value, so none goes stale
    if p_table in ('properties', 'pitches') and coalesce((v_chg ->> 'no_rebuild')::boolean, false)
       and coalesce(v_chg ->> 'field', '') <> '' then
      execute format('update public.documents
                         set built_from = jsonb_set(built_from, array[''facts'', $2], coalesce($3, ''null''::jsonb))
                       where %I = $1 and built_from -> ''facts'' ? $2', v_owner)
        using p_id, v_chg ->> 'field', v_chg -> 'new_value';
    end if;
  end loop;

  return v_row;
end $$;

create or replace function public.site_board() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_role  text := public.member_role();
  v_mk    text[];
  v_read  timestamptz;
  v_devs  jsonb;
begin
  if auth.uid() is null or v_role is null or v_role not in ('site', 'owner', 'admin', 'ops') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select m.markets into v_mk from public.members m where m.user_id = auth.uid() and m.active;

  -- one value for the whole answer: the newest finished read of the Asana schedules
  select max(s.finished_at) into v_read from public.sync_runs s where s.kind = 'asana' and s.ok;

  select coalesce(jsonb_agg(jsonb_build_object(
      'slug', d.slug, 'label', d.label, 'market', d.market, 'town', coalesce(d.facts ->> 'town', ''),
      'tasks', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'name', t -> 'name', 'section', t -> 'section',
                 -- true when another task names this one as its parent (decided before the money filter)
                 'parent', exists (select 1 from jsonb_array_elements(tl.tasks) o
                                    where jsonb_typeof(o) = 'object' and t ->> 'gid' is not null and o ->> 'parentGid' = t ->> 'gid'),
                 'startOn', t -> 'startOn', 'dueOn', t -> 'dueOn', 'completed', t -> 'completed',
                 'completedAt', t -> 'completedAt', 'milestone', t -> 'milestone')), '[]'::jsonb)
          from (select case when jsonb_typeof(d.schedule -> 'tasks') = 'array' then d.schedule -> 'tasks' else '[]'::jsonb end as tasks) tl,
               jsonb_array_elements(tl.tasks) t
         where jsonb_typeof(t) = 'object'
           -- money words as whole words ("Drawings", "feet", "Wire the panel" and "Commissioning" stay), a dollar sign, and figures written 12,500 or 250k.
           -- This is a guard, not a guarantee: a task worded another way gets through, and the list is widened when one is seen.
           and (coalesce(t ->> 'name', '') || ' ' || coalesce(t ->> 'section', '')) !~*
               '(\m(pay\w*|paid|bank\w*|draws?|loans?|lend\w*|invoic\w*|deposits?|pric\w*|costs?|budgets?|fees?|escrow|mortgage|retainer|liens?|wire transfers?|financ\w*|refund\w*|reimburs\w*|commissions?)\M|\$|\m\d{1,3}(,\d{3})+\M|\m\d+(\.\d+)?[km]\M)'
      )
    ) order by d.label, d.id), '[]'::jsonb)
    into v_devs
    from public.dev_projects d
   where d.archived_at is null and d.status = 'active'
     and (v_role in ('owner', 'admin') or d.market = any (v_mk));

  return jsonb_build_object('read_at', v_read, 'developments', v_devs);
end $$;

create or replace function public.ask_dev(p_kind text, p_dev uuid, p_gid text, p_value jsonb, p_seen jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role text; v_name text; v_market text; v_label text; v_key text; v_homes int; v_lot int; v_row jsonb; v_word text; v_gid text; v_dev uuid;
  v_value jsonb := coalesce(p_value, '{}'::jsonb); v_seen jsonb := p_seen; v_step jsonb; v_d public.dev_projects%rowtype; v_l public.dev_pipeline%rowtype;
  v_start date; v_due date; v_tasks jsonb; v_street text;
  v_sections text[] := array['Imminent', 'Active', 'DD/Approvals', 'Pause', 'Closed', 'Graveyard']; v_keys text[];
begin
  select role, name into v_role, v_name from public.members where user_id = auth.uid() and active;
  if v_role is null or v_role not in ('owner', 'admin', 'ops') then raise exception 'not allowed'; end if;
  v_keys := case p_kind when 'dates' then array['start', 'due'] when 'step' then array['name', 'parentGid', 'section', 'start', 'due'] when 'house' then array['lot']
                        when 'line' then array['section', 'est', 'units'] when 'newline' then array['name', 'state', 'town', 'units', 'est', 'section'] end;
  if v_keys is null or jsonb_typeof(v_value) <> 'object' or exists (select 1 from jsonb_object_keys(v_value) k where k <> all (v_keys)) then raise exception 'bad value'; end if;

  -- whose it is: the market comes from the row, never from the page
  if p_kind in ('dates', 'step', 'house') then
    select * into v_d from public.dev_projects where id = p_dev;
    if v_d.id is null then raise exception 'not this'; end if;
    v_market := v_d.market; v_dev := v_d.id;
  elsif p_kind = 'line' then
    select * into v_l from public.dev_pipeline where asana_gid = p_gid;
    if v_l.asana_gid is null or v_l.gone_at is not null or v_l.state is null then raise exception 'not this'; end if;
    v_market := v_l.state; v_dev := v_l.dev_project_id;
  else
    v_market := v_value ->> 'state';
    if v_market is null or v_market not in ('NJ', 'FL') then raise exception 'bad value'; end if;
  end if;
  if not public.may_start_dev(v_market) then raise exception 'not your market'; end if;
  select detail into v_word from public.sync_state where kind = 'dev-asks' and ok and detail like 'on:%' and checked_at > now() - interval '15 minutes';
  if v_word is null or ((p_kind || ':' || v_market) = any (string_to_array(substr(v_word, 4), ','))) is not true then raise exception 'switched off'; end if;

  if p_kind in ('dates', 'step') then
    if v_d.archived_at is not null or coalesce(v_d.asana_project_gid, '') = '' then raise exception 'not this'; end if;
    v_tasks := coalesce(v_d.schedule -> 'tasks', '[]'::jsonb);
    v_start := public.dev_ask_day(v_value -> 'start'); v_due := public.dev_ask_day(v_value -> 'due');
    if v_start is not null and (v_due is null or v_start > v_due) then raise exception 'bad value'; end if;
    v_value := v_value || jsonb_build_object('start', v_start, 'due', v_due);
  end if;

  if p_kind = 'dates' then
    select t into v_step from jsonb_array_elements(v_tasks) t where t ->> 'gid' = p_gid limit 1;
    if v_step is null or btrim(coalesce(v_step ->> 'name', '')) = '' or coalesce((v_step ->> 'completed')::boolean, false)
       or exists (select 1 from jsonb_array_elements(v_tasks) t where t ->> 'parentGid' = p_gid) then raise exception 'not this'; end if;
    if coalesce((v_step ->> 'milestone')::boolean, false) and v_start is not null then raise exception 'bad value'; end if;
    if jsonb_typeof(v_seen) is distinct from 'object' then raise exception 'bad value'; end if;
    v_seen := jsonb_build_object('start', public.dev_ask_day(v_seen -> 'start'), 'due', public.dev_ask_day(v_seen -> 'due'));
    v_gid := p_gid; v_label := v_step ->> 'name'; v_key := 'dates:' || p_gid;

  elsif p_kind = 'step' then
    v_label := btrim(regexp_replace(coalesce(v_value ->> 'name', ''), '\s+', ' ', 'g'));
    if jsonb_typeof(v_value -> 'name') is distinct from 'string' or v_label = '' or length(v_label) > 200 then raise exception 'bad value'; end if;
    if (coalesce(v_value ->> 'parentGid', '') = '') = (coalesce(v_value ->> 'section', '') = '') then raise exception 'bad value'; end if;
    if coalesce(v_value ->> 'parentGid', '') <> '' then
      if not exists (select 1 from jsonb_array_elements(v_tasks) t where t ->> 'gid' = v_value ->> 'parentGid' and t ->> 'parentGid' is null)
         or not exists (select 1 from jsonb_array_elements(v_tasks) t where t ->> 'parentGid' = v_value ->> 'parentGid') then raise exception 'not this'; end if;
    elsif not exists (select 1 from jsonb_array_elements(v_tasks) t where t ->> 'section' = v_value ->> 'section') then raise exception 'not this'; end if;
    v_value := jsonb_strip_nulls(v_value || jsonb_build_object('name', v_label)); v_seen := null; v_key := 'step:' || p_dev || ':' || lower(v_label);

  elsif p_kind = 'house' then
    if v_d.archived_at is not null or v_market <> 'NJ' or (v_d.facts ->> 'kind') is distinct from 'sfh' then raise exception 'not this'; end if;
    -- how many homes: the development's own facts, else the ones from before the form (HOMES in assets/js/workspace-data.js)
    v_homes := case when v_d.facts ->> 'homes' in ('1', '2') then (v_d.facts ->> 'homes')::int when v_d.slug in ('304-union-ln', '405-old-bridge-rd', '315-foreman-ave') then 2 else 1 end;
    if v_value ->> 'lot' is not null and (jsonb_typeof(v_value -> 'lot') <> 'number' or v_value ->> 'lot' not in ('1', '2')) then raise exception 'bad value'; end if;
    v_lot := (v_value ->> 'lot')::int;
    if (v_homes = 2) <> (v_lot is not null) then raise exception 'not this'; end if;
    if exists (select 1 from public.properties p where (p.dev_project_id = v_d.id or p.id = v_d.house_listing_id) and p.side is distinct from 'buy' and p.stage is distinct from 'Archived'
                 and (v_lot is null or (p.id = v_d.house_listing_id and v_lot = 1)
                      or (p.id is distinct from v_d.house_listing_id and regexp_replace(lower(btrim(coalesce(p.core ->> 'unit', ''))), '^house\s+', '') = v_lot::text))) then raise exception 'not this'; end if;
    v_street := btrim(coalesce(nullif(btrim(v_d.facts ->> 'address'), ''), v_d.label));
    if v_street !~ '^\d' then raise exception 'not this'; end if;
    v_value := jsonb_build_object('lot', v_lot, 'address', v_street, 'town', nullif(btrim(coalesce(v_d.facts ->> 'town', '')), ''));
    v_label := v_street || coalesce(' (House ' || v_lot || ')', ''); v_seen := null; v_key := 'house:' || p_dev || ':' || coalesce(v_lot, 0);

  else
    if v_value ? 'section' and (jsonb_typeof(v_value -> 'section') <> 'string' or (v_value ->> 'section') <> all (v_sections)) then raise exception 'bad value'; end if;
    if v_value ? 'units' and jsonb_typeof(v_value -> 'units') <> 'null' then
      if jsonb_typeof(v_value -> 'units') <> 'number' or v_value ->> 'units' !~ '^\d{1,4}$' or (v_value ->> 'units')::int not between 1 and 2000 then raise exception 'bad value'; end if;
    end if;
    if v_value ? 'est' then v_value := v_value || jsonb_build_object('est', public.dev_ask_day(v_value -> 'est')); end if;
    if p_kind = 'line' then
      if v_value = '{}'::jsonb or jsonb_typeof(v_seen) is distinct from 'object' or exists (select 1 from jsonb_object_keys(v_value) k where not v_seen ? k) then raise exception 'bad value'; end if;
      v_seen := (select jsonb_object_agg(k, v_seen -> k) from jsonb_object_keys(v_value) k);
      v_gid := p_gid; v_label := coalesce(nullif(btrim(v_l.name), ''), 'A pipeline line'); v_key := 'line:' || p_gid;
    else
      v_label := btrim(regexp_replace(coalesce(v_value ->> 'name', ''), '\s+', ' ', 'g'));
      if jsonb_typeof(v_value -> 'name') is distinct from 'string' or v_label = '' or length(v_label) > 200 or not v_value ? 'section' or length(coalesce(v_value ->> 'town', '')) > 80 then raise exception 'bad value'; end if;
      v_value := jsonb_strip_nulls(v_value || jsonb_build_object('name', v_label)); v_seen := null; v_key := 'newline:' || v_market || ':' || lower(v_label);
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('dev-asks:' || v_key)); perform pg_advisory_xact_lock(hashtext('dev-asks-by:' || v_name));
  if exists (select 1 from public.dev_asks a where a.status in ('waiting', 'working') and a.asked_at > now() - interval '10 minutes' and a.kind = p_kind and a.market = v_market
               and case when p_kind in ('dates', 'line') then a.task_gid = v_gid when p_kind = 'newline' then lower(a.label) = lower(v_label) and (coalesce(btrim(a.value ->> 'town'), '') = '' or coalesce(btrim(v_value ->> 'town'), '') = '' or lower(btrim(a.value ->> 'town')) = lower(btrim(v_value ->> 'town')))
                        else a.dev_project_id = v_dev and lower(a.label) = lower(v_label) end) then raise exception 'busy'; end if;
  if (select count(*) from public.dev_asks where asked_by = v_name and asked_at > now() - interval '1 hour') >= 20 then raise exception 'too many'; end if;
  insert into public.dev_asks as a (kind, market, dev_project_id, task_gid, label, value, seen, asked_by)
    values (p_kind, v_market, v_dev, v_gid, v_label, v_value, v_seen, v_name) returning to_jsonb(a) into v_row;
  return v_row;
end $$;

drop view if exists public.dev_projects_seen;
drop function if exists public.dev_keys();
drop function if exists public.dev_lines_seen();
drop function if exists public.seen_scan(jsonb);
drop function if exists public.seen_match(jsonb);
drop function if exists public.seen_overview(jsonb,text[]);
drop function if exists public.seen_next(jsonb,jsonb,text[],text[]);
drop function if exists public.seen_milestones(jsonb,text[],text[],text[]);
drop function if exists public.names_land(jsonb,text[],text[],text[]);
drop function if exists public.seen_schedule(jsonb,text[]);
drop function if exists public.texts(jsonb);
drop function if exists public.company_steps(jsonb);
drop function if exists public.land_steps(jsonb);
drop function if exists public.hidden_steps(jsonb);
drop function if exists public.step_lines(jsonb);
drop function if exists public.usual_section(text);
drop function if exists public.company_words(text);
drop function if exists public.land_words(text);
