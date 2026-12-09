-- Corrige el orden del directorio: row_number() over () no respetaba el
-- ORDER BY de la página, así que el orden podía llegar desordenado al cliente.
-- El agregado ahora ordena explícitamente por la misma clave solicitada.

create index if not exists events_studio_person_idx
  on public.events (studio_id, person_id)
  where person_id is not null;

create or replace function public.get_people_directory(
  p_studio_id uuid,
  p_search text default '',
  p_person_type text default '',
  p_role text default '',
  p_sort text default 'name',
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  normalized_search text := lower(trim(coalesce(p_search, '')));
  safe_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  safe_offset integer := greatest(coalesce(p_offset, 0), 0);
  sort_key text := case when p_sort in ('name', 'recent', 'works') then p_sort else 'name' end;
begin
  if p_studio_id is null
    or not private.has_studio_role(p_studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer']) then
    raise exception 'No tienes acceso a este estudio.' using errcode = '42501';
  end if;

  return (
    with filtered as (
      select
        p.*,
        (select count(*) from public.work_participants as wp
          where wp.studio_id = p.studio_id and wp.person_id = p.id) as works_count,
        (select count(*) from public.contracts as c
          where c.studio_id = p.studio_id and c.person_id = p.id) as contracts_count,
        (select count(*) from public.events as e
          where e.studio_id = p.studio_id and e.person_id = p.id) as events_count
      from public.people as p
      where p.studio_id = p_studio_id
        and (coalesce(p_person_type, '') = '' or p.person_type = p_person_type)
        and (coalesce(p_role, '') = '' or p_role = any (p.roles))
        and (
          normalized_search = ''
          or lower(p.display_name) like '%' || normalized_search || '%'
          or lower(coalesce(p.company_name, '')) like '%' || normalized_search || '%'
          or lower(coalesce(p.email, '')) like '%' || normalized_search || '%'
        )
    ),
    page as (
      select filtered.*
      from filtered
      order by
        case when sort_key = 'recent' then filtered.created_at end desc nulls last,
        case when sort_key = 'works' then filtered.works_count end desc nulls last,
        filtered.display_name asc,
        filtered.id asc
      limit safe_limit offset safe_offset
    )
    select jsonb_build_object(
      'items', coalesce((
        select jsonb_agg(to_jsonb(page) order by
          case when sort_key = 'recent' then page.created_at end desc nulls last,
          case when sort_key = 'works' then page.works_count end desc nulls last,
          page.display_name asc,
          page.id asc)
        from page
      ), '[]'::jsonb),
      'total', (select count(*) from filtered),
      'limit', safe_limit,
      'offset', safe_offset,
      'summary', (
        select jsonb_build_object(
          'people', count(*),
          'with_works', count(*) filter (where exists (
            select 1 from public.work_participants as wp
            where wp.studio_id = p_studio_id and wp.person_id = p.id
          )),
          'with_contracts', count(*) filter (where exists (
            select 1 from public.contracts as c
            where c.studio_id = p_studio_id and c.person_id = p.id
          )),
          'new_this_month', count(*) filter (where p.created_at >= date_trunc('month', now()))
        )
        from public.people as p
        where p.studio_id = p_studio_id
      )
    )
  );
end;
$$;

revoke all on function public.get_people_directory(uuid, text, text, text, text, integer, integer) from public, anon;
grant execute on function public.get_people_directory(uuid, text, text, text, text, integer, integer) to authenticated;
