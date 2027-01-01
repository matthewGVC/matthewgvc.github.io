-- ============================================================
-- 0091: a buyer's or a tenant's Asana task is never a listing unless ops or an admin says it is our own purchase
--
--   Run AFTER 0090. Safe to run more than once. Back up first (node helper/backup.js). Way back: supabase/undo/0091_undo.sql
--
--   A listing is read by marketing and its market's agents, and takes its name from its Asana task. A buyer's or a tenant's task can carry a
--   client's name (Matt, 2026-12-31: it shows only to admin, ops and the deal's own agents). So:
--     buy_side_answers      one line for each Buy Side task somebody answered for: our own purchase, or a client's. Read by the owner,
--                           admins, ops and the desktop app; written only through answer_buy_side().
--     answer_buy_side()     the owner, an admin, or an ops manager for their own markets. null takes the answer back. Not once the task is a listing.
--     guard_buyer_links()   a person, the owner included, can't put such a task behind a listing, nor one the workspace has no copy of. The
--                           desktop app is let through: it has just read the task in Asana, and has the same rule of its own (helper/asana/apply.js).
--     no_writes_to_buyers() nothing is sent to such a task from the listing it is behind: a move, date, price, comment or new person is refused, and
--                           a saved fact stays in the workspace. Our own purchase (side 'buy') is as it was.
--     The five sides are isGvcListing()'s in assets/js/asana-map.js (scripts/test-buyer-tasks-db.js compares them).
-- ============================================================
create table if not exists public.buy_side_answers (
  task_gid    text primary key check (task_gid ~ '^\d{1,30}$'),
  ours        boolean not null,
  answered_by text not null,
  answered_at timestamptz not null default now()
);
comment on table public.buy_side_answers is 'Whether a Buy Side task is our own purchase (true) or a client''s (false), as ops or an admin answered. Never a name.';
alter table public.buy_side_answers enable row level security;
revoke all on public.buy_side_answers from anon, authenticated;
grant select on public.buy_side_answers to authenticated;
drop policy if exists "admin and ops read buy side answers" on public.buy_side_answers;
create policy "admin and ops read buy side answers" on public.buy_side_answers for select to authenticated
  using ((select public.member_role()) in ('owner', 'admin', 'ops', 'helper'));

create or replace function public.answer_buy_side(p_gid text, p_ours boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t public.asana_tasks%rowtype; v_market text; v_who text;
begin
  if coalesce(public.member_role(), '') not in ('owner', 'admin', 'ops') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into t from public.asana_tasks where gid = p_gid and kind = 'listing';
  -- the three listings projects (helper/config.js)
  v_market := case t.project_gid when '1209188026968555' then 'NYC' when '1209188026968552' then 'NJ' when '1209188026968549' then 'FL' end;
  if v_market is null or public.may_read_deal_market(v_market) is not true then raise exception 'not allowed' using errcode = '42501'; end if;
  if lower(btrim(coalesce(t.fields ->> 'Deal Side', ''))) <> 'buy side' then raise exception 'This task isn''t Buy Side in Asana any more. Reload the page.'; end if;
  if exists (select 1 from public.properties where asana_gid = p_gid) then raise exception 'This is a listing already. Ask Matt to take it off.'; end if;
  if p_ours is null then delete from public.buy_side_answers where task_gid = p_gid; return; end if;
  select m.name into v_who from public.members m where m.user_id = auth.uid() and m.active limit 1;
  insert into public.buy_side_answers (task_gid, ours, answered_by) values (p_gid, p_ours, coalesce(nullif(btrim(v_who), ''), 'the team'))
    on conflict (task_gid) do update set ours = excluded.ours, answered_by = excluded.answered_by, answered_at = now();
end $$;
revoke execute on function public.answer_buy_side(text, boolean) from public, anon;
grant  execute on function public.answer_buy_side(text, boolean) to authenticated;

-- zz: runs after the guards that say who may change a listing at all.
-- one sentence for a buyer's task and for one we have no copy of, so a refusal tells nobody which it was
create or replace function public.guard_buyer_links() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_gid text; v_new jsonb := to_jsonb(new); v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end; v_buy boolean;
begin
  if auth.uid() is null or coalesce(public.member_role(), '') = 'helper' then return new; end if;
  if tg_table_name = 'properties' then
    v_gid := nullif(v_new ->> 'asana_gid', '');
    if v_gid is null or v_gid is not distinct from (v_old ->> 'asana_gid') then return new; end if;
    v_buy := v_new ->> 'side' = 'buy';
  else
    if v_new ->> 'kind' is distinct from 'listing' or v_new ->> 'property_id' is null or v_new ->> 'property_id' is not distinct from v_old ->> 'property_id' then return new; end if;
    v_gid := v_new ->> 'gid';
    v_buy := exists (select 1 from public.properties p where p.id::text = v_new ->> 'property_id' and p.side = 'buy');
  end if;
  if exists (select 1 from public.asana_tasks t where t.gid = v_gid and t.kind = 'listing'
              and (coalesce(lower(btrim(t.fields ->> 'Deal Side')), '') in ('list side', 'list (direct)', 'direct', 'both sides', 'landlord')
                   or (v_buy and lower(btrim(t.fields ->> 'Deal Side')) = 'buy side' and exists (select 1 from public.buy_side_answers a where a.task_gid = v_gid and a.ours)))) then
    return new;
  end if;
  raise exception 'That task can''t be linked. Its Deal Side in Asana has to be our side of the deal. If you just changed it, wait for the next update.';
end $$;
revoke execute on function public.guard_buyer_links() from public, anon, authenticated;
drop trigger if exists properties_zz_buyer_links on public.properties;
create trigger properties_zz_buyer_links before insert or update on public.properties for each row execute function public.guard_buyer_links();
drop trigger if exists asana_tasks_zz_buyer_links on public.asana_tasks;
create trigger asana_tasks_zz_buyer_links before update on public.asana_tasks for each row execute function public.guard_buyer_links();

-- a stored task with no Deal Side field at all is let through: the field was renamed or taken out of the project, which says nothing about one task
create or replace function public.no_writes_to_buyers() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.property_id is null or not exists (select 1 from public.properties p join public.asana_tasks t on t.gid = p.asana_gid and t.kind = 'listing'
       where p.id = new.property_id and coalesce(p.side, '') <> 'buy' and t.fields ? 'Deal Side'
         and coalesce(lower(btrim(t.fields ->> 'Deal Side')), '') not in ('list side', 'list (direct)', 'direct', 'both sides', 'landlord')) then
    return new;
  end if;
  -- a fact's own save (queue_asana_write) must not fail, and nobody waits for the app's own row
  if new.change_id is not null or new.asked_by is null then return null; end if;
  raise exception 'not this listing';   -- the pages have these words already
end $$;
revoke execute on function public.no_writes_to_buyers() from public, anon, authenticated;
drop trigger if exists asana_writes_no_buyers on public.asana_writes;
create trigger asana_writes_no_buyers before insert on public.asana_writes for each row execute function public.no_writes_to_buyers();
