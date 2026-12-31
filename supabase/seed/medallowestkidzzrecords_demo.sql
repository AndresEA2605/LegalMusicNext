-- Seed (solo contratos + eventos) para Medallo West Kidzz.
-- Ejecutar en Supabase SQL Editor. Idempotente: limpia [SEED-DEMO] anterior y vuelve a insertar.
do $$
declare
  v_studio_id uuid;
  v_user_id uuid;
  v_person_id uuid;
  v_c1 uuid; v_c2 uuid; v_c3 uuid; v_c4 uuid;
begin
  select s.id into v_studio_id
  from public.studios s
  where s.name ilike '%medallo%west%'
  order by s.created_at asc
  limit 1;

  if v_studio_id is null then
    raise exception 'No se encontró el studio. Studios disponibles: %',
      (select string_agg(name, ', ' order by created_at) from public.studios);
  end if;

  select sm.user_id into v_user_id
  from public.studio_memberships sm
  where sm.studio_id = v_studio_id and sm.status = 'active' and sm.role in ('owner','admin','production')
  order by case sm.role when 'owner' then 1 when 'admin' then 2 else 3 end, sm.created_at asc
  limit 1;

  if v_user_id is null then
    raise exception 'No se encontró un usuario owner/admin/production en el studio %', v_studio_id;
  end if;

  -- Usa una persona existente (si hay) para vincular contratos/eventos; no crea personas.
  select p.id into v_person_id
  from public.people p
  where p.studio_id = v_studio_id
  order by p.created_at asc
  limit 1;

  -- Limpia datos demo anteriores para no duplicar.
  delete from public.payments where studio_id = v_studio_id and contract_id in (
    select id from public.contracts where studio_id = v_studio_id and description = '[SEED-DEMO]'
  );
  delete from public.contracts where studio_id = v_studio_id and description = '[SEED-DEMO]';
  delete from public.events where studio_id = v_studio_id and notes = '[SEED-DEMO]';
  delete from public.accounts_payable where studio_id = v_studio_id and notes = '[SEED-DEMO]';
  delete from public.works where studio_id = v_studio_id and notes = '[SEED-DEMO]';
  delete from public.people where studio_id = v_studio_id and notes = '[SEED-DEMO]';

  -- Contratos (ejemplos distintos)
  insert into public.contracts (studio_id, title, contract_type, person_id, amount_minor, currency, start_date, end_date, status, description, payment_frequency, created_by)
  values (v_studio_id, 'Producción sencillo "Calle y Fe"', 'production', v_person_id, 350000000, 'COP', current_date - interval '20 days', current_date + interval '100 days', 'en_ejecucion', '[SEED-DEMO]', 'mensual', v_user_id)
  returning id into v_c1;

  insert into public.contracts (studio_id, title, contract_type, person_id, amount_minor, currency, start_date, end_date, status, description, payment_frequency, created_by)
  values (v_studio_id, 'Distribución digital EP "Barrio Fino 2.0"', 'distribution', v_person_id, 180000000, 'COP', current_date - interval '5 days', current_date + interval '360 days', 'firmado', '[SEED-DEMO]', 'trimestral', v_user_id)
  returning id into v_c2;

  insert into public.contracts (studio_id, title, contract_type, person_id, amount_minor, currency, start_date, end_date, status, description, payment_frequency, created_by)
  values (v_studio_id, 'Booking temporada festivales 2026', 'booking', v_person_id, 900000000, 'COP', current_date + interval '10 days', current_date + interval '200 days', 'borrador', '[SEED-DEMO]', 'personalizado', v_user_id)
  returning id into v_c3;

  insert into public.contracts (studio_id, title, contract_type, person_id, amount_minor, currency, start_date, end_date, status, description, payment_frequency, created_by)
  values (v_studio_id, 'Licencia sincronización "Luz Verde"', 'license', v_person_id, 220000000, 'COP', current_date - interval '45 days', current_date + interval '320 days', 'completado', '[SEED-DEMO]', 'unico', v_user_id)
  returning id into v_c4;

  -- Cuotas/pagos de esos contratos (para medir cobros)
  insert into public.payments (studio_id, contract_id, concept, due_date, amount_minor, currency, status, paid_at, created_by)
  values
    (v_studio_id, v_c1, 'Anticipo producción', current_date - interval '20 days', 150000000, 'COP', 'paid', now() - interval '19 days', v_user_id),
    (v_studio_id, v_c1, 'Entrega mezcla y master', current_date + interval '15 days', 100000000, 'COP', 'pending', null, v_user_id),
    (v_studio_id, v_c1, 'Entrega final', current_date + interval '60 days', 100000000, 'COP', 'pending', null, v_user_id),
    (v_studio_id, v_c2, 'Corte trimestral 1', current_date + interval '25 days', 60000000, 'COP', 'pending', null, v_user_id),
    (v_studio_id, v_c2, 'Corte trimestral 2', current_date + interval '115 days', 60000000, 'COP', 'pending', null, v_user_id),
    (v_studio_id, v_c2, 'Corte trimestral 3', current_date + interval '205 days', 60000000, 'COP', 'pending', null, v_user_id),
    (v_studio_id, v_c3, 'Anticipo booking', current_date + interval '10 days', 300000000, 'COP', 'pending', null, v_user_id),
    (v_studio_id, v_c3, 'Cierre gira', current_date + interval '120 days', 600000000, 'COP', 'pending', null, v_user_id),
    (v_studio_id, v_c4, 'Pago único licencia', current_date - interval '40 days', 220000000, 'COP', 'paid', now() - interval '39 days', v_user_id);

  -- Eventos (ejemplos distintos)
  insert into public.events (studio_id, name, venue, event_date, show_time, notes, person_id, created_by)
  values
    (v_studio_id, 'Rueda de prensa lanzamiento', 'Hotel Dann Carlton Medellín', current_date + interval '3 days', '11:00', '[SEED-DEMO]', v_person_id, v_user_id),
    (v_studio_id, 'Soundcheck Festival Río', 'Parque de los Deseos', current_date + interval '12 days', '15:00', '[SEED-DEMO]', v_person_id, v_user_id),
    (v_studio_id, 'Show en vivo - La Macarena', 'La Macarena', current_date + interval '18 days', '21:30', '[SEED-DEMO]', v_person_id, v_user_id),
    (v_studio_id, 'Reunión cierre campaña digital', 'Oficina MWK', current_date + interval '1 day', '09:30', '[SEED-DEMO]', v_person_id, v_user_id);

  raise notice 'Seed demo (solo contratos/eventos) aplicado al studio % (user %).', v_studio_id, v_user_id;
end $$;
