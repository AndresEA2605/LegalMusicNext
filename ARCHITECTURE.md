# LegalMusic Next — arquitectura inicial

## Vista general

```text
apps/
  web/       Next.js: escritorio y navegador móvil
  mobile/    Expo + React Native: Android e iOS
packages/
  domain/    tipos, validaciones y reglas sin dependencias de UI
  design/    tokens y contratos visuales compartidos
  api/       cliente tipado y acceso a servicios
  config/    TypeScript, lint y formato compartidos
supabase/
  migrations/  esquema PostgreSQL, permisos RLS y políticas de Storage
  functions/
```

La estructura final puede ajustarse a las herramientas elegidas al ejecutar el Paso 2; las fronteras de responsabilidad se mantienen.

## Flujo de datos

1. El cliente obtiene una sesión mediante Supabase Auth.
2. El cliente consulta o modifica datos de negocio a través de la API de Supabase bajo políticas RLS.
3. Las operaciones que usan secretos, tokens externos o lógica privilegiada pasan por una función del servidor.
4. PostgreSQL valida relaciones, restricciones y permisos; los cambios importantes quedan en auditoría.
5. Archivos privados se guardan en Storage con políticas propias y referencias asociadas al estudio.

No se coloca una clave privilegiada de Supabase en el cliente. Toda tabla expuesta lleva RLS, grants mínimos e índices compatibles con sus políticas.

## Entidades y relaciones principales

- `studios` — organización/tenant y unidad de aislamiento.
- `studio_memberships`, `studio_invites` — usuario, estudio, rol y estado de invitación.
- `user_preferences` — preferencias compartidas entre clientes, incluida apariencia (`system`, `light`, `dark`).
- `people` — persona de contacto perteneciente a un estudio.
- `works` — obra musical con metadatos, estado y porcentajes.
- `work_participants` — vínculo obra-persona, roles y porcentajes por derecho.
- `contracts` — contrato, persona/contraparte, obra opcional, importes, fechas y estado.
- `payments` — cuotas y pagos ligados a contrato, con vencimiento, estado y trazabilidad.
- `events` — agenda, lugar y contrato opcional.
- `riders`, `rider_microphones` — especificación técnica de evento y requerimientos individuales.
- `event_works`, `contract_works` — relaciones muchos-a-muchos cuando una obra participa en varias producciones.
- `files` y tablas de vínculo — metadatos de documentos privados almacenados fuera de las tablas.
- `integration_connections`, `webhook_events` — metadatos de conexiones y eventos externos; secretos solo del lado servidor.
- `audit_events` — actor, acción, entidad, fecha y cambios permitidos por política de retención.

Todos los registros de negocio incluyen `studio_id`; las entidades editables incluyen `created_at` y `updated_at`. Los importes se guardan en unidades monetarias exactas (por ejemplo, enteros en la unidad menor definida) y con código ISO de moneda; no se usan flotantes para dinero. Las relaciones entre dos entidades del estudio usan claves foráneas compuestas que incluyen `studio_id`, evitando referencias cruzadas entre estudios.

La migración inicial y la matriz de permisos están descritas en `DATA_MODEL.md`. Las credenciales OAuth y tokens de integraciones no se guardan en tablas accesibles al cliente.

## Preferencias de apariencia

La app inicia en modo oscuro. En Ajustes/Opciones, el usuario puede elegir `dark`, `light` o `system`. Los clientes resuelven `system` con la preferencia del dispositivo. Durante la etapa sin autenticación, cada cliente persiste su elección localmente; al conectar Auth, se sincroniza por cuenta a través de `user_preferences`. Los temas usan tokens semánticos compartidos (fondo, superficie, texto, borde, acento) y componentes con variantes explícitas. La transparencia se reduce automáticamente cuando el navegador no soporta desenfoque, manteniendo siempre suficiente contraste.

## Protocolo de creación y confirmación

Cada flujo de creación se modela como una secuencia de pasos pequeños con un solo asunto de decisión por paso. Un borrador conserva lo escrito al volver o salir; cada paso valida sus datos antes de avanzar. En el último paso se presenta un resumen de todos los valores, cada sección tiene una acción de edición que devuelve directamente a ese paso, y la única mutación final sucede al confirmar de forma explícita. El flujo muestra progreso, acción de volver y errores localizados. Plantillas y «crear otro» conservan solo estructura estable, nunca IDs, fechas o datos específicos de otra contraparte.

## Escala y rendimiento

- Consultas paginadas y orden estable; filtros y búsqueda ejecutados en PostgreSQL.
- Índices compuestos según patrones reales: `studio_id` más estado, vencimiento, fecha o clave de búsqueda.
- Seleccionar columnas necesarias y evitar cargar relaciones enteras para renderizar una lista.
- Realtime solo en vistas que necesiten actualización compartida inmediata.
- Archivos y medios fuera de Postgres; metadatos y permisos en Postgres.
- Particionamiento, Redis y servicios separados se agregan solo cuando métricas indiquen que son necesarios.

## Integraciones

Cada proveedor se implementa detrás de una interfaz de dominio (por ejemplo `CalendarProvider`, `MessagingProvider`, `DocumentProvider`). La interfaz normaliza capacidades y errores; credenciales, refresh tokens, webhooks, retries e idempotencia pertenecen al backend. Esto permite añadir Google, Microsoft, servicios de firma o facturación sin acoplar sus SDK a pantallas.

## Decisiones que se revisan antes de implementación

- Región de Supabase según latencia, residencia de datos y disponibilidad del plan.
- Expo/Next.js y versiones compatibles al momento de inicializar el monorepo.
- Identidad visual basada en el logo y colores existentes, con ajustes para accesibilidad y una interfaz más despejada.
- Si se necesita modo offline real, decidir por módulo y medir necesidades de sincronización antes de añadir complejidad.
