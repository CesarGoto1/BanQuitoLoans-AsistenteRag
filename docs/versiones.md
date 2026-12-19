# Evidencia de versiones · 18 diciembre 2026

Se consultaron Maven Central y el registro npm y se descargaron las dependencias reales. Se preservan Java 25, Boot 4.1.2, Modulith 2.1.3 y springdoc 3.1.1. Las cuatro coordenadas solicitadas devolvieron HTTP 200. La compilación Maven valida su resolución conjunta.

- [Spring AI 2.0 GA y compatibilidad Boot 4.0/4.1](https://spring.io/blog/2026/06/12/spring-ai-2-0-0-GA-available-now/). BOM fijado a 2.0.4; adaptador Spring AI real, sin API de nube ni fallback simulado.
- [BOM Spring AI 2.0.4 publicado](https://repo.maven.apache.org/maven2/org/springframework/ai/spring-ai-bom/2.0.4/spring-ai-bom-2.0.4.pom).
- [Boot 4.1.2](https://repo.maven.apache.org/maven2/org/springframework/boot/spring-boot-starter-parent/4.1.2/spring-boot-starter-parent-4.1.2.pom).
- [Modulith 2.1.3](https://docs.spring.io/spring-modulith/reference/2.1/index.html).
- [Ollama en Spring AI](https://docs.spring.io/spring-ai/reference/integrations/models/ollama/chat.html). API compilada: `OllamaChatOptions`, `disableThinking`, `ChatModel`, `EmbeddingModel`; configuración 2.x comprobada contra metadatos del JAR 2.0.4.
- `npm view` confirmó React 19.3.1, Vite 8.3.5 y plugin React 6.1.2. Node requerido por Vite y plugin: `^20.19.0 || >=22.12.0`; Node 24.19.0 cumple.
- [Aviso Vite GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7): afecta 8.3.5, corregido en 8.3.7. Cambio mínimo por evidencia de seguridad, no por conveniencia. `npm audit` final: cero vulnerabilidades.
- [Imagen oficial pgvector](https://hub.docker.com/r/pgvector/pgvector/tags), tag fijo 0.8.1-pg16. Tag y digest del manifiesto comprobados por API Docker Hub y fijados en Compose; evidencia en `imagen-pgvector.json`. Su ejecución local queda bloqueada por ausencia de Docker; no se afirma que la imagen haya sido descargada o iniciada.

Maven Wrapper incluye scripts y JAR oficiales 3.3.4, distribución 3.9.11 y checksum en `maven-distribution.sha512`. `frontend/package-lock.json` fija dependencias e integridades npm. Flyway aplica V1 y V2 en orden. No edite una migración ya aplicada; cree otra.

Hardware detectado: Intel Core i5-1135G7 (11ª generación), 16.889.192.448 bytes de RAM física. No se presupone aceleración GPU. Ollama y Docker no están en PATH y el servidor local de modelos no respondió.
