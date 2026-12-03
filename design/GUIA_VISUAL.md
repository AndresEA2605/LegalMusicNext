# Guía visual e interacción

## Referencia

La referencia nueva guía esta iteración: contraste carbón y marfil, acento lima, contornos finos y paneles de vidrio esmerilado. LegalMusic conserva esa sensación pulida, pero usa la transparencia con límites para que contratos, importes y fechas sigan siendo fáciles de leer.

## Principios

- **Contraste carbón/marfil:** alternar una vista oscura para el resumen con superficies claras para formularios y datos densos.
- **Lima como señal:** usar el lima para la acción principal, selección activa y estados positivos; no como color de todos los elementos.
- **Vidrio con propósito:** transparencias y desenfoque en navegación, paneles flotantes y agrupaciones. Inputs y texto mantienen una base suficientemente opaca.
- **Contorno fino:** delimitar controles con borde de bajo contraste y reforzarlo al enfocar, seleccionar o pasar el puntero.
- **Controles por forma:** reservar círculos para acciones inmediatas, flechas para avanzar/abrir y puntos para elegir una página; mantener etiquetas cortas y accesibles.
- **Jerarquía primero:** resumen y próxima acción aparecen antes de listados secundarios.
- **Poca exposición de datos personales:** usar nombres de proyecto o roles cuando el nombre de una persona no sea necesario; no mostrar emails/teléfonos en dashboard ni en vistas generales.
- **Mismo lenguaje, distinta composición:** dashboard con tarjetas compactas en móvil y columnas/listas en web; no comprimir tablas de escritorio hasta hacerlas ilegibles.
- **Procesos guiados y breves:** mostrar progreso, agrupar por decisión y pedir solo lo necesario para terminar.
- **Repetir sin fricción:** ofrecer plantillas, valores recientes y «guardar y crear otro» con los campos estables conservados.
- **Accesibilidad:** contraste de texto suficiente, foco visible, objetivos táctiles amplios y estados no comunicados solo mediante color.

## Tokens de exploración

| Token | Valor | Uso |
|---|---|---|
| Carbón | `#10120F` | Fondo oscuro y navegación |
| Marfil | `#F2F4EB` | Formularios, superficies claras |
| Vidrio oscuro | `rgba(30, 34, 29, .72)` | Tarjetas flotantes sobre fondo oscuro |
| Vidrio claro | `rgba(245, 247, 238, .72)` | Paneles translúcidos sobre fondo claro |
| Lima | `#D8FF45` | Acción principal y selección |
| Lima suave | `#E6FF84` | Acento sobre superficies oscuras |
| Texto oscuro | `#171B14` | Texto sobre marfil/lima |
| Texto claro | `#F8FAEF` | Texto sobre carbón |

Los valores son una primera dirección. Antes de usarlos en la app se revisará contraste en texto pequeño y estados de foco.

## Transparencia e interacción

- El vidrio combina un relleno translúcido, `backdrop-filter` moderado, borde de 1 px y sombra interior muy sutil; no se usa solo desenfoque.
- Bajo texto e importes, la superficie debe ser más opaca para que contenido de fondo no interfiera.
- No apilar paneles translúcidos sin límite: cada grupo visual debe tener un borde o separación perceptible.
- Al tocar, un botón baja ligeramente de escala; al pasar el puntero se eleva y aclara el borde; al recibir foco de teclado muestra un contorno visible.
- Los controles seleccionados cambian relleno y etiqueta, no solo color. El estado debe seguir claro sin animación.
- Mantener transiciones cortas y respetar `prefers-reduced-motion`.
- En el dashboard, las métricas principales se recorren con deslizamiento horizontal, flechas, puntos o teclado; todos cambian el mismo indicador activo.
- Contratos se presentan como un mazo apilado: deslizar descarta la tarjeta frontal y muestra la siguiente; las flechas y los puntos ofrecen el mismo control.
- Cada tarjeta de contrato prioriza nombre/tipo, proyecto, estado, valor total, porcentaje cobrado, saldo pendiente y fecha de la siguiente cuota; tocarla abre el detalle.
- Una flecha hacia abajo expande la información relacionada sin navegar a otra pantalla; su orientación y `aria-expanded` reflejan el estado.
- La navegación inferior usa iconos con nombres accesibles y una marca circular visible para la sección activa.

## Tema configurable

- El tema inicial es **oscuro**. En Opciones/Apariencia se puede elegir **Oscuro**, **Claro** o **Sistema**.
- La elección queda persistida localmente en web y móvil mientras no haya autenticación; al conectar la cuenta se sincronizará con `user_preferences`. «Sistema» sigue el tema del dispositivo y actualiza la vista si el sistema cambia.
- Cada componente tiene tokens para ambos temas; no se invierten colores con filtros. Formularios, menús, modales, estados, bordes, foco y navegación tienen variantes explícitas.
- Mantener el acento lima en ambos temas, con borde/foco visible. En tema claro se usa texto oscuro sobre lima; en tema oscuro se conserva texto claro sobre carbón.
- Si el desenfoque no está disponible, el relleno translúcido sube su opacidad para conservar contraste.
- La opción vive en **Opciones → Apariencia**, con una vista previa breve y etiqueta seleccionada; el cambio se aplica inmediatamente.

## Patrón de procesos

Cada proceso usa el mismo lenguaje: progreso claro, secciones cortas, volver sin perder lo escrito, un resumen antes de confirmar cuando hay dinero o relaciones y una salida rápida al terminar. La cantidad de pasos depende de las decisiones reales; no se añade una pantalla por cada campo.

| Proceso | Pasos guiados, con resumen final | Datos mínimos | Acelerador de repetición |
|---|---|---|---|
| Persona | Nombre → rol → contacto opcional → resumen y confirmar | Nombre visible | «Crear otra» conserva el rol; contacto nunca es obligatorio |
| Obra | Título → metadatos → participantes → composición/letra → publishing/master → resumen y confirmar | Título | Copiar estructura sin duplicar personas ni porcentajes por accidente |
| Contrato | Proyecto → contraparte → tipo → alcance → inicio → vigencia → valor → frecuencia y primer vencimiento → resumen editable y confirmar | Proyecto | Plantilla o repetición controlada; revisar datos específicos antes de crear |
| Evento | Nombre → fecha → horario → lugar → relación/producción → resumen y confirmar | Nombre y fecha | Repetir formato y ofrecer crear el rider relacionado |
| Rider | Evento → plantilla → PA/monitoreo → micrófonos → backline → producción → resumen y confirmar | Evento | Reutilizar una plantilla y revisar cada sección técnica |
| Pago | Contrato/cuota → importe → fecha → estado/medio opcional → resumen y confirmar | Contrato o cuota | Sugerir siguiente cuota; revisar importe y fecha antes de registrar |
| Recordatorio | Canal → vista previa del mensaje → confirmar y abrir | Pago/evento seleccionado | Plantilla y canal recientes; revisar texto antes de compartir |

Cada creación avanza poco a poco: un tema de decisión por paso, una pregunta clara y pocos campos. En el resumen final se muestra todo lo que se va a crear, con «Editar» junto a cada sección para volver directamente a corregirla. La acción final dice explícitamente «Sí, crear…». No se guarda el registro antes de esa confirmación.

Al volver a un paso, se conservan los datos ya escritos. Se valida cada dato en el paso donde se introduce y se guarda el borrador automáticamente. El progreso indica el paso actual y el total; los campos opcionales se muestran cuando son necesarios o dentro de «Más detalles».

En web, los borradores temporales de personas, obras, eventos y riders se limitan a la pestaña actual y se aíslan por cuenta/estudio (y por evento en el caso del rider); se eliminan al guardar. Nunca se persisten contraseñas. El registro avanza por correo y contraseña, y solo crea el estudio después de confirmar el correo cuando Supabase requiere esa confirmación.

Las acciones rápidas que no crean registros (por ejemplo, abrir un pago ya existente o marcar una tarea completada) pueden seguir siendo de un toque. Si la acción crea o registra algo, lleva su propio flujo y resumen final.

## Datos y repetición

- Distinguir **requerido**, **calculado** y **opcional**. Evitar solicitar otra vez valores derivados o ya guardados en la persona, contrato u obra relacionada.
- Seleccionar personas y proyectos existentes; no volver a escribir sus datos en cada registro.
- Completar cuotas desde el calendario del contrato y permitir revisar o ajustar antes de guardar.
- Para un plan recurrente, pedir una sola fecha (el primer vencimiento) y generar las cuotas hasta la fecha final de vigencia, usando la frecuencia como intervalo; no pedir manualmente la cantidad de cuotas.
- Ofrecer bimestral (cada 2 meses), trimestral (cada 3), semestral (cada 6) y anual (cada 12); mantener las fechas de vigencia separadas de los vencimientos.
- Permitir actualizar el estado del contrato desde su detalle, con una acción explícita de guardar y respetando los roles de escritura existentes.
- Ofrecer plantilla o duplicado al comienzo, con una vista previa de qué datos se reutilizan.
- «Guardar y crear otro» conserva solo valores estructurales (tipo, plantilla, categorías y configuración de cuotas). Limpia identificadores, notas, fechas y datos específicos de la contraparte.
- Permitir crear varios registros seguidos y volver a la lista sin reiniciar filtros ni búsqueda.
- Guardar borradores automáticamente y restaurarlos si el usuario abandona el flujo.
- No exigir teléfono, email, dirección ni documento personal salvo que sean necesarios para esa operación.

## Pantallas exploradas

1. **Bienvenida:** propuesta de valor breve y dos caminos claros: crear espacio o entrar.
2. **Inicio:** resumen compacto de contratos activos y saldo pendiente; a continuación, cobros vencidos/próximos y siguiente evento. Accesos rápidos y cifras por área quedan después de las prioridades, y los contratos recientes cierran la vista con su progreso de cobro.
3. **Nuevo contrato:** flujo interactivo de nueve pasos, con una pregunta por paso, volver, edición desde el resumen final, confirmación explícita, tema oscuro y modos claro/sistema disponibles en Opciones.

Ver `preview.html` para el prototipo visual interactivo. La selección de tema se persiste solo en este prototipo; los flujos y resúmenes son demostrativos y todavía no guardan datos de negocio.
