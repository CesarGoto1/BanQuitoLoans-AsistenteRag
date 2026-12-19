package com.grupob.banquito.asistenterag.documents;

import com.grupob.banquito.asistenterag.configuration.RagConfig;
import com.grupob.banquito.asistenterag.models.LocalModels;
import java.nio.file.*;
import java.security.*;
import java.time.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
public class DocumentStore {

    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final RagConfig c;

    public DocumentStore(
        JdbcTemplate d,
        org.springframework.transaction.PlatformTransactionManager t,
        RagConfig c
    ) {
        db = d;
        tx = new TransactionTemplate(t);
        this.c = c;
    }

    public record Metadata(
        String title,
        String category,
        String visibility,
        String version,
        LocalDate validFrom,
        LocalDate validTo,
        int firstPage,
        Integer lastPage
    ) {
        public Metadata {
            if (
                title == null ||
                title.isBlank() ||
                title.length() > 200 ||
                category == null ||
                category.length() > 100 ||
                !Set.of("PUBLICO", "INTERNO").contains(visibility) ||
                version == null ||
                version.isBlank() ||
                version.length() > 50 ||
                validFrom == null ||
                (validTo != null && validTo.isBefore(validFrom))
            ) throw new IllegalArgumentException("Metadatos inválidos");
        }
    }

    public PdfContent.Preview preview(byte[] bytes, Metadata m) {
        if (bytes.length > 20 * 1024 * 1024) throw new ResponseStatusException(
            HttpStatus.PAYLOAD_TOO_LARGE,
            "El PDF supera 20 MB"
        );
        return PdfContent.extract(bytes, m.firstPage(), m.lastPage(), c.chunkTokens(), c.overlapTokens());
    }

    public Map<String, Object> upload(byte[] bytes, Metadata m, UUID document) {
        return tx.execute(status -> {
            db.queryForList("SELECT pg_advisory_xact_lock(hashtext(?))", hash(bytes));
            return uploadLocked(bytes, m, document);
        });
    }

    private Map<String, Object> uploadLocked(byte[] bytes, Metadata m, UUID document) {
        var parsed = preview(bytes, m);
        String hash = hash(bytes);
        String fp = c.embeddingModel() + ":" + c.chunkFingerprint();
        UUID doc = document == null ? UUID.randomUUID() : document,
            version = UUID.randomUUID(),
            job = UUID.randomUUID();
        if (document != null) {
            detail(doc);
            var existing = db.queryForList(
                "SELECT j.id FROM jobs j JOIN versions v ON v.id=j.version_id WHERE v.document_id=? AND v.hash=? AND v.fingerprint=?",
                doc,
                hash,
                fp
            );
            if (!existing.isEmpty()) return Map.of(
                "trabajo",
                existing.getFirst().get("id"),
                "duplicado",
                true
            );
        } else {
            var existing = db.queryForList(
                "SELECT j.id FROM jobs j JOIN versions v ON v.id=j.version_id JOIN documents d ON d.id=v.document_id WHERE v.hash=? AND v.fingerprint=? AND d.title=? AND d.visibility=? AND v.label=?",
                hash,
                fp,
                m.title(),
                m.visibility(),
                m.version()
            );
            if (!existing.isEmpty()) return Map.of(
                "trabajo",
                existing.getFirst().get("id"),
                "duplicado",
                true
            );
        }
        Path path = Path.of(c.storage())
            .toAbsolutePath()
            .resolve(version + ".pdf");
        try {
            Files.createDirectories(path.getParent());
            Files.write(path, bytes, StandardOpenOption.CREATE_NEW);
        } catch (Exception e) {
            throw new IllegalStateException("No se pudo guardar el PDF", e);
        }
        try {
            return tx.execute(s -> {
                if (document == null) db.update(
                    "INSERT INTO documents(id,institution,title,category,visibility) VALUES(?,'BanQuito',?,?,?)",
                    doc,
                    m.title(),
                    m.category(),
                    m.visibility()
                );
                else db.queryForObject("SELECT id FROM documents WHERE id=? FOR UPDATE", UUID.class, doc);
                db.update(
                    "INSERT INTO versions(id,document_id,label,hash,path,valid_from,valid_to,first_page,last_page,fingerprint,pages) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                    version,
                    doc,
                    m.version(),
                    hash,
                    path.toString(),
                    m.validFrom(),
                    m.validTo(),
                    m.firstPage(),
                    m.lastPage(),
                    fp,
                    parsed.pages()
                );
                db.update(
                    "INSERT INTO jobs(id,version_id,total) VALUES(?,?,?)",
                    job,
                    version,
                    parsed.fragments().size()
                );
                for (var page : parsed.coverage()) {
                    db.update(
                        "INSERT INTO source_pages(version_id,page,printed_page,useful_characters,method,status) VALUES(?,?,?,?,?,?)",
                        version,
                        page.page(),
                        page.printedPage(),
                        page.usefulCharacters(),
                        page.method(),
                        page.status()
                    );
                }
                return Map.of("documento", doc, "version", version, "trabajo", job);
            });
        } catch (RuntimeException e) {
            try {
                Files.deleteIfExists(path);
            } catch (Exception ignored) {}
            throw e;
        }
    }

    public List<Map<String, Object>> list(int page, String filter) {
        return db.queryForList(
            "SELECT d.*,v.label AS version,v.state,v.pages,(SELECT count(*) FROM chunks c WHERE c.version_id=v.id) AS fragments FROM documents d LEFT JOIN versions v ON v.id=d.active_version WHERE d.title ILIKE ? ORDER BY d.created_at DESC,d.id LIMIT 20 OFFSET ?",
            "%" + filter + "%",
            Math.max(0, page) * 20
        );
    }

    public Map<String, Object> detail(UUID id) {
        var rows = db.queryForList("SELECT * FROM documents WHERE id=?", id);
        if (rows.isEmpty()) throw new ResponseStatusException(
            HttpStatus.NOT_FOUND,
            "Documento no encontrado"
        );
        var result = new HashMap<>(rows.getFirst());
        result.put(
            "versiones",
            db.queryForList(
                "SELECT v.id,v.label,v.state,v.pages,v.fingerprint,v.digest,v.valid_from,v.valid_to,j.id AS job_id,j.state AS job_state,j.progress,j.total,j.error FROM versions v LEFT JOIN jobs j ON j.version_id=v.id WHERE document_id=? ORDER BY v.valid_from,v.id",
                id
            )
        );
        result.put(
            "cobertura",
            db.queryForList(
                "SELECT p.* FROM source_pages p JOIN versions v ON v.id=p.version_id WHERE v.document_id=? ORDER BY v.id,p.page",
                id
            )
        );
        return result;
    }

    public void update(UUID id, Map<String, Object> changes) {
        detail(id);
        tx.executeWithoutResult(s -> {
            if (changes.containsKey("enabled")) db.update(
                "UPDATE documents SET enabled=? WHERE id=?",
                Boolean.TRUE.equals(changes.get("enabled")),
                id
            );
            if (changes.containsKey("visibility")) {
                String v = changes.get("visibility").toString();
                if (!Set.of("PUBLICO", "INTERNO").contains(v)) throw new IllegalArgumentException();
                db.update("UPDATE documents SET visibility=? WHERE id=?", v, id);
            }
            if (changes.containsKey("category")) {
                String category = changes.get("category").toString().strip();
                if (category.isEmpty() || category.length() > 100) throw new IllegalArgumentException();
                db.update("UPDATE documents SET category=? WHERE id=?", category, id);
            }
            if (changes.containsKey("valid_from") || changes.containsKey("valid_to")) {
                var current = db.queryForMap(
                    "SELECT v.id,v.valid_from,v.valid_to FROM versions v JOIN documents d ON d.active_version=v.id WHERE d.id=? FOR UPDATE",
                    id
                );
                LocalDate from = changes.containsKey("valid_from")
                    ? LocalDate.parse(changes.get("valid_from").toString())
                    : ((java.sql.Date) current.get("valid_from")).toLocalDate();
                LocalDate to = changes.containsKey("valid_to")
                    ? changes.get("valid_to") == null || changes.get("valid_to").toString().isBlank()
                        ? null
                        : LocalDate.parse(changes.get("valid_to").toString())
                    : current.get("valid_to") == null
                      ? null
                      : ((java.sql.Date) current.get("valid_to")).toLocalDate();
                if (to != null && to.isBefore(from)) throw new IllegalArgumentException();
                db.update(
                    "UPDATE versions SET valid_from=?,valid_to=? WHERE id=?",
                    from,
                    to,
                    current.get("id")
                );
            }
            if (changes.containsKey("title")) {
                String title = changes.get("title").toString().strip();
                if (title.isEmpty() || title.length() > 200) throw new IllegalArgumentException();
                db.update("UPDATE documents SET title=? WHERE id=?", title, id);
            }
        });
    }

    public void activateVersion(UUID doc, UUID version, String digest) {
        detail(doc);
        tx.executeWithoutResult(t -> {
            db.queryForObject("SELECT id FROM documents WHERE id=? FOR UPDATE", UUID.class, doc);
            var rows = db.queryForList(
                "SELECT v.id FROM versions v JOIN jobs j ON j.version_id=v.id WHERE v.id=? AND v.document_id=? AND j.state='COMPLETADO' AND v.digest=? AND v.fingerprint=? AND EXISTS(SELECT 1 FROM chunks c WHERE c.version_id=v.id)",
                version,
                doc,
                digest,
                c.embeddingModel() + ":" + c.chunkFingerprint()
            );
            if (rows.isEmpty()) throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Versión incompleta o incompatible; reindexe primero"
            );
            db.update("UPDATE versions SET state='RETIRADA' WHERE document_id=?", doc);
            db.update("UPDATE versions SET state='ACTIVA' WHERE id=?", version);
            db.update("UPDATE documents SET active_version=? WHERE id=?", version, doc);
        });
    }

    public List<Map<String, Object>> fragments(UUID id) {
        detail(id);
        return db.queryForList(
            "SELECT c.id,c.ordinal,c.page_start,c.page_end,c.section,c.content,v.label AS version FROM chunks c JOIN versions v ON v.id=c.version_id JOIN documents d ON d.id=v.document_id WHERE d.id=? AND d.active_version=v.id ORDER BY c.ordinal",
            id
        );
    }

    public void delete(UUID id) {
        detail(id);
        var paths = db.queryForList("SELECT path FROM versions WHERE document_id=?", String.class, id);
        tx.executeWithoutResult(s -> {
            db.update("UPDATE documents SET active_version=NULL WHERE id=?", id);
            db.update("DELETE FROM documents WHERE id=?", id);
        });
        for (String p : paths)
            try {
                Files.deleteIfExists(Path.of(p));
            } catch (Exception ignored) {}
    }

    public Map<String, Object> job(UUID id) {
        var r = db.queryForList(
            "SELECT id,version_id,state,progress,total,error,attempts FROM jobs WHERE id=?",
            id
        );
        if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Trabajo no encontrado");
        return r.getFirst();
    }

    public void retry(UUID id) {
        job(id);
        if (
            db.update(
                "UPDATE jobs SET state='PENDIENTE',error=NULL,lease_until=NULL WHERE id=? AND state='ERROR'",
                id
            ) != 1
        ) throw new ResponseStatusException(
            HttpStatus.CONFLICT,
            "Solo se puede reintentar un trabajo fallido"
        );
    }

    public Map<String, Object> reindex(UUID id) {
        detail(id);
        var v = db.queryForList(
            "SELECT * FROM versions WHERE document_id=? ORDER BY (id=(SELECT active_version FROM documents WHERE id=?)) DESC,valid_from DESC LIMIT 1",
            id,
            id
        );
        if (v.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "Sin versiones");
        var r = v.getFirst();
        try {
            var m = new Metadata(
                detail(id).get("title").toString(),
                detail(id).get("category").toString(),
                detail(id).get("visibility").toString(),
                r.get("label").toString(),
                ((java.sql.Date) r.get("valid_from")).toLocalDate(),
                r.get("valid_to") == null ? null : ((java.sql.Date) r.get("valid_to")).toLocalDate(),
                (int) r.get("first_page"),
                (Integer) r.get("last_page")
            );
            String fp = c.embeddingModel() + ":" + c.chunkFingerprint();
            if (fp.equals(r.get("fingerprint"))) {
                UUID j = db.queryForObject("SELECT id FROM jobs WHERE version_id=?", UUID.class, r.get("id"));
                db.update(
                    "UPDATE jobs SET state='PENDIENTE',lease_until=NULL,error=NULL WHERE id=? AND state<>'PROCESANDO'",
                    j
                );
                return Map.of("trabajo", j);
            }
            return upload(Files.readAllBytes(Path.of(r.get("path").toString())), m, id);
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    public static String hash(byte[] b) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    public record Source(
        UUID id,
        String documento,
        String version,
        int pagina,
        int paginaFinal,
        String seccion,
        String extracto,
        double similitud,
        String categoria
    ) {
        public Source(
            UUID id,
            String documento,
            String version,
            int pagina,
            int paginaFinal,
            String seccion,
            String extracto,
            double similitud
        ) {
            this(id, documento, version, pagina, paginaFinal, seccion, extracto, similitud, "Sin clasificar");
        }
    }

    private String filters() {
        return " d.enabled AND d.institution='BanQuito' AND d.active_version=v.id AND (d.visibility='PUBLICO' OR ?) AND v.valid_from<=CURRENT_DATE AND (v.valid_to IS NULL OR v.valid_to>=CURRENT_DATE) AND v.digest=? AND v.fingerprint=? AND NOT EXISTS (SELECT 1 FROM source_pages p WHERE p.version_id=v.id AND p.page BETWEEN c.page_start AND c.page_end AND p.status IN ('OCR_PENDIENTE','OCR_REVISION_REQUERIDA')) ";
    }

    public record ReferenceScope(List<UUID> documents, List<String> titles) {}

    public ReferenceScope productPolicyScope(boolean analyst) {
        var ids = new ArrayList<UUID>();
        var titles = new ArrayList<String>();
        for (var document : db.queryForList(
            "SELECT id,title FROM documents WHERE enabled AND institution='BanQuito' AND (visibility='PUBLICO' OR ?) AND lower(category) IN ('política banquito','politica banquito') ORDER BY title,id",
            analyst
        )) {
            ids.add((UUID) document.get("id"));
            titles.add(document.get("title").toString());
        }
        return new ReferenceScope(List.copyOf(ids), List.copyOf(titles));
    }

    public Optional<ReferenceScope> referenceScope(String question, boolean analyst) {
        var code = java.util.regex.Pattern.compile(
            "(?i)\\b[A-Z]{2,5}(?:-[A-Z]{1,5})*-[0-9]{4}-[0-9]+(?:-[A-Z]{1,3})?\\b"
        );
        var requested = code.matcher(question);
        Set<String> references = new HashSet<>();
        while (requested.find()) {
            references.add(normalizeReference(requested.group()));
        }
        String requestedTitle = normalizeTitle(question);
        var ids = new ArrayList<UUID>();
        var titles = new ArrayList<String>();
        for (var document : db.queryForList(
            "SELECT id,title FROM documents WHERE enabled AND institution='BanQuito' AND (visibility='PUBLICO' OR ?)",
            analyst
        )) {
            if (references.isEmpty()) {
                String title = normalizeTitle(
                    document.get("title").toString().replaceFirst("^\\d+\\s*[.]\\s*", "")
                );
                if (
                    title.split("\\s+").length >= 3 &&
                    (" " + requestedTitle + " ").contains(" " + title + " ")
                ) {
                    ids.add((UUID) document.get("id"));
                    titles.add(document.get("title").toString());
                }
                continue;
            }
            var available = code.matcher(document.get("title").toString());
            while (available.find()) {
                String candidate = normalizeReference(available.group());
                if (
                    references
                        .stream()
                        .anyMatch(
                            r ->
                                candidate.equals(r) ||
                                candidate.startsWith(r + "-") ||
                                r.startsWith(candidate + "-")
                        )
                ) {
                    ids.add((UUID) document.get("id"));
                    titles.add(document.get("title").toString());
                    break;
                }
            }
        }
        return references.isEmpty() && ids.isEmpty()
            ? Optional.empty()
            : Optional.of(new ReferenceScope(List.copyOf(ids), List.copyOf(titles)));
    }

    private static String normalizeTitle(String title) {
        return java.text.Normalizer.normalize(title.toLowerCase(Locale.ROOT), java.text.Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "")
            .replaceAll("[^\\p{L}\\p{N}]+", " ")
            .replaceAll("\\b(?:de|del|la|las|el|los|y|para)\\b", " ")
            .replaceAll("\\s+", " ")
            .strip();
    }

    private static String normalizeReference(String reference) {
        return reference.toUpperCase(Locale.ROOT).replaceAll("-0+(?=[0-9])", "-");
    }

    public List<Source> search(float[] vector, boolean analyst, String digest, int k, double threshold) {
        return search(vector, analyst, digest, k, threshold, null);
    }

    public List<Source> search(
        float[] vector,
        boolean analyst,
        String digest,
        int k,
        double threshold,
        List<UUID> documents
    ) {
        if (documents != null && documents.isEmpty()) {
            return List.of();
        }
        String value = LocalModels.vector(vector);
        String scope =
            documents == null
                ? ""
                : " AND d.id IN (" + String.join(",", Collections.nCopies(documents.size(), "?")) + ") ";
        var args = new ArrayList<Object>();
        Collections.addAll(args, value, analyst, digest, c.embeddingModel() + ":" + c.chunkFingerprint());
        if (documents != null) {
            args.addAll(documents);
        }
        Collections.addAll(args, value, threshold, value, k);
        return db.query(
            "SELECT c.id,d.title,v.label,c.page_start,c.page_end,c.section,c.content,1-(c.embedding <=> CAST(? AS vector)) AS similarity,d.category FROM chunks c JOIN versions v ON v.id=c.version_id JOIN documents d ON d.id=v.document_id WHERE " +
                filters() +
                scope +
                " AND 1-(c.embedding <=> CAST(? AS vector)) >= ? ORDER BY c.embedding <=> CAST(? AS vector),c.id LIMIT ?",
            (rs, n) ->
                new Source(
                    rs.getObject(1, UUID.class),
                    rs.getString(2),
                    rs.getString(3),
                    rs.getInt(4),
                    rs.getInt(5),
                    rs.getString(6),
                    rs.getString(7),
                    rs.getDouble(8),
                    rs.getString(9)
                ),
            args.toArray()
        );
    }

    public Source source(UUID id, boolean analyst, String digest) {
        var r = db.query(
            "SELECT c.id,d.title,v.label,c.page_start,c.page_end,c.section,c.content,0,d.category FROM chunks c JOIN versions v ON v.id=c.version_id JOIN documents d ON d.id=v.document_id WHERE c.id=? AND " +
                filters(),
            (rs, n) ->
                new Source(
                    rs.getObject(1, UUID.class),
                    rs.getString(2),
                    rs.getString(3),
                    rs.getInt(4),
                    rs.getInt(5),
                    rs.getString(6),
                    rs.getString(7),
                    0,
                    rs.getString(9)
                ),
            id,
            analyst,
            digest,
            c.embeddingModel() + ":" + c.chunkFingerprint()
        );
        if (r.isEmpty()) throw new ResponseStatusException(
            HttpStatus.NOT_FOUND,
            "Fuente no disponible o sin autorización"
        );
        var source = r.getFirst();
        var parts = db.queryForList(
            "SELECT c.content FROM chunks c JOIN versions v ON v.id=c.version_id JOIN documents d ON d.id=v.document_id JOIN chunks anchor ON anchor.id=? AND anchor.version_id=c.version_id AND anchor.page_start=c.page_start AND anchor.page_end=c.page_end WHERE " +
                filters() +
                " ORDER BY c.ordinal LIMIT 9",
            String.class,
            id,
            analyst,
            digest,
            c.embeddingModel() + ":" + c.chunkFingerprint()
        );
        if (parts.size() > 8) return source;
        StringBuilder context = new StringBuilder();
        for (String part : parts) {
            int overlap = Math.min(context.length(), part.length());
            while (
                overlap > 0 &&
                !context.substring(context.length() - overlap).equals(part.substring(0, overlap))
            ) {
                overlap--;
            }
            if (overlap < 32 && overlap < part.length()) overlap = 0;
            if (overlap == 0 && !context.isEmpty()) context.append('\n');
            context.append(part.substring(overlap));
            if (context.length() > 4800) return source;
        }
        return new Source(
            source.id(),
            source.documento(),
            source.version(),
            source.pagina(),
            source.paginaFinal(),
            source.seccion(),
            context.toString(),
            source.similitud(),
            source.categoria()
        );
    }

    public Source context(Source hit, boolean analyst, String digest) {
        var source = source(hit.id(), analyst, digest);
        return new Source(
            source.id(),
            source.documento(),
            source.version(),
            source.pagina(),
            source.paginaFinal(),
            source.seccion(),
            source.extracto(),
            hit.similitud(),
            source.categoria()
        );
    }
}
