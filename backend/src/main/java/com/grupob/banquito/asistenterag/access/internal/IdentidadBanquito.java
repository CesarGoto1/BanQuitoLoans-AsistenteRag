package com.grupob.banquito.asistenterag.access.internal;

import java.util.Map;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

@Component
class IdentidadBanquito {

    record Usuario(String cedula, String nombre, String rol) {}

    private final RestClient http;

    IdentidadBanquito(@Value("${rag.identidad-url:http://127.0.0.1:8109}") String url) {
        http = RestClient.builder().baseUrl(url).build();
    }

    Optional<Usuario> buscar(String cedula) {
        try {
            var u = http
                .post()
                .uri("/api/sesiones")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("cedula", cedula))
                .retrieve()
                .body(Usuario.class);
            return Optional.ofNullable(u).filter(x -> cedula.equals(x.cedula()) && x.rol() != null);
        } catch (RestClientResponseException e) {
            if (e.getStatusCode().is4xxClientError()) return Optional.empty();
            throw new IllegalStateException("Identidad y Acceso no está disponible.", e);
        }
    }
}
