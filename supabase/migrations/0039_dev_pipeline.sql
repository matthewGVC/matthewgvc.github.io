-- ============================================================
-- 0039 — THE PIPELINE LIST (stage R1, docs/superpowers/plans/2026-12-18-0100-r1-one-pipeline.md)
--
--   dev_pipeline   one row per line of Jonathan's Asana project ND Pipeline: its name, section, town, state, number of
--                  homes, company, target window, estimated and real listing dates, and when Asana last touched it. The
--                  desktop helper writes it once a day (helper/pipeline.js) with its own signed-in account; the team reads
--                  it. Nothing in it is private: no money, no people, no notes. A line that stops coming back from Asana
--                  gets gone_at (and it is cleared if it returns); rows are never deleted.
--     state          the workspace's market (NYC, NJ, FL) or null: the linked development's market, else the line's own State.
--     listing_date   stored only when it is in the past (ND Pipeline also uses that column for hoped-for dates).
--     dev_project_id / lot   the development a line belongs to and its lot ('1', '2'), from assets/js/dev-pipeline.js's map.
--   The Edge     dev_projects.status is set to 'active' for the slug `edge` (Jonathan, 2026-12-17: "we're supposed to list in
--                  January"; ND Pipeline has it Imminent, 2027-01-04). Set on the first run only; the owner can set it back on the job page and a later run leaves it.
--
-- Read: owner, admin, marketing, ops, team and the helper (not the shared sign-in, not the TV login).
-- Insert and update: the helper only. No delete policy.
-- Needs 0038 (0036 for dev_projects.status). Safe to run more than once. Back up first (node helper/backup.js).
-- The way back is supabase/undo/0039_undo.sql.
-- ============================================================

-- ---------- The Edge is selling again (first run only) ----------
-- Decided before the table exists, so running the file again later never puts back a status the owner has since changed.
do $$
begin
  if to_regclass('public.dev_pipeline') is null then
    update public.dev_projects set status = 'active' where slug = 'edge' and status <> 'active';
  end if;
end $$;

create table if not exists public.dev_pipeline (
  id              uuid primary key default gen_random_uuid(),
  asana_gid       text not null unique,
  name            text,
  section         text,
  town            text,
  state           text check (state is null or state in ('NYC', 'NJ', 'FL')),
  units           integer,
  company         text,
  window_start    date,
  window_end      date,
  est_listing     date,
  listing_date    date,
  done            boolean,
  touched_at      timestamptz,
  read_at         timestamptz,
  dev_project_id  uuid references public.dev_projects(id) on delete set null,
  lot             text,
  gone_at         timestamptz
);
comment on table public.dev_pipeline is
  'Lines of the ND Pipeline Asana project (0039). Written only by the desktop helper, once a day; rows are never deleted (gone_at marks a line Asana no longer returns).';
comment on column public.dev_pipeline.state is 'The workspace market (NYC, NJ, FL): the linked development''s market, else the line''s State, else null.';
comment on column public.dev_pipeline.listing_date is 'Kept only when in the past; a future date is stored as null.';
create index if not exists dev_pipeline_dev_idx on public.dev_pipeline (dev_project_id);

-- ---------- row security ----------
alter table public.dev_pipeline enable row level security;

drop policy if exists "pipeline readers" on public.dev_pipeline;
create policy "pipeline readers" on public.dev_pipeline for select to authenticated
  using (public.member_role() in ('owner', 'admin', 'marketing', 'ops', 'team', 'helper'));
drop policy if exists "helper adds pipeline lines" on public.dev_pipeline;
create policy "helper adds pipeline lines" on public.dev_pipeline for insert to authenticated
  with check (public.member_role() = 'helper');
drop policy if exists "helper changes pipeline lines" on public.dev_pipeline;
create policy "helper changes pipeline lines" on public.dev_pipeline for update to authenticated
  using (public.member_role() = 'helper') with check (public.member_role() = 'helper');
