# LegalMusic Next — plan de producto y ejecución

## Objetivo

Construir una nueva versión de LegalMusic para web, Android y iOS, conservando sus funciones útiles y organizándolas para equipos de estudios musicales. La app debe sentirse clara y rápida tanto en móvil como en escritorio, soportar crecimiento de datos y permitir añadir integraciones sin mezclar credenciales con la interfaz.

La app actual `Legalmusic/` queda como referencia funcional y fuente para una futura importación. Esta nueva carpeta es el proyecto destino.

## Decisiones iniciales

- **Monorepo TypeScript** para compartir tipos, validaciones, reglas de dominio y tokens visuales.
- **Web:** Next.js App Router para escritorio y navegador móvil, con navegación y componentes pensados para pantallas de gestión con listas, filtros y tablas.
- **Móvil:** Expo + React Native + Expo Router para Android y iOS, con navegación y controles nativos.
- **Backend y datos:** Supabase con PostgreSQL, Auth, Storage y Realtime cuando aporte valor. Las tablas de negocio serán relacionales y consultables con SQL.
- **Seguridad multiestudio:** cada dato de negocio pertenece a un estudio/organización; membresías y roles controlan el acceso. Las políticas de Row Level Security (RLS) protegen los registros en la base.
- **Integraciones:** adaptadores del lado servidor y funciones específicas para webhooks, tokens y secretos. La primera entrega conserva WhatsApp como enlace preparado y calendario como ICS; OAuth/calendario sincronizado se incorpora como integración posterior.
- **Despliegue propuesto:** web en Vercel y backend gestionado en Supabase. Mantener PostgreSQL, migraciones y lógica de dominio portables para poder cambiar el proveedor de hosting sin reescribir el producto.

### Por qué dos clientes

Expo Router permite compartir rutas y componentes entre Android, iOS y web. Para LegalMusic, el escritorio necesita tablas densas, navegación amplia y flujos de teclado, mientras el móvil necesita controles nativos y tareas rápidas. Por eso se recomienda un cliente web y uno móvil dentro del mismo monorepo, compartiendo el dominio y el sistema visual en vez de forzar una única interfaz idéntica.

## Jerarquía funcional

### Nivel 1: estudio y acceso

- Autenticación, perfil, estudios, invitaciones y membresías.
- Roles iniciales: propietario, administrador, producción, finanzas, técnico y consulta.
- Selector de estudio si una cuenta pertenece a más de uno.

### Nivel 2: operación

- **Inicio:** agenda próxima, pagos por cobrar, alertas y tareas pendientes.
- **Obras:** canciones, metadatos, participantes, roles y porcentajes de composición, letra, publishing y master.
- **Personas:** clientes, artistas, compositores, proveedores y equipo.
- **Contratos:** partes, valores, fechas, estado, archivos y calendario de cobros.
- **Eventos:** fecha, lugar, horarios, capacidad y contrato vinculado.
- **Riders:** requisitos técnicos y de producción vinculados a eventos.
- **Pagos:** cuotas, estado, vencimiento, registro de pago y trazabilidad.

### Nivel 3: configuración y soporte

- Notificaciones y preferencias.
- Plantillas de contratos, eventos y riders.
- Archivos y documentos privados.
- Integraciones, permisos y registros de actividad.

Las relaciones entre módulos son explícitas: estudio contiene registros; obra se relaciona con personas, contratos, eventos y riders; contrato contiene pagos y puede relacionarse con una obra/persona/evento; rider pertenece a un evento. Las relaciones no dependen de nombres escritos manualmente.

## Fases de trabajo

### Paso 1 — Blueprint de producto y arquitectura: completado

- Revisar la app actual como referencia.
- Definir plataformas, stack, modelo de organización y jerarquías.
- Crear una dirección visual y prototipo antes de implementar pantallas.
- Definir procesos graduales: una decisión por paso, navegación hacia atrás y resumen editable con confirmación final.
- Definir tema oscuro, claro y automático por sistema, configurable desde Opciones y sincronizado entre plataformas.
- Acordar fases y criterios de aceptación.
- Entregables: este plan, `ARCHITECTURE.md` y `design/preview.html` con su guía visual.

### Paso 2 — Base del nuevo proyecto: base creada, arranque local pendiente

- [x] Crear monorepo con `apps/web`, `apps/mobile` y paquetes compartidos.
- [x] Configurar TypeScript estricto y comandos de desarrollo para ambos clientes.
- [x] Crear shells iniciales web y Expo con navegación y dashboard demostrativo.
- [ ] Instalar dependencias y confirmar arranque local de los clientes.
- Criterio: los dos clientes arrancan y muestran la misma identidad de producto en sus plataformas.

### Paso 3 — Modelo de datos y seguridad: migración aplicada, pruebas de roles pendientes

- [x] Crear una migración PostgreSQL inicial para estudios, membresías, personas, obras, participantes/splits, contratos, eventos, riders, pagos, archivos, integraciones y auditoría.
- [x] Añadir claves foráneas compuestas entre tablas de negocio, restricciones e índices para acceso por estudio.
- [x] Definir políticas RLS por estudio y rol, grants mínimos, invitaciones y bucket privado.
- [x] Aplicar la migración inicial al proyecto LegalMusic de Supabase y verificar sus 21 tablas con RLS habilitado.
- [x] Verificar las funciones de estudio, las tres políticas del bucket y `legalmusic-private` como bucket privado de 25 MB.
- [ ] Comprobar permisos permitidos y denegados con usuarios de estudios distintos y probar Storage.
- Criterio: un usuario de un estudio no puede leer ni alterar datos de otro.

### Paso 4 — Sistema visual y navegación: primera implementación lista, revisión pendiente

- [x] Definir tokens semánticos compartidos de color y componentes redondeados/accesibles.
- [x] Implementar temas oscuro/claro/sistema en web y móvil; el modo sistema responde a cambios del dispositivo.
- [x] Web: shell responsive persistente con navegación lateral, encabezado y rutas de módulos.
- [x] Mostrar pantallas skeleton al cambiar de sección y mientras cargan estudio, dashboard, listas y documentos, en vez de dejar áreas vacías.
- [x] Móvil: navegación inferior con acceso directo a Inicio, Contratos, Obras, Personas y Eventos; Opciones en el encabezado.
- [x] Dashboard: resumen de actividad, cobros vencidos y próximos priorizados, siguiente evento, cifras secundarias y contratos recientes; una única RPC para evitar consultas adicionales.
- [ ] Revisar el flujo en navegador/dispositivos y comprobar contraste, teclado, lector de pantalla y cambios de tema.
- Criterio: jerarquía visual consistente, responsive y navegable con teclado y lector de pantalla en los tres modos de tema.

### Paso 5 — Acceso, estudio y permisos: base iniciada

- [x] Definir roles compartidos y capacidades de interfaz en `packages/domain/src/access.ts`.
- [x] Preparar clientes Supabase para Next.js SSR y Expo/React Native; persistencia móvil preparada con AsyncStorage.
- [x] Crear pantalla web compacta para iniciar sesión, crear cuenta y solicitar recuperación usando solo correo y contraseña.
- [x] Añadir protección de sesión web con el `proxy.ts` de Next 16 y cookies administradas por Supabase SSR.
- [x] Añadir archivos `.env.example` sin secretos.
- [x] Web: listar y cambiar entre estudios propios, y crear el primer estudio.
- [x] Guiar el registro web en dos decisiones (correo y contraseña), indicar el siguiente paso de creación del estudio y explicar la confirmación por correo sin persistir credenciales.
- [x] Presentar la creación inicial del estudio como una única decisión necesaria, sin pasos ni consultas adicionales.
- [ ] Completar invitaciones y selector/cambio de estudio móvil.
- [ ] Implementar la pantalla de acceso móvil y enlaces profundos para confirmación/recuperación.
- [ ] Verificar los roles contra RLS y registrar cambios administrativos en auditoría.
- [ ] Configurar redirects/SMTP del proyecto Supabase alojado, probar autenticación real y comprobar el ciclo completo.
- Criterio: una cuenta accede de forma segura, elige su estudio y las acciones disponibles coinciden con los permisos verificados en el servidor.

### Paso 6 — Módulos por flujos de trabajo

1. Personas y obras.
   - [x] Web: listado con búsqueda, filtros, paginación, detalle y estados vacíos/errores.
   - [x] Web: crear, editar y eliminar personas/obras; confirmación antes de borrar.
   - [x] Web: participantes de obra con porcentajes por tipo de derecho.
   - [x] Web: selector de estudio y creación inicial para habilitar el ámbito de los datos.
   - [x] Web: asistentes guiados de creación de personas y obras, con borrador temporal por usuario/estudio, navegación hacia atrás y resumen editable antes de confirmar.
   - [x] Recuperar los borradores temporales de personas, obras, eventos y riders al volver al flujo; eliminarlos tras guardar y no persistir contraseñas.
   - [ ] Implementar las mismas operaciones en móvil.
2. Contratos y generación/edición de cuotas.
   - [x] Web: listado, búsqueda, filtro, detalle, creación, edición y eliminación de contratos.
   - [x] Web: asistente de nueve pasos según la guía visual, con borrador local restaurable, plantillas/repetición controlada, resumen editable y confirmación explícita.
   - [x] Calcular la cantidad de cuotas a partir del primer vencimiento, la frecuencia y la fecha final de vigencia; no pedir cantidad manual y mostrar la vista previa.
   - [x] Añadir frecuencia bimestral y ampliar la restricción de base de datos mediante migración.
   - [x] Cambiar el estado del contrato desde su detalle con actualización explícita y permisos de propietario, administrador o producción.
   - [x] Crear las cuotas calculadas junto con el contrato mediante una RPC transaccional; validar sumas y permisos en la base de datos.
   - [x] Implementar edición de cuotas existentes desde el flujo de pagos; editar un contrato no altera sus cuotas ya registradas. La RPC `update_payment_installment` valida rol/estado en la base y avisa si el calendario deja de sumar el valor del contrato.
3. Eventos y riders.
   - [x] Web: asistente guiado para crear eventos, con borrador reanudable y revisión editable antes de guardarlos.
   - [x] Web: editar eventos con resumen y confirmación; eliminar con confirmación y permisos de propietario/administrador.
   - [x] Web: crear, revisar, editar y eliminar riders por evento, con borrador reanudable, micrófonos y una única operación transaccional; permisos alineados con RLS.
   - [ ] Probar el flujo de rider con evento sintético y roles production/technical en sesión autenticada.
   - [ ] Completar los flujos restantes de producción de eventos.
4. Pagos, dashboard y notificaciones.
   - [x] Reordenar Inicio para mostrar primero cobros pendientes y agenda; conservar conteos en segundo plano y el resumen compacto.
   - [x] Incluir las cinco cuotas más urgentes en la misma RPC del dashboard, sin consultas adicionales desde el cliente.
   - [x] Completar la gestión de pagos (marcar pagado, reprogramar y registrar soporte) con validación y permisos de base de datos: RPC `record_payment` (fecha, método, referencia y notas), `reopen_payment` y comprobantes privados por cuota (`file_payments`). Migración `20270102120000_payment_management.sql`; pruebas pgTAP en `supabase/tests/payment_management_test.sql` (pendientes de ejecutar con Docker).
5. Plantillas y documentos.

Cada módulo se desarrolla como flujo completo: listar, buscar, filtrar, ver detalle, crear, editar, borrar con confirmación y manejar estados vacíos/errores. Crear o registrar datos avanza un asunto por paso, permite volver y conservar lo escrito, y termina con un resumen que permite editar cada sección antes de pulsar «Sí, crear…».

### Paso 7 — Integraciones

- [x] WhatsApp: mensaje editable con revisión explícita antes de abrir WhatsApp.
- [x] Calendario: descarga ICS para eventos de día completo y con hora.
- [x] Almacenamiento privado: carga, acceso mediante URL firmada temporal y eliminación de documentos vinculados opcionalmente a contratos.
- [x] Definir interfaces de proveedor para calendario y mensajería.
- [ ] Aplicar/confirmar migración de Storage en Supabase y probar operaciones con usuarios de roles distintos.
- [ ] Añadir OAuth de Google Calendar; queda intencionalmente para después del ICS.
- Criterio: tokens y claves solo en servidor; revocación y errores visibles.

### Paso 8 — Migración y modo sin conexión

- [x] Exportar desde el usuario autenticado de la app anterior solo sus datos de trabajo; excluir usuarios y credenciales.
- [x] Validar el archivo y mostrar vista previa local antes de confirmar la importación.
- [x] Importar personas, obras/participantes, contratos, pagos, eventos, riders y relaciones con una única llamada RPC transaccional.
- [x] Bloquear identificadores repetidos, advertir sobre relaciones huérfanas y preservar metadatos de obra no representados como texto de notas; una misma exportación no se importa dos veces en el mismo estudio.
- [x] Retirar de Opciones la importación de la app anterior; el mecanismo de base de datos queda preservado, pero ya no se ofrece en la interfaz.
- [ ] Probar la importación con un respaldo sintético y sesión autenticada; revisar relaciones huérfanas y duplicados preexistentes.
- [ ] Añadir caché móvil y cola offline cuando existan flujos móviles de lectura/escritura reales; definir resolución de conflictos por entidad antes de habilitar sincronización.

### Paso 9 — Calidad y salida

- [x] Añadir pruebas automatizadas de normalización de importación, relaciones, duplicados, fechas y límites.
- [x] Comprobar la pantalla de acceso a 375, 768 y 1440 px, sin desbordamiento horizontal; probar navegación de acceso, registro y recuperación.
- [x] Validar TypeScript de web/móvil y build de producción web.
- [ ] Probar permisos, operaciones críticas y Storage con usuarios de roles y estudios distintos; no se considera sustituible por comprobar solo que RLS está habilitado.
- [ ] Medir consultas y rendimiento con conjuntos grandes; establecer umbrales antes de optimizar.
- [ ] Añadir métricas sin datos personales, guía operativa de respaldo/recuperación y probar una restauración.
- [ ] Preparar builds móviles firmados, revisar políticas legales/privacidad y completar requisitos para publicación en tiendas.

## Alcance sugerido para la primera versión usable

Autenticación y estudios; personas; obras y porcentajes; contratos; pagos; eventos/riders; dashboard; almacenamiento de documentos; enlaces de WhatsApp e ICS. La sincronización OAuth de calendario, contabilidad y pagos en línea quedan como ampliaciones, detrás de interfaces de integración.

## Reglas de diseño

- Priorizar lectura rápida: títulos claros, una acción principal por pantalla y estados visibles.
- Usar tablas/listas en escritorio cuando comparar registros sea importante; tarjetas en móvil para el mismo contenido.
- Reservar color para estado y acción; evitar llenar cada pantalla de tarjetas decorativas.
- Mantener formularios por secciones, con valores guardados, validación cercana al campo y errores recuperables.
- Acelerar la repetición con plantillas, duplicación controlada, borrador automático y «guardar y crear otro»; conservar estructura, no datos específicos de personas ni fechas.
- Cada paso presenta una pregunta o decisión principal y pocos campos relacionados; pasos previos siempre son editables desde el resumen final.
- No se crea ni registra el elemento hasta una confirmación explícita al terminar el resumen.
- Las acciones que no crean datos pueden seguir siendo rápidas de un toque.
- Los campos opcionales se completan después y las plantillas aceleran sin arrastrar fechas, identificadores ni datos personales.
- Diseñar desde datos reales y relaciones; evitar duplicar datos de cliente dentro de cada contrato.
- Cargar grandes listas por páginas y permitir búsqueda/filtros en servidor.

## Referencias oficiales consultadas

- Expo Router universal: https://docs.expo.dev/router/introduction/
- Recomendación de framework React Native: https://reactnative.dev/docs/environment-setup
- Next.js App Router: https://nextjs.org/docs/app
- Supabase PostgreSQL: https://supabase.com/docs/guides/database/overview
- Supabase RLS y grants: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase Storage y acceso: https://supabase.com/docs/guides/storage/security/access-control
- Supabase Auth SSR con Next.js: https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs
- Supabase Auth con React Native/Expo: https://supabase.com/docs/guides/auth/quickstarts/react-native

## Estado

Blueprint completado. El Paso 2 tiene instaladas las dependencias, lockfile sincronizado y los clientes web y Expo comprobados. El Paso 3 tiene aplicada la migración inicial en el proyecto LegalMusic de Supabase; las 21 tablas tienen RLS, y se verificaron las funciones de estudio y el bucket privado. Falta probar permisos por rol/estudio con cuentas separadas. El Paso 4 tiene sistema visual, temas y navegación responsive; el menú móvil ya expone Inicio, Contratos, Obras, Personas y Eventos, y falta una revisión completa de accesibilidad en dispositivos. El Paso 5 tiene acceso web Supabase SSR y configuración local; quedan invitaciones, acceso móvil, redirects/SMTP alojados y pruebas de permisos. El Paso 6 tiene flujos web para Personas, Obras, Contratos, Eventos y riders, y la gestión completa de pagos (registrar con soporte, editar/reprogramar, reabrir y adjuntar comprobantes); faltan operaciones en móvil nativo y flujos restantes de producción. El Paso 7 tiene enlaces de WhatsApp revisables, exportación ICS y gestión web de documentos privados; falta probar Storage con una sesión autenticada. El Paso 8 conserva el mecanismo de importación heredada a nivel de datos, pero su interfaz se retiró de Opciones por no ser útil para el flujo actual; la caché y cola móvil se posponen hasta tener flujos nativos conectados. El Paso 9 tiene pruebas automatizadas y builds web; faltan pruebas reales de permisos/Storage, rendimiento, restauración de respaldo y preparación legal/de builds firmados. Las operaciones de negocio requieren una sesión autenticada con membresía activa.
