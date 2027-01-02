# LegalMusic Mobile (`@legalmusic/mobile`)

Cliente móvil construido con **Expo 58**, **React Native 0.88** y **Expo Router**.

## Alcance actual (real)

- **Qué sí funciona hoy:**
  - Navegación base por pestañas (`Inicio`, `Contratos`, `Obras`, `Más`) y pantallas secundarias (`Personas`, `Eventos`).
  - Sistema visual conectado a `@legalmusic/design/tokens` con soporte para tema **oscuro**, **claro** y **sistema**.
  - Cliente Supabase preparado en `lib/supabase.ts` usando `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` y persistencia de sesión con `AsyncStorage` (nunca `service_role`).
- **Qué NO está conectado todavía:**
  - No existe pantalla de inicio de sesión ni manejo de sesión activa/deep links (`legalmusic://**`).
  - No hay selector de estudio activo ni consultas/mutaciones a Supabase RLS; las pantallas de módulo muestran explícitamente el estado «Sincronización pendiente».
  - No se recomienda publicar ni sustituir la web hasta completar autenticación, permisos y flujos conectados.

## Requisitos y scripts

```sh
# Desde la raíz del monorepo
npm run dev:mobile
npm run typecheck --workspace @legalmusic/mobile
```

Variables en `apps/mobile/.env.local` (copia desde `apps/mobile/.env.example`):
- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

## Próximos pasos concretos para conectar Auth + datos

1. **Autenticación y deep linking**:
   - Añadir pantalla `/access` en Expo Router (email + contraseña y recuperación), consumiendo `supabase.auth.signInWithPassword` y `auth.onAuthStateChange`.
   - Configurar manejo de `legalmusic://**` (`expo-linking`) para confirmación y recuperación de contraseña.
2. **Contexto de estudio y roles**:
   - Reutilizar `studioRoles` y `can(...)` desde `@legalmusic/domain/access`.
   - Cargar el contexto del usuario (`get_workspace_context` o consulta RLS a `studio_memberships` + `studios`) y persistir el `activeStudioId` en `AsyncStorage`.
3. **Primeros módulos de lectura/operación**:
   - Conectar `Inicio` a `get_studio_dashboard(p_studio_id)`.
   - Conectar `Contratos`, `Obras`, `Personas` y `Eventos` con consultas paginadas (`.range(...)`) y estados claros de carga, vacío y error.
4. **Caché local y builds**:
   - Evaluar caché de lectura y cola offline solo después de estabilizar los flujos conectados.
   - Configurar `eas.json`, iconos/splash y permisos de tienda antes de compilar binarios firmados.
