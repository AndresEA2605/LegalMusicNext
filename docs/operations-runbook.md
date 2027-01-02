# Guía de operación, respaldos y despliegue

Esta guía reúne los procedimientos operativos recomendados para administrar LegalMusic Next en staging y producción.

## 1. Aplicación ordenada de migraciones

Las migraciones viven en `supabase/migrations/` y se aplican en estricto orden cronológico por prefijo de fecha. **No edites migraciones ya aplicadas**; para cualquier cambio nuevo crea una migración nueva con `npx supabase migration new <nombre>`.

1. Revisa el estado antes de aplicar cambios:
   ```sh
   npx supabase login
   npx supabase link --project-ref <PROJECT_REF>
   npx supabase migration list
   ```
2. Aplica primero en un proyecto de **staging/desarrollo** y verifica RLS/pgTAP:
   ```sh
   npx supabase db push
   ```
3. Para pruebas locales aisladas (requiere Docker Desktop):
   ```sh
   npx supabase start
   npx supabase db reset
   npx supabase test db
   ```
   > **Precaución:** nunca ejecutes `db reset` contra una base de datos remota.

## 2. Respaldo y restauración de Supabase

### Respaldo lógico (Postgres)

Usa la cadena de conexión del proyecto (Dashboard → Project Settings → Database → Connection string) desde un entorno seguro, preferiblemente con `pg_dump` de la misma versión mayor de PostgreSQL:

```sh
# Respaldo de esquema + datos de public y auth (sin guardar secretos en git)
pg_dump --format=custom --no-owner --no-privileges \
  --schema=public --schema=auth \
  --file="legalmusic-backup-$(date +%Y%m%d-%H%M).dump" \
  "$SUPABASE_DB_URL"
```

Adicionalmente, verifica en **Supabase Dashboard → Database → Backups** que los backups diarios automáticos (o Point-in-Time Recovery según el plan) estén activos.

### Respaldo de Storage

Los archivos privados (`legalmusic-private`, `collaborator-files`) y los assets públicos (`studio-brand-assets`) deben respaldarse periódicamente mediante la API de Storage o sincronización controlada a un bucket externo privado (cifrado en reposo), preservando la ruta `<studio_id>/<file_id>/<filename>`.

### Prueba de restauración (obligatoria antes de depender de un backup)

Prueba periódicamente la restauración sobre un **proyecto Supabase desechable o instancia local Docker**, nunca sobre producción:

```sh
# 1. Levanta Postgres local limpio o apunta a un proyecto staging vacío
npx supabase start

# 2. Restaura el dump
pg_restore --no-owner --no-privileges --clean --if-exists \
  --dbname="$DISPOSABLE_DB_URL" \
  legalmusic-backup-YYYYMMDD-HHMM.dump

# 3. Verifica integridad y políticas RLS
psql "$DISPOSABLE_DB_URL" -c "select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;"
npx supabase test db
```

Confirma tras restaurar que:
- Todas las tablas de `public` mantienen `rowsecurity = true`.
- Existen los registros esperados en `studios`, `contracts`, `payments`, `works`, `files`.
- Un usuario de prueba inicia sesión y accede solo a su estudio.

## 3. Observabilidad y captura de errores

- **Logs estructurados en servidor**: las rutas API emiten JSON en stdout/stderr con `timestamp`, `level`, `route`, `action`, `studioId`, `userId`, `statusCode` y `code`, redactando automáticamente tokens, secretos, correos, teléfonos y cabeceras de autorización.
- **Captura de errores opcional (`SENTRY_DSN`)**: si defines `SENTRY_DSN` en el entorno del servidor, `apps/web/instrumentation.ts` (`onRequestError`) y `captureServerException` envían errores no controlados y fallos críticos al endpoint de Sentry de forma asíncrona y sin PII. Si no está definida, la app funciona normalmente sin requerir servicios externos en desarrollo.

## 4. Checklist de despliegue a producción

### Variables de entorno (Web — Vercel / servidor Node)

- **Obligatorias:**
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  - `NEXT_PUBLIC_APP_URL` (origen HTTPS exacto de producción, sin slash final)
  - `SUPABASE_SERVICE_ROLE_KEY` (solo servidor)
  - `AUDIO_SHARE_ENCRYPTION_KEY` (hex 64 chars aleatoria)
  - `PLATFORM_ADMIN_USER_IDS` (UUIDs separados por coma; nunca correos)
- **Pagos y webhooks (si se usa Mercado Pago):**
  - `MERCADOPAGO_WEBHOOK_SECRET` (obligatoria para que `/api/webhooks/mercadopago` acepte eventos; si falta, falla cerrado con `503`)
  - `MERCADOPAGO_STATE_SECRET` (recomendada; distinta a `AUDIO_SHARE_ENCRYPTION_KEY`)
  - `MERCADOPAGO_CLIENT_ID`, `MERCADOPAGO_CLIENT_SECRET`, `MERCADOPAGO_REDIRECT_URI` (OAuth multiestudio)
  - `MERCADOPAGO_ENV=production`
- **Integraciones y soporte opcional:**
  - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `YOUTUBE_ANALYTICS_REDIRECT_URI`, `ARTIST_METRICS_ENCRYPTION_KEY` (YouTube Analytics)
  - `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64` (audio privado de Drive)
  - `RESEND_API_KEY`, `REMINDERS_FROM_EMAIL` (recordatorios por correo)
  - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (rate limiting distribuido entre instancias)
  - `SENTRY_DSN` (captura de errores en servidor)

### Dominios, Auth y Webhooks

1. **Supabase Auth → URL Configuration**:
   - Site URL: `https://tu-dominio.com`
   - Redirect URLs: `https://tu-dominio.com/**`, `legalmusic://**`
   - Proveedor SMTP propio configurado antes de habilitar confirmación de correo.
2. **Webhook de Mercado Pago**:
   - URL: `https://tu-dominio.com/api/webhooks/mercadopago`
   - Eventos: `payment`
   - Copia el secret de firma en `MERCADOPAGO_WEBHOOK_SECRET`.
3. **Google Cloud OAuth (si aplica)**:
   - URI de redirección autorizado: `https://tu-dominio.com/api/artist-metrics/youtube/callback`
4. **Verificación post-despliegue**:
   - Verificar cabeceras HTTP de seguridad (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`).
   - Probar login por correo y por usuario (`/access`).
   - Probar enlace de audio compartido (`/listen#<token>`) y reproducción privada de obra.
   - Ejecutar la matriz en [`docs/security-verification.md`](security-verification.md).
