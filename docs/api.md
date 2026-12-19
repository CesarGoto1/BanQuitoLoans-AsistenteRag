# REST y eventos

Prefijo `/api/rag`. Sesión de servidor; GET `/sesiones` devuelve token `csrf`, que se envía en `X-CSRF-TOKEN` con POST/PATCH/DELETE. El token viaja separado de la cookie HttpOnly. Nunca escriba cookies o contraseñas en logs.

| Método | Ruta | Rol / respuesta |
|---|---|---|
| GET, POST, DELETE | /sesiones | público para iniciar/consultar; CSRF para mutar |
| GET | /estado | disponibilidad resumida, sin secretos |
| POST | /documentos/simulacion | analista, multipart, sin escribir vectores |
| POST, GET | /documentos | analista; carga 202, catálogo de 20 elementos por `page`, `filtro` por título |
| GET | /documentos/{id}/fragmentos | analista; IDs y páginas para anotación de recuperación |
| POST | /documentos/{id}/versiones/{version}/activacion | analista; activa una versión completa compatible |
| GET, PATCH, DELETE | /documentos/{id} | analista; detalle/versiones, enabled/visibility/title/category/valid_from/valid_to, eliminación |
| POST | /documentos/{id}/versiones | analista, multipart, 202 |
| POST | /documentos/{id}/reindexaciones | analista, 202 |
| GET | /trabajos/{id} | analista, state/progress/total/error |
| POST | /trabajos/{id}/reintentos | analista, únicamente ERROR |
| POST | /consultas | autenticado, respuesta final |
| POST | /consultas/stream | autenticado, eventos SSE mediante Fetch POST |
| DELETE | /consultas | limpia historial de la sesión |
| GET | /fuentes/{id} | autenticado, vuelve a comprobar permiso/vigencia/índice |
| GET | /diagnostico | analista, modelos y corpus efectivo |
| POST | /evaluaciones | analista, ejecuta consulta con permisos de cliente |

Multipart: `archivo`, `titulo`, `categoria`, `visibilidad=PUBLICO|INTERNO`, `version`, `desde` (ISO), `hasta` opcional, `primeraPagina`, `ultimaPagina` opcional. Institución BanQuito e idioma español se fijan en el contexto local.

Ejemplo PowerShell reproducible (los helpers mantienen sesión y CSRF):

```powershell
. .\scripts\common.ps1
Open-RagSession -Cliente
Invoke-RagJson '/consultas' 'POST' @{
  pregunta='¿Hasta cuánto puedo pedir prestado?'
  solicitud=[guid]::NewGuid().ToString()
} | ConvertTo-Json -Depth 10
```

La respuesta contiene `estado`, `respuesta`, `fuentes`. Una fuente aporta `id`, `documento`, `version`, `pagina`, `paginaFinal`, `seccion`, `extracto`, `similitud` (puntuación de recuperación, no certeza). Los números `[n]` se refieren a posiciones de la lista, desde 1. Los metadatos proceden de PostgreSQL. No hay rutas locales en la respuesta pública.

SSE tiene eventos `progreso` con `fase=RECUPERACION|GENERACION`, `provisional` con `{texto,validado:false}`, `final` con la respuesta validada y `error` con detalle. El cliente no debe mostrar una fuente ni tratar el texto provisional como una respuesta validada. AbortController corta Fetch y cancela el trabajo al observar desconexión; existe timeout adicional. El flujo normal y el incremental comparten `QueryService.execute` y `validate`.

Estados: 401 sesión faltante/credenciales; 403 permiso o CSRF; 404 recurso o fuente no autorizada; 409 duplicado de consulta, trabajo en curso o reintento inválido; 413 más de 20 MB; 422 metadatos/PDF/pregunta inválidos; 503 infraestructura/modelo ocupado. Los errores usan Problem Details en español. El login limita intentos por dirección local (429). El campo opcional `solicitud` detecta la repetición inmediata en la sesión; además se permite una consulta activa por sesión. La ingesta deduplica hash + configuración dentro de documento/versión.
