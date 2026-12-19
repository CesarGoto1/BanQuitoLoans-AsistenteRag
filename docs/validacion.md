# Validación ejecutada

Fecha: 18 de diciembre de 2026, Windows, Java 25.0.4.1, Node 24.19.0, npm 11.17.0.

| Verificación | Resultado observado |
|---|---|
| `mvnw.cmd verify` desde backend | exit 0; JAR empaquetado |
| CoreTest | 6 aprobadas: modularidad, PDF/página, citas/cifras, instrucciones incrustadas, alcance/dimensión, abstención sin generador |
| AccessTest | 3 aprobadas: sesión, login/logout, CSRF y prohibición de administración a cliente |
| StartupTest | 1 aprobada: contexto completo Spring AI/MVC, login con CSRF realmente emitido y `/estado` sin Ollama |
| CorpusTest | 1 aprobada: cinco PDF generados desde fuentes editables |
| PostgresTest | 4 **omitidas**, Testcontainers no encuentra Docker; no usa H2 |
| `npm ci` | aprobado desde package-lock |
| `npm test` | 3 aprobadas: CSRF, UTF-8/eventos y stream incompleto |
| `npm run build` | aprobado, dist-app con JS y CSS |
| `npm run build:lib` | aprobado, dist-lib, React externo |
| `npm run test:package` | aprobado, tgz instalado y consumidor React compilado |
| `npm audit` | cero vulnerabilidades tras aplicar Vite 8.3.7 |
| Frontend por HTTP | 200 en 127.0.0.1:5112 |
| Sintaxis PowerShell | todos los scripts analizados sin errores |
| Imagen PostgreSQL | tag/digest verificados en Docker Hub; no ejecutada |
| Navegador | herramienta informa «The browser access host is unavailable»; sin revisión visual ni móvil |

Las pruebas unitarias usan dobles de modelos identificados en el código. StartupTest usa los adaptadores Spring AI reales pero desactiva Flyway y trabajador para comprobar el ensamblaje sin base; no valida almacenamiento real ni genera texto. Las cuatro pruebas de PostgreSQL están escritas contra PostgreSQL/pgvector real e incluyen permisos, umbral exacto/desempate, ingesta/deduplicación/activación y reanudación/dimensiones; **no se ejecutaron** en este entorno.

## Bloqueos externos y comandos pendientes

Docker y Ollama ausentes en PATH, y el servidor 127.0.0.1:11434 no responde. No se instalaron programas globales ni se descargaron modelos sin autorización.

Después de instalar los requisitos descritos en README:

```powershell
.\scripts\diagnostico.ps1
Set-Location backend
.\mvnw.cmd verify  # compruebe que PostgresTest ya no se omita
Set-Location ..
.\scripts\iniciar.ps1
.\scripts\cargar-ejemplos.ps1
.\scripts\anotar-relevantes.ps1
.\scripts\prueba-e2e.ps1
.\scripts\evaluar.ps1 -Modo frio
```

También queda por ejecutar con infraestructura real: distinguir TEA y abrir su evidencia, retirar la única fuente de un dato, demostrar el cambio sintético, probar cancelación y caída de Ollama durante generación, repetir con otro generador instalado sin reindexar y revisar el flujo en navegador móvil. No se registra ninguno como aprobado por inferencia a partir de un build o de un doble.

Los informes Maven están en backend/target/surefire-reports y los logs locales en .runtime; ambos excluidos de Git. No hay puntuaciones reales de calidad de modelos hasta ejecutar la evaluación.

## Control de cambios

Inicial: repositorio vacío, rama main, sin archivos preparados. Final: misma rama, todos los archivos de aplicación son nuevos y no preparados; git diff --cached --stat vacío. No se modificó Git ni se crearon ramas o repositorios, y no se publicó nada. docs/archivos.md enumera los archivos de entrega; artefactos locales y secretos de demo están ignorados.
