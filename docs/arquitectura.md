# Arquitectura y decisiones

RF-25: documentos/ingesta. RF-26: k-NN. RF-27: generación y citas. PAR-15 aporta k=5; PAR-16 el umbral configurable; 0,5 procede del ejemplo AS-12. El tamaño 400 y solapamiento 50 son decisiones experimentales, no reglas del banco.

```mermaid
flowchart LR
  Navegador[React :5112] -->|Fetch /api/rag| Proxy[Vite]
  Proxy --> API[Spring MVC :8112]
  API --> Acceso[Sesión y CSRF]
  API --> Documentos[Documentos e ingesta]
  API --> Consultas[Recuperación y consultas]
  API --> Evaluacion[Evaluación de analista]
  Documentos --> PG[(PostgreSQL 16 + pgvector)]
  Consultas --> PG
  Documentos --> Modelos[Adaptador Spring AI]
  Consultas --> Modelos
  Modelos --> Ollama[Ollama nativo local]
```

Paquetes funcionales: `access`, `documents`, `queries`, `models`, `configuration`, `evaluation`. Se agrupan ingesta e indexación con documentos; recuperación y generación con consultas. Las APIs públicas de módulo son servicios/DTO en la raíz del paquete; controladores y trabajador están en `internal`. La prueba `ApplicationModules.verify()` detecta ciclos y acceso a clases internas. No hay broker ni microservicios.

```mermaid
sequenceDiagram
  actor Analista
  Analista->>API: PDF + metadatos + CSRF
  API->>PDFBox: validar y extraer por página
  API-->>Analista: simulación sin escritura o 202 + trabajo
  API->>DB: versión pendiente y trabajo
  Trabajador->>DB: bloqueo asesor y concesión
  loop fragmentos faltantes
    Trabajador->>Ollama: embedding bge-m3
    Trabajador->>DB: vector provisional y progreso
  end
  Trabajador->>DB: transacción: reemplazar fragmentos y activar versión
  Note over DB: Retirar anterior solo tras completar nueva
```

```mermaid
sequenceDiagram
  Cliente->>API: pregunta + sesión + CSRF
  API->>Ollama: embedding y digest
  API->>DB: coseno con filtros antes de LIMIT
  alt sin evidencia
    API-->>Cliente: abstención determinista, sin generador
  else pasajes autorizados
    API->>Ollama: pregunta y evidencia delimitada
    Ollama-->>API: texto provisional
    API->>API: validar citas y cifras
    API->>DB: comprobar permisos de fuentes nuevamente
    API-->>Cliente: respuesta final validada o abstención
  end
```

## Modelo relacional

```mermaid
erDiagram
  documents ||--o{ versions : contiene
  versions ||--o{ chunks : indexa
  versions ||--o| jobs : procesa
  versions ||--o{ staged_chunks : prepara
  jobs ||--o{ job_errors : registra
  evaluations { uuid id PK }
  documents { uuid id PK
    uuid active_version FK }
  versions { uuid id PK
    uuid document_id FK
    text hash
    text fingerprint
    text digest }
  chunks { uuid id PK
    uuid version_id FK
    vector embedding }
```

V1 crea extensión, documentos, versiones, fragmentos, trabajos, errores y evaluaciones. V2 añade fragmentos provisionales para reanudar. UUID identifica documentos/versiones/trabajos; los fragmentos activos usan UUID determinista de versión y ordinal. `(document_id,hash,fingerprint)` y `(version_id,ordinal)` evitan duplicados de versión y fragmento. Las FK eliminan dependientes, el vínculo activo diferido permite activación atómica. Índices B-tree por versión y estado de trabajo; no se crea índice aproximado. Los documentos solo pertenecen a BanQuito mediante CHECK. Se comprueban rango de vigencia y dimensión vectorial 1024.

El trabajador usa un bloqueo asesor PostgreSQL de sesión para impedir doble ejecución y concesiones persistentes de cinco minutos para recuperación tras caída. Cada vector provisional se escribe separadamente. Reintentar conserva los ya calculados con el mismo digest; un cambio de digest los descarta. Una transacción final sustituye el índice y la versión activa. Los archivos se nombran por UUID; no se usa la ruta original enviada por el navegador.

La búsqueda exacta usa `<=>` ascendente, similitud `1-distancia`, `>= umbral` y desempate por UUID. Filtra institución, permiso, habilitación, vigencia, versión activa, digest y huella **en SQL antes de LIMIT**. No es probabilidad de verdad. Evaluar HNSW/IVFFlat al medir latencia y crecimiento del corpus; evaluar búsqueda híbrida si siglas o referencias exactas pierden Recall, sin sustituir las pruebas de permisos.

## Límites y decisiones verificables

- Tokens estimados como `ceil(caracteres/4)`, no tokenización exacta del modelo. Fragmentación por página, priorizando párrafos y fin de oración al alcanzar el presupuesto. Conserva filas consecutivas y texto extraído con orden de posición. Las tablas PDF complejas o reglas que atraviesan páginas requieren revisión de la simulación: no se garantiza reconstrucción de tablas arbitrarias. No hay OCR.
- Se eliminan primera/última líneas repetidas en la mayoría de páginas. El índice no se descarta automáticamente mediante heurísticas agresivas: use rango de páginas útiles para excluirlo y revise simulación. Así se evita perder reglas por falsos positivos.
- Presupuesto de contexto acotado, tres preguntas previas por sesión; no se almacena historial como evidencia. Las llamadas tienen tiempos máximos, un semáforo local y cancelación del stream. Las operaciones sin stream son síncronas con timeout HTTP del proveedor.
- Spring AI expone texto de respuesta, no el razonamiento. La UI mantiene el borrador provisional como estado hasta recibir el evento final. Un resultado con etiquetas de pensamiento, citas inexistentes o cifras sin soporte se reemplaza por abstención. Pasajes con patrones explícitos de instrucciones incrustadas se excluyen del contexto. Esto reduce inyección pero no demuestra inmunidad a todo prompt malicioso.
- La validación comprueba pertenencia de citas y cifras, no implica entailment semántico. La fidelidad/relevancia requieren rúbrica humana. Puede abstenerse de más ante formatos numéricos diferentes; es una decisión conservadora.
- La sesión reside en memoria del backend; las cuentas se inicializan desde variables con hash BCrypt. No se necesita un servicio de identidad. HTTP limitado a loopback, cookie HttpOnly/SameSite Strict, sin CORS abierto, no hay autenticación bancaria real.
- La administración requiere PostgreSQL sano. La ausencia de Ollama no impide arrancar con la base disponible. Si falta PostgreSQL, Flyway impide arranque: se informa como infraestructura pendiente, no como falta de evidencia.
- Los archivos retirados y desactivados no se recuperan ni se abren como fuentes. Una eliminación es explícita y confirmada en la UI. No hay papelera; el script de apagado conserva volumen y originales.
