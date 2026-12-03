-- A source backup can be imported only once into a given studio.
create table public.legacy_import_batches (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  source_id text not null check (length(trim(source_id)) between 1 and 180),
  imported_by uuid not null references auth.users(id) on delete restrict,
  record_counts jsonb not null,
  created_at timestamptz not null default now(),
  unique (studio_id, source_id)
);

alter table public.legacy_import_batches enable row level security;
revoke all on public.legacy_import_batches from public, anon, authenticated;

create or replace function public.import_legacy_backup(
  p_studio_id uuid,
  p_source_id text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_people jsonb := coalesce(p_payload->'people', '[]'::jsonb);
  v_works jsonb := coalesce(p_payload->'works', '[]'::jsonb);
  v_contracts jsonb := coalesce(p_payload->'contracts', '[]'::jsonb);
  v_payments jsonb := coalesce(p_payload->'payments', '[]'::jsonb);
  v_events jsonb := coalesce(p_payload->'events', '[]'::jsonb);
  v_riders jsonb := coalesce(p_payload->'riders', '[]'::jsonb);
  v_people_map jsonb := '{}'::jsonb;
  v_work_map jsonb := '{}'::jsonb;
  v_contract_map jsonb := '{}'::jsonb;
  v_event_map jsonb := '{}'::jsonb;
  v_rider_map jsonb := '{}'::jsonb;
  v_id uuid;
  v_existing_id uuid;
  v_batch_id uuid;
  v_row record;
  v_child jsonb;
  v_index integer;
begin
  if v_user_id is null then
    raise exception 'Se requiere una sesión activa.';
  end if;
  if not private.has_studio_role(p_studio_id, array['owner', 'admin', 'production']) then
    raise exception 'No tienes permiso para importar datos en este estudio.';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object'
     or jsonb_typeof(v_people) <> 'array'
     or jsonb_typeof(v_works) <> 'array'
     or jsonb_typeof(v_contracts) <> 'array'
     or jsonb_typeof(v_payments) <> 'array'
     or jsonb_typeof(v_events) <> 'array'
     or jsonb_typeof(v_riders) <> 'array' then
    raise exception 'El archivo no contiene el formato de importación esperado.';
  end if;
  if jsonb_array_length(v_people) + jsonb_array_length(v_works)
     + jsonb_array_length(v_contracts) + jsonb_array_length(v_payments)
     + jsonb_array_length(v_events) + jsonb_array_length(v_riders) > 5000 then
    raise exception 'El archivo supera el límite de 5.000 registros por importación.';
  end if;

  insert into public.legacy_import_batches (studio_id, source_id, imported_by, record_counts)
  values (p_studio_id, p_source_id, v_user_id, jsonb_build_object(
    'people', jsonb_array_length(v_people),
    'works', jsonb_array_length(v_works),
    'contracts', jsonb_array_length(v_contracts),
    'payments', jsonb_array_length(v_payments),
    'events', jsonb_array_length(v_events),
    'riders', jsonb_array_length(v_riders)
  ))
  on conflict (studio_id, source_id) do nothing
  returning id into v_batch_id;

  if v_batch_id is null then
    return jsonb_build_object('already_imported', true);
  end if;

  for v_row in select * from jsonb_to_recordset(v_people) as x(
    id text, display_name text, person_type text, roles text[],
    email text, phone text, whatsapp text, city text, company_name text, notes text
  ) loop
    v_id := null;
    if nullif(trim(v_row.email), '') is not null then
      select id into v_id
      from public.people
      where studio_id = p_studio_id and lower(email) = lower(trim(v_row.email))
      order by created_at, id
      limit 1;
    end if;
    if v_id is null then
      v_id := gen_random_uuid();
      insert into public.people (
        id, studio_id, display_name, person_type, roles, email, phone,
        whatsapp, city, company_name, notes, created_by
      ) values (
        v_id, p_studio_id, v_row.display_name, coalesce(v_row.person_type, 'other'),
        coalesce(v_row.roles, '{}'), nullif(v_row.email, ''), nullif(v_row.phone, ''),
        nullif(v_row.whatsapp, ''), nullif(v_row.city, ''), nullif(v_row.company_name, ''),
        nullif(v_row.notes, ''), v_user_id
      );
    end if;
    v_people_map := v_people_map || jsonb_build_object(v_row.id, v_id);
  end loop;

  for v_row in select * from jsonb_to_recordset(v_works) as x(
    id text, title text, alternative_title text, status text, work_type text,
    genre text, release_date date, created_date date, language text,
    duration_seconds integer, internal_code text, isrc text, iswc text,
    description text, notes text, participants jsonb, contract_ids jsonb,
    event_ids jsonb, rider_ids jsonb
  ) loop
    v_id := null;
    v_existing_id := null;
    if nullif(trim(v_row.isrc), '') is not null then
      select id into v_id from public.works
      where studio_id = p_studio_id and isrc = trim(v_row.isrc)
      limit 1;
    end if;
    if nullif(trim(v_row.iswc), '') is not null then
      select id into v_existing_id from public.works
      where studio_id = p_studio_id and iswc = trim(v_row.iswc)
      limit 1;
      if v_id is not null and v_existing_id is not null and v_id <> v_existing_id then
        raise exception 'Una obra existente coincide con otro registro por ISRC e ISWC; resuelve esa discrepancia antes de importar.';
      end if;
      v_id := coalesce(v_id, v_existing_id);
    end if;
    if v_id is null then
      v_id := gen_random_uuid();
      insert into public.works (
        id, studio_id, title, alternative_title, status, work_type, genre,
        release_date, created_date, language, duration_seconds, internal_code,
        isrc, iswc, description, notes, created_by
      ) values (
        v_id, p_studio_id, v_row.title, nullif(v_row.alternative_title, ''),
        coalesce(v_row.status, 'borrador'), nullif(v_row.work_type, ''),
        nullif(v_row.genre, ''), v_row.release_date, v_row.created_date,
        nullif(v_row.language, ''), v_row.duration_seconds,
        nullif(v_row.internal_code, ''), nullif(v_row.isrc, ''),
        nullif(v_row.iswc, ''), nullif(v_row.description, ''),
        nullif(v_row.notes, ''), v_user_id
      );
    end if;
    v_work_map := v_work_map || jsonb_build_object(v_row.id, v_id);
  end loop;

  for v_row in select * from jsonb_to_recordset(v_contracts) as x(
    id text, title text, contract_type text, person_id text, amount_minor bigint,
    currency text, start_date date, end_date date, status text, description text,
    payment_frequency text, installment_minor bigint, first_installment_minor bigint,
    payment_day smallint, custom_days smallint, work_ids jsonb
  ) loop
    v_id := gen_random_uuid();
    insert into public.contracts (
      id, studio_id, title, contract_type, person_id, amount_minor, currency,
      start_date, end_date, status, description, payment_frequency,
      installment_minor, first_installment_minor, payment_day, custom_days, created_by
    ) values (
      v_id, p_studio_id, v_row.title, coalesce(v_row.contract_type, 'other'),
      nullif(v_people_map->>v_row.person_id, '')::uuid,
      coalesce(v_row.amount_minor, 0), coalesce(v_row.currency, 'COP'),
      v_row.start_date, v_row.end_date, coalesce(v_row.status, 'borrador'),
      nullif(v_row.description, ''), v_row.payment_frequency,
      v_row.installment_minor, v_row.first_installment_minor,
      v_row.payment_day, v_row.custom_days, v_user_id
    );
    v_contract_map := v_contract_map || jsonb_build_object(v_row.id, v_id);
  end loop;

  for v_row in select * from jsonb_to_recordset(v_payments) as x(
    id text, contract_id text, concept text, amount_minor bigint, currency text,
    due_date date, status text, paid_at timestamptz, payment_method text, notes text
  ) loop
    if v_contract_map ? v_row.contract_id then
      insert into public.payments (
        studio_id, contract_id, concept, amount_minor, currency, due_date,
        status, paid_at, payment_method, notes, created_by
      ) values (
        p_studio_id, (v_contract_map->>v_row.contract_id)::uuid,
        v_row.concept, coalesce(v_row.amount_minor, 0), coalesce(v_row.currency, 'COP'),
        v_row.due_date, coalesce(v_row.status, 'pending'),
        case when v_row.status = 'paid' then coalesce(v_row.paid_at, v_row.due_date::timestamptz) else null end,
        nullif(v_row.payment_method, ''), nullif(v_row.notes, ''), v_user_id
      );
    end if;
  end loop;

  for v_row in select * from jsonb_to_recordset(v_events) as x(
    id text, name text, venue text, event_date date, soundcheck_time time,
    show_time time, capacity integer, status text, contract_id text,
    person_id text, notes text, work_ids jsonb
  ) loop
    v_id := gen_random_uuid();
    insert into public.events (
      id, studio_id, name, venue, event_date, soundcheck_time, show_time,
      capacity, status, contract_id, person_id, notes, created_by
    ) values (
      v_id, p_studio_id, v_row.name, nullif(v_row.venue, ''), v_row.event_date,
      v_row.soundcheck_time, v_row.show_time, v_row.capacity,
      coalesce(v_row.status, 'scheduled'),
      nullif(v_contract_map->>v_row.contract_id, '')::uuid,
      nullif(v_people_map->>v_row.person_id, '')::uuid,
      nullif(v_row.notes, ''), v_user_id
    );
    v_event_map := v_event_map || jsonb_build_object(v_row.id, v_id);
  end loop;

  for v_row in select * from jsonb_to_recordset(v_riders) as x(
    id text, event_id text, pa text, monitoring text, backline text,
    production text, stage_notes text, microphones jsonb
  ) loop
    if v_event_map ? v_row.event_id then
      v_id := gen_random_uuid();
      insert into public.riders (
        id, studio_id, event_id, pa, monitoring, backline, production, stage_notes, created_by
      ) values (
        v_id, p_studio_id, (v_event_map->>v_row.event_id)::uuid,
        nullif(v_row.pa, ''), nullif(v_row.monitoring, ''),
        nullif(v_row.backline, ''), nullif(v_row.production, ''),
        nullif(v_row.stage_notes, ''), v_user_id
      );
      v_rider_map := v_rider_map || jsonb_build_object(v_row.id, v_id);
      v_index := 0;
      for v_child in select value from jsonb_array_elements(coalesce(v_row.microphones, '[]'::jsonb))
      loop
        insert into public.rider_microphones (
          studio_id, rider_id, name, quantity, intended_use, sort_order
        ) values (
          p_studio_id, v_id, v_child->>'name',
          greatest(coalesce((v_child->>'quantity')::smallint, 1), 1),
          nullif(v_child->>'intended_use', ''), v_index
        );
        v_index := v_index + 1;
      end loop;
    end if;
  end loop;

  for v_row in select * from jsonb_to_recordset(v_works) as x(
    id text, participants jsonb
  ) loop
    if v_work_map ? v_row.id then
      for v_child in select value from jsonb_array_elements(coalesce(v_row.participants, '[]'::jsonb))
      loop
        if v_people_map ? (v_child->>'person_id') then
          insert into public.work_participants (
            studio_id, work_id, person_id, roles, composition_percentage,
            lyrics_percentage, publishing_percentage, master_percentage
          ) values (
            p_studio_id, (v_work_map->>v_row.id)::uuid,
            (v_people_map->>(v_child->>'person_id'))::uuid,
            coalesce(array(select jsonb_array_elements_text(coalesce(v_child->'roles', '[]'::jsonb))), '{}'),
            nullif(v_child->>'composition_percentage', '')::numeric,
            nullif(v_child->>'lyrics_percentage', '')::numeric,
            nullif(v_child->>'publishing_percentage', '')::numeric,
            nullif(v_child->>'master_percentage', '')::numeric
          )
          on conflict (studio_id, work_id, person_id) do nothing;
        end if;
      end loop;
    end if;
  end loop;

  for v_row in select * from jsonb_to_recordset(v_contracts) as x(id text, work_ids jsonb)
  loop
    if v_contract_map ? v_row.id then
      for v_child in select value from jsonb_array_elements(coalesce(v_row.work_ids, '[]'::jsonb))
      loop
        if v_work_map ? (v_child #>> '{}') then
          insert into public.contract_works (studio_id, contract_id, work_id)
          values (p_studio_id, (v_contract_map->>v_row.id)::uuid, (v_work_map->>(v_child #>> '{}'))::uuid)
          on conflict do nothing;
        end if;
      end loop;
    end if;
  end loop;

  for v_row in select * from jsonb_to_recordset(v_events) as x(id text, work_ids jsonb)
  loop
    if v_event_map ? v_row.id then
      for v_child in select value from jsonb_array_elements(coalesce(v_row.work_ids, '[]'::jsonb))
      loop
        if v_work_map ? (v_child #>> '{}') then
          insert into public.event_works (studio_id, event_id, work_id)
          values (p_studio_id, (v_event_map->>v_row.id)::uuid, (v_work_map->>(v_child #>> '{}'))::uuid)
          on conflict do nothing;
        end if;
      end loop;
    end if;
  end loop;

  return jsonb_build_object(
    'already_imported', false,
    'counts', (select record_counts from public.legacy_import_batches where id = v_batch_id)
  );
end;
$$;

revoke all on function public.import_legacy_backup(uuid, text, jsonb) from public, anon;
grant execute on function public.import_legacy_backup(uuid, text, jsonb) to authenticated;
