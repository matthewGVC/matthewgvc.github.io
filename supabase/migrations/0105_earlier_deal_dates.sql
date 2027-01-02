-- ============================================================
-- 0105: THE OFFICE SCREENS KNOW AN EARLIER DEAL'S DATE (2027-01-02)
--
--   tv_date(j)    0034's, and it also lets `old` through: true or false, whether Asana's history says the date was typed for a deal that has since
--                 fallen through (assets/js/asana-map.js datesOf). Nothing else is added: a screen still gets no name, price or note
--
-- Needs 0034. Safe to run more than once. The way back is supabase/undo/0105_undo.sql.
-- ============================================================
create or replace function public.tv_date(j jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case jsonb_typeof(j)
    when 'string' then case when (j #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9:.+Z-]*)?$' then j end
    when 'object' then nullif(jsonb_strip_nulls(jsonb_build_object(
      'on', case when jsonb_typeof(j -> 'on') = 'string' and (j ->> 'on') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9:.+Z-]*)?$' then j -> 'on' end,
      'planned', case when jsonb_typeof(j -> 'planned') = 'boolean'
                        or (jsonb_typeof(j -> 'planned') = 'string' and (j ->> 'planned') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9:.+Z-]*)?$') then j -> 'planned' end,
      'old', case when jsonb_typeof(j -> 'old') = 'boolean' then j -> 'old' end)), '{}'::jsonb)
  end
$$;
revoke execute on function public.tv_date(jsonb) from public, anon, authenticated;
