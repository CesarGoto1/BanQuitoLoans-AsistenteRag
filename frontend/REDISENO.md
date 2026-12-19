# Rediseño del frontend BanQuito RAG

Entrega local verificada el 19 de diciembre de 2026. El frontend está funcionando en [http://127.0.0.1:5112](http://127.0.0.1:5112). El backend existente sigue respondiendo en su puerto habitual, 8112.

## Resultado

Se rediseñaron el acceso, el portal del cliente y el portal del analista. La aplicación sigue siendo independiente y conserva la biblioteca React exportable. No se retomó la evaluación de modelos ni la ingesta documental del trabajo anterior.

El cliente entra con el asistente cerrado. Un robot SVG original, de colores institucionales, abre una conversación flotante con mensajes, streaming, citas desplegables, borrador y un único botón de envío. Minimizar conserva la conversación y permite que termine la respuesta. Una respuesta recibida con el panel cerrado activa un indicador de lectura pendiente. Salir o cambiar de cuenta cancela las solicitudes pendientes y limpia los mensajes.

El analista ve exclusivamente la pestaña **Asistente RAG / Gestión documental**, sin conversación, lanzador ni herramientas de evaluación. El catálogo incluye búsqueda, filtros, orden, paginación y detalle. La carga admite varios PDF, selección o arrastre, validación, eliminación de duplicados de la selección, estados por archivo y reintentos. Se conservaron las operaciones existentes de versiones, metadatos, activación, reindexación y eliminación, con confirmaciones cuando corresponde.

## Referencia visual y decisiones

Se consultó el código de Originación en modo de lectura en el [commit fbc667edd73c2c301b15730fa649ec5977d6e99a](https://github.com/CesarGoto1/BanQuitoLoans-Originacion/tree/fbc667edd73c2c301b15730fa649ec5977d6e99a/frontend). Se revisaron App.jsx, InicioSesionPage.jsx, PortalClientePage.jsx, MisSolicitudesPage.jsx, PortalAnalistaPage.jsx, SolicitudesPagina.jsx, BandejaPagina.jsx, DetalleSolicitudPagina.jsx, PanelDecisionPrestamo.jsx y styles/banquito.css. Originación no se clonó, ejecutó, integró ni modificó.

Se adoptaron el azul #035f99, el amarillo #ffd344, superficies claras, cabecera blanca, botones primarios amarillos y subrayado amarillo de la pestaña activa. La marca conserva el nombre BanQuito y recibe un recurso SVG local. La tipografía usa alternativas locales; en el navegador de esta computadora se verificó Segoe UI. No se incorporaron fuentes, iconos ni recursos visuales de servicios externos. No había una imagen de robot adjunta accesible en esta solicitud; se creó el SVG original descrito en las instrucciones.

Los estilos de la biblioteca están acotados a `.bq-ui`; la cabecera, navegación y estilos de la página anfitriona quedan en la aplicación independiente. El chat se adapta al espacio disponible, incluye áreas seguras móviles y respeta la reducción de movimiento.

## Archivos modificados y nuevos

Rutas relativas a `frontend/`:

| Archivo | Cambio |
| --- | --- |
| `index.html` | Favicon local y viewport para adaptación al teclado. |
| `package.json` | Formato; se conservaron scripts, versiones y dependencias. |
| `src/main.jsx` | Montaje del nuevo portal y conexión con la notificación de sesión expirada. |
| `src/App.jsx` | Nuevo acceso y portales separados por rol; ciclo de sesión y limpieza por identidad. |
| `src/api.js` | Errores de red legibles y notificación opcional de HTTP 401; se conservaron rutas, cargas útiles, CSRF y SSE. |
| `src/app.css` | Estilos del acceso, cabecera, navegación y bienvenida de la aplicación independiente. |
| `src/styles.css` | Estilos compartidos del chat, catálogo, formularios, diálogos y adaptación móvil. |
| `src/components/AsistenteVirtual.jsx` | Chat rediseñado y nuevo contenedor flotante, conservación al minimizar y fuentes. |
| `src/components/GestionDocumental.jsx` | Catálogo, carga múltiple, detalle y operaciones documentales. |
| `src/components/Visuales.jsx` | Iconos SVG, robot original, marca y diálogo accesible. |
| `src/documentos.js` | Búsqueda, orden, estados, fechas y validación de archivos. |
| `src/assets/banquito.svg` | Favicon institucional local. |
| `src/index.js` | Conserva los exports existentes y añade `AsistenteFlotante`. |
| `test/api.test.js` | Regresión de sesión inválida, permisos, red y cancelación. |
| `test/documentos.test.js` | Pruebas de catálogo y validación de archivos. |
| `test/package-consumer.js` | Comprueba también el nuevo export en un consumidor local aislado. |
| `test/fixture.html`, `test/fixture.jsx` | Entorno de frontend aislado para operaciones que modificarían datos. |
| `test/redisenio.e2e.mjs` | Pruebas de aceptación con Chrome real, fixtures y API local. |
| `test/capturar-antes.mjs` | Herramienta histórica para capturar la interfaz anterior; no forma parte de la regresión del nuevo diseño. |
| `test/resultados/.gitignore` | Mantiene las evidencias de ejecución locales fuera del seguimiento de Git. |
| `REDISENO.md` | Este informe. |

No se modificaron las configuraciones de Vite, el archivo de bloqueo de dependencias ni las versiones instaladas. React permanece en 19.3.1 y Vite en 8.3.7. Las comprobaciones utilizaron Node privado 24.24.0 y npm privado 11.17.0 ya disponibles.

## Pruebas y resultados finales

| Verificación | Resultado |
| --- | --- |
| `npm test` | 8 aprobadas, 0 fallidas. |
| Chrome mediante Playwright | 22 aprobadas, 0 fallidas. |
| Escenarios de navegador con fixtures aislados | 18 aprobados. |
| Escenarios con API local real | 3 aprobados: acceso cliente, consulta con fuente, acceso y lectura documental del analista. |
| Comprobación final de consola y red | Aprobada; sin errores registrados. |
| `npm run build` | Aplicación compilada correctamente. |
| `npm run build:lib` | Biblioteca compilada correctamente. |
| `npm run test:package` | `npm pack` local, instalación y compilación del consumidor correctas. Sin publicación. |
| Formato y comentarios | 22 archivos de código/configuración comprobados; formato idempotente y 0 comentarios. |
| Preservación fuera del frontend | 63 archivos comparados por SHA-256 con la línea base: 0 modificados. |
| Disponibilidad al entregar | Frontend HTTP 200; endpoint de sesión del backend responde. |

La suite de navegador comprueba apertura, borrador, sugerencias, envío, streaming, citas, minimización antes y después de la respuesta, una sola petición, reintento sin duplicados, cancelación, sesión y cambio de cuenta. También comprueba errores transitorios de red, posición de scroll, Enter y composición de texto, foco y Escape, contenido escapado y enlaces seguros.

Para el analista se comprueban ausencia de chat incluso con acceso directo, búsqueda con títulos largos, filtros, paginación, conservación del catálogo al cerrar detalles, carga múltiple, arrastre, duplicados, errores parciales, reintentos, edición, versiones y confirmaciones. Las operaciones de carga, activación, reindexación y eliminación se prueban con fixtures aislados de frontend; no se ejecutaron contra los documentos reales.

Se revisaron tamaños 1440×900, 768×1024 y 390×844, además de alturas reducidas de 460 y 320 px para comprobar que el campo y el envío permanecen dentro del área visible. Se comprobó la preferencia de movimiento reducido. Estas pruebas usan viewports de Chrome; no equivalen a una prueba en un teléfono físico con teclado nativo.

### Consulta real

Pregunta: **«¿Hasta cuánto me presta BanQuito para consumo?»**

Respuesta visible: **«Monto De USD 500,00 a USD 30.000,00 [1]»**. Se mostraron las fuentes entregadas por la API y se verificó la primera mediante su endpoint autorizado. La prueba minimizó el chat, lo reabrió durante la solicitud, volvió a minimizarlo y esperó la respuesta sin leer. Se comprobó una sola petición a `/consultas/stream`, sin pérdida de conversación.

El recorrido completo medido, desde el envío hasta la comprobación de la fuente e incluyendo las interacciones y capturas, duró **170.547 ms, aproximadamente 171 segundos**. Es una medición del flujo completo; no aísla la latencia del modelo. No se ajustaron el modelo, Ollama ni el backend durante esta tarea.

Evidencias de la ejecución final:

- [Resultados de navegador](test/resultados/redisenio.json) y [registro final](test/resultados/navegador-real-minimizado.log).
- [Consulta real](test/resultados/consulta-real.json) y [resumen de entrega](test/resultados/resumen-final.json).
- [Pruebas unitarias](test/resultados/unitarias.log).
- [Build de aplicación](test/resultados/build-app.log), [build de biblioteca](test/resultados/build-biblioteca.log) y [consumidor del paquete](test/resultados/paquete-consumidor.log).
- [Auditoría de formato y comentarios](test/resultados/formato-final.json) y [preservación de archivos](test/resultados/limites-despues.json).

## Capturas locales

Las capturas con API real corresponden a los documentos y respuestas locales existentes. Las capturas de carga y de operaciones documentales usan el entorno aislado.

| Vista | Captura |
| --- | --- |
| Acceso final | [Inicio de sesión](test/resultados/login-final.png) |
| Cliente con chat cerrado, API real | [Portal del cliente](test/resultados/cliente-real-cerrado.png) |
| Conversación con respuesta real | [Chat abierto](test/resultados/chat-real-conversacion.png) |
| Conversación real en móvil | [Chat móvil](test/resultados/chat-movil-real.png) |
| Fuentes reales desplegadas | [Fuentes documentales](test/resultados/chat-real-fuentes.png) |
| Catálogo real del analista | [Gestión documental](test/resultados/analista-real-catalogo.png) |
| Detalle documental real | [Detalle](test/resultados/analista-real-detalle.png) |
| Carga de archivos, fixtures | [Subida de documentos](test/resultados/analista-carga.png) |
| Analista móvil, fixtures | [Catálogo móvil](test/resultados/analista-390.png) |
| Altura reducida, fixtures | [Chat con 320 px de altura](test/resultados/chat-390-320.png) |

Referencia del RAG antes del rediseño: [acceso](test/resultados/antes-login.png), [cliente](test/resultados/antes-client.png) y [analista](test/resultados/antes-analyst.png).

## Correcciones verificadas

- Se separó visibilidad y estado del chat para que minimizar no desmonte la conversación ni cancele el streaming.
- Se impidieron envíos duplicados y respuestas tardías de otra sesión; un fallo transitorio de red conserva la conversación.
- Se corrigieron las dimensiones mínimas del panel flotante para mantener el envío visible con alturas reducidas.
- Se añadieron etiquetas accesibles precisas, manejo del foco y errores legibles dentro de los diálogos.
- Se evitaron duplicados al seleccionar o arrastrar archivos y se conserva el estado individual cuando una carga falla.
- Se completó la lectura paginada del catálogo y se protegió frente a respuestas paginadas sin avance.
- Se añadió favicon local y se verificó la ausencia de errores finales de consola y red.

## Exportaciones y límites

Se conservan `AsistenteVirtual`, `GestionDocumental` y `createApi`. Se añade `AsistenteFlotante`. Los componentes reciben el cliente API y configuración; se mantienen los callbacks existentes. La sesión, cabecera y navegación siguen perteneciendo a la aplicación anfitriona. La biblioteca se probó en un consumidor temporal bajo `frontend/consumer/`, sin intervenir en Originación.

La API actual no ofrece un endpoint autorizado para servir el binario PDF. El detalle informa esta limitación y permite consultar metadatos, versiones, cobertura y texto extraído disponible mediante los endpoints existentes. No se inventó una previsualización ni se expusieron rutas internas. El texto del detalle se limita a los primeros 30 fragmentos para mantener la vista legible.

La conversación permanece en memoria durante la sesión; minimizar la conserva y cerrar sesión la limpia. No se almacena contenido de conversación en almacenamiento permanente del navegador. Recargar completamente la página no tiene como objetivo recuperar el chat anterior.

## Acceso y reproducción

Abre [http://127.0.0.1:5112](http://127.0.0.1:5112). Ambos roles usan la misma URL y la cuenta determina el portal:

- Cliente: credenciales existentes `RAG_CLIENT_USER` / `RAG_CLIENT_PASSWORD` de `.env`.
- Analista: credenciales existentes `RAG_ANALYST_USER` / `RAG_ANALYST_PASSWORD` de `.env`.

El frontend ya está ejecutándose. Si se detiene, desde la raíz de `BanQuitoLoans-AsistenteRag`, con los servicios actuales disponibles:

```powershell
. .\scripts\common.ps1
Push-Location frontend
npm.cmd run dev
```

Para repetir las verificaciones, desde otra terminal en la misma raíz:

```powershell
. .\scripts\common.ps1
$env:npm_config_cache = Join-Path (Get-Location) 'frontend/node_modules/.cache/npm'
Push-Location frontend
npm.cmd test
npm.cmd run build
npm.cmd run build:lib
npm.cmd run test:package
node test/redisenio.e2e.mjs
Pop-Location
```

La suite de navegador utiliza el Chrome instalado y Playwright disponible en `.runtime/tools/`. Requiere el frontend activo y, para sus tres escenarios reales, el backend existente. Para ejecutar únicamente los 18 escenarios aislados: `node test/redisenio.e2e.mjs --solo-fixtures`.

## Alcance preservado

Todos los cambios de esta entrega están bajo `frontend/`. Los cambios locales previos que ya existían en README, backend y documentación se conservaron; no son cambios de este rediseño. La comprobación SHA-256 verificó los 63 archivos de la línea base fuera del frontend sin diferencias.

No se modificaron Originación, contratos REST, backend, autenticación del servidor, modelos, prompts, procesamiento documental, documentos, Docker, puertos ni configuración de despliegue. No se subieron, reindexaron ni eliminaron documentos reales. No se ejecutaron operaciones de Git que alteren el repositorio y no se publicó código ni paquetes. Las evidencias quedan localmente en `frontend/test/resultados/`.
