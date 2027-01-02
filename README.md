# LegalMusic Next

Monorepo de LegalMusic Next: una aplicación de gestión para estudios y profesionales de la música. Incluye una aplicación web conectada a Supabase y un cliente móvil Expo en desarrollo.

> **Estado del producto:** la web ofrece los flujos conectados descritos abajo. El cliente móvil tiene navegación y pantallas base, pero todavía no inicia sesión ni sincroniza datos del estudio; sus módulos muestran ese estado explícitamente.

## Contenido

- [Qué incluye](#qué-incluye)
- [Tecnologías y estructura](#tecnologías-y-estructura)
- [Requisitos](#requisitos)
- [Inicio rápido](#inicio-rápido)
- [Variables de entorno](#variables-de-entorno)
- [Supabase](#supabase)
- [Pruebas y compilación](#pruebas-y-compilación)
- [Importar datos anteriores](#importar-datos-anteriores)
- [Seguridad y modelo de datos](#seguridad-y-modelo-de-datos)
- [Documentación](#documentación)

## Qué incluye

### Aplicación web

- Acceso para estudios y colaboradores, con inicio de sesión por correo o nombre de usuario para colaboradores.
- Espacios multiestudio con roles y políticas de acceso basadas en Supabase RLS.
- Panel del estudio con resumen de actividad, cobros/cuentas por pagar, flujo, contratos recientes y agenda; exportación CSV de cartera.
- Gestión de obras musicales, participantes, porcentajes de derechos (splits), ISRC/ISWC, audio asociado y exportación de catálogo CSV.
- Personas y equipos, contratos con planes de cuotas, estado de cuenta por contrato, eventos/riders técnicos y exportación CSV.
- Gestión completa de cuotas: registrar el pago con fecha, método, referencia y notas; editar o reprogramar cuotas pendientes; reabrir cuotas pagadas; y adjuntar comprobantes privados por cuota. Las operaciones usan RPC con validación de rol y estado en la base de datos.
- Recordatorios de cuotas/eventos por WhatsApp (abre mensaje listo) y copia de recordatorio/estado de cuenta para compartir por cualquier canal.
- Calendario mensual y enlaces privados para escuchar audio compartido. Un reproductor permanece disponible al navegar por las secciones.
- Métricas de campañas mediante importación de CSV. Las conexiones OAuth de plataformas no están habilitadas; no se muestran cifras simuladas.
- Perfil de marca del estudio, portal de colaborador, preferencias de apariencia e importación de respaldos de la versión anterior.

### Aplicación móvil

El cliente Expo incluye navegación para Inicio, Contratos, Obras, Personas, Eventos y Opciones, con temas claro y oscuro. La autenticación y la sincronización de los módulos todavía están pendientes; no sustituye aún la web para gestionar datos reales.

## Tecnologías y estructura

| Ruta | Responsabilidad |
| --- | --- |
| `apps/web` | Aplicación web Next.js App Router, autenticación y flujos de gestión. |
| `apps/mobile` | Cliente Expo Router para Android e iOS; experiencia base en desarrollo. |
| `packages/domain` | Tipos compartidos de acceso y dominio. |
| `packages/design` | Tokens de tema compartidos entre clientes. |
| `supabase/migrations` | Esquema PostgreSQL, funciones RPC, RLS y configuración de Storage mediante migraciones. |
| `design` | Prototipo y guía visual. |

La web usa Next.js 16, React 19 y TypeScript. La app móvil usa Expo 58 y React Native. Los paquetes se gestionan con npm workspaces.

## Requisitos

- Node.js 20.9 o posterior y npm.
- Un proyecto de Supabase para probar autenticación y datos conectados.
- Para ejecutar Supabase localmente: Docker Desktop y Supabase CLI.
- Para ejecutar el cliente móvil en un dispositivo: Expo Go o un emulador Android/iOS compatible.

## Inicio rápido

### 1. Instalar dependencias

Desde la raíz del repositorio:

```sh
npm install
```

En Windows PowerShell, los comandos de npm también se pueden ejecutar como `npm.cmd`.

### 2. Configurar la web

Crea `apps/web/.env.local` a partir de `apps/web/.env.example` y completa las variables necesarias. Consulta [Variables de entorno](#variables-de-entorno).

### 3. Iniciar la web

```sh
npm run dev:web
```

Abre [http://localhost:3000](http://localhost:3000). La pantalla de acceso está en `/access`.

### 4. Iniciar el cliente móvil (opcional)

En otra terminal:

```sh
npm run dev:mobile
```

Usa Expo Go o un emulador. El cliente móvil actual es una base de navegación y no está conectado a Auth ni a los datos del estudio.

## Variables de entorno

La web carga las variables desde `apps/web/.env.local`. El cliente Expo usa `apps/mobile/.env.local`; hay plantillas `.env.example` en ambos directorios.

| Variable | Cliente | Uso |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Web | URL del proyecto Supabase. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Web | Clave publicable para el cliente Supabase. RLS debe proteger los datos. |
| `NEXT_PUBLIC_APP_URL` | Web | Origen público usado para crear enlaces compartidos. En producción, configura el dominio HTTPS real. |
| `AUDIO_SHARE_ENCRYPTION_KEY` | Servidor web | Clave hexadecimal aleatoria de 64 caracteres para cifrar tokens recuperables de audio compartido. |
| `ARTIST_METRICS_ENCRYPTION_KEY` | Servidor web | Clave hexadecimal aleatoria de 64 caracteres para cifrar los tokens OAuth de artistas. Usa una clave distinta a la de audio. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Servidor web | Credenciales OAuth de una aplicacion web de Google con YouTube Data API v3 y YouTube Analytics API habilitadas. |
| `YOUTUBE_ANALYTICS_REDIRECT_URI` | Servidor web | URL de retorno OAuth exacta y registrada en Google, por ejemplo `https://tu-dominio.com/api/artist-metrics/youtube/callback`. |
| `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64` | Servidor web | JSON de cuenta de servicio de Google Drive codificado en base64. Solo lectura desde servidor; compartir la carpeta de audios con su correo como Lector. |
| `SUPABASE_SERVICE_ROLE_KEY` | Servidor web | Operaciones administrativas necesarias para el acceso por nombre de usuario. Es un secreto privilegiado. |
| `PLATFORM_ADMIN_USER_IDS` | Servidor web | Lista separada por comas de UUIDs de usuarios de Supabase Auth autorizados a administrar la plataforma. No uses correos ni incluyas credenciales en el código. |
| `EXPO_PUBLIC_SUPABASE_URL` | Expo | URL de Supabase reservada para la futura conexión del cliente móvil. |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Expo | Clave publicable reservada para la futura conexión del cliente móvil. |

Para generar `AUDIO_SHARE_ENCRYPTION_KEY`:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Genera `ARTIST_METRICS_ENCRYPTION_KEY` con el mismo comando, por separado y con una salida aleatoria distinta a `AUDIO_SHARE_ENCRYPTION_KEY`. Para desarrollo local registra `http://localhost:3000/api/artist-metrics/youtube/callback` como URI de retorno; en produccion registra y configura la URL HTTPS exacta.

No publiques secretos, claves de servicio ni archivos `.env.local`. Nunca uses `SUPABASE_SERVICE_ROLE_KEY` en una variable `NEXT_PUBLIC_*` o `EXPO_PUBLIC_*`. La clave de servicio omite RLS y solo puede usarse en código de servidor.

La función de inicio de sesión por nombre de usuario requiere `SUPABASE_SERVICE_ROLE_KEY`. Sin ella, el acceso por correo sigue disponible y la web informa que falta configurar el secreto.

La consola de administración se abre desde `/admin-access` o al iniciar sesión normalmente con un usuario cuyo UUID esté en `PLATFORM_ADMIN_USER_IDS`. Crea y verifica esa cuenta de forma controlada desde Supabase Auth y configura su UUID en el entorno del servidor. El acceso de administración no ofrece registro público: las cuentas nuevas se autorizan únicamente mediante esa allowlist. La consola utiliza la clave de servicio solo en rutas protegidas del servidor y consulta únicamente cuentas, estudios, artistas y membresías; no consulta obras, contratos, pagos, archivos, eventos ni mensajes.

## Supabase

> Nota operativa: aplica las migraciones pendientes antes de usar en producción (incluye `20261230235200_contract_delete_cascade.sql` para borrado seguro de contratos con cuotas y `20270102120000_payment_management.sql` para registrar/editar/reabrir cuotas y sus comprobantes).

### Vincular un proyecto remoto

Usa primero un proyecto de desarrollo. Inicia sesión en Supabase CLI, enlaza el proyecto que quieras administrar y revisa las migraciones pendientes antes de aplicarlas:

```sh
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase migration list
npx supabase db push
```

`db push` aplica las migraciones locales pendientes al proyecto enlazado. Verifica cuidadosamente el proyecto activo antes de ejecutarlo, especialmente si tienes acceso a producción.

### Ejecutar Supabase local

Con Docker Desktop y Supabase CLI instalados:

```sh
npx supabase start
npx supabase db reset
```

`db reset` reconstruye la base local y elimina sus datos locales. No lo uses contra un proyecto remoto.

### Configuración de Auth

En **Supabase Dashboard → Authentication → URL Configuration**, configura:

- **Site URL:** `http://localhost:3000` durante el desarrollo web.
- **Redirect URLs:** `http://localhost:3000/**`, `http://127.0.0.1:3000/**` y `legalmusic://**` para los enlaces de Expo.
- Configura un proveedor SMTP antes de habilitar confirmación de correo en producción.

Actualiza las URL al dominio real cuando despliegues. El esquema del proyecto local de Supabase está en `supabase/config.toml`; la configuración del proyecto alojado se administra por separado en su Dashboard.

## Memoria y compute de Supabase

Si **Reports → Database → Memory commitment** muestra una alerta del tipo «Severe threshold crossed… Above 90% of physical RAM plus 1 GiB», no está midiendo el tamaño de las tablas: compara `Committed_AS` (memoria que el kernel ha prometido a los procesos) con `CommitLimit` (RAM + swap). En una instancia pequeña la base puede ser mínima y aun así la línea base de Postgres, Auth, Storage, Realtime y el pooler acercarse al límite; un pico de conexiones o varias consultas con sorts grandes terminan de cruzarlo.

Pasos recomendados, en orden:

1. Revisar el compute del proyecto en **Project Settings → Compute and Disk**. En instancias Nano/Micro, subir a Micro o Small suele resolver la alerta porque eleva el `CommitLimit`; es la acción con mayor impacto.
2. Aplicar las migraciones de memoria con `npx supabase db push`:
   - `20261209120000_memory_commitment_guardrails.sql`: desactiva JIT, cierra transacciones inactivas y añade índices para las consultas de listado.
   - `20261209130000_low_memory_api_roles.sql`: fija `work_mem=1MB`, `temp_buffers=1MB`, `hash_mem_multiplier=1` y desactiva el paralelismo por consulta en los roles de API.
3. Bajar `shared_buffers` a 64 MB. En una base de ~15 MB, los 224 MB por defecto de la instancia Nano solo engordaban `Committed_AS` sin mejorar la caché:
   ```sh
   npx supabase postgres-config update --remote --experimental --yes --config shared_buffers=64MB
   ```
   El cambio reinicia la base durante unos segundos.
4. Ejecutar `supabase/diagnostics/memory-commitment.sql` en el SQL Editor y revisar conexiones activas, transacciones abiertas y las consultas con más tiempo acumulado. Un pico de `idle in transaction` o de conexiones concurrentes explica la alerta mejor que el volumen de datos.
5. Desactivar Realtime si la aplicación no usa canales en tiempo real (esta app no los usa): **Dashboard → Realtime → Settings → Enable Realtime service** en off, o `PATCH /v1/projects/{ref}/config/realtime` con `{"suspend":true}`. Libera su contenedor, sus conexiones a Postgres y el replication slot.
6. Mantener las consultas externas (scripts, ETL, herramientas) en el pooler y no abrir una conexión directa por operación. La app web usa PostgREST y no necesita conexiones directas.
7. Si el uso sigue alto con el compute ya ampliado, repetir el diagnóstico antes de volver a subir de instancia.

En producción quedaron aplicados `shared_buffers=64MB`, `work_mem=1MB` por rol, JIT desactivado, `idle_in_transaction_session_timeout=15s`, Realtime suspendido y una línea base de entre 5 y 8 conexiones.

La consola de administración evita además una ráfaga de llamadas: la página de artistas resuelve correos y bloqueos con una sola RPC (`get_platform_admin_user_contacts`) en lugar de una llamada de Auth Admin por artista.

El directorio de personas sigue la misma idea: `get_people_directory` devuelve la página, el total y el resumen del estudio en una sola llamada, con búsqueda, filtros por tipo y rol, orden y métricas de obras, contratos y eventos. La gestión de equipo usa `get_studio_team`, `add_studio_member`, `update_studio_member_role` y `remove_studio_member`; así los roles se cambian sin exponer escrituras directas sobre `studio_memberships`. Migraciones: `20261209140000_team_management_and_artist_directory.sql` y `20261209141000_fix_people_directory_ordering.sql`.

## Métricas de campañas

Los perfiles con permisos de gestión pueden importar reportes CSV desde la sección de métricas. La plantilla contiene estas columnas:

```text
work_title,platform,campaign_name,period_start,period_end,reach,impressions,clicks,streams,saves,spend,currency
```

`work_title`, `platform`, `campaign_name`, `period_start` y `period_end` son obligatorias. El título de la obra debe coincidir exactamente con el registrado en el estudio. Las métricas restantes se pueden omitir; `spend` se expresa en unidades mayores de la moneda y `currency` usa un código ISO 4217 de tres letras. Se aceptan hasta 500 filas y 2 MB por archivo.

YouTube Analytics puede conectarse por OAuth al perfil de cada artista y consulta directamente las vistas, minutos vistos, suscriptores nuevos, Me gusta y compartidos de los ultimos 28 dias. La conexion requiere configurar las credenciales Google, habilitar YouTube Data API v3 y YouTube Analytics API, registrar la URL de retorno en Google y aplicar la migracion `20261204120000_artist_platform_connections.sql`. Los tokens se cifran en el servidor.

Spotify for Artists y Apple Music for Artists no ofrecen una API publica general para sus metricas privadas; Instagram y TikTok requieren credenciales y permisos propios. Sus reportes pueden importarse por CSV mientras se habilitan esas integraciones.


## Audio privado de Google Drive

Para que LegalMusic reproduzca archivos privados sin hacerlos publicos, crea una cuenta de servicio en Google Cloud, habilita Drive API, descarga su JSON de credenciales y configura `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64` en el servidor. En PowerShell puedes codificar el archivo con `[Convert]::ToBase64String([IO.File]::ReadAllBytes("service-account.json"))`. Comparte la carpeta comun de canciones con el `client_email` de la cuenta de servicio y asigna el rol **Lector**. Los permisos heredados permiten leer las canciones dentro de esa carpeta; si estan repartidas, comparte cada carpeta contenedora necesaria. El reproductor usa el API autenticado de Drive y transmite el audio al usuario con acceso al estudio.

El archivo puede seguir privado. La URL de Drive solo identifica el audio; el acceso se controla con el permiso otorgado a la cuenta tecnica. Si no se configura la cuenta de servicio, el modo antiguo requiere que el archivo tenga acceso por enlace.

La migracion `20261204130000_work_participants_cascade_person_delete.sql` permite borrar una persona y quitar su credito de las obras vinculadas. Aplicala con `npx supabase db push` desde la raiz del repositorio. El catalogo de Obras tambien permite elegir **Agrupar por artista**; una obra con varios artistas aparece bajo cada participante.

## Pruebas y compilación

Desde la raíz del repositorio:

```sh
npm test
npm run typecheck
npm run build --workspace @legalmusic/web
```

En Windows PowerShell puedes usar `npm.cmd` en lugar de `npm`. Las pruebas unitarias actuales están en `apps/web/lib/*.test.mjs`; el typecheck comprueba los workspaces web y móvil.

Las pruebas de permisos y estados de las RPC de cuotas están en `supabase/tests/payment_management_test.sql` (pgTAP). Con Docker Desktop activo y Supabase CLI:

```sh
npx supabase start
npx supabase test db
```

Nota para Windows: si `next build` con Turbopack falla con «Failed to load external module … Cannot read package config», el sistema puede estar bloqueando el recorrido de junctions («punto de montaje no confiable»). Compila con `npx next build --webpack` desde `apps/web` como alternativa local; el código es el mismo.

## Importar datos anteriores

1. En la versión anterior de LegalMusic, inicia sesión y elige **Exportar**. El JSON contiene los datos de trabajo de la cuenta, no usuarios ni contraseñas.
2. En esta app, abre **Opciones → Importar desde LegalMusic anterior** y selecciona el JSON.
3. Revisa la vista previa y las advertencias, elige el estudio correcto y confirma la importación.

La importación se realiza de forma atómica y cada archivo de origen se acepta una sola vez por estudio. Los adjuntos no se copian a Storage; cierta información extendida se conserva en notas para que puedas revisarla y cargar manualmente los documentos importantes.

## Seguridad y modelo de datos

- Los registros de negocio pertenecen a un estudio y están protegidos por Row Level Security (RLS).
- Los roles de estudio son `owner`, `admin`, `production`, `finance`, `technical` y `viewer`.
- Solo `owner` y `admin` pueden agregar, cambiar o quitar miembros del equipo; el propietario y el propio usuario quedan protegidos. Los artistas colaboradores se gestionan desde su invitación y no desde el equipo del estudio.
- Las cuentas `collaborator` ven su espacio personal y los registros asociados a su perfil, mediante RPC y políticas específicas.
- Los importes se almacenan como `bigint` en unidades menores y con código ISO 4217; no se usan números de punto flotante para dinero.
- Los archivos privados usan políticas de Storage. Las claves privilegiadas y secretos de integraciones permanecen en el servidor.
- Los enlaces de escucha son independientes de los permisos de descarga; la descarga está desactivada por defecto y se configura por enlace.
- Los tokens recuperables de audio requieren `AUDIO_SHARE_ENCRYPTION_KEY`. Los enlaces creados antes de habilitar el almacenamiento cifrado deben revocarse y volver a crearse si se necesita recuperarlos.

Más detalles en [DATA_MODEL.md](DATA_MODEL.md) y [ARCHITECTURE.md](ARCHITECTURE.md).

## Documentación

- [Modelo de datos y permisos](DATA_MODEL.md)
- [Arquitectura](ARCHITECTURE.md)
- [Plan de producto](PLAN.md)
- [Verificación de seguridad, RLS y roles](docs/security-verification.md)
- [Guía de operación, respaldos y despliegue](docs/operations-runbook.md)
- [Registro de mejoras técnicas](docs/improvements.md)
- [Guía visual](design/GUIA_VISUAL.md)
- [Prototipo visual](design/preview.html)
