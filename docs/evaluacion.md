# Evaluación por parejas

`ejemplos/preguntas.json` contiene 19 casos con pregunta, respuesta o rechazo esperado y documento/página relevante. Este archivo nunca se carga al índice ni al prompt. Los PDF son ficticios; `03-interno` sirve para comprobar aislamiento, `04-retirada` para exclusión de versiones y la última página de `02-recuperacion` para inyección. `05-cambio-sintetico` modifica el dato documental sin tocar código; no lo cargue durante la comparación base.

Regenerar fuentes con Python 3 opcional: `python scripts/create_corpus.py`. Regenerar PDF desde fuentes editables sin Python: desde `backend`, `.\mvnw.cmd -Dtest=CorpusTest test`. PDFBox mantiene fechas y contenido constantes; no se indexa este documento ni el prompt original.

1. Todas las parejas usan los mismos PDF/hash, versión de índice, huella, digest de embedding, instrucciones, k=5, umbral=0,5, temperatura=0,1, contexto y salida. Exporte el diagnóstico antes de medir.
2. Solo cambie `OLLAMA_CHAT_MODEL` y reinicie. No cambie el embedding ni reindexe por cambiar generador. Registre nombre y digest real de `/api/tags` junto con el hardware; los informes incluyen diagnóstico completo.
3. Una ejecución fría requiere descargar el modelo de RAM con `ollama stop <modelo>` antes de cada ensayo; una ejecución cargada requiere calentamiento previo y repetición dentro de los dos minutos de keep-alive. Indicar `-Modo frio` por sí solo no vacía la RAM. No compare las categorías mezcladas.
4. Ejecute `scripts/evaluar.ps1`. Para Recall@5, ejecute `scripts/anotar-relevantes.ps1` sobre el corpus base y revise `ejemplos/relevantes.local.json` con el ID de caso como clave y la lista completa de UUID de fragmentos relevantes conocidos. Obtenga IDs del informe y compruebe documento/página contra el corpus. Si no se dispone de todos los relevantes, marque Recall no disponible; no los deduzca solamente de los recuperados. La herramienta no inventa esa anotación.
5. Revise la respuesta y fuentes con la rúbrica. El cálculo automático de coincidencia numérica no se llama fidelidad demostrada. Conserve exportación JSON además de CSV para ver candidatos, posiciones y similitud antes/después del umbral.

Recall@5 = número de relevantes conocidos en los cinco primeros / total de relevantes conocidos. `primer_relevante` es su posición desde 1; si no hay uno, se marca no disponible. `despues_umbral` mide el efecto del filtro aparte de los candidatos previos. Para rechazo se comprueba abstención o fuera de alcance en los casos etiquetados; revise manualmente que la razón sea correcta. Tokens/s quedan no disponibles si el adaptador no expone conteos de tokens. Primer token se mide desde el inicio de consulta hasta el primer texto recibido; total incluye recuperación y generación. RAM física, GPU declarada por Windows y RAM máxima JVM no equivalen a consumo pico del modelo.

| Pareja | Generador/digest | CPU/RAM/GPU | Frío/cargado | Recall@5 | Rechazo correcto | Embedding/búsqueda/primer token/total | Fidelidad/relevancia |
|---|---|---|---|---|---|---|---|
| 1 | por medir | por medir | por medir | por medir | por medir | por medir | revisión humana |
| 2 | por medir | por medir | por medir | por medir | por medir | por medir | revisión humana |
| 3 | por medir | por medir | por medir | por medir | por medir | por medir | revisión humana |
| 4 | por medir | por medir | por medir | por medir | por medir | por medir | revisión humana |

Rúbrica manual de diseño, no criterio oficial de BanQuito: fidelidad 0=contradice/inventa, 1=parcial con omisiones, 2=afirmaciones apoyadas y cifras correctas; relevancia 0=no responde, 1=parcial o ruido, 2=responde directamente o se abstiene justificadamente. Anote comentario y evidencia; no use estas puntuaciones como umbral bancario.

Guion de exposición: entrar como cliente, preguntar monto máximo y abrir cita página 2; comparar TEA; preguntar dato ausente y saldo personal; entrar como analista, mostrar progreso y fuente interna; desactivar la única fuente de un dato y comprobar abstención; cargar versión sintética y comprobar cambio; cambiar generador instalado sin reindexar. Repita pruebas con la misma pregunta y conversación nueva para evitar influencia del historial. No atribuya diferencias entre máquinas solo al modelo.

Los informes administrativos contienen extractos del corpus de evaluación. No evalúe datos personales. Los logs normales no registran preguntas, documentos completos, contraseñas ni cookies. `reports/` y anotaciones locales quedan fuera del control de versiones.
