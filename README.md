# LegalMusic Next

Nueva aplicación para web, Android y iOS. `../Legalmusic` se conserva como referencia funcional; esta carpeta es el proyecto nuevo.

## Estructura

- `apps/web`: aplicación web y escritorio con Next.js App Router.
- `apps/mobile`: aplicación nativa Android/iOS con Expo Router; también puede abrirse en web.
- `packages/domain`: tipos y datos de demostración compartidos.
- `packages/design`: tokens de color y temas compartidos.
- `PLAN.md`, `ARCHITECTURE.md`, `design/`: alcance, decisiones y prototipo.

## Requisitos y arranque

Usa Node.js LTS (Next.js requiere al menos Node 20.9).

```sh
npm install
npm run dev:web
```

La web abre en `http://localhost:3000`. En otra terminal:

```sh
npm run dev:mobile
```

Los enlaces compartidos de audio usan `NEXT_PUBLIC_APP_URL` si está configurada; define ahí el dominio público de la web desplegada (por ejemplo, `https://tu-dominio.com`). Si no se configura, se usa el origen actual del navegador, por lo que en desarrollo se generarán enlaces `localhost` que solo funcionan en esa máquina.

La descarga de audio se habilita individualmente para cada enlace compartido y está desactivada por defecto. Aplica también la migración `20261203203000_work_audio_share_downloads.sql` para guardar este permiso por enlace.

Para permitir volver a mostrar enlaces compartidos, configura el secreto de servidor `AUDIO_SHARE_ENCRYPTION_KEY` con 32 bytes aleatorios codificados como 64 caracteres hexadecimales. No lo compartas ni lo pongas en una variable `NEXT_PUBLIC_*`. Los enlaces creados antes de habilitar el almacenamiento cifrado no se pueden reconstruir desde su hash: hay que revocarlos y crear enlaces nuevos.

La sección **Métricas** muestra los artistas asociados a las obras de cada estudio y, en una cuenta colaboradora, únicamente las obras vinculadas a su perfil. Los perfiles con permisos de gestión pueden importar reportes CSV de cualquier plataforma con la plantilla disponible en la página; las filas se vinculan a las obras por su título exacto. No hay conexiones OAuth activas: YouTube y Meta requieren configurar apps y permisos; TikTok requiere acceso aprobado. Spotify for Artists y Apple Music for Artists no exponen sus métricas privadas en una API pública general, por lo que sus informes se importan desde CSV. No se simulan datos conectados. La migración `20261203203647_campaign_analytics.sql` prepara el almacenamiento de reportes y el acceso privado del artista.

La plantilla CSV de métricas contiene las columnas `work_title,platform,campaign_name,period_start,period_end,reach,impressions,clicks,streams,saves,spend,currency`. Las cinco primeras son obligatorias; las demás métricas pueden omitirse o dejarse vacías. `spend` se expresa en unidades mayores de la moneda (por ejemplo, `12.50`) y `currency` usa un código de tres letras. Se aceptan hasta 500 filas y 2 MB por archivo.

Ejecuta `npm test` para las pruebas unitarias actuales y `npm run typecheck` para revisar los tipos de web y móvil. La batería de pruebas aún no sustituye pruebas de autorización con cuentas de distintos roles ni la verificación de Storage.

Expo permite abrir el cliente en Android/iOS con Expo Go o iniciar su versión web desde el menú de la terminal.

Las pantallas de módulos usan Supabase cuando hay una sesión activa y una membresía de estudio. El dashboard de inicio aún conserva datos demostrativos.

### Migrar datos desde la app anterior

1. En `Legalmusic`, inicia sesión y usa **Exportar** en la barra superior. El JSON contiene solo los datos de trabajo del usuario activo; no incluye usuarios ni contraseñas.
2. En esta app, abre **Opciones → Importar desde LegalMusic anterior**, selecciona el JSON y revisa la vista previa y las advertencias.
3. Confirma la importación en el estudio correcto. Se envía en una sola llamada atómica; la misma fuente solo puede importarse una vez por estudio para prevenir duplicados.

La importación conserva información extendida no modelada como texto en las notas; no sube adjuntos al Storage. Revisa esas notas y carga manualmente los documentos importantes después.

## Datos y backend

La migración PostgreSQL inicial y el modelo de permisos se describen en [`DATA_MODEL.md`](DATA_MODEL.md). La migración inicial ya está aplicada al proyecto LegalMusic configurado; prepara otro proyecto de desarrollo para validar roles y Storage sin tocar datos de producción. El cliente no debe recibir nunca la clave `service_role`.

### Configurar Supabase

Las variables locales están en `apps/web/.env.local` y `apps/mobile/.env.local`; ambos archivos están excluidos de Git. Usa únicamente la URL del proyecto y la clave publicable. Nunca pongas una clave `service_role` o un secreto de servidor en una variable `NEXT_PUBLIC_*` o `EXPO_PUBLIC_*`.

Para vincular este workspace y comprobar/desplegar migraciones pendientes en el proyecto configurado:

```sh
npx supabase login
npx supabase link --project-ref gsfdkvujgidwcdhgxteu
npx supabase db push
```

`db push` aplica solo migraciones locales que aún no estén registradas remotamente. La migración inicial crea el esquema de negocio, sus políticas RLS y el bucket privado definidos en `supabase/migrations`. Después, en Supabase Dashboard configura Authentication → URL Configuration:

- Site URL: `http://localhost:3000` (cámbiala por el dominio web de producción al desplegar).
- Redirect URLs: `http://localhost:3000/**`, `http://127.0.0.1:3000/**` y `legalmusic://**` para el esquema de Expo.
- Configura SMTP antes de habilitar confirmación de correo en producción; el servicio de correo de prueba no es para uso real.

Para Supabase local se requiere Docker Desktop y Supabase CLI:

```sh
npx supabase start
npx supabase db reset
```

La configuración local de Auth y redirects está en `supabase/config.toml`. Los valores de URL Configuration del proyecto alojado deben establecerse por separado en su Dashboard.
