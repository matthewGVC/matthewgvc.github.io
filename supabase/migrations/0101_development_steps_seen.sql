-- 0101: a development's steps for buying the land and setting up its company are kept from agents by the database, not only by the pages
-- (Matt, 2026-12-22: "Not for agents"). The same for the shared sign-in, whose pages already hide them. TJ's page no longer lists the company
-- set-up steps: that one is our call, not Matt's.
--   dev_projects        an agent ('team') and the shared sign-in ('shared') can't read the table any more. Everyone else reads it as before.
--   dev_projects_seen   what those two read instead: the same columns, with those steps left out. For everyone else it is the table as it is. Read
--                       only, for everybody. It reads past the table's rules on purpose, so its own "where" decides who gets a row.
--   the history         development lines that name such a step, and the checks' own lines, are kept from the two
--   asana_tasks, asana_writes   the shared sign-in reads no development's tasks, and no line about one
--   save_job (0051), site_board (0041), ask_dev (0082)   each copied, with the one change marked in it
-- The words and the sections are assets/js/who-sees.js's (withoutLand): change both together. scripts/test-dev-seen-db.js holds them to each other.
-- A column added to dev_projects has to be added to the view too: the same test fails until it is.
-- Run before the page that reads the view, and restart the desktop app with the page (it loads who-sees.js). Running it twice is fine; running an older
-- file with one of these again (0005, 0041, 0058, 0073, 0082, or any with save_job, 0007 to 0051) undoes part of it, so run this again after it. The way back: supabase/undo/0101_undo.sql, once the page from before is back.

-- ---------- which steps ----------
-- Speed (timed on live, 2027-01-02): what to hide is worked out once for a development (hidden_steps), and the two rules about words are single expressions
-- with no "set", so Postgres puts them in place. A "set" on them made each call start afresh, and an agent's read took half a second.
-- a step that names the company set-up. \b in the page's rule is the edge of a run of A-Z, 0-9 and _
create or replace function public.land_words(p text) returns boolean
language sql immutable parallel safe as $$
  select coalesce(p, '') ~* '(^|[^a-z0-9_])(llc|hud|bank accounts?|checks)($|[^a-z0-9_])'
$$;

-- a section whose every word is one of the usual ones; any other, and none at all, is not
create or replace function public.usual_section(p text) returns boolean
language sql immutable parallel safe as $$
  select coalesce(lower(p) ~ '^\s*(\d+\s*[.):-]?\s*)?[^a-z0-9]*(planning|zoning|design|construction|post|advisory|asset|generation|ongoing|and)([^a-z0-9]+(planning|zoning|design|construction|post|advisory|asset|generation|ongoing|and))*[^a-z0-9]*$'
              and lower(p) !~ '^\s*(\d+\s*[.):-]?\s*)?[^a-z0-9]*and[^a-z0-9]*$', false)
$$;

-- each step with everything it sits under, nine levels at most: the step, which copy of it (one that is in the project and under a step is read twice),
-- the level, and what stands there. land and usual: the step's own words and section, judged once however many sit under it
drop function if exists public.step_lines(jsonb) cascade;
create or replace function public.step_lines(p_tasks jsonb) returns table (gid text, copy bigint, lvl int, cur text, parent text, name text, section text, land boolean, usual boolean)
language sql immutable parallel safe set search_path = public as $$
  with recursive c as materialized (
    select x ->> 'gid' as gid, n, nullif(x ->> 'parentGid', '') as parent, x ->> 'name' as name, nullif(x ->> 'section', '') as section,
           public.land_words(x ->> 'name') as land, public.usual_section(x ->> 'section') as usual
      from jsonb_array_elements(case when jsonb_typeof(p_tasks) = 'array' then p_tasks else '[]'::jsonb end) with ordinality a(x, n)
     where jsonb_typeof(x) = 'object' and x ->> 'gid' is not null
  ), t as materialized (select distinct on (gid) * from c order by gid, n desc),
  up as (
    select c.gid, c.n as copy, 1 as lvl, c.gid as cur, c.parent, c.name, c.section, c.land, c.usual from c
    union all
    select up.gid, up.copy, up.lvl + 1, t.gid, t.parent, t.name, t.section, t.land, t.usual from up join t on t.gid = up.parent where up.lvl < 9
  )
  select * from up
$$;

-- the steps an agent doesn't see, and the names only those have: buying the land, the company, everything under one, one whose place isn't known, and one whose every part is hidden
create or replace function public.hidden_steps(p_tasks jsonb) returns jsonb
language sql immutable parallel safe set search_path = public as $$
  with recursive l as materialized (select * from public.step_lines(p_tasks)),
  good as materialized (
    select gid, copy from l group by gid, copy
    having not bool_or(land or (section is not null and not usual)) and bool_or(parent is null and usual)
  ), own as materialized (select distinct gid from l where (gid, copy) not in (select gid, copy from good)),   -- any copy of it
  link as materialized (select distinct gid, parent from l where lvl = 1 and parent is not null),
  shown as (   -- from the bottom up: a step with no parts, then what it is under
    select distinct gid from l where gid not in (select gid from own) and gid not in (select parent from link)
    union
    select k.parent from shown s join link k on k.gid = s.gid where k.parent in (select gid from l) and k.parent not in (select gid from own)
  ), gone as materialized (select distinct gid from l where gid not in (select gid from shown))
  select jsonb_build_object('gids', (select coalesce(jsonb_agg(gid order by gid), '[]'::jsonb) from gone), 'shown', (select coalesce(jsonb_agg(gid order by gid), '[]'::jsonb) from (select distinct gid from shown) s), 'names',
         (select coalesce(jsonb_agg(distinct name), '[]'::jsonb) from l where lvl = 1 and name is not null and gid in (select gid from gone)
             and name not in (select o.name from l o where o.lvl = 1 and o.name is not null and o.gid not in (select gid from gone))))
$$;
create or replace function public.texts(p jsonb) returns text[]
language sql immutable parallel safe set search_path = public as $$ select coalesce(array_agg(v), '{}') from jsonb_array_elements_text(p) v $$;
create or replace function public.land_steps(p_tasks jsonb) returns text[]
language sql immutable parallel safe set search_path = public as $$ select public.texts(public.hidden_steps(p_tasks) -> 'gids') $$;

-- the ones about the company alone, for TJ's page: a step or section that names it, and everything under one. Not the HUD (the settlement statement): the
-- step that has the power and the meter taken out names it, and that is site work
create or replace function public.company_words(p text) returns boolean
language sql immutable parallel safe as $$
  select coalesce(p, '') ~* '(^|[^a-z0-9_])(llc|bank accounts?|checks)($|[^a-z0-9_])'
$$;
create or replace function public.company_steps(p_tasks jsonb) returns text[]
language sql immutable parallel safe set search_path = public as $$
  select coalesce(array_agg(distinct gid), '{}') from public.step_lines(p_tasks) where public.company_words(name) or public.company_words(section)
$$;

-- a milestone's entry (or a line of its history) that names a hidden step: by its id, its words, or its name. An Asana id that isn't a step shown today
-- counts too: the step may have been deleted since, and nothing says any more where it sat. One our copy of Asana has as another kind of task (a post, a
-- listing, a marketing task) was never a step, and what it filled still shows: the view and the history below see to that. A step moved out of its project
-- can be stored as one of those later, so the words have to agree: they say "Asana: " and the task, where a step's words name its 🚧 project, or have no "Asana: "
create or replace function public.names_land(p jsonb, p_names text[], p_gids text[], p_shown text[]) returns boolean
language sql immutable parallel safe set search_path = public as $$
  select case when jsonb_typeof(p) is distinct from 'object' then false else
    coalesce(p ->> 'asanaGid' = any (p_gids), false) or coalesce(p ->> 'evidence' = any (p_gids), false) or public.land_words(p ->> 'note')
    or coalesce(p ->> 'asanaGid' ~ '^\d{10,}$' and not (p ->> 'asanaGid' = any (p_shown)), false) or coalesce(p ->> 'evidence' ~ '^\d{10,}$' and not (p ->> 'evidence' = any (p_shown)), false)
    or exists (select 1 from unnest(p_names) x where btrim(x) <> '' and strpos(p ->> 'note', x) > 0) end
$$;

-- ---------- a development's row, cleaned ----------
create or replace function public.seen_schedule(p jsonb, p_gids text[]) returns jsonb
language sql immutable parallel safe set search_path = public as $$
  select case when jsonb_typeof(p -> 'tasks') is distinct from 'array' then p
              when k.n = jsonb_array_length(p -> 'tasks') then p
              else p || jsonb_build_object('tasks', k.left_in, 'hid', true) end
    from (select count(*) as n, coalesce(jsonb_agg(x order by o), '[]'::jsonb) as left_in
            from jsonb_array_elements(case when jsonb_typeof(p -> 'tasks') = 'array' then p -> 'tasks' else '[]'::jsonb end) with ordinality a(x, o)
           where x ->> 'gid' is not null and not (x ->> 'gid' = any (p_gids))) k
$$;

-- the milestones: the land purchase only as done, for its phase. One filled from a hidden step keeps its day, never the step's name or id
create or replace function public.seen_milestones(p jsonb, p_names text[], p_gids text[], p_shown text[]) returns jsonb
language sql immutable parallel safe set search_path = public as $$
  select case when jsonb_typeof(p) is distinct from 'object' then p else
    (select coalesce(jsonb_object_agg(e.key, case when jsonb_typeof(e.value) = 'object' and public.names_land(e.value, p_names, p_gids, p_shown) then e.value - array['note', 'asanaGid', 'evidence'] else e.value end), '{}'::jsonb)
       from jsonb_each(p - 'landClosed') e)
    || case when p #>> '{landClosed,done}' = 'true' then '{"landClosed": {"done": true}}'::jsonb else '{}'::jsonb end end
$$;

-- what comes next, with its early ticks and its moved dates
create or replace function public.seen_next(p jsonb, p_tasks jsonb, p_names text[], p_gids text[]) returns jsonb
language sql immutable parallel safe set search_path = public as $$
  select case when jsonb_typeof(p) is distinct from 'object' then p
              when p ->> 'key' = 'landClosed' or public.land_words(p ->> 'name') or coalesce(p ->> 'name' = any (p_names), false) then null
              -- a hidden step and a shown one with the same name: by its day
              when exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_tasks) = 'array' then p_tasks else '[]'::jsonb end) x
                            where x ->> 'name' = p ->> 'name' and x ->> 'dueOn' = p ->> 'dueOn' having bool_and(x ->> 'gid' = any (p_gids))) then null
              else p
                || case when jsonb_typeof(p -> 'early') = 'array' then jsonb_build_object('early', (select coalesce(jsonb_agg(e order by o), '[]'::jsonb) from jsonb_array_elements(p -> 'early') with ordinality a(e, o)
                     where not (coalesce(e ->> 'key', '') = 'landClosed' or coalesce(e ->> 'gid' = any (p_gids), false) or public.land_words(e ->> 'name') or coalesce(e ->> 'name' = any (p_names), false)))) else '{}'::jsonb end
                || case when jsonb_typeof(p -> 'slips') = 'object' then jsonb_build_object('slips', (p -> 'slips') - p_gids) else '{}'::jsonb end
         end
$$;

-- the short list kept for the lists; its count of steps has the hidden ones in it, so it goes
create or replace function public.seen_overview(p jsonb, p_names text[]) returns jsonb
language sql immutable parallel safe set search_path = public as $$
  select case when jsonb_typeof(p) is distinct from 'object' then p else (p - 'steps')
    || case when jsonb_typeof(p -> 'asanaOpen') = 'object' then jsonb_build_object('asanaOpen', (p -> 'asanaOpen') - 'landClosed') else '{}'::jsonb end
    || case when jsonb_typeof(p -> 'open') = 'array' then jsonb_build_object('open', (select coalesce(jsonb_agg(e order by o), '[]'::jsonb)
         from jsonb_array_elements(p -> 'open') with ordinality a(e, o)
        where jsonb_typeof(e) = 'object' and coalesce(e ->> 'land', 'false') <> 'true' and not public.land_words(e ->> 'label')
          and (coalesce(e ->> 'section', '') = '' or public.usual_section(e ->> 'section')) and not coalesce(e ->> 'label' = any (p_names), false))) else '{}'::jsonb end end
$$;

-- the checks' findings: only that its Asana project was deleted, so that old dates aren't called late
create or replace function public.seen_match(p jsonb) returns jsonb
language sql immutable parallel safe set search_path = public as $$
  select case when jsonb_typeof(p -> 'list') is distinct from 'array' then null else jsonb_build_object('list', (select coalesce(jsonb_agg(
           jsonb_build_object('code', 'M47', 'values', jsonb_build_object('lost', e #> '{values,lost}'))), '[]'::jsonb) from jsonb_array_elements(p -> 'list') e where e ->> 'code' = 'M47')) end
$$;

-- the night's read of its Drive folder: what was made, never the folders' names
create or replace function public.seen_scan(p jsonb) returns jsonb
language sql immutable parallel safe set search_path = public as $$
  select case when jsonb_typeof(p) is distinct from 'object' then p else
    (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(p) e where e.key in ('scannedAt', 'folderUrl', 'pieces', 'fresh'))
    || case when jsonb_typeof(p -> 'groups') = 'array' then jsonb_build_object('groups', (select coalesce(jsonb_agg(jsonb_build_object('pieces', coalesce(g -> 'pieces', '{}'::jsonb)) order by o), '[]'::jsonb)
         from jsonb_array_elements(p -> 'groups') with ordinality a(g, o))) else '{}'::jsonb end end
$$;

create or replace view public.dev_projects_seen with (security_barrier = true) as
select
  d.id,
  d.slug,
  d.label,
  d.market,
  d.size_band,
  d.unit_count,
  case when w.narrow then public.seen_milestones(d.milestones, public.texts(k.h -> 'names'), public.texts(k.h -> 'gids'), public.texts(k.h -> 'shown') || k.others) else d.milestones end as milestones,
  d.drive_folder,
  d.folder_state,
  d.pipeline_slug,
  d.version,
  d.updated_by,
  d.created_at,
  d.updated_at,
  d.asana_project_gid,
  case when w.narrow then '[]'::jsonb else d.milestone_hints end as milestone_hints,
  case when w.narrow then d.asana_map - 'landClosed' else d.asana_map end as asana_map,
  case when w.narrow then public.seen_next(d.next_milestone, d.schedule -> 'tasks', public.texts(k.h -> 'names'), public.texts(k.h -> 'gids')) else d.next_milestone end as next_milestone,
  case when w.narrow then public.seen_match(d.match) else d.match end as match,
  case when w.narrow then public.seen_schedule(d.schedule, public.texts(k.h -> 'gids')) else d.schedule end as schedule,
  d.archived_at,
  case when w.narrow then public.seen_scan(d.scan) else d.scan end as scan,
  d.house_listing_id,
  d.status,
  d.facts,
  case when w.narrow then null::text else d.ssdg_folder end as ssdg_folder,
  case when w.narrow then public.seen_overview(d.overview, public.texts(k.h -> 'names')) else d.overview end as overview
from public.dev_projects d
cross join (select coalesce(public.member_role(), '') in ('team', 'shared') as narrow, public.is_member() as member) w
-- once a row, and only for the two who get the cleaned copy
cross join lateral (select case when w.narrow then public.hidden_steps(d.schedule -> 'tasks') end as h,
  case when w.narrow then coalesce((select array_agg(a.gid) from public.asana_tasks a where a.kind in ('post', 'listing', 'loose')
    and a.gid in (select x from jsonb_each(case when jsonb_typeof(d.milestones) = 'object' then d.milestones else '{}'::jsonb end) e, unnest(array[e.value ->> 'asanaGid', e.value ->> 'evidence']) x
      where e.value ->> 'note' like 'Asana: %' and e.value ->> 'note' not like '%🚧%')), '{}') end as others offset 0) k
where w.member;
comment on view public.dev_projects_seen is 'dev_projects as the person asking may read it (0101). Read only.';
-- a new view comes with every right for everybody, and one like this could be written through, past the table's rules
revoke all on public.dev_projects_seen from public, anon, authenticated;
grant select on public.dev_projects_seen to authenticated;

-- ---------- the table ----------
drop policy if exists "agents read the cleaned copy" on public.dev_projects;
create policy "agents read the cleaned copy" on public.dev_projects as restrictive for select to authenticated
  using (coalesce((select public.member_role()), '') not in ('team', 'shared'));

-- two rules look a development up as the person asking, and would find none: they ask here instead
create or replace function public.dev_keys() returns table (id uuid, house_listing_id uuid)
language sql stable security definer set search_path = public as $$
  select d.id, d.house_listing_id from public.dev_projects d where public.is_member()
$$;
revoke execute on function public.dev_keys() from public, anon;
grant  execute on function public.dev_keys() to authenticated;
do $$
declare v_not_agent constant text := '(select public.member_role()) <> ''team''';
begin
  drop policy if exists "agents read their own" on public.properties;
  execute 'create policy "agents read their own" on public.properties as restrictive for select to authenticated using (' || v_not_agent || '
    or dev_project_id is not null or id in (select d.house_listing_id from public.dev_keys() d)
    or (market = any ((select public.my_markets())::text[]) and coalesce(stage, ''Archived'') not in (''Archived'', ''Off market'', ''Not won'', ''Sold'', ''Rented'')))';
  drop policy if exists "agents read their own photo files" on storage.objects;
  execute 'create policy "agents read their own photo files" on storage.objects as restrictive for select to authenticated using (bucket_id <> ''property-photos'' or ' || v_not_agent || '
    or split_part(name, ''/'', 1) in (select p.id::text from public.properties p union all select q.id::text from public.pitches q union all select d.id::text from public.dev_keys() d))';
end $$;

-- ---------- the history, and the copies of Asana ----------
-- the lines of the developments' history an agent may read, by id: none that names a hidden step, by its id, its words or its name, as the page judged it
-- with the whole schedule. Every milestone line starts with the milestone's name; one that doesn't say is kept back. Worked out once for a read
create or replace function public.dev_lines_seen() returns table (id uuid)
language sql stable security definer set search_path = public as $$
  with d as materialized (select h.id, public.texts(h.h -> 'names') as names, public.texts(h.h -> 'gids') as gids, public.texts(h.h -> 'shown') as shown
    from (select p.id, public.hidden_steps(p.schedule -> 'tasks') as h from public.dev_projects p where public.is_member() offset 0) h),
  -- the few lines worth reading first (138 of 13,159 on 2027-01-02): without this, Postgres looks for the words in every line
  few as materialized (select c.id, c.dev_project_id, c.field, c.note, c.old_value, c.new_value from public.changes c
    where c.dev_project_id is not null and coalesce(c.field, '') not in ('milestone_hints', 'match', 'scan', 'ssdg_folder') and (c.field is distinct from 'milestones' or c.note is not null)),
  others as materialized (select coalesce(array_agg(a.gid), '{}') as gids from public.asana_tasks a where a.kind in ('post', 'listing', 'loose') and a.gid in
    (select x from few f, unnest(array[f.old_value ->> 'asanaGid', f.old_value ->> 'evidence', f.new_value ->> 'asanaGid', f.new_value ->> 'evidence']) x where f.field = 'milestones'))
  select c.id from few c join d on d.id = c.dev_project_id cross join others o
   where (c.field is distinct from 'milestones' or c.note !~* '^\s*land closed')
     and not public.land_words(c.note) and not public.land_words(c.old_value::text) and not public.land_words(c.new_value::text)
     -- names_land, written out: a call for each of a line's three parts was most of the time this took
     and not exists (select 1 from (values (jsonb_build_object('note', c.note)), (c.old_value), (c.new_value)) v(p)
                      cross join lateral (select coalesce(v.p ->> 'note' like 'Asana: %' and v.p ->> 'note' not like '%🚧%', false) as other) w
                      where jsonb_typeof(v.p) = 'object' and (v.p ->> 'asanaGid' = any (d.gids) or v.p ->> 'evidence' = any (d.gids) or public.land_words(v.p ->> 'note')
                            or (v.p ->> 'asanaGid' ~ '^\d{10,}$' and not (v.p ->> 'asanaGid' = any (d.shown || case when w.other then o.gids else '{}' end))) or (v.p ->> 'evidence' ~ '^\d{10,}$' and not (v.p ->> 'evidence' = any (d.shown || case when w.other then o.gids else '{}' end)))
                            or exists (select 1 from unnest(d.names) x where btrim(x) <> '' and strpos(v.p ->> 'note', x) > 0)))
$$;
revoke execute on function public.dev_lines_seen() from public, anon;
grant  execute on function public.dev_lines_seen() to authenticated;
-- a person always reads what they wrote
drop policy if exists "land steps stay with the office" on public.changes;
create policy "land steps stay with the office" on public.changes as restrictive for select to authenticated using (
  dev_project_id is null or coalesce((select public.member_role()), '') not in ('team', 'shared') or user_id = (select auth.uid())
  or id in (select k.id from public.dev_lines_seen() k));

drop policy if exists "the shared sign-in reads no development steps" on public.asana_tasks;
create policy "the shared sign-in reads no development steps" on public.asana_tasks as restrictive for select to authenticated
  using (coalesce((select public.member_role()), '') <> 'shared' or kind in ('post', 'listing'));
-- a listing's line, a ticked step among them, reads as it did
drop policy if exists "the shared sign-in reads listings lines" on public.asana_writes;
create policy "the shared sign-in reads listings lines" on public.asana_writes as restrictive for select to authenticated
  using (coalesce((select public.member_role()), '') <> 'shared' or dev_project_id is null);

-- ---------- save_job: 0051's, copied; a note reads its development from the cleaned copy ----------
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
    -- a note: an agent and the shared sign-in can't read the table itself, so the row comes from the cleaned copy
    execute format('select to_jsonb(t) from public.%I t where id = $1', case when p_table = 'dev_projects' then 'dev_projects_seen' else p_table end) into v_row using p_id;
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

-- ---------- site_board: 0041's, copied; no step about setting up the company ----------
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
          from (select case when jsonb_typeof(d.schedule -> 'tasks') = 'array' then d.schedule -> 'tasks' else '[]'::jsonb end as tasks,
                       public.company_steps(d.schedule -> 'tasks') as company) tl,
               jsonb_array_elements(tl.tasks) t
         where jsonb_typeof(t) = 'object'
           -- setting up the company: a step that names it, and everything under one
           and (t ->> 'gid' is null or not (t ->> 'gid' = any (tl.company))) and not public.company_words(t ->> 'name')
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

-- ---------- ask_dev: 0082's, copied; words have to be words, and short ----------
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
  -- words are words, and nothing is longer than a page sends (the audit's S18)
  if length(v_value::text) > 2000 or length(coalesce(v_seen::text, '')) > 2000
     or exists (select 1 from jsonb_each(v_value) e where e.key in ('name', 'parentGid', 'section', 'state', 'town') and jsonb_typeof(e.value) not in ('string', 'null')) then raise exception 'bad value'; end if;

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

do $$
declare f text;
begin
  -- called only from the view, the rules and site_board; a rule and the view's columns run as the person asking, so a signed-in person may
  foreach f in array array['names_land(jsonb, text[], text[], text[])', 'land_words(text)', 'company_words(text)', 'usual_section(text)', 'step_lines(jsonb)', 'land_steps(jsonb)', 'company_steps(jsonb)', 'hidden_steps(jsonb)', 'texts(jsonb)', 'seen_schedule(jsonb, text[])',
                           'seen_milestones(jsonb, text[], text[], text[])', 'seen_next(jsonb, jsonb, text[], text[])', 'seen_overview(jsonb, text[])', 'seen_match(jsonb)', 'seen_scan(jsonb)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
