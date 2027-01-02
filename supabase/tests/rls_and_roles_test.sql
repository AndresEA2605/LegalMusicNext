-- Pruebas pgTAP de aislamiento multiestudio, roles, cascada de contratos,
-- bloqueo de secretos en studio_integrations y rutas de Storage.
-- Ejecutar con Docker activo:
--   npx supabase start
--   npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;

select plan(24);

insert into auth.users (id, email) values
  ('10000001-0000-4000-8000-000000000001', 'owner-a@test.local'),
  ('10000002-0000-4000-8000-000000000002', 'admin-a@test.local'),
  ('10000003-0000-4000-8000-000000000003', 'production-a@test.local'),
  ('10000004-0000-4000-8000-000000000004', 'finance-a@test.local'),
  ('10000005-0000-4000-8000-000000000005', 'technical-a@test.local'),
  ('10000006-0000-4000-8000-000000000006', 'viewer-a@test.local'),
  ('10000007-0000-4000-8000-000000000007', 'collab-a@test.local'),
  ('10000008-0000-4000-8000-000000000008', 'suspended-a@test.local'),
  ('20000001-0000-4000-8000-000000000001', 'owner-b@test.local');

insert into public.studios (id, name, created_by) values
  ('a0000001-0000-4000-8000-000000000001', 'Estudio Alfa', '10000001-0000-4000-8000-000000000001'),
  ('b0000001-0000-4000-8000-000000000001', 'Estudio Beta', '20000001-0000-4000-8000-000000000001');

insert into public.people (id, studio_id, display_name, person_type, created_by) values
  ('a1000001-0000-4000-8000-000000000001', 'a0000001-0000-4000-8000-000000000001', 'Artista Alfa', 'individual', '10000001-0000-4000-8000-000000000001'),
  ('b1000001-0000-4000-8000-000000000001', 'b0000001-0000-4000-8000-000000000001', 'Artista Beta', 'individual', '20000001-0000-4000-8000-000000000001');

insert into public.studio_memberships (studio_id, user_id, role, status, person_id) values
  ('a0000001-0000-4000-8000-000000000001', '10000001-0000-4000-8000-000000000001', 'owner', 'active', null),
  ('a0000001-0000-4000-8000-000000000001', '10000002-0000-4000-8000-000000000002', 'admin', 'active', null),
  ('a0000001-0000-4000-8000-000000000001', '10000003-0000-4000-8000-000000000003', 'production', 'active', null),
  ('a0000001-0000-4000-8000-000000000001', '10000004-0000-4000-8000-000000000004', 'finance', 'active', null),
  ('a0000001-0000-4000-8000-000000000001', '10000005-0000-4000-8000-000000000005', 'technical', 'active', null),
  ('a0000001-0000-4000-8000-000000000001', '10000006-0000-4000-8000-000000000006', 'viewer', 'active', null),
  ('a0000001-0000-4000-8000-000000000001', '10000007-0000-4000-8000-000000000007', 'collaborator', 'active', 'a1000001-0000-4000-8000-000000000001'),
  ('a0000001-0000-4000-8000-000000000001', '10000008-0000-4000-8000-000000000008', 'admin', 'suspended', null),
  ('b0000001-0000-4000-8000-000000000001', '20000001-0000-4000-8000-000000000001', 'owner', 'active', null);

insert into public.studio_integrations (studio_id, provider, config) values
  ('a0000001-0000-4000-8000-000000000001', 'mercadopago', '{"access_token":"TEST-SECRET-TOKEN-1234567890"}'::jsonb);

insert into public.contracts (id, studio_id, title, contract_type, amount_minor, currency, status, created_by) values
  ('c0000001-0000-4000-8000-000000000001', 'a0000001-0000-4000-8000-000000000001', 'Contrato Alfa', 'services', 200000, 'COP', 'firmado', '10000001-0000-4000-8000-000000000001');

insert into public.payments (id, studio_id, contract_id, concept, amount_minor, currency, due_date, status, created_by) values
  ('p0000001-0000-4000-8000-000000000001', 'a0000001-0000-4000-8000-000000000001', 'c0000001-0000-4000-8000-000000000001', 'Cuota 1', 200000, 'COP', current_date + 7, 'pending', '10000001-0000-4000-8000-000000000001');

insert into public.files (id, studio_id, storage_path, file_name, media_type, size_bytes, uploaded_by) values
  ('f0000001-0000-4000-8000-000000000001', 'a0000001-0000-4000-8000-000000000001', 'a0000001-0000-4000-8000-000000000001/f0000001-0000-4000-8000-000000000001/comprobante.pdf', 'comprobante.pdf', 'application/pdf', 2048, '10000001-0000-4000-8000-000000000001');

insert into public.file_payments (studio_id, file_id, payment_id) values
  ('a0000001-0000-4000-8000-000000000001', 'f0000001-0000-4000-8000-000000000001', 'p0000001-0000-4000-8000-000000000001');

create function pg_temp.set_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;

-- 1-3: Aislamiento multiestudio (Owner B no ve datos de Estudio Alfa)
select pg_temp.set_user('20000001-0000-4000-8000-000000000001');
select is_empty(
  $$select id from public.contracts where studio_id = 'a0000001-0000-4000-8000-000000000001'$$,
  'owner de Estudio Beta no puede leer contratos de Estudio Alfa'
);
select is_empty(
  $$select id from public.payments where studio_id = 'a0000001-0000-4000-8000-000000000001'$$,
  'owner de Estudio Beta no puede leer pagos de Estudio Alfa'
);
select throws_ok(
  $$insert into public.people (studio_id, display_name, person_type, created_by)
    values ('a0000001-0000-4000-8000-000000000001', 'Intruso', 'individual', '20000001-0000-4000-8000-000000000001')$$,
  '42501', null, 'owner de Estudio Beta no puede insertar personas en Estudio Alfa'
);

-- 4-5: Miembro suspendido no tiene acceso de lectura ni escritura
select pg_temp.set_user('10000008-0000-4000-8000-000000000008');
select is_empty(
  $$select id from public.contracts where studio_id = 'a0000001-0000-4000-8000-000000000001'$$,
  'miembro suspendido no puede leer contratos del estudio'
);
select throws_ok(
  $$insert into public.people (studio_id, display_name, person_type, created_by)
    values ('a0000001-0000-4000-8000-000000000001', 'Suspendido', 'individual', '10000008-0000-4000-8000-000000000008')$$,
  '42501', null, 'miembro suspendido no puede insertar personas'
);

-- 6-7: studio_integrations bloqueada completamente para authenticated (incluso owner)
select pg_temp.set_user('10000001-0000-4000-8000-000000000001');
select throws_ok(
  $$select config from public.studio_integrations$$,
  '42501', null, 'owner no puede leer secretos de studio_integrations desde cliente'
);
select throws_ok(
  $$insert into public.studio_integrations (studio_id, provider, config)
    values ('a0000001-0000-4000-8000-000000000001', 'resend', '{}'::jsonb)$$,
  '42501', null, 'owner no puede escribir studio_integrations directamente desde cliente'
);

-- 8-10: file_payments aislado de collaborator y accesible a roles del estudio
select pg_temp.set_user('10000007-0000-4000-8000-000000000007');
select is_empty(
  $$select file_id from public.file_payments where studio_id = 'a0000001-0000-4000-8000-000000000001'$$,
  'collaborator no puede leer comprobantes de file_payments del estudio'
);
select is_empty(
  $$select id from public.payments where studio_id = 'a0000001-0000-4000-8000-000000000001'$$,
  'collaborator no puede consultar tabla payments directamente'
);
select pg_temp.set_user('10000004-0000-4000-8000-000000000004');
select isnt_empty(
  $$select file_id from public.file_payments where studio_id = 'a0000001-0000-4000-8000-000000000001'$$,
  'finance puede leer comprobantes de file_payments del estudio'
);

-- 11-14: create_contract_with_schedule y permisos por rol
select pg_temp.set_user('10000003-0000-4000-8000-000000000003');
select throws_ok(
  $$select public.create_contract_with_schedule(
    'a0000001-0000-4000-8000-000000000001', 'Contrato Prod', 'services', null,
    100000, 'COP', current_date, current_date + 30, 'firmado', null, 'unico', null, null, null, null,
    '[{"concept":"Cuota única","amount_minor":100000,"due_date":"2027-02-01"}]'::jsonb
  )$$,
  '42501', null, 'production no puede crear contratos con calendario de pagos'
);
select lives_ok(
  $$select public.create_contract_with_schedule(
    'a0000001-0000-4000-8000-000000000001', 'Contrato Prod Sin Cuotas', 'services', null,
    100000, 'COP', current_date, current_date + 30, 'borrador', null, null, null, null, null, null,
    '[]'::jsonb
  )$$,
  'production puede crear contratos sin calendario de pagos'
);

select pg_temp.set_user('10000004-0000-4000-8000-000000000004');
select throws_ok(
  $$select public.create_contract_with_schedule(
    'a0000001-0000-4000-8000-000000000001', 'Contrato Fin', 'services', null,
    100000, 'COP', current_date, current_date + 30, 'firmado', null, 'unico', null, null, null, null,
    '[{"concept":"Cuota única","amount_minor":100000,"due_date":"2027-02-01"}]'::jsonb
  )$$,
  '42501', null, 'finance no puede crear contratos directamente'
);

select pg_temp.set_user('10000002-0000-4000-8000-000000000002');
select lives_ok(
  $$select public.create_contract_with_schedule(
    'a0000001-0000-4000-8000-000000000001', 'Contrato Admin', 'services', null,
    100000, 'COP', current_date, current_date + 30, 'firmado', null, 'unico', null, null, null, null,
    '[{"concept":"Cuota única","amount_minor":100000,"due_date":"2027-02-01"}]'::jsonb
  )$$,
  'admin puede crear contratos con calendario de pagos'
);

-- 15-18: Permisos de technical y viewer
select pg_temp.set_user('10000005-0000-4000-8000-000000000005');
select throws_ok(
  $$insert into public.works (studio_id, title, created_by)
    values ('a0000001-0000-4000-8000-000000000001', 'Obra Tech', '10000005-0000-4000-8000-000000000005')$$,
  '42501', null, 'technical no puede crear obras'
);
select pg_temp.set_user('10000006-0000-4000-8000-000000000006');
select throws_ok(
  $$insert into public.people (studio_id, display_name, person_type, created_by)
    values ('a0000001-0000-4000-8000-000000000001', 'Viewer Write', 'individual', '10000006-0000-4000-8000-000000000006')$$,
  '42501', null, 'viewer no puede insertar personas'
);
select isnt_empty(
  $$select id from public.people where studio_id = 'a0000001-0000-4000-8000-000000000001'$$,
  'viewer puede leer personas del estudio'
);
select throws_ok(
  $$select 1 from public.audit_events where studio_id = 'a0000001-0000-4000-8000-000000000001'$$,
  '42501', null, 'viewer no puede consultar audit_events directamente (solo owner/admin ven filas)'
);

-- 19-21: Storage helpers por prefijo de estudio
select pg_temp.set_user('10000004-0000-4000-8000-000000000004');
select ok(
  private.can_read_studio_path('a0000001-0000-4000-8000-000000000001'),
  'miembro activo puede leer ruta de su estudio'
);
select ok(
  private.has_studio_role_path('a0000001-0000-4000-8000-000000000001', array['owner','admin','finance']),
  'finance tiene permiso de escritura en ruta de su estudio'
);
select pg_temp.set_user('20000001-0000-4000-8000-000000000001');
select ok(
  not private.can_read_studio_path('a0000001-0000-4000-8000-000000000001'),
  'usuario de Estudio Beta no puede leer ruta de Estudio Alfa'
);

-- 22-24: Borrado de contrato en cascada (production bloqueado, owner permitido)
select pg_temp.set_user('10000003-0000-4000-8000-000000000003');
delete from public.contracts where id = 'c0000001-0000-4000-8000-000000000001';
select isnt_empty(
  $$select id from public.contracts where id = 'c0000001-0000-4000-8000-000000000001'$$,
  'production no puede eliminar contratos'
);

select pg_temp.set_user('10000001-0000-4000-8000-000000000001');
delete from public.contracts where id = 'c0000001-0000-4000-8000-000000000001';
select is_empty(
  $$select id from public.contracts where id = 'c0000001-0000-4000-8000-000000000001'$$,
  'owner puede eliminar el contrato'
);
select is_empty(
  $$select id from public.payments where contract_id = 'c0000001-0000-4000-8000-000000000001'$$,
  'eliminar un contrato elimina sus cuotas en cascada'
);

select * from finish();
rollback;
