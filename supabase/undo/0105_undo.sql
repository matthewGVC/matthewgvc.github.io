-- Undo of 0105: tv_date as 0034 made it. The pages can stay: a date with no `old` is judged as it was before.
create or replace function public.tv_date(j jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case jsonb_typeof(j)
    when 'string' then case when (j #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9:.+Z-]*)?$' then j end
    when 'object' then nullif(jsonb_strip_nulls(jsonb_build_object(
      'on', case when jsonb_typeof(j -> 'on') = 'string' and (j ->> 'on') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9:.+Z-]*)?$' then j -> 'on' end,
      'planned', case when jsonb_typeof(j -> 'planned') = 'boolean'
                        or (jsonb_typeof(j -> 'planned') = 'string' and (j ->> 'planned') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9:.+Z-]*)?$') then j -> 'planned' end)), '{}'::jsonb)
  end
$$;
revoke execute on function public.tv_date(jsonb) from public, anon, authenticated;
