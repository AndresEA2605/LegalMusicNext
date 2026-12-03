# Modelo de datos y acceso

La migración inicial está en [`supabase/migrations/20261203101859_initial_business_schema.sql`](supabase/migrations/20261203101859_initial_business_schema.sql). El perfil de marca del estudio se amplía en [`supabase/migrations/20261203210000_studio_brand_profile.sql`](supabase/migrations/20261203210000_studio_brand_profile.sql) y [`supabase/migrations/20261203212000_expand_studio_brand_profile.sql`](supabase/migrations/20261203212000_expand_studio_brand_profile.sql); la importación heredada se define en [`supabase/migrations/20261203102850_legacy_import.sql`](supabase/migrations/20261203102850_legacy_import.sql). Las tablas de negocio son multiestudio: llevan `studio_id` y usan claves foráneas compuestas para impedir relaciones entre registros de estudios distintos.

## Entidades

| Grupo | Tablas | Relaciones y propósito |
|---|---|---|
| Acceso | `studios`, `studio_memberships`, `studio_invites`, `user_preferences` | Un usuario puede pertenecer a varios estudios. `studios` guarda nombre, descripción, frase, especialidades, ubicación, logo, portada, colores, contacto y redes de marca; solo `owner` y `admin` pueden editarlo. El logo y la portada residen en el bucket público `studio-brand-assets`, limitado a imágenes JPG/PNG/WebP de 3 MB y escritura/eliminación por rol. `create_studio` crea el espacio y su dueño en una transacción; las invitaciones se aceptan con la cuenta que coincide con el correo invitado. La apariencia guarda `dark`, `light` o `system`. |
| Personas y obras | `people`, `works`, `work_participants` | Contactos mínimos y opcionales; obra musical con códigos y metadatos; participantes con roles y porcentajes independientes para composición, letra, publishing y master. |
| Contratos y pagos | `contracts`, `contract_works`, `payments` | Contrato relacionado opcionalmente con una persona y con varias obras. Cada cuota es un pago asociado al mismo estudio y contrato. Los pagos no se borran en cascada al eliminar un contrato. |
| Eventos y producción | `events`, `event_works`, `riders`, `rider_microphones` | Evento asociado opcionalmente a contrato/persona, varias obras y un rider; microfonía queda como filas editables en vez de JSON suelto. |
| Documentos | `files`, `file_contracts`, `file_works`, `file_events` | PostgreSQL guarda metadatos y relaciones; los archivos están en un bucket privado con rutas que empiezan por el UUID del estudio. |
| Integraciones y auditoría | `integration_connections`, `webhook_events`, `audit_events` | La base guarda estado y referencias, nunca tokens OAuth. La auditoría registra entidad, actor, fecha y nombres de campos modificados, sin copiar valores personales. Los webhooks quedan reservados al servidor. |
| Importación | `legacy_import_batches` | Registra una importación única por estudio y origen; `import_legacy_backup` valida permisos e inserta el paquete de forma transaccional para mantener las relaciones con una sola llamada desde el cliente. |

Los importes se guardan en `bigint` como unidades menores de la moneda y llevan un código ISO 4217 de tres letras. No se usan `float`/`real` para dinero. Las consultas de listas tienen índices que empiezan por `studio_id` y permiten ordenar o paginar de forma estable.

## Roles iniciales

| Rol | Lectura | Escritura principal |
|---|---|---|
| `owner` / `admin` | Todos los registros del estudio | Todos los módulos, perfil de marca, membresías e invitaciones; eliminación de registros. |
| `production` | Todos los registros del estudio | Personas, obras, contratos, eventos, riders y documentos. |
| `finance` | Todos los registros del estudio | Pagos y documentos. |
| `technical` | Todos los registros del estudio | Riders, su equipo y documentos. |
| `viewer` | Todos los registros del estudio | Solo lectura. |

Las políticas combinan membresía activa, rol y grants SQL explícitos. Los miembros no pueden insertar membresías directamente: se usa el RPC de creación de estudio o la aceptación de invitación. Las credenciales externas se dejan fuera del cliente y de las tablas expuestas. Los permisos del bucket son por estudio y no se permite sobrescribir un objeto existente.

## Criterios aún pendientes

- Aplicar la migración en una instancia local o de desarrollo de Supabase y revisar el SQL que acepte PostgreSQL.
- Verificar con dos usuarios de estudios distintos la lectura, inserción, actualización y eliminación, incluyendo el acceso cruzado denegado.
- Probar los permisos del bucket privado, invitaciones y funciones `SECURITY DEFINER`.
- Definir validación transaccional de totales de porcentajes de derechos junto con los flujos de edición; se permiten porcentajes incompletos mientras se está trabajando.
- Probar importación con respaldo sintético y con sesión autenticada; los documentos se conservan como metadatos de texto, no se cargan como archivos al bucket.

No se ejecutó esta migración contra una base conectada y no contiene datos reales.
