package com.grupob.banquito.asistenterag.queries.internal;

import com.grupob.banquito.asistenterag.documents.DocumentStore;
import com.grupob.banquito.asistenterag.models.LocalModels;
import com.grupob.banquito.asistenterag.queries.QueryService;
import jakarta.servlet.http.HttpSession;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/api/rag")
class QueryController {

    private final QueryService service;
    private final DocumentStore store;
    private final LocalModels models;

    QueryController(QueryService s, DocumentStore d, LocalModels m) {
        service = s;
        store = d;
        models = m;
    }

    record Request(String pregunta, String solicitud) {}

    @SuppressWarnings("unchecked")
    private List<String> history(HttpSession s) {
        synchronized (s) {
            var h = (List<String>) s.getAttribute("history");
            if (h == null) {
                h = new ArrayList<>();
                s.setAttribute("history", h);
            }
            return h;
        }
    }

    private void remember(HttpSession s, String q) {
        synchronized (s) {
            var h = history(s);
            h.add(q);
            while (h.size() > 3) h.removeFirst();
        }
    }

    private boolean analyst(Authentication a) {
        return a
            .getAuthorities()
            .stream()
            .anyMatch(x -> x.getAuthority().equals("ROLE_ANALISTA"));
    }

    private void begin(HttpSession s, Request r) {
        synchronized (s) {
            if (Boolean.TRUE.equals(s.getAttribute("busy"))) throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Ya existe una consulta en curso"
            );
            if (
                r.solicitud() != null && r.solicitud().equals(s.getAttribute("lastRequest"))
            ) throw new ResponseStatusException(HttpStatus.CONFLICT, "Solicitud duplicada");
            s.setAttribute("busy", true);
            s.setAttribute("lastRequest", r.solicitud());
        }
    }

    @PostMapping("/consultas")
    Object ask(@RequestBody Request r, Authentication a, HttpSession session) {
        begin(session, r);
        try {
            var result = service.execute(
                r.pregunta(),
                analyst(a),
                List.copyOf(history(session)),
                (k, v) -> {}
            );
            remember(session, r.pregunta());
            var timing = new StringJoiner(", ");
            for (String key : List.of("embedding_ms", "busqueda_ms", "primer_token_ms", "total_ms")) {
                if (result.metrics().get(key) instanceof Number value) {
                    timing.add(key + ";dur=" + String.format(Locale.ROOT, "%.3f", value.doubleValue()));
                }
            }
            return ResponseEntity.ok().header("Server-Timing", timing.toString()).body(result.answer());
        } finally {
            session.setAttribute("busy", false);
        }
    }

    @DeleteMapping("/consultas")
    void clear(HttpSession s) {
        s.removeAttribute("history");
        s.removeAttribute("lastRequest");
    }

    @PostMapping(value = "/consultas/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    SseEmitter stream(
        @RequestBody Request r,
        Authentication a,
        HttpSession session,
        jakarta.servlet.http.HttpServletRequest request,
        jakarta.servlet.http.HttpServletResponse response
    ) {
        begin(session, r);
        new org.springframework.security.web.context.RequestAttributeSecurityContextRepository().saveContext(
            org.springframework.security.core.context.SecurityContextHolder.getContext(),
            request,
            response
        );
        var emitter = new SseEmitter(420000L);
        var cancelled = new java.util.concurrent.atomic.AtomicBoolean();
        var task = new FutureTask<Void>(() -> {
            try {
                var result = service.execute(
                    r.pregunta(),
                    analyst(a),
                    List.copyOf(history(session)),
                    (type, data) -> {
                        if (
                            cancelled.get() || Thread.currentThread().isInterrupted()
                        ) throw new CancellationException();
                        try {
                            emitter.send(SseEmitter.event().name(type).data(data));
                        } catch (Exception ex) {
                            throw new CancellationException();
                        }
                    }
                );
                remember(session, r.pregunta());
                emitter.send(SseEmitter.event().name("final").data(result.answer()));
                emitter.complete();
            } catch (Exception e) {
                try {
                    emitter.send(
                        SseEmitter.event()
                            .name("error")
                            .data(
                                Map.of(
                                    "detalle",
                                    "Consulta interrumpida. Revise los servicios locales o intente nuevamente."
                                )
                            )
                    );
                    emitter.complete();
                } catch (Exception ignored) {}
            } finally {
                try {
                    session.setAttribute("busy", false);
                } catch (IllegalStateException ignored) {}
            }
            return null;
        });
        Runnable cancel = () -> {
            cancelled.set(true);
            task.cancel(true);
            try {
                session.setAttribute("busy", false);
            } catch (Exception ignored) {}
        };
        emitter.onTimeout(cancel);
        emitter.onError(e -> cancel.run());
        emitter.onCompletion(cancel);
        Thread.ofVirtual().start(task);
        Thread.ofVirtual().start(() -> {
            try {
                while (!task.isDone() && !cancelled.get()) {
                    Thread.sleep(1000);
                    if (!task.isDone() && !cancelled.get()) {
                        emitter.send(SseEmitter.event().name("latido").data(Map.of("estado", "ACTIVA")));
                    }
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } catch (Exception e) {
                cancel.run();
            }
        });
        return emitter;
    }

    @GetMapping("/fuentes/{id}")
    Object source(@PathVariable UUID id, Authentication a) {
        return store.source(id, analyst(a), models.digest());
    }
}
