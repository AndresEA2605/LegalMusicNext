-- Cuentas por pagar demo para Medallo West Kidzz (no duplica).
do $$
declare
  v_studio_id uuid;
  v_user_id uuid;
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

  delete from public.accounts_payable where studio_id = v_studio_id and notes = '[SEED-DEMO]';

  insert into public.accounts_payable (studio_id, payee, concept, amount_minor, currency, due_date, status, paid_at, notes, created_by)
  values
    (v_studio_id, 'Estudio Norte', 'Alquiler sala de grabación (8 horas)', 45000000, 'COP', current_date + interval '3 days', 'pending', null, '[SEED-DEMO]', v_user_id),
    (v_studio_id, 'Kiro Beats', 'Beat exclusivo “Brisa”', 80000000, 'COP', current_date + interval '10 days', 'pending', null, '[SEED-DEMO]', v_user_id),
    (v_studio_id, 'Diseños La 80', 'Arte de portada EP Ruta 57', 35000000, 'COP', current_date - interval '2 days', 'pending', null, '[SEED-DEMO]', v_user_id),
    (v_studio_id, 'FotoLab Medellín', 'Sesión de fotos prensa', 25000000, 'COP', current_date - interval '15 days', 'paid', now() - interval '14 days', '[SEED-DEMO]', v_user_id),
    (v_studio_id, 'Manager Tour', 'Anticipo logística festival', 120000000, 'COP', current_date + interval '20 days', 'pending', null, '[SEED-DEMO]', v_user_id);

  raise notice 'Cuentas por pagar demo aplicadas al studio %.', v_studio_id;
end $$;
