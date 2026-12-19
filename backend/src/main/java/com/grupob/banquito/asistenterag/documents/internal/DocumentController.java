package com.grupob.banquito.asistenterag.documents.internal;

import com.grupob.banquito.asistenterag.documents.*;
import java.time.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/rag")
class DocumentController {

    private final DocumentStore store;
    private final com.grupob.banquito.asistenterag.models.LocalModels models;

    DocumentController(DocumentStore s, com.grupob.banquito.asistenterag.models.LocalModels m) {
        store = s;
        models = m;
    }

    @GetMapping("/documentos")
    Object list(@RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "") String filtro) {
        return store.list(page, filtro);
    }

    @GetMapping("/documentos/{id}")
    Object detail(@PathVariable UUID id) {
        return store.detail(id);
    }

    @PostMapping("/documentos/{id}/versiones/{version}/activacion")
    void activate(@PathVariable UUID id, @PathVariable UUID version) {
        store.activateVersion(id, version, models.digest());
    }

    @GetMapping("/documentos/{id}/fragmentos")
    Object fragments(@PathVariable UUID id) {
        return store.fragments(id);
    }

    @PatchMapping("/documentos/{id}")
    void update(@PathVariable UUID id, @RequestBody Map<String, Object> changes) {
        store.update(id, changes);
    }

    @DeleteMapping("/documentos/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        store.delete(id);
    }

    @PostMapping(
        value = { "/documentos", "/documentos/{id}/versiones", "/documentos/simulacion" },
        consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    ResponseEntity<?> upload(
        @PathVariable(required = false) UUID id,
        @RequestParam MultipartFile archivo,
        @RequestParam String titulo,
        @RequestParam(defaultValue = "Normativa") String categoria,
        @RequestParam(defaultValue = "PUBLICO") String visibilidad,
        @RequestParam(defaultValue = "1") String version,
        @RequestParam(defaultValue = "2026-01-01") LocalDate desde,
        @RequestParam(required = false) LocalDate hasta,
        @RequestParam(defaultValue = "1") int primeraPagina,
        @RequestParam(required = false) Integer ultimaPagina,
        jakarta.servlet.http.HttpServletRequest req
    ) throws Exception {
        if (
            archivo.getOriginalFilename() == null ||
            !archivo.getOriginalFilename().toLowerCase().endsWith(".pdf")
        ) throw new IllegalArgumentException("Nombre de PDF requerido");
        var m = new DocumentStore.Metadata(
            titulo,
            categoria,
            visibilidad,
            version,
            desde,
            hasta,
            primeraPagina,
            ultimaPagina
        );
        var b = archivo.getBytes();
        if (req.getRequestURI().endsWith("/simulacion")) return ResponseEntity.ok(store.preview(b, m));
        return ResponseEntity.accepted().body(store.upload(b, m, id));
    }

    @PostMapping("/documentos/{id}/reindexaciones")
    ResponseEntity<?> reindex(@PathVariable UUID id) {
        return ResponseEntity.accepted().body(store.reindex(id));
    }

    @GetMapping("/trabajos/{id}")
    Object job(@PathVariable UUID id) {
        return store.job(id);
    }

    @PostMapping("/trabajos/{id}/reintentos")
    void retry(@PathVariable UUID id) {
        store.retry(id);
    }
}
