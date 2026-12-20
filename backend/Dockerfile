FROM maven:3.9-eclipse-temurin-25 AS construccion
WORKDIR /app
COPY pom.xml .
RUN mvn -q -B dependency:go-offline
COPY src ./src
RUN mvn -q -B -DskipTests package && cp target/*.jar app.jar

FROM eclipse-temurin:25-jre
WORKDIR /app
COPY --from=construccion /app/app.jar app.jar
EXPOSE 8112
ENTRYPOINT ["java", "-jar", "app.jar"]
# En contenedor escucha en todas las interfaces y guarda los PDF en un volumen
ENV RAG_HTTP_ADDRESS=0.0.0.0 RAG_STORAGE=/app/data/originales
