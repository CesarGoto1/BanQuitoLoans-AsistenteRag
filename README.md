# BanQuito Loans · Asistente RAG local

Aplicación académica independiente: cliente consulta documentos; analista administra PDF y evalúa respuestas. Incluye `AsistenteVirtual` y `GestionDocumental`, exportados por `@banquito/asistente-rag`. No integra Originación ni servicios bancarios o IA en la nube.

**Estado actual del corpus Grupo B:** 14 PDF reales verificados, 1.470 páginas registradas y 3.540 embeddings BGE-M3 almacenados en una base privada de evaluación. Dieciocho páginas de tablas escaneadas requieren revisión de OCR y sus fragmentos quedan excluidos de las respuestas. El arranque local actual utiliza `scripts/iniciar.ps1 -BaseNativa`. Consulte [comandos, cobertura y pruebas del Grupo B](docs/pruebas-grupo-b.md) y el informe privado `reports/grupo-b/INFORME_FINAL.md` para los resultados de esta validación.

Las respuestas documentales utilizan extractos seleccionados por el modelo y verificados contra la fuente citada. La recuperación reserva espacio para los fragmentos posteriores antes de ampliar el contexto de una página. Esta verificación no certifica vigencia legal ni sustituye la revisión de pertinencia del analista.

Los ejemplos sintéticos descritos más adelante se conservan para pruebas aisladas. La evaluación del Grupo B utiliza exclusivamente los originales y su base separada. Las instrucciones de Docker permanecen como alternativa de instalación; esta sesión validó los servicios nativos privados.


## Requisitos y versiones

| Componente | Versión fijada |
|---|---|
| Java | 25; probado Temurin 25.0.4.1 |
| Maven / Wrapper | 3.9.11 / 3.3.4 |
| Spring Boot / Modulith | 4.1.2 / 2.1.3 |
| Spring AI / springdoc | 2.0.4 BOM / 3.1.1 |
| PDFBox | 3.0.6 |
| PostgreSQL / pgvector | 17.7 / 0.8.1 nativos; alternativa Docker 16 / `pgvector/pgvector:0.8.1-pg16` |
| React / React DOM | 19.3.1 |
| Vite / plugin React | 8.3.7 / 6.1.2 |
| Node / npm probados | 24.24.0 / 11.17.0 |
| Embeddings / generador | `bge-m3` (1024) / `qwen3:8b` |

Vite 8.3.5 se compiló inicialmente, pero `npm audit` identificó GHSA-p4f5-76q4-ffq7. Se aplicó el parche mínimo 8.3.7 y se repitieron instalación, pruebas y builds. Evidencia y enlaces oficiales en [versiones](docs/versiones.md). El digest efectivo de cada modelo se consulta al servidor local y se registra en el índice y el diagnóstico; las etiquetas Ollama pueden cambiar. Para comparar parejas conserve también el digest, no solo la etiqueta.

La validación del Grupo B utiliza binarios privados en `.runtime/` y modelos locales descargados, sin instalar servicios globales. Para una instalación mediante Docker, instale [Docker Desktop para Windows](https://docs.docker.com/desktop/setup/install/windows-install/) y [Ollama para Windows](https://ollama.com/download/windows). Con Ollama iniciado, estos comandos descargan varios GB:

```powershell
docker version
ollama --version
ollama pull bge-m3
ollama pull qwen3:8b
ollama list
Invoke-RestMethod http://127.0.0.1:11434/api/tags
```

Ollama es nativo; Compose solo contiene PostgreSQL. Para 16 GB se utiliza un generador a la vez. El generador seleccionado es `qwen3:8b`, con contexto 4096, salida 384 y concurrencia local de modelos 1. Se ejecuta sobre CPU. Ollama conserva el generador hasta dos minutos; antes de comparar otro generador puede descargar el anterior de RAM con `ollama stop qwen3:8b`. Este comando no borra el modelo.

## Iniciar en Windows

Abra PowerShell en **la copia existente** `C:\Users\Micha\Documentos\ASISTENTE_RAG\BanQuitoLoans-AsistenteRag`:

```powershell
Copy-Item .env.example .env  # solo si todavía no existe
# Edite .env para cambiar las contraseñas de demostración.
.\scripts\diagnostico.ps1
.\scripts\iniciar.ps1 -BaseNativa
```

El arranque carga `.env`, inicia la infraestructura propia, construye Java y abre los servidores en segundo plano. No abre ventanas ni detiene procesos ajenos. Los logs y registros de PID propios están en `.runtime/`. El clúster nativo conserva sus datos en `.runtime/pg-grupo-b`. La alternativa sin `-BaseNativa` utiliza Compose y su volumen persistente. Si un puerto está ocupado, cambie su variable en `.env`; no borre bases de otros proyectos.

Abra **http://localhost:5112**. Credenciales iniciales del archivo de ejemplo:

| Rol | Usuario | Contraseña de demo |
|---|---|---|
| CLIENTE | cliente | Cliente-local-2026! |
| ANALISTA | analista | Analista-local-2026! |

Son cuentas locales con BCrypt, sesión HttpOnly y CSRF. No use credenciales reales. El backend decide los permisos; el rol no se recibe del cliente. Cerrar sesión invalida la sesión y desmonta la conversación. Las sesiones se pierden al reiniciar el backend.

Para cargar un PDF: entre como analista, abra **Gestión documental**, complete título, versión, vigencia y acceso; use **Simular primero** y luego **Cargar e indexar**. Revise progreso y errores; puede reintentar un trabajo fallido. Se admiten PDF de hasta 20 MB y 2.000 páginas; el OCR local en español y su cobertura se describen en la guía del Grupo B. Los originales se guardan en `data/originales`, fuera del frontend.

Para cargar el corpus ficticio y probar una cita:

```powershell
.\scripts\cargar-ejemplos.ps1
.\scripts\prueba-e2e.ps1
```

El primer comando indexa condiciones, recuperación y una fuente interna. Carga primero v0 caducada y después v1, de modo que la anterior queda retirada. Consulte «¿Cuál es el monto máximo del préstamo?» y despliegue las fuentes: la evidencia debe proceder de la página física 2 de condiciones, v1. Los importes se obtienen del PDF, nunca de respuestas programadas.

```powershell
# Demuestra cambio documental sin entrenar ni cambiar código:
.\scripts\cargar-ejemplos.ps1 -CambioSintetico
# Consulte otra vez: la versión sintética dice USD 31.000.
# Para volver a v1, abra Versiones y estado y active la versión base completa desde el panel.
```

Para cambiar solo el generador, edite `OLLAMA_CHAT_MODEL` en `.env`, detenga y reinicie la aplicación. No necesita recompilar manualmente ni reindexar; el script reutiliza el mismo código y base. También puede usar:

```powershell
.\scripts\apagar.ps1 -SoloAplicacion
.\scripts\iniciar.ps1 -BaseNativa -SinCompilar
```

Para detener sin borrar datos:

```powershell
.\scripts\apagar.ps1
```

## Arranque separado y terminal

```powershell
.\scripts\iniciar.ps1 -Modo api     # HTTP sin trabajador
.\scripts\iniciar.ps1 -Modo worker  # ingesta sin servidor web
.\scripts\iniciar.ps1 -Modo web     # interfaz
```

No combine `demo` con `api`: comparten el puerto. El bloqueo asesor PostgreSQL impide que dos trabajadores procesen simultáneamente. Los trabajos persisten y recuperan su concesión al expirar tras una caída.

Para ejecución manual, cargue primero el entorno; Spring **no carga `.env`**:

```powershell
. .\scripts\common.ps1
docker compose --env-file .env up -d --wait
Set-Location backend
.\mvnw.cmd verify
java -Xmx2g -jar target/asistente-rag-1.0.0.jar
# otra terminal, desde la raíz:
. .\scripts\common.ps1
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Precedencia: argumentos Java > entorno del proceso > valores predeterminados YAML. `common.ps1` carga cada variable de `.env` solo si no existe en el proceso; un valor exportado en la terminal prevalece. Los perfiles del script sobrescriben el generador después de cargar `.env`. Compose aplica entorno > `.env`. Tras editar configuración, abra una terminal nueva o elimine la variable antigua de su sesión y reinicie los procesos afectados. Ninguna contraseña lleva prefijo `VITE_`.

En IntelliJ: abra `backend/pom.xml` como Maven, SDK y lenguaje Java 25; ejecute `Application` con las variables de `.env` en la configuración local del IDE y directorio `backend`. No guarde contraseñas en configuraciones compartidas. El script de arranque es suficiente y no requiere IntelliJ.

## API y biblioteca React

Todas las rutas usan `/api/rag`; Fetch usa rutas relativas y Vite reenvía a 8112. No se permite CORS abierto. [Contrato y ejemplos](docs/api.md). OpenAPI: `http://127.0.0.1:8112/v3/api-docs`, Swagger: `/swagger-ui/index.html`, ambos requieren sesión de analista. Para navegar cómodamente use la aplicación como punto de entrada; la sesión de `localhost` y la de `127.0.0.1` son distintas.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd test
npm.cmd run build          # dist-app
npm.cmd run build:lib      # dist-lib
npm.cmd run test:package   # npm pack e instalación en consumer/
```

`npm pack` genera un paquete local; no lo publica. `consumer/` es el consumidor temporal reproducible. React y React DOM son peers y quedan externos. Uso:

```jsx
import {AsistenteVirtual, GestionDocumental, createApi} from '@banquito/asistente-rag';
import '@banquito/asistente-rag/styles.css';
const api = createApi({base:'/api/rag'});
// Autentique con el sistema anfitrión y suministre su cliente API.
<AsistenteVirtual api={api} config={{suggestions:['¿Cuál es el plazo?']}}
  onAnswer={respuesta => console.log(respuesta.estado)} onError={manejarError} />;
<GestionDocumental api={api} config={{}} onChange={actualizar} onError={manejarError} />;
```

El cliente inyectado implementa `request(path, {method,body,signal})`, `stream(pregunta,onEvent,signal)` y opcionalmente `clear()`. La biblioteca no depende del login de demo, rutas bancarias ni sessionStorage. Sus estilos usan `.bq-rag`; el reset del body pertenece exclusivamente a la app.

## Evaluación y solución de problemas

```powershell
.\scripts\evaluar.ps1 -Modo frio
# Repita con modelo cargado y registre la condición real, no solo la etiqueta del ensayo.
.\scripts\evaluar.ps1 -Modo cargado
```

Los informes CSV/JSON van a `reports/`. Consulte [guía por parejas y rúbrica](docs/evaluacion.md). No hay métricas inventadas: Recall@5 sin relevantes anotados y tokens/s sin datos del proveedor se indican «no disponible». La validación automática de números/citas no demuestra fidelidad semántica.

- **503 de Ollama:** inicie servidor, compruebe `/api/tags`, nombres y digest. La administración sigue disponible si PostgreSQL está sano; una consulta sin evidencia no llama al generador.
- **401 / 403:** vuelva a iniciar sesión; CSRF expira con ella. Un cliente no puede administrar ni abrir evidencia interna.
- **Trabajo ERROR:** revise PDF y modelos; pulse reintentar. Los vectores provisionales permiten reanudar sin activar una versión parcial.
- **Cambio de embeddings o fragmentación:** reindexe. Se comparan digest, modelo y huella antes de recuperar.
- **Base no arranca:** inicie Docker Desktop, compruebe `docker info` y el puerto 5433. Nunca ejecute `down -v` para resolver un conflicto.
- **PDF escaneado:** configure Tesseract español mediante `RAG_OCR_COMMAND` y revise la cobertura por página. Las páginas pendientes de revisión quedan excluidas de las búsquedas; consulte la guía del Grupo B.

El control de Git corresponde al usuario. Los archivos quedan nuevos/sin preparar, sin commits, ramas, publicación ni integración externa.
