package com.grupob.banquito.asistenterag.documents.internal;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.grupob.banquito.asistenterag.configuration.RagConfig;
import com.grupob.banquito.asistenterag.documents.*;
import com.grupob.banquito.asistenterag.models.LocalModels;
import java.time.*;
import java.util.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

class PostgresTest {

    static PostgreSQLContainer pg = new PostgreSQLContainer(
        DockerImageName.parse("pgvector/pgvector:0.8.1-pg16").asCompatibleSubstituteFor("postgres")
    );

    static String jdbcUrl;
    static String dbUser;
    static String dbPassword;
    static boolean containerStarted;

    @BeforeAll
    static void database() {
        jdbcUrl = System.getenv("RAG_TEST_DB_URL");
        if (jdbcUrl != null) {
            if (!jdbcUrl.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/banquito_rag_pruebas")) {
                throw new IllegalArgumentException("Solo se permite la base local aislada de pruebas");
            }
            dbUser = "rag";
            dbPassword = System.getenv("RAG_DB_PASSWORD");
        } else {
            org.junit.jupiter.api.Assumptions.assumeTrue(
                org.testcontainers.DockerClientFactory.instance().isDockerAvailable(),
                "Docker no disponible y RAG_TEST_DB_URL no configurada"
            );
            pg.start();
            containerStarted = true;
            jdbcUrl = pg.getJdbcUrl();
            dbUser = pg.getUsername();
            dbPassword = pg.getPassword();
        }
    }

    @AfterAll
    static void stopContainer() {
        if (containerStarted) {
            pg.stop();
        }
    }

    JdbcTemplate db;
    DocumentStore store;
    RagConfig c;
    LocalModels models;
    IngestionWorker worker;

    @BeforeEach
    void setup() {
        var ds = new DriverManagerDataSource(jdbcUrl, dbUser, dbPassword);
        Flyway.configure().dataSource(ds).load().migrate();
        db = new JdbcTemplate(ds);
        db.execute("TRUNCATE documents,versions,chunks,jobs,job_errors,evaluations CASCADE");
        c = new RagConfig(
            5,
            .5,
            400,
            50,
            1024,
            "bge-m3",
            "qwen3:8b",
            "http://127.0.0.1:11434",
            "../data/test",
            false,
            .1,
            4096,
            512,
            true,
            "cliente",
            "Cliente-local-2026!",
            "analista",
            "Analista-local-2026!"
        );
        store = new DocumentStore(db, new DataSourceTransactionManager(ds), c);
        models = mock(LocalModels.class);
        when(models.digest()).thenReturn("test-digest");
        doReturn(vector(1, 0)).when(models).embedForIngestion(anyString());
        worker = new IngestionWorker(db, new DataSourceTransactionManager(ds), c, models);
    }

    static float[] vector(float x, float y) {
        float[] v = new float[1024];
        v[0] = x;
        v[1] = y;
        return v;
    }

    UUID fixture(String visibility, boolean enabled, LocalDate until, float[] embedding) {
        UUID d = UUID.randomUUID(),
            v = UUID.randomUUID(),
            chunk = UUID.randomUUID();
        db.update(
            "INSERT INTO documents(id,institution,title,category,visibility,enabled) VALUES(?,'BanQuito','Prueba','Test',?,?)",
            d,
            visibility,
            enabled
        );
        db.update(
            "INSERT INTO versions(id,document_id,label,hash,path,valid_from,valid_to,fingerprint,digest,state) VALUES(?,?,'1','hash','nunca','2020-01-01',?,?,'test-digest','ACTIVA')",
            v,
            d,
            until,
            "bge-m3:" + c.chunkFingerprint()
        );
        db.update("UPDATE documents SET active_version=? WHERE id=?", v, d);
        db.update(
            "INSERT INTO chunks VALUES(?,?,0,1,1,'PAR-02','USD 30.000',CAST(? AS vector))",
            chunk,
            v,
            LocalModels.vector(embedding)
        );
        return chunk;
    }

    @Test
    void pageContextRestoresConditionsWithoutCrossingPagesVersionsOrPermissions() {
        UUID first = fixture("PUBLICO", true, null, vector(0, 1));
        UUID second = UUID.randomUUID();
        String full =
            "Artículo 1. La comisión depende del monto aprobado y se aplica una sola vez. " +
            "El ejemplo ilustrativo utiliza un monto concreto y conserva sus condiciones originales.";
        db.update("UPDATE chunks SET content=? WHERE id=?", full.substring(0, 120), first);
        db.update(
            "INSERT INTO chunks SELECT ?,version_id,1,1,1,section,?,CAST(? AS vector) FROM chunks WHERE id=?",
            second,
            full.substring(70),
            LocalModels.vector(vector(1, 0)),
            first
        );
        db.update(
            "INSERT INTO chunks SELECT ?,version_id,2,2,2,section,'OTRA PAGINA',embedding FROM chunks WHERE id=?",
            UUID.randomUUID(),
            first
        );
        UUID internal = fixture("INTERNO", true, null, vector(1, 0));
        db.update("UPDATE chunks SET content='CONTENIDO RESTRINGIDO' WHERE id=?", internal);
        var hit = store.search(vector(1, 0), false, "test-digest", 5, .5).getFirst();
        assertThat(hit.id()).isEqualTo(second);
        assertThat(hit.extracto()).isEqualTo(full.substring(70));
        var context = store.context(hit, false, "test-digest");
        assertThat(context.extracto()).isEqualTo(full);
        assertThat(context.similitud()).isEqualTo(hit.similitud());
        assertThat(store.source(second, false, "test-digest").extracto()).isEqualTo(full);
        assertThatThrownBy(() ->
            store.context(store.source(internal, true, "test-digest"), false, "test-digest")
        ).isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
        db.update(
            "UPDATE documents SET enabled=false WHERE active_version=(SELECT version_id FROM chunks WHERE id=?)",
            first
        );
        assertThatThrownBy(() -> store.context(hit, false, "test-digest")).isInstanceOf(
            org.springframework.web.server.ResponseStatusException.class
        );
    }

    @Test
    void pageContextKeepsOriginalFragmentWhenPageExceedsBound() {
        UUID first = fixture("PUBLICO", true, null, vector(1, 0));
        for (int i = 1; i <= 4; i++) {
            db.update(
                "INSERT INTO chunks SELECT ?,version_id,?,1,1,section,?,embedding FROM chunks WHERE id=?",
                UUID.randomUUID(),
                i,
                Integer.toString(i).repeat(1500),
                first
            );
        }
        assertThat(store.source(first, false, "test-digest").extracto()).isEqualTo("USD 30.000");
    }

    @Test
    void exactCosineFiltersBeforeLimitAndSourceRechecksPermissions() {
        UUID publicId = fixture("PUBLICO", true, null, vector(1, 0));
        UUID internalId = fixture("INTERNO", true, null, vector(1, 0));
        fixture("PUBLICO", false, null, vector(1, 0));
        fixture("PUBLICO", true, LocalDate.of(2020, 2, 1), vector(1, 0));
        fixture("PUBLICO", true, null, vector(0, 1));
        var result = store.search(vector(1, 0), false, "test-digest", 5, .5);
        assertThat(result).hasSize(1);
        assertThat(result.getFirst().id()).isEqualTo(publicId);
        assertThatThrownBy(() -> store.source(internalId, false, "test-digest")).isInstanceOf(
            org.springframework.web.server.ResponseStatusException.class
        );
        assertThat(store.search(vector(1, 0), true, "test-digest", 5, 1)).hasSize(2);
        assertThat(store.search(vector(1, 0), false, "wrong-digest", 5, 0)).isEmpty();
        assertThat(store.search(vector(1, 0), false, "test-digest", 5, 0)).hasSize(2);
    }

    @Test
    void explicitReferenceScopeHonorsVisibilityBeforeNearestNeighbors() {
        UUID internal = fixture("INTERNO", true, null, vector(1, 0));
        db.update(
            "UPDATE documents SET title='Resolucion-SB-2099-00123-usuarios-financieros' WHERE id=(SELECT v.document_id FROM versions v JOIN chunks c ON c.version_id=v.id WHERE c.id=?)",
            internal
        );
        var client = store.referenceScope("Resolucion SB-2099-000123", false).orElseThrow();
        assertThat(client.documents()).isEmpty();
        assertThat(store.search(vector(1, 0), false, "test-digest", 5, .5, client.documents())).isEmpty();
        var analyst = store.referenceScope("Resolucion SB-2099-000123", true).orElseThrow();
        assertThat(analyst.documents()).hasSize(1);
        assertThat(store.search(vector(1, 0), true, "test-digest", 5, .5, analyst.documents()))
            .extracting(DocumentStore.Source::id)
            .containsExactly(internal);
    }

    @Test
    void productPoliciesExcludeGeneralRulesBeforeNearestNeighbors() {
        UUID policy = fixture("PUBLICO", true, null, vector(0.8f, 0.6f));
        UUID internal = fixture("INTERNO", true, null, vector(1, 0));
        fixture("PUBLICO", true, null, vector(1, 0));
        db.update(
            "UPDATE documents SET category='Política BanQuito' WHERE id IN (SELECT v.document_id FROM versions v JOIN chunks c ON c.version_id=v.id WHERE c.id IN (?,?))",
            policy,
            internal
        );
        var scope = store.productPolicyScope(false);
        assertThat(scope.documents()).hasSize(1);
        assertThat(store.search(vector(1, 0), false, "test-digest", 5, .5, scope.documents()))
            .extracting(DocumentStore.Source::id)
            .containsExactly(policy);
        assertThat(store.productPolicyScope(true).documents()).hasSize(2);
    }

    @Test
    void explicitTitleScopeNormalizesNamesAndFiltersAccessBeforeSearch() {
        UUID publicId = fixture("PUBLICO", true, null, vector(.8f, .6f));
        UUID privateId = fixture("INTERNO", true, null, vector(1, 0));
        fixture("PUBLICO", true, null, vector(1, 0));
        db.update(
            "UPDATE documents SET title='9. Tabla-costos-servicios-locales' WHERE id IN (SELECT v.document_id FROM versions v JOIN chunks c ON c.version_id=v.id WHERE c.id IN (?,?))",
            publicId,
            privateId
        );
        var client = store
            .referenceScope("Según la tabla de costos de servicios locales, ¿qué se aplica?", false)
            .orElseThrow();
        assertThat(client.documents()).hasSize(1);
        assertThat(store.search(vector(1, 0), false, "test-digest", 5, .5, client.documents()))
            .extracting(DocumentStore.Source::id)
            .containsExactly(publicId);
        assertThat(
            store.referenceScope("Tabla costos servicios locales", true).orElseThrow().documents()
        ).hasSize(2);
        assertThat(store.referenceScope("Consulta de costos", false)).isEmpty();
    }

    @Test
    void unreviewedOcrCannotReachSearchOrCitations() {
        UUID id = fixture("PUBLICO", true, null, vector(1, 0));
        db.update(
            "INSERT INTO source_pages(version_id,page,printed_page,useful_characters,method,status) SELECT version_id,1,'1',100,'OCR_SPA','OCR_REVISION_REQUERIDA' FROM chunks WHERE id=?",
            id
        );
        assertThat(store.search(vector(1, 0), false, "test-digest", 5, .5)).isEmpty();
        assertThatThrownBy(() -> store.source(id, false, "test-digest")).isInstanceOf(
            org.springframework.web.server.ResponseStatusException.class
        );
    }

    @Test
    void thresholdBoundaryAndDeterministicTopFive() {
        for (int i = 0; i < 7; i++) fixture("PUBLICO", true, null, vector(1, 0));
        var result = store.search(vector(1, 0), false, "test-digest", 5, 1);
        assertThat(result).hasSize(5);
        assertThat(store.search(vector(1, 0), false, "test-digest", 5, 1)).isEqualTo(result);
        UUID edge = fixture("PUBLICO", true, null, vector(1, (float) Math.sqrt(3)));
        double similarity = store
            .search(vector(1, 0), false, "test-digest", 20, 0)
            .stream()
            .filter(x -> x.id().equals(edge))
            .findFirst()
            .orElseThrow()
            .similitud();
        assertThat(store.search(vector(1, 0), false, "test-digest", 20, similarity))
            .extracting(DocumentStore.Source::id)
            .contains(edge);
        assertThat(store.search(vector(1, 0), false, "test-digest", 20, Math.nextUp(similarity)))
            .extracting(DocumentStore.Source::id)
            .doesNotContain(edge);
    }

    @Test
    void persistsProgressAndRejectsWrongDimensions() throws Exception {
        byte[] pdf = java.nio.file.Files.readAllBytes(
            java.nio.file.Path.of("../ejemplos/01-condiciones.pdf")
        );
        var m = new DocumentStore.Metadata(
            "Reanudacion",
            "Test",
            "PUBLICO",
            "1",
            LocalDate.of(2026, 1, 1),
            null,
            1,
            null
        );
        var result = store.upload(pdf, m, null);
        when(models.embedForIngestion(anyString()))
            .thenReturn(vector(1, 0))
            .thenThrow(new IllegalStateException("fallo parcial de prueba"));
        worker.runOne();
        assertThat(db.queryForObject("SELECT count(*) FROM staged_chunks", Integer.class)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM chunks", Integer.class)).isZero();
        store.retry((UUID) result.get("trabajo"));
        doReturn(new float[12])
            .when(models)
            .embedForIngestion(anyString());
        worker.runOne();
        assertThat(store.job((UUID) result.get("trabajo")).get("state")).isEqualTo("ERROR");
        store.retry((UUID) result.get("trabajo"));
        doReturn(vector(1, 0)).when(models).embedForIngestion(anyString());
        worker.runOne();
        assertThat(store.job((UUID) result.get("trabajo")).get("state")).isEqualTo("COMPLETADO");
        assertThat(db.queryForObject("SELECT count(*) FROM staged_chunks", Integer.class)).isZero();
    }

    @Test
    void ingestionDuplicateDryRunPartialFailureRetryAndAtomicActivation() throws Exception {
        byte[] pdf = java.nio.file.Files.readAllBytes(
            java.nio.file.Path.of("../ejemplos/01-condiciones.pdf")
        );
        var m = new DocumentStore.Metadata(
            "Condiciones",
            "Test",
            "PUBLICO",
            "1",
            LocalDate.of(2026, 1, 1),
            null,
            1,
            null
        );
        store.preview(pdf, m);
        assertThat(db.queryForObject("SELECT count(*) FROM chunks", Integer.class)).isZero();
        var first = store.upload(pdf, m, null);
        assertThat(store.upload(pdf, m, null).get("duplicado")).isEqualTo(true);
        worker.runOne();
        assertThat(store.job((UUID) first.get("trabajo")).get("state")).isEqualTo("COMPLETADO");
        int count = db.queryForObject("SELECT count(*) FROM chunks", Integer.class);
        assertThat(count).isGreaterThan(5);
        UUID active = db.queryForObject(
            "SELECT active_version FROM documents WHERE id=?",
            UUID.class,
            first.get("documento")
        );
        store.reindex((UUID) first.get("documento"));
        when(models.embedForIngestion(anyString())).thenThrow(new IllegalStateException("doble de fallo"));
        worker.runOne();
        assertThat(store.job((UUID) first.get("trabajo")).get("state")).isEqualTo("ERROR");
        assertThat(db.queryForObject("SELECT count(*) FROM chunks", Integer.class)).isEqualTo(count);
        assertThat(
            db.queryForObject(
                "SELECT active_version FROM documents WHERE id=?",
                UUID.class,
                first.get("documento")
            )
        ).isEqualTo(active);
        doReturn(vector(1, 0)).when(models).embedForIngestion(anyString());
        store.retry((UUID) first.get("trabajo"));
        worker.runOne();
        assertThat(db.queryForObject("SELECT count(*) FROM chunks", Integer.class)).isEqualTo(count);
        store.update((UUID) first.get("documento"), Map.of("enabled", false));
        assertThat(store.search(vector(1, 0), false, "test-digest", 5, 0)).isEmpty();
    }
}
