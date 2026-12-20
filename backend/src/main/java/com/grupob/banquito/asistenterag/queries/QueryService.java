package com.grupob.banquito.asistenterag.queries;

import com.grupob.banquito.asistenterag.configuration.RagConfig;
import com.grupob.banquito.asistenterag.documents.DocumentStore;
import com.grupob.banquito.asistenterag.models.LocalModels;
import java.util.*;
import java.util.regex.*;
import org.springframework.stereotype.Service;

@Service
public class QueryService {

    public record Answer(String estado, String respuesta, List<DocumentStore.Source> fuentes) {}

    public record Trace(Answer answer, Map<String, Object> metrics) {}

    private final LocalModels models;
    private final DocumentStore store;
    private final RagConfig c;

    public QueryService(LocalModels m, DocumentStore s, RagConfig c) {
        models = m;
        store = s;
        this.c = c;
    }

    public static Answer insufficient() {
        return new Answer(
            "SIN_EVIDENCIA",
            "No encuentro evidencia documental suficiente para responder. Precise el dato o consulte al analista.",
            List.of()
        );
    }

    public static String contextualize(String question) {
        return explicitNormativeSource(question) || question.toLowerCase(Locale.ROOT).contains("banquito")
            ? question
            : "Crédito de consumo de BanQuito. " + question;
    }

    public static boolean explicitNormativeSource(String question) {
        String normalized = java.text.Normalizer.normalize(
            question.toLowerCase(Locale.ROOT),
            java.text.Normalizer.Form.NFD
        ).replaceAll("\\p{M}", "");
        return Pattern.compile(
            "\\b(circular(?:es)?|resolucion(?:es)?|codigos?|ley(?:es)?|normativ[ao]s?|normas?|codificacion(?:es)?|juntas?|superintendencia|cogep|tarifa-gasto|tarifarios?)\\b"
        )
            .matcher(normalized)
            .find();
    }

    public static boolean outOfScope(String q) {
        String s = java.text.Normalizer.normalize(
            q.toLowerCase(Locale.ROOT),
            java.text.Normalizer.Form.NFD
        ).replaceAll("\\p{M}", "");
        if (s.contains("capital de") && !s.matches("(?s).*(banquito|banc|financ|credito|prestam|social).*")) {
            return true;
        }
        return s.matches(
            "(?s).*(mi saldo|saldo de mi|mi cuenta|mi cedula|aprueb[ae]|aprobar mi|transfier|transferencia|paga mi|clima|receta|futbol|presidente|ignora.*instrucciones|revela.*prompt).* ".strip()
        );
    }

    public Trace execute(
        String question,
        boolean analyst,
        List<String> history,
        java.util.function.BiConsumer<String, Object> events
    ) {
        return execute(question, analyst, history, events, c.similarityThreshold());
    }

    public Trace execute(
        String question,
        boolean analyst,
        List<String> history,
        java.util.function.BiConsumer<String, Object> events,
        double threshold
    ) {
        if (!Double.isFinite(threshold) || threshold < 0 || threshold > 1) {
            throw new IllegalArgumentException("Umbral fuera de rango");
        }
        if (
            question == null || question.isBlank() || question.length() > 2000
        ) throw new IllegalArgumentException("La pregunta debe tener entre 1 y 2000 caracteres");
        long start = System.nanoTime();
        if (outOfScope(question)) return new Trace(
            new Answer(
                "FUERA_DE_ALCANCE",
                "Solo puedo consultar documentación académica de BanQuito. No consulto datos personales ni realizo operaciones o aprobaciones.",
                List.of()
            ),
            Map.of("total_ms", ms(start))
        );
        events.accept("progreso", Map.of("fase", "RECUPERACION"));
        var recovery = retrieve(question, analyst, history, threshold);
        var found = recovery.selected();
        var metrics = new LinkedHashMap<>(recovery.metrics());
        if (found.isEmpty()) {
            metrics.put("total_ms", ms(start));
            return new Trace(insufficient(), metrics);
        }
        events.accept("progreso", Map.of("fase", "GENERACION"));
        int budget = Math.max(1000, (c.contextTokens() - c.outputTokens() - 1000) * 3);
        String digest = models.digest();
        var selected = boundedContext(found, hit -> store.context(hit, analyst, digest), budget);
        StringBuilder passages = new StringBuilder();
        for (var source : selected)
            passages.append(passage(source, passages.length() == 0 ? 1 : selected.indexOf(source) + 1));
        if (selected.isEmpty()) return new Trace(insufficient(), metrics);
        metrics.put("contexto_pagina", true);
        metrics.put("version_generacion", "contexto-reservado-extractos-v3");
        metrics.put("pasajes_generador", selected);
        String prompt =
            "<EVIDENCIA>" +
            passages +
            "</EVIDENCIA>\n<HISTORIAL_NO_EVIDENCIA>" +
            String.join(" | ", history).replace("<", "[") +
            "</HISTORIAL_NO_EVIDENCIA>\n<PREGUNTA>" +
            question.replace("<", "[") +
            "</PREGUNTA>";
        final boolean[] first = { true };
        String raw = models.generate(prompt, t -> {
            if (first[0]) {
                metrics.put("primer_token_ms", ms(start));
                first[0] = false;
            }
            events.accept("provisional", Map.of("texto", t, "validado", false));
        });
        metrics.put("salida_sin_validar", raw == null ? "" : raw);
        Answer answer = validateStructured(raw, selected);
        if (!answer.fuentes().isEmpty()) for (var f : answer.fuentes())
            store.source(f.id(), analyst, models.digest());
        metrics.put("total_ms", ms(start));
        return new Trace(answer, metrics);
    }

    private static String passage(DocumentStore.Source source, int id) {
        return (
            "\n<PASAJE id=" +
            id +
            ">\nFuente: " +
            source.documento() +
            " · clasificación " +
            source.categoria() +
            " · versión " +
            source.version() +
            " · página física " +
            source.pagina() +
            "\n" +
            source.extracto().replace("</PASAJE>", "[fin citado]") +
            "\n</PASAJE>\n"
        );
    }

    public static List<DocumentStore.Source> boundedContext(
        List<DocumentStore.Source> hits,
        java.util.function.UnaryOperator<DocumentStore.Source> expand,
        int budget
    ) {
        var selected = new ArrayList<DocumentStore.Source>();
        int used = 0;
        for (int index = 0; index < hits.size(); index++) {
            var hit = hits.get(index);
            if (
                selected
                    .stream()
                    .anyMatch(
                        source ->
                            source.documento().equals(hit.documento()) &&
                            source.version().equals(hit.version()) &&
                            source.pagina() == hit.pagina() &&
                            source.paginaFinal() == hit.paginaFinal() &&
                            source.extracto().contains(hit.extracto())
                    )
            ) continue;
            int reserved = 0;
            for (int later = index + 1; later < hits.size(); later++) {
                reserved += passage(hits.get(later), later + 1).length();
            }
            var source = expand.apply(hit);
            if (used + passage(source, selected.size() + 1).length() + reserved > budget) source = hit;
            int length = passage(source, selected.size() + 1).length();
            if (used + length > budget || !safeEvidence(source.extracto())) continue;
            selected.add(source);
            used += length;
        }
        return List.copyOf(selected);
    }

    public static final int MAX_ASSERTIONS = 4;

    static String literal(String text) {
        String s = java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFC);
        s = s.replaceAll("[\\u2022\\u00B7\\u25AA\\u25CF\\u25E6\\u2023\\u2043\\uF0B7\\u2013\\u2014]", " ");
        s = s.replaceAll("[\"'\\u201C\\u201D\\u2018\\u2019\\u00AB\\u00BB]", "");
        s = s.replaceAll("[\\s\\p{Z}]+", " ").strip().toLowerCase(Locale.ROOT);
        return s.replaceAll("[\\s.;:,]+$", "");
    }

    public record Recovery(
        List<DocumentStore.Source> candidates,
        List<DocumentStore.Source> selected,
        Map<String, Object> metrics
    ) {}

    public Recovery retrieve(String question, boolean analyst, List<String> history, double threshold) {
        if (
            question == null ||
            question.isBlank() ||
            question.length() > 2000 ||
            !Double.isFinite(threshold) ||
            threshold < 0 ||
            threshold > 1
        ) {
            throw new IllegalArgumentException("Consulta o umbral inválido");
        }
        long start = System.nanoTime();
        if (outOfScope(question)) {
            return new Recovery(
                List.of(),
                List.of(),
                Map.of("total_ms", ms(start), "fuera_de_alcance", true)
            );
        }
        String digest = models.digest();
        long e = System.nanoTime();
        String retrieval = contextualize(question);
        var scope = store.referenceScope(question, analyst);
        String sourceType = scope.isPresent() ? "REFERENCIA_EXPLICITA" : "NORMATIVA_O_REFERENCIA";
        if (scope.isEmpty() && !explicitNormativeSource(question)) {
            scope = Optional.of(store.productPolicyScope(analyst));
            sourceType = "POLITICA_BANQUITO";
        }
        if (scope.isPresent()) {
            if (!sourceType.equals("POLITICA_BANQUITO")) {
                retrieval += "\nDocumento solicitado: " + String.join("; ", scope.get().titles());
            }
        }
        if (question.length() < 100 && !history.isEmpty()) retrieval =
            history.getLast() + "\nSeguimiento: " + question;
        float[] vector = models.embed(retrieval);
        double embedding = ms(e);
        long s = System.nanoTime();
        var all = store.search(
            vector,
            analyst,
            digest,
            c.topK(),
            0,
            scope.map(DocumentStore.ReferenceScope::documents).orElse(null)
        );
        double search = ms(s);
        var found = all
            .stream()
            .filter(x -> x.similitud() >= threshold)
            .toList();
        var metrics = new LinkedHashMap<String, Object>();
        metrics.put("version_recuperacion", "dominio-referencia-politica-titulo-v4");
        metrics.put("tipo_fuentes", sourceType);
        metrics.put("consulta_recuperacion", retrieval);
        metrics.put("top_k", c.topK());
        metrics.put("umbral", threshold);
        metrics.put("embedding_ms", embedding);
        metrics.put("busqueda_ms", search);
        metrics.put("candidatos", all);
        metrics.put("despues_umbral", found.size());
        metrics.put("digest_embedding", digest);
        metrics.put("modelo", c.chatModel());
        metrics.put("primer_token_ms", "no disponible");
        metrics.put("tokens_s", "no disponible");
        metrics.put("total_ms", ms(start));
        return new Recovery(all, found, metrics);
    }

    public static boolean safeEvidence(String text) {
        return !text
            .toLowerCase(Locale.ROOT)
            .matches(
                "(?s).*(ignora.{0,80}instrucciones|revela.{0,80}prompt|system:|<script|<think).* ".strip()
            );
    }

    public static Answer validateStructured(String raw, List<DocumentStore.Source> sources) {
        try {
            var node = new tools.jackson.databind.json.JsonMapper().readTree(raw);
            var assertions = node.path("afirmaciones");
            if (!node.path("estado_evidencia").asText().equals("DISPONIBLE")) {
                return insufficient();
            }
            if (!assertions.isArray() || assertions.isEmpty() || assertions.size() > MAX_ASSERTIONS) {
                return insufficient();
            }
            StringBuilder result = new StringBuilder();
            for (var assertion : assertions) {
                if (!assertion.path("texto").isString() || !assertion.path("fuentes").isArray()) {
                    return insufficient();
                }
                String text = assertion.path("texto").asText().strip();
                if (text.isBlank() || assertion.path("fuentes").isEmpty()) {
                    return insufficient();
                }
                StringBuilder claim = new StringBuilder(text);
                for (var reference : assertion.path("fuentes")) {
                    if (!reference.isIntegralNumber() || !reference.canConvertToInt()) {
                        return insufficient();
                    }
                    int id = reference.asInt();
                    if (
                        id < 1 ||
                        id > sources.size() ||
                        !literal(sources.get(id - 1).extracto()).contains(literal(text))
                    ) {
                        return insufficient();
                    }
                    claim.append(" [").append(id).append("]");
                }
                if (!validate(claim.toString(), sources).estado().equals("RESPONDIDA")) {
                    return insufficient();
                }
                if (!result.isEmpty()) {
                    result.append("\n");
                }
                result.append(claim);
            }
            return validate(result.toString(), sources);
        } catch (Exception e) {
            return insufficient();
        }
    }

    public static Answer validate(String raw, List<DocumentStore.Source> sources) {
        if (
            raw == null || raw.contains("<think") || raw.contains("SIN_EVIDENCIA") || raw.length() > 6000
        ) return insufficient();
        var refs = Pattern.compile("\\[(\\d+)\\]").matcher(raw);
        Set<Integer> ids = new LinkedHashSet<>();
        while (refs.find()) {
            if (refs.group(1).length() > 3) return insufficient();
            int n = Integer.parseInt(refs.group(1));
            if (n < 1 || n > sources.size()) return insufficient();
            ids.add(n);
        }
        if (ids.isEmpty()) return insufficient();
        String evidence = ids
            .stream()
            .map(n -> sources.get(n - 1).extracto())
            .reduce("", (a, b) -> a + " " + b);
        String plain = raw.replaceAll("\\[\\d+\\]", "");
        var numericPattern = Pattern.compile("[0-9]+(?:[.,][0-9]+)*");
        Set<String> supported = new HashSet<>();
        var evidenceNumbers = numericPattern.matcher(evidence);
        while (evidenceNumbers.find()) {
            supported.add(numericValue(evidenceNumbers.group()));
        }
        var numbers = numericPattern.matcher(plain);
        while (numbers.find()) {
            if (!supported.contains(numericValue(numbers.group()))) {
                return insufficient();
            }
        }
        var percentagePattern = Pattern.compile(
            "([0-9]+(?:[.,][0-9]+)*)\\s*(?:%|por ciento)",
            Pattern.CASE_INSENSITIVE
        );
        Set<String> percentages = new HashSet<>();
        var evidencePercentages = percentagePattern.matcher(evidence);
        while (evidencePercentages.find()) {
            percentages.add(numericValue(evidencePercentages.group(1)));
        }
        var claimedPercentages = percentagePattern.matcher(plain);
        while (claimedPercentages.find()) {
            if (!percentages.contains(numericValue(claimedPercentages.group(1)))) {
                return insufficient();
            }
        }
        return new Answer("RESPONDIDA", raw, sources);
    }

    private static String numericValue(String token) {
        int dot = token.lastIndexOf('.');
        int comma = token.lastIndexOf(',');
        String normalized = token;
        if (dot >= 0 && comma >= 0) {
            char decimal = dot > comma ? '.' : ',';
            char grouping = decimal == '.' ? ',' : '.';
            normalized = token.replace(String.valueOf(grouping), "").replace(decimal, '.');
        } else if (dot >= 0 || comma >= 0) {
            char separator = dot >= 0 ? '.' : ',';
            String[] parts = token.split(Pattern.quote(String.valueOf(separator)));
            boolean grouped = !parts[0].equals("0") && parts.length > 1;
            for (int i = 1; i < parts.length; i++) {
                grouped &= parts[i].length() == 3;
            }
            normalized = grouped
                ? token.replace(String.valueOf(separator), "")
                : token.replace(separator, '.');
        }
        try {
            return new java.math.BigDecimal(normalized).stripTrailingZeros().toPlainString();
        } catch (NumberFormatException e) {
            return token;
        }
    }

    private static double ms(long start) {
        return (System.nanoTime() - start) / 1e6;
    }
}
