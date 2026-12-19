package com.grupob.banquito.asistenterag.evaluation.internal;

import com.grupob.banquito.asistenterag.configuration.RagConfig;
import com.grupob.banquito.asistenterag.models.LocalModels;
import com.grupob.banquito.asistenterag.queries.QueryService;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.json.JsonMapper;

@RestController
@RequestMapping("/api/rag")
class EvaluationController {

    private final LocalModels models;
    private final QueryService query;
    private final RagConfig c;
    private final JdbcTemplate db;

    EvaluationController(LocalModels m, QueryService q, RagConfig c, JdbcTemplate d) {
        models = m;
        query = q;
        this.c = c;
        db = d;
    }

    @GetMapping("/estado")
    Object state() {
        return Map.of("aplicacion", "DISPONIBLE", "ollama", models.diagnostic().get("disponible"));
    }

    @GetMapping("/diagnostico")
    Object diagnostic() {
        var r = new LinkedHashMap<String, Object>();
        r.put("ollama", models.diagnostic());
        r.put("k", c.topK());
        r.put("temperatura", c.temperature());
        r.put("contexto", c.contextTokens());
        r.put("salida", c.outputTokens());
        r.put("thinking", c.thinking());
        r.put("modo", "local Spring AI/Ollama");
        r.put("umbral", c.similarityThreshold());
        r.put("fragmentacion", c.chunkFingerprint());
        r.put("java", System.getProperty("java.version"));
        r.put("procesadores", Runtime.getRuntime().availableProcessors());
        r.put("ram_jvm_max", Runtime.getRuntime().maxMemory());
        r.put("gpu", "no disponible");
        r.put(
            "versiones",
            db.queryForList("SELECT id,label,hash,fingerprint,digest,state FROM versions ORDER BY id")
        );
        return r;
    }

    record Case(
        String id,
        String pregunta,
        List<String> relevantes,
        Boolean rechazo,
        String modo,
        Double umbral
    ) {}

    record RecoveryRequest(String pregunta, Double umbral) {}

    @PostMapping("/recuperaciones")
    Object recover(@RequestBody RecoveryRequest input) {
        return query.retrieve(
            input.pregunta(),
            false,
            List.of(),
            input.umbral() == null ? c.similarityThreshold() : input.umbral()
        );
    }

    @PostMapping("/evaluaciones")
    Object evaluate(@RequestBody Case input) {
        var trace = query.execute(
            input.pregunta(),
            false,
            List.of(),
            (k, v) -> {},
            input.umbral() == null ? c.similarityThreshold() : input.umbral()
        );
        var metrics = new LinkedHashMap<>(trace.metrics());
        @SuppressWarnings("unchecked")
        var candidates =
            (List<com.grupob.banquito.asistenterag.documents.DocumentStore.Source>) metrics.getOrDefault(
                "candidatos",
                List.of()
            );
        var expected = input.relevantes() == null ? List.<String>of() : input.relevantes();
        long hits = candidates
            .stream()
            .limit(5)
            .filter(x -> expected.contains(x.id().toString()))
            .count();
        int first = 0;
        for (int i = 0; i < Math.min(5, candidates.size()); i++) if (
            expected.contains(candidates.get(i).id().toString())
        ) {
            first = i + 1;
            break;
        }
        metrics.put("recall_5", expected.isEmpty() ? "no disponible" : (double) hits / expected.size());
        metrics.put("primer_relevante", first == 0 ? "no disponible" : first);
        metrics.put(
            "rechazo_correcto",
            Boolean.TRUE.equals(input.rechazo()) ? !trace.answer().estado().equals("RESPONDIDA") : "no aplica"
        );
        metrics.put("modo", input.modo() == null ? "no disponible" : input.modo());
        metrics.put("caso", input.id() == null ? "manual" : input.id());
        metrics.put("respuesta", trace.answer());
        metrics.put("configuracion", diagnostic());
        metrics.put("fidelidad_manual", "pendiente");
        metrics.put("relevancia_manual", "pendiente");
        UUID id = UUID.randomUUID();
        db.update(
            "INSERT INTO evaluations(id,model,report) VALUES(?,?,CAST(? AS jsonb))",
            id,
            c.chatModel(),
            new JsonMapper().writeValueAsString(metrics)
        );
        return Map.of("id", id, "reporte", metrics);
    }
}
