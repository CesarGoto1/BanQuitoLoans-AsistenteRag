package com.grupob.banquito.asistenterag.documents.internal;

import com.grupob.banquito.asistenterag.configuration.RagConfig;
import com.grupob.banquito.asistenterag.documents.*;
import com.grupob.banquito.asistenterag.models.LocalModels;
import java.nio.file.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class IngestionWorker {

    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final RagConfig c;
    private final LocalModels models;

    IngestionWorker(
        JdbcTemplate db,
        org.springframework.transaction.PlatformTransactionManager t,
        RagConfig c,
        LocalModels m
    ) {
        this.db = db;
        tx = new TransactionTemplate(t);
        this.c = c;
        models = m;
    }

    @Scheduled(fixedDelay = 3000)
    void tick() {
        if (!c.worker()) return;

        try (
            var conn = Objects.requireNonNull(db.getDataSource()).getConnection();
            var lock = conn.createStatement()
        ) {
            var rs = lock.executeQuery("SELECT pg_try_advisory_lock(811225)");
            rs.next();
            if (!rs.getBoolean(1)) return;
            try {
                runOne();
            } finally {
                lock.execute("SELECT pg_advisory_unlock(811225)");
            }
        } catch (Exception ignored) {}
    }

    void runOne() {
        var rows = db.queryForList(
            "UPDATE jobs SET state='PROCESANDO',attempts=attempts+1,lease_until=now()+interval '5 minutes' WHERE id=(SELECT id FROM jobs WHERE state='PENDIENTE' OR (state='PROCESANDO' AND lease_until<now()) ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,version_id"
        );
        if (rows.isEmpty()) return;
        UUID job = (UUID) rows.getFirst().get("id"),
            version = (UUID) rows.getFirst().get("version_id");
        try {
            var v = db.queryForMap("SELECT * FROM versions WHERE id=?", version);
            String digest = models.digest();
            String expected = c.embeddingModel() + ":" + c.chunkFingerprint();
            if (!expected.equals(v.get("fingerprint"))) throw new IllegalArgumentException(
                "Configuración cambiada: solicite reindexación"
            );
            var preview = PdfContent.extract(
                Files.readAllBytes(Path.of(v.get("path").toString())),
                (int) v.get("first_page"),
                (Integer) v.get("last_page"),
                c.chunkTokens(),
                c.overlapTokens()
            );

            db.update("DELETE FROM staged_chunks WHERE version_id=? AND digest<>?", version, digest);
            int done = 0;
            for (var p : preview.fragments()) {
                if (
                    db.queryForObject(
                        "SELECT count(*) FROM staged_chunks WHERE version_id=? AND ordinal=? AND digest=?",
                        Integer.class,
                        version,
                        p.ordinal(),
                        digest
                    ) == 0
                ) {
                    var vector = models.embedForIngestion(p.text());
                    db.update(
                        "INSERT INTO staged_chunks(version_id,ordinal,digest,page_start,page_end,section,content,embedding) VALUES(?,?,?,?,?,?,?,CAST(? AS vector)) ON CONFLICT(version_id,ordinal) DO UPDATE SET digest=EXCLUDED.digest,embedding=EXCLUDED.embedding",
                        version,
                        p.ordinal(),
                        digest,
                        p.pageStart(),
                        p.pageEnd(),
                        p.section(),
                        p.text(),
                        LocalModels.vector(vector)
                    );
                }
                db.update(
                    "UPDATE jobs SET progress=?,total=?,lease_until=now()+interval '5 minutes' WHERE id=?",
                    ++done,
                    preview.fragments().size(),
                    job
                );
            }
            if (!digest.equals(models.digest())) throw new IllegalArgumentException(
                "El modelo cambió durante la ingesta"
            );
            tx.executeWithoutResult(s -> {
                db.queryForObject(
                    "SELECT id FROM documents WHERE id=? FOR UPDATE",
                    UUID.class,
                    v.get("document_id")
                );
                db.update("DELETE FROM chunks WHERE version_id=?", version);
                db.update(
                    "INSERT INTO chunks(id,version_id,ordinal,page_start,page_end,section,content,embedding) SELECT md5(version_id::text || ':' || ordinal::text)::uuid,version_id,ordinal,page_start,page_end,section,content,embedding FROM staged_chunks WHERE version_id=? AND digest=?",
                    version,
                    digest
                );
                db.update("DELETE FROM staged_chunks WHERE version_id=?", version);
                db.update(
                    "UPDATE versions SET state='RETIRADA' WHERE document_id=? AND id<>?",
                    v.get("document_id"),
                    version
                );
                db.update("UPDATE versions SET state='ACTIVA',digest=? WHERE id=?", digest, version);
                db.update("UPDATE documents SET active_version=? WHERE id=?", version, v.get("document_id"));
                db.update("UPDATE jobs SET state='COMPLETADO',error=NULL,lease_until=NULL WHERE id=?", job);
            });
        } catch (Exception e) {
            String error =
                e instanceof IllegalArgumentException
                    ? e.getMessage()
                    : "Ingesta interrumpida. Revise archivo, PostgreSQL y Ollama; puede reintentar.";
            db.update("UPDATE jobs SET state='ERROR',error=?,lease_until=NULL WHERE id=?", error, job);
            db.update("INSERT INTO job_errors(job_id,detail) VALUES(?,?)", job, error);
        }
    }
}
