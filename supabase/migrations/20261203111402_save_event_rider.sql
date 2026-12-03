-- Save the rider and its microphone list as one RLS-scoped transaction.
create or replace function public.save_event_rider(
  p_studio_id uuid,
  p_event_id uuid,
  p_pa text,
  p_monitoring text,
  p_backline text,
  p_production text,
  p_stage_notes text,
  p_microphones jsonb
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_rider_id uuid;
  v_microphone_count integer;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para guardar el rider.' using errcode = '42501';
  end if;
  if not private.has_studio_role(p_studio_id, array['owner', 'admin', 'production', 'technical']) then
    raise exception 'Tu rol no permite crear ni editar riders.' using errcode = '42501';
  end if;
  if p_microphones is null or jsonb_typeof(p_microphones) <> 'array' then
    raise exception 'La lista de micrófonos no es válida.' using errcode = '22023';
  end if;

  v_microphone_count := jsonb_array_length(p_microphones);
  if v_microphone_count > 64 then
    raise exception 'El rider admite hasta 64 micrófonos.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_microphones) as microphone(
      name text,
      quantity integer,
      intended_use text,
      sort_order integer
    )
    where nullif(btrim(microphone.name), '') is null
      or length(btrim(microphone.name)) > 180
      or microphone.quantity is null
      or microphone.quantity < 1
      or microphone.quantity > 32767
      or length(coalesce(microphone.intended_use, '')) > 240
      or microphone.sort_order is null
      or microphone.sort_order < 0
      or microphone.sort_order > 32767
  ) then
    raise exception 'Revisa el nombre, cantidad y uso de cada micrófono.' using errcode = '22023';
  end if;
  if not (
    nullif(btrim(p_pa), '') is not null
    or nullif(btrim(p_monitoring), '') is not null
    or nullif(btrim(p_backline), '') is not null
    or nullif(btrim(p_production), '') is not null
    or nullif(btrim(p_stage_notes), '') is not null
    or v_microphone_count > 0
  ) then
    raise exception 'Añade al menos un requisito antes de guardar el rider.' using errcode = '22023';
  end if;
  if length(coalesce(p_pa, '')) > 4000
    or length(coalesce(p_monitoring, '')) > 4000
    or length(coalesce(p_backline, '')) > 4000
    or length(coalesce(p_production, '')) > 4000
    or length(coalesce(p_stage_notes, '')) > 4000 then
    raise exception 'Cada sección del rider admite hasta 4000 caracteres.' using errcode = '22023';
  end if;

  insert into public.riders (
    studio_id, event_id, pa, monitoring, backline, production, stage_notes, created_by
  ) values (
    p_studio_id, p_event_id, nullif(btrim(p_pa), ''), nullif(btrim(p_monitoring), ''),
    nullif(btrim(p_backline), ''), nullif(btrim(p_production), ''),
    nullif(btrim(p_stage_notes), ''), auth.uid()
  )
  on conflict (studio_id, event_id) do update set
    pa = excluded.pa,
    monitoring = excluded.monitoring,
    backline = excluded.backline,
    production = excluded.production,
    stage_notes = excluded.stage_notes
  returning id into v_rider_id;

  delete from public.rider_microphones
  where studio_id = p_studio_id and rider_id = v_rider_id;

  if v_microphone_count > 0 then
    insert into public.rider_microphones (
      studio_id, rider_id, name, quantity, intended_use, sort_order
    )
    select
      p_studio_id,
      v_rider_id,
      btrim(microphone.name),
      microphone.quantity::smallint,
      nullif(btrim(microphone.intended_use), ''),
      microphone.sort_order::smallint
    from jsonb_to_recordset(p_microphones) as microphone(
      name text,
      quantity integer,
      intended_use text,
      sort_order integer
    );
  end if;

  return v_rider_id;
end;
$$;

revoke all on function public.save_event_rider(uuid, uuid, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.save_event_rider(uuid, uuid, text, text, text, text, text, jsonb) to authenticated;
