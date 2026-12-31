-- Seed de datos de prueba para la cuenta/studio medallowestkidzzrecords.
-- Ejecutar en Supabase SQL Editor (corre como postgres y bypass RLS).
-- Idempotente: no duplica si ya existen los registros con tag [SEED-DEMO].

do $$
declare
  v_studio_id uuid;
  v_user_id uuid;
  v_p1 uuid; v_p2 uuid; v_p3 uuid; v_p4 uuid; v_p5 uuid;
  v_w1 uuid; v_w2 uuid; v_w3 uuid; v_w4 uuid;
  v_c1 uuid; v_c2 uuid; v_c3 uuid;
  v_e1 uuid; v_e2 uuid; v_e3 uuid;
begin
  select s.id into v_studio_id
  from public.studios s
  where s.name ilike '%medallo%west%'
  order by s.created_at asc
  limit 1;

  if v_studio_id is null then
    raise exception 'No se encontró el studio de medallowestkidzzrecords. Studios disponibles: %',
      (select string_agg(name, ', ' order by created_at) from public.studios);
  end if;

  if v_studio_id is null then
    raise exception 'No se encontró el studio de medallowestkidzzrecords. Ajusta el filtro en el script.';
  end if;

  select sm.user_id into v_user_id
  from public.studio_memberships sm
  where sm.studio_id = v_studio_id and sm.status = 'active' and sm.role in ('owner','admin','production')
  order by case sm.role when 'owner' then 1 when 'admin' then 2 else 3 end, sm.created_at asc
  limit 1;

  if v_user_id is null then
    raise exception 'No se encontró un usuario owner/admin/production en el studio %', v_studio_id;
  end if;

  -- Personas
  if not exists (select 1 from public.people where studio_id = v_studio_id and notes = '[SEED-DEMO]') then
    insert into public.people (studio_id, display_name, person_type, roles, email, phone, whatsapp, city, company_name, notes, created_by)
    values (v_studio_id, 'Luna Martínez', 'individual', array['interprete','compositor'], 'luna.martinez.demo@medallowest.test', '+573001110001', '+573001110001', 'Medellín', null, '[SEED-DEMO]', v_user_id)
    returning id into v_p1;
    insert into public.people (studio_id, display_name, person_type, roles, email, phone, whatsapp, city, company_name, notes, created_by)
    values (v_studio_id, 'Kiro Beats', 'individual', array['productor'], 'kiro.beats.demo@medallowest.test', '+573001110002', '+573001110002', 'Bogotá', 'Kiro Beats Studio', '[SEED-DEMO]', v_user_id)
    returning id into v_p2;
    insert into public.people (studio_id, display_name, person_type, roles, email, phone, whatsapp, city, company_name, notes, created_by)
    values (v_studio_id, 'Valeria Ríos', 'individual', array['manager'], 'valeria.rios.demo@medallowest.test', '+573001110003', '+573001110003', 'Cali', null, '[SEED-DEMO]', v_user_id)
    returning id into v_p3;
    insert into public.people (studio_id, display_name, person_type, roles, email, phone, whatsapp, city, company_name, notes, created_by)
    values (v_studio_id, 'Norte Records SAS', 'company', array['sello'], 'contacto.demo@norterecords.test', '+573001110004', '+573001110004', 'Medellín', 'Norte Records SAS', '[SEED-DEMO]', v_user_id)
    returning id into v_p4;
    insert into public.people (studio_id, display_name, person_type, roles, email, phone, whatsapp, city, company_name, notes, created_by)
    values (v_studio_id, 'DJ Sombra', 'individual', array['interprete','musico'], 'djsombra.demo@medallowest.test', '+573001110005', '+573001110005', 'Barranquilla', null, '[SEED-DEMO]', v_user_id)
    returning id into v_p5;
  else
    select id into v_p1 from public.people where studio_id=v_studio_id and display_name='Luna Martínez' limit 1;
    select id into v_p2 from public.people where studio_id=v_studio_id and display_name='Kiro Beats' limit 1;
    select id into v_p3 from public.people where studio_id=v_studio_id and display_name='Valeria Ríos' limit 1;
    select id into v_p4 from public.people where studio_id=v_studio_id and display_name='Norte Records SAS' limit 1;
    select id into v_p5 from public.people where studio_id=v_studio_id and display_name='DJ Sombra' limit 1;
  end if;

  -- Obras
  if not exists (select 1 from public.works where studio_id = v_studio_id and notes = '[SEED-DEMO]') then
    insert into public.works (studio_id, title, status, work_type, genre, language, notes, created_by)
    values (v_studio_id, 'Noche de Prueba', 'lanzada', 'single', 'Urbano', 'es', '[SEED-DEMO]', v_user_id) returning id into v_w1;
    insert into public.works (studio_id, title, status, work_type, genre, language, notes, created_by)
    values (v_studio_id, 'Medianoche', 'en_proceso', 'single', 'R&B', 'es', '[SEED-DEMO]', v_user_id) returning id into v_w2;
    insert into public.works (studio_id, title, status, work_type, genre, language, notes, created_by)
    values (v_studio_id, 'Ruta 57', 'borrador', 'ep', 'Trap', 'es', '[SEED-DEMO]', v_user_id) returning id into v_w3;
    insert into public.works (studio_id, title, status, work_type, genre, language, notes, created_by)
    values (v_studio_id, 'Brisa (Demo)', 'en_proceso', 'single', 'Afrobeat', 'es', '[SEED-DEMO]', v_user_id) returning id into v_w4;
  else
    select id into v_w1 from public.works where studio_id=v_studio_id and title='Noche de Prueba' limit 1;
    select id into v_w2 from public.works where studio_id=v_studio_id and title='Medianoche' limit 1;
    select id into v_w3 from public.works where studio_id=v_studio_id and title='Ruta 57' limit 1;
    select id into v_w4 from public.works where studio_id=v_studio_id and title='Brisa (Demo)' limit 1;
  end if;

  -- Contratos
  if not exists (select 1 from public.contracts where studio_id = v_studio_id and description = '[SEED-DEMO]') then
    insert into public.contracts (studio_id, title, contract_type, person_id, amount_minor, currency, start_date, end_date, status, description, payment_frequency, created_by)
    values (v_studio_id, 'Producción EP Ruta 57', 'production', v_p2, 250000000, 'COP', current_date - interval '30 days', current_date + interval '150 days', 'en_ejecucion', '[SEED-DEMO]', 'mensual', v_user_id)
    returning id into v_c1;

    insert into public.contracts (studio_id, title, contract_type, person_id, amount_minor, currency, start_date, end_date, status, description, payment_frequency, created_by)
    values (v_studio_id, 'Licencia Noche de Prueba', 'license', v_p4, 120000000, 'COP', current_date - interval '10 days', current_date + interval '355 days', 'firmado', '[SEED-DEMO]', 'trimestral', v_user_id)
    returning id into v_c2;

    insert into public.contracts (studio_id, title, contract_type, person_id, amount_minor, currency, start_date, end_date, status, description, payment_frequency, created_by)
    values (v_studio_id, 'Gestión Artística Luna Martínez', 'management', v_p3, 80000000, 'COP', current_date - interval '5 days', current_date + interval '180 days', 'borrador', '[SEED-DEMO]', 'mensual', v_user_id)
    returning id into v_c3;

    -- Pagos/cuotas
    insert into public.payments (studio_id, contract_id, concept, due_date, amount_minor, currency, status, paid_at, created_by)
    values
      (v_studio_id, v_c1, 'Cuota 1', current_date - interval '30 days', 125000000, 'COP', 'paid', now() - interval '28 days', v_user_id),
      (v_studio_id, v_c1, 'Cuota 2', current_date + interval '30 days', 125000000, 'COP', 'pending', null, v_user_id),
      (v_studio_id, v_c2, 'Cuota 1', current_date - interval '10 days', 60000000, 'COP', 'paid', now() - interval '9 days', v_user_id),
      (v_studio_id, v_c2, 'Cuota 2', current_date + interval '80 days', 60000000, 'COP', 'pending', null, v_user_id),
      (v_studio_id, v_c3, 'Cuota 1', current_date + interval '15 days', 40000000, 'COP', 'pending', null, v_user_id),
      (v_studio_id, v_c3, 'Cuota 2', current_date + interval '45 days', 40000000, 'COP', 'pending', null, v_user_id);
  end if;

  -- Eventos
  if not exists (select 1 from public.events where studio_id = v_studio_id and notes = '[SEED-DEMO]') then
    insert into public.events (studio_id, name, venue, event_date, show_time, notes, person_id, created_by)
    values
      (v_studio_id, 'Showcase Medallo Live', 'Teatro Matacandelas', current_date + interval '7 days', '20:00', '[SEED-DEMO]', v_p1, v_user_id),
      (v_studio_id, 'Sesión de Fotos Prensa', 'Estudio Norte', current_date + interval '2 days', '10:00', '[SEED-DEMO]', v_p5, v_user_id),
      (v_studio_id, 'Listening Party EP Ruta 57', 'Rooftop 57', current_date + interval '21 days', '19:30', '[SEED-DEMO]', v_p3, v_user_id);
  end if;

  -- Cuentas por pagar
  if not exists (select 1 from public.accounts_payable where studio_id = v_studio_id and notes = '[SEED-DEMO]') then
    insert into public.accounts_payable (studio_id, payee, concept, amount_minor, currency, due_date, status, paid_at, notes, created_by)
    values
      (v_studio_id, 'Estudio Norte', 'Alquiler sala de grabación (8 horas)', 45000000, 'COP', current_date + interval '3 days', 'pending', null, '[SEED-DEMO]', v_user_id),
      (v_studio_id, 'Kiro Beats', 'Beat exclusivo “Brisa”', 80000000, 'COP', current_date + interval '10 days', 'pending', null, '[SEED-DEMO]', v_user_id),
      (v_studio_id, 'Diseños La 80', 'Arte de portada EP Ruta 57', 35000000, 'COP', current_date - interval '2 days', 'pending', null, '[SEED-DEMO]', v_user_id),
      (v_studio_id, 'FotoLab Medellín', 'Sesión de fotos prensa', 25000000, 'COP', current_date - interval '15 days', 'paid', now() - interval '14 days', '[SEED-DEMO]', v_user_id);
  end if;

  raise notice 'Seed demo aplicado al studio % (user %).', v_studio_id, v_user_id;
end $;
