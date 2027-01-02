-- Pruebas de permisos y estados de la gestión de cuotas.
-- Ejecutar con Docker activo: npx supabase start && npx supabase test db
-- También puede pegarse en el SQL Editor de un proyecto de desarrollo/desechable
-- (nunca en producción): crea usuarios y datos de prueba y los revierte al final.
-- Requiere aplicada la migración 20270102120000_payment_management.sql.
begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;

select plan(22);

-- Datos de prueba como superusuario (antes de cambiar al rol authenticated).
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'owner-a@test.local'),
  ('22222222-2222-4222-8222-222222222222', 'finance-a@test.local'),
  ('33333333-3333-4333-8333-333333333333', 'viewer-a@test.local'),
  ('44444444-4444-4444-8444-444444444444', 'owner-b@test.local');

insert into public.studios (id, name, created_by) values
  ('aaaaaaa1-0000-4000-8000-000000000001', 'Estudio A', '11111111-1111-4111-8111-111111111111'),
  ('aaaaaaa2-0000-4000-8000-000000000002', 'Estudio B', '44444444-4444-4444-8444-444444444444');

insert into public.studio_memberships (studio_id, user_id, role) values
  ('aaaaaaa1-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'owner'),
  ('aaaaaaa1-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'finance'),
  ('aaaaaaa1-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'viewer'),
  ('aaaaaaa2-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'owner');

insert into public.contracts (id, studio_id, title, contract_type, amount_minor, currency, status, created_by) values
  ('ccccccc1-0000-4000-8000-000000000001', 'aaaaaaa1-0000-4000-8000-000000000001', 'Contrato de prueba', 'services', 300000, 'COP', 'firmado', '11111111-1111-4111-8111-111111111111');

insert into public.payments (id, studio_id, contract_id, concept, amount_minor, currency, due_date, status, created_by) values
  ('eeeeeee1-0000-4000-8000-000000000001', 'aaaaaaa1-0000-4000-8000-000000000001', 'ccccccc1-0000-4000-8000-000000000001', 'Cuota vencida', 150000, 'COP', current_date - 10, 'pending', '11111111-1111-4111-8111-111111111111'),
  ('eeeeeee2-0000-4000-8000-000000000002', 'aaaaaaa1-0000-4000-8000-000000000001', 'ccccccc1-0000-4000-8000-000000000001', 'Cuota futura', 150000, 'COP', current_date + 30, 'pending', '11111111-1111-4111-8111-111111111111');

insert into public.files (id, studio_id, storage_path, file_name, media_type, size_bytes, uploaded_by) values
  ('fffffff1-0000-4000-8000-000000000001', 'aaaaaaa1-0000-4000-8000-000000000001', 'aaaaaaa1-0000-4000-8000-000000000001/fffffff1-0000-4000-8000-000000000001/recibo.pdf', 'recibo.pdf', 'application/pdf', 1024, '11111111-1111-4111-8111-111111111111');

create function pg_temp.set_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;

-- finance registra un pago con soporte.
select pg_temp.set_user('22222222-2222-4222-8222-222222222222');
select lives_ok(
  $$select public.record_payment('eeeeeee2-0000-4000-8000-000000000002', current_date, 'Transferencia', 'REF-001', 'abono completo')$$,
  'finance puede registrar un pago con método y referencia'
);
select is((select status from public.payments where id = 'eeeeeee2-0000-4000-8000-000000000002'), 'paid', 'la cuota queda pagada');
select is((select payment_method from public.payments where id = 'eeeeeee2-0000-4000-8000-000000000002'), 'Transferencia', 'el método queda registrado');
select is((select payment_reference from public.payments where id = 'eeeeeee2-0000-4000-8000-000000000002'), 'REF-001', 'la referencia queda registrada');

-- viewer no puede registrar pagos.
select pg_temp.set_user('33333333-3333-4333-8333-333333333333');
select throws_ok(
  $$select public.record_payment('eeeeeee1-0000-4000-8000-000000000001')$$,
  '42501', null, 'viewer no puede registrar pagos'
);

-- Un estudio distinto no ve la cuota (RLS) y recibe "no encontrada".
select pg_temp.set_user('44444444-4444-4444-8444-444444444444');
select throws_ok(
  $$select public.record_payment('eeeeeee1-0000-4000-8000-000000000001')$$,
  'P0002', null, 'un usuario de otro estudio no puede registrar la cuota'
);

-- Estados y fechas inválidas.
select pg_temp.set_user('22222222-2222-4222-8222-222222222222');
select throws_ok(
  $$select public.record_payment('eeeeeee2-0000-4000-8000-000000000002')$$,
  '22023', null, 'no se puede pagar dos veces la misma cuota'
);
select throws_ok(
  $$select public.record_payment('eeeeeee1-0000-4000-8000-000000000001', current_date + 1)$$,
  '22023', null, 'la fecha de pago no puede ser futura'
);

-- Editar/reprogramar una cuota pendiente informa el total del calendario.
select is(
  (public.update_payment_installment('eeeeeee1-0000-4000-8000-000000000001', 'Cuota ajustada', 200000, current_date + 15)->>'schedule_total_minor')::bigint,
  350000::bigint,
  'editar la cuota devuelve el total vigente del calendario'
);
select is((select amount_minor from public.payments where id = 'eeeeeee1-0000-4000-8000-000000000001'), 200000::bigint, 'el valor editado queda guardado');

select pg_temp.set_user('33333333-3333-4333-8333-333333333333');
select throws_ok(
  $$select public.update_payment_installment('eeeeeee1-0000-4000-8000-000000000001', 'X', 1, current_date)$$,
  '42501', null, 'viewer no puede editar cuotas'
);

select pg_temp.set_user('22222222-2222-4222-8222-222222222222');
select throws_ok(
  $$select public.update_payment_installment('eeeeeee2-0000-4000-8000-000000000002', 'X', 1, current_date)$$,
  '22023', null, 'no se puede editar una cuota pagada'
);

-- Reabrir cuotas pagadas.
select lives_ok(
  $$select public.reopen_payment('eeeeeee2-0000-4000-8000-000000000002')$$,
  'finance puede reabrir una cuota pagada'
);
select is((select status from public.payments where id = 'eeeeeee2-0000-4000-8000-000000000002'), 'pending', 'una cuota futura reabierta queda pendiente');
select is((select paid_at from public.payments where id = 'eeeeeee2-0000-4000-8000-000000000002'), null::timestamptz, 'reabrir borra la fecha de pago');

select lives_ok(
  $$select public.record_payment('eeeeeee1-0000-4000-8000-000000000001')$$,
  'se puede pagar la cuota con vencimiento pasado'
);
select is(
  public.reopen_payment('eeeeeee1-0000-4000-8000-000000000001')->>'status',
  'overdue',
  'una cuota vencida reabierta queda vencida'
);

select lives_ok(
  $$select public.record_payment('eeeeeee2-0000-4000-8000-000000000002')$$,
  'la cuota reabierta se puede volver a pagar'
);
select pg_temp.set_user('33333333-3333-4333-8333-333333333333');
select throws_ok(
  $$select public.reopen_payment('eeeeeee2-0000-4000-8000-000000000002')$$,
  '42501', null, 'viewer no puede reabrir cuotas'
);

-- Comprobantes vinculados a la cuota.
select pg_temp.set_user('22222222-2222-4222-8222-222222222222');
select lives_ok(
  $$insert into public.file_payments (studio_id, file_id, payment_id)
    values ('aaaaaaa1-0000-4000-8000-000000000001', 'fffffff1-0000-4000-8000-000000000001', 'eeeeeee2-0000-4000-8000-000000000002')$$,
  'finance puede vincular un comprobante a la cuota'
);
select pg_temp.set_user('33333333-3333-4333-8333-333333333333');
select throws_ok(
  $$insert into public.file_payments (studio_id, file_id, payment_id)
    values ('aaaaaaa1-0000-4000-8000-000000000001', 'fffffff1-0000-4000-8000-000000000001', 'eeeeeee1-0000-4000-8000-000000000001')$$,
  '42501', null, 'viewer no puede vincular comprobantes'
);

-- La auditoría automática registró la operación (solo owner/admin la lee).
select pg_temp.set_user('11111111-1111-4111-8111-111111111111');
select isnt_empty(
  $$select 1 from public.audit_events
    where entity_table = 'payments'
      and entity_id = 'eeeeeee2-0000-4000-8000-000000000002'
      and action = 'update'$$,
  'la auditoría registra la actualización de la cuota'
);

select * from finish();
rollback;
