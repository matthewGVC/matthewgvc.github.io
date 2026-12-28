-- ============================================================
-- 0061 — WHERE ASANA DOESN'T MATCH ITS SOURCE (the Errors line M45; the facts check of 2026-12-27)
--
--   source_findings        one field of a listing's Asana task that a check of its signed papers or the public record found wrong or
--                          blank: which field, what Asana held then (had, null for blank), what the source says and what to do, both
--                          as they read on the line. The line stands while Asana still holds `had`, so it goes by itself once
--                          somebody changes it; the row can stay. Read by the helper as each sync ends (helper/match-store.js).
--                          Nobody signed in may read or write it from a page; a row is added by hand in Supabase. No price, client
--                          name or person's name. The rows are not in this file: the code is public.
--
-- Safe to run more than once. The way back is supabase/undo/0061_undo.sql.
-- ============================================================
create table if not exists public.source_findings (
  id          bigint generated always as identity primary key,
  property_id uuid not null references public.properties (id) on delete cascade,
  field       text not null check (field ~ '^[a-zA-Z]{2,40}$'),
  asana_field text not null check (length(asana_field) between 2 and 60),
  had         text check (had <> '' and length(had) <= 120),
  says        text not null check (length(says) between 10 and 240 and says !~ '\$\s?\d'),
  fix         text not null check (length(fix) between 5 and 160 and fix !~ '\$\s?\d'),
  found_at    timestamptz not null default now(),
  unique (property_id, field)
);
comment on table public.source_findings is
  'Asana fields a check found wrong against the signed papers or the public record (0061, Errors M45). Read by the helper only.';

alter table public.source_findings enable row level security;
drop policy if exists "helper reads the source findings" on public.source_findings;
create policy "helper reads the source findings" on public.source_findings for select to authenticated
  using (public.member_role() = 'helper');
revoke all on public.source_findings from anon;
revoke insert, update, delete, truncate on public.source_findings from authenticated;
