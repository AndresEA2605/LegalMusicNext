# Verificación de seguridad, RLS y roles

Este documento describe cómo ejecutar las pruebas automatizadas de base de datos (pgTAP) y la matriz manual de verificación multiestudio y por roles.

## 1. Pruebas automatizadas de base de datos (pgTAP)

Requiere Docker Desktop activo y Supabase CLI. Nunca ejecutes estas pruebas contra una base remota de producción.

```sh
npx supabase start
npx supabase test db
```

Archivos de prueba incluidos en `supabase/tests/`:
- `supabase/tests/payment_management_test.sql`: permisos, estados y auditoría de `record_payment`, `reopen_payment`, `update_payment_installment` y `file_payments`.
- `supabase/tests/rls_and_roles_test.sql`: aislamiento entre estudios A/B, bloqueo a miembros suspendidos, aislamiento de `studio_integrations` (`service_role` únicamente), aislamiento de `file_payments` respecto a `collaborator`, permisos de `create_contract_with_schedule`, rutas de Storage por prefijo de estudio y cascada de borrado de contratos.

## 2. Matriz manual de verificación (Estudio A vs Estudio B)

Prepara dos estudios reales en un entorno de desarrollo/staging:
- **Usuario A-Owner**: `owner` en Estudio A.
- **Usuario A-Admin**: `admin` en Estudio A.
- **Usuario A-Prod**: `production` en Estudio A.
- **Usuario A-Fin**: `finance` en Estudio A.
- **Usuario A-Tech**: `technical` en Estudio A.
- **Usuario A-Viewer**: `viewer` en Estudio A.
- **Usuario A-Collab**: `collaborator` vinculado a una persona específica en Estudio A.
- **Usuario A-Susp**: membresía `suspended` en Estudio A.
- **Usuario B-Owner**: `owner` en Estudio B (sin membresía en Estudio A).

### Casos por módulo y operación

| Módulo / Acción | Owner / Admin (A) | Production (A) | Finance (A) | Technical (A) | Viewer (A) | Collaborator (A) | Suspended (A) | Owner (B) sobre datos de A |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Leer personas, obras, contratos, eventos, riders | Permitido | Permitido | Permitido | Permitido | Permitido | Solo lo asignado vía RPC personal | Denegado (0 filas) | Denegado (0 filas) |
| Crear/editar personas, obras, contratos, eventos | Permitido | Permitido | Denegado | Denegado | Denegado | Denegado | Denegado | Denegado |
| Crear contrato con cuotas (`create_contract_with_schedule`) | Permitido | Denegado si incluye cuotas | Denegado (no crea contrato) | Denegado | Denegado | Denegado | Denegado | Denegado |
| Eliminar contrato (cascada a `payments`) | Permitido | Denegado | Denegado | Denegado | Denegado | Denegado | Denegado | Denegado |
| Registrar/reabrir/editar cuota (`record_payment`, etc.) | Permitido | Denegado | Permitido | Denegado | Denegado | Denegado | Denegado | Denegado |
| Vincular/leer comprobantes (`file_payments`) | Permitido | Lectura | Lectura y escritura | Lectura | Lectura | Denegado | Denegado | Denegado |
| Editar riders y microfonía (`save_event_rider`) | Permitido | Permitido | Denegado | Permitido | Denegado | Denegado | Denegado | Denegado |
| Subir archivos privados en `legalmusic-private/<studioA>/...` | Permitido | Permitido | Permitido | Permitido | Denegado | Denegado | Denegado | Denegado |
| Leer archivos privados en `legalmusic-private/<studioA>/...` | Permitido | Permitido | Permitido | Permitido | Permitido | Solo contratos/audios propios vinculados | Denegado | Denegado |
| Borrar archivos privados en `legalmusic-private/<studioA>/...` | Permitido | Denegado | Denegado | Denegado | Denegado | Denegado | Denegado | Denegado |
| Consultar `studio_integrations` vía Supabase client (anon/auth) | Denegado (`42501`) | Denegado | Denegado | Denegado | Denegado | Denegado | Denegado | Denegado |
| Configurar integración Mercado Pago (`/api/studio-integrations/mercadopago`) | Permitido | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) |
| Generar link de pago / enviar recordatorio (`/api/payments/[id]/*`) | Permitido | Denegado (`403`) | Permitido | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`404`) |
| Crear/recuperar enlaces de audio compartido (`/api/audio-share/links`) | Permitido | Permitido | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) |
| Consola plataforma (`/admin` y `/api/admin/*`) | Denegado salvo UUID en `PLATFORM_ADMIN_USER_IDS` | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) | Denegado (`403`) |

## 3. Verificación rápida de Storage y RPCs tras migrar

1. Aplica migraciones pendientes con `npx supabase migration list` y `npx supabase db push` (en staging primero).
2. Verifica en el Dashboard que RLS está activo en todas las tablas de `public`, incluyendo `studio_integrations`, `file_payments`, `webhook_events` y `artist_platform_connections`.
3. Comprueba desde la consola del navegador con una sesión `owner` que `supabase.from("studio_integrations").select("*")` devuelve error de permisos (`42501`) y nunca expone tokens.
4. Comprueba que un `collaborator` autenticado recibe 0 filas en `supabase.from("file_payments").select("*")` y `supabase.from("payments").select("*")`.
