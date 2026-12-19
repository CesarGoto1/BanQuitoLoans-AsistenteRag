# Pruebas locales con el corpus del Grupo B

El corpus de evaluación de esta copia está en `datos/corpus/BanQuito-AsistenteVirtual-GrupoB/`. Contiene los 14 originales verificados por SHA-256 y 1.470 páginas físicas. Los ejemplos sintéticos de `ejemplos/` pertenecen a pruebas aisladas y están fuera del índice del Grupo B.

La base persistente del corpus es `banquito_rag_grupob`, en el clúster privado `.runtime/pg-grupo-b`, puerto 55433. Se utilizan PostgreSQL 17.7 nativo, pgvector 0.8.1 y Ollama nativo en 11434. Los servicios PostgreSQL ya existentes en Windows se conservan. Docker no se ejecutó en esta validación.

## Iniciar y reiniciar

Desde la raíz del clon, en una terminal nueva de PowerShell:

```powershell
.\scripts\iniciar.ps1 -BaseNativa
```

Para reiniciar la aplicación conservando datos, modelos y los servicios nativos:

```powershell
.\scripts\apagar.ps1 -SoloAplicacion
.\scripts\iniciar.ps1 -BaseNativa -SinCompilar
```

La opción `-SinCompilar` reutiliza el JAR ya construido. Tras modificar Java, ejecute el arranque sin esa opción. Para cambiar únicamente el generador, edite `OLLAMA_CHAT_MODEL` en `.env` y abra una terminal nueva antes del reinicio. No necesita regenerar embeddings.

Cliente y analista entran por http://127.0.0.1:5112. La cuenta autenticada determina el rol. Las credenciales se consultan en `.env`. El backend escucha en http://127.0.0.1:8112; sus rutas administrativas requieren sesión de analista. Las sesiones de `localhost` y `127.0.0.1` son distintas.

## Ingesta reanudable

```powershell
.\scripts\importar-corpus.ps1 -Modo Simular -Lote Completo
.\scripts\importar-corpus.ps1 -Modo Ejecutar -Lote Corto
.\scripts\importar-corpus.ps1 -Modo Reanudar -Lote Completo
```

Los lotes son `Corto` (14), `Productos` (14, 10, 11, 12, 13, 9) y `Completo` (los 14 en el orden de las instrucciones). El script usa la API autenticada de producción, conserva un checkpoint en `reports/grupo-b/ingesta.json` y comprueba la huella de cada original. Reutiliza trabajos ya existentes. Las versiones parciales no sustituyen el índice activo.

Para otro directorio, use `-Directorio` o `RAG_CORPUS_DIR`. Las rutas relativas se resuelven desde la raíz del clon, también al iniciar desde `backend`. Se admiten espacios, tildes y rutas absolutas. Si falta la carpeta y hay un único ZIP con el nombre previsto en `datos/corpus/`, se extraen únicamente PDF conocidos y verificados, sin sobrescribir archivos diferentes ni aceptar escapes de ruta.

Los originales, copias de almacenamiento, caché OCR y resultados están excluidos de Git y del paquete React. El manifiesto de comprobación se encuentra en `scripts/corpus-grupo-b.json`; ni el manifiesto ni el banco de respuestas esperado se indexan como documentos.

## Cobertura y OCR

El extractor utiliza PDFBox y conserva páginas físicas, rótulos disponibles, encabezados y texto de artículos y tablas. Procesa documentos de hasta 2.000 páginas y PDFs de hasta 20 MB. Cada embedding recibe un fragmento acotado; el libro de 984 páginas no se envía entero a Ollama.

El OCR utiliza Tesseract local en español, configurado mediante `RAG_OCR_COMMAND` y `RAG_OCR_CACHE`. Las copias derivadas se guardan por SHA-256 y página; los originales se abren para lectura. La gestión documental diferencia la cobertura de extracción del progreso de indexación.

Se recuperaron por OCR las páginas 1, 3 y 5 del PDF 4, con revisión visual de muestras. Las páginas 480–486, 531 y 670–679 del PDF 1 tienen tablas o imágenes cuya resolución limita la recuperación fiable de cifras. Sus fragmentos se conservan en PostgreSQL con estado pendiente de revisión y quedan excluidos de la recuperación y las citas. La cobertura del libro es parcial hasta que esas páginas se revisen o se proporcionen copias de mayor calidad.

## Pruebas reproducibles

```powershell
. .\scripts\common.ps1
$env:RAG_TEST_DB_URL='jdbc:postgresql://127.0.0.1:55433/banquito_rag_pruebas'
Push-Location backend
.\mvnw.cmd verify '-DargLine=-Xmx768m'
Pop-Location
Push-Location frontend
npm.cmd test
npm.cmd run build
npm.cmd run build:lib
npm.cmd run test:package
Pop-Location
python scripts/evaluar_grupob.py --threshold 0.50
python scripts/recuperacion_umbrales.py
node scripts/pruebas_navegador.mjs --consulta-real
```

Para reinstalar dependencias con `npm ci`, detenga antes el frontend propio: Windows bloquea el módulo nativo de Vite mientras está abierto. `npm pack` y su consumidor se ejecutan localmente y no publican el paquete.

Las pruebas JUnit de PostgreSQL rechazan URLs distintas de la base local denominada `banquito_rag_pruebas`. Utilizan datos de ensayo aislados y dobles de modelos para provocar fallos de forma reproducible; el banco de aceptación utiliza Ollama y BGE-M3 reales. La prueba del corpus extenso utiliza el PDF real y la caché de OCR.

El ciclo de administración se ejecuta con `scripts/iniciar-pruebas.ps1` y `scripts/pruebas_integrales.py` sobre `banquito_rag_ciclo_grupob`, puerto HTTP 8113. Sus fallos de Ollama, generador ausente y base inaccesible se configuran solo en esa instancia. El script borra únicamente copias nuevas identificadas por el ID de su propio ensayo. El índice principal se conserva.

## Evaluación y límites

La recuperación utiliza coseno, top-k 5 y umbral 0,50. El diagnóstico `/api/rag/recuperaciones` permite al analista comparar umbrales por petición, sin llamar al generador ni modificar los valores iniciales. Las preguntas implícitas reciben el contexto del producto y se buscan únicamente en fuentes clasificadas como `Política BanQuito`; las referencias explícitas a circulares o resoluciones restringen la búsqueda a documentos autorizados identificados por sus metadatos. Las consultas normativas explícitas conservan su ámbito. Clasifique las nuevas políticas del producto con esa categoría desde Gestión documental; los tarifarios externos permanecen como referencia.

El PDF 9 contiene el emisor Banco Pichincha en su pie visual y está clasificado como tarifario de referencia externo. Las fuentes devueltas incluyen la categoría para distinguirlo de las políticas propias. El campo histórico `institution` es el espacio de nombres del corpus; no certifica quién emitió cada documento.

El generador seleccionado es `qwen3:8b` Q4_K_M, sin pensamiento, con temperatura 0,1, contexto 4096 y salida máxima 384 tokens. Emite suficiencia de evidencia y afirmaciones estructuradas con referencias obligatorias. Se verifican los identificadores, los valores numéricos completos y los porcentajes de cada afirmación. La revisión semántica sigue siendo necesaria: compartir una cifra con un fragmento no demuestra que la condición o la interpretación sea correcta. Las copias normativas no acreditan por sí solas vigencia legal actual. El asistente no consulta saldos personales ni ejecuta transacciones o aprobaciones.

La búsqueda conserva los fragmentos, vectores y puntajes originales. Antes de generar se reconstruye el contexto de su misma página y versión, con un máximo de 4800 caracteres y ocho fragmentos, eliminando el solapamiento exacto. Los permisos y la calidad OCR se comprueban de nuevo; nunca se amplía a otra página o documento. Si se excede el límite se conserva el fragmento original. Los pasajes de la misma página ya cubiertos no se repiten en el prompt. Esto evita presentar un ejemplo cortado como si fuese una regla general. El endpoint de fuente permite comprobar ese mismo contexto.

Antes de aceptar una ampliación se reserva el espacio que requieren los fragmentos originales posteriores, incluidos sus metadatos. Así, las primeras páginas no consumen el presupuesto destinado a otra evidencia recuperada. El generador selecciona hasta dos extractos continuos de los pasajes autorizados. Cada extracto debe existir en cada fuente citada; la comprobación admite diferencias de espacios y mayúsculas, conservando palabras, cifras y puntuación. Una paráfrasis o una referencia a otra página se rechaza. Las condiciones y los encabezados de tablas siguen siendo necesarios para interpretar el extracto; su pertinencia se evalúa también en las pruebas de aceptación.

En este equipo el generador funciona en CPU. Los transportes de Ollama y la inactividad del streaming admiten 360 segundos; el emisor SSE, 420, y MVC, 430. Se observaron consultas reales que excedieron los límites anteriores de 120 y 210 segundos. Los clientes de prueba admiten 450–480 segundos. El texto provisional se mantiene como borrador sin validar; la interfaz muestra la respuesta y sus citas después de la validación final. La API de consulta normal proporciona tiempos mediante `Server-Timing`, sin exponer fragmentos ni razonamiento en ese encabezado.

El perfil predeterminado utiliza el modelo de `.env`. `-Perfil limitado` fuerza `qwen2.5:3b`, que también permanece instalado. Ese modelo mostró errores de interpretación en el control comparativo; el informe conserva sus resultados por separado.

El arranque utiliza las herramientas privadas de `.runtime/node` y `.runtime/npm-cli` cuando están disponibles. La última repetición utilizó Node 24.24.0 y npm 11.17.0; los ensayos previos utilizaron Node 24.19.0. No se cambió la selección global de Node de Windows.

Los resultados privados se guardan en `reports/grupo-b/`: inventarios, matriz CSV, métricas, respuestas, comparación de umbrales, capturas y el informe final. Los estados distinguen pruebas aprobadas, fallidas, bloqueadas y no ejecutadas. Las mediciones sobre CPU y los casos pendientes de OCR se identifican expresamente.
