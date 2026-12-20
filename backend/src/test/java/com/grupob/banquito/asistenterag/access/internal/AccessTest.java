package com.grupob.banquito.asistenterag.access.internal;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.grupob.banquito.asistenterag.configuration.RagConfig;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import java.util.Optional;
import static org.mockito.Mockito.when;

@WebMvcTest(SessionController.class)
@Import(SecurityConfig.class)
@EnableConfigurationProperties(RagConfig.class)
@TestPropertySource(
    properties = {
        "rag.top-k=5",
        "rag.similarity-threshold=0.5",
        "rag.chunk-tokens=400",
        "rag.overlap-tokens=50",
        "rag.embedding-dimensions=1024",
        "rag.embedding-model=bge-m3",
        "rag.chat-model=qwen3:8b",
        "rag.ollama-url=http://127.0.0.1:11434",
        "rag.storage=../data/test",
        "rag.context-tokens=4096",
        "rag.output-tokens=512",
        "rag.client-user=cliente",
        "rag.client-password=Cliente-local-2026!",
        "rag.analyst-user=analista",
        "rag.analyst-password=Analista-local-2026!",
    }
)
class AccessTest {

    @Autowired
    MockMvc mvc;

    @MockitoBean
    IdentidadBanquito identidad;

    @Test
    void anonymousAndCsrf() throws Exception {
        mvc.perform(get("/api/rag/documentos")).andExpect(status().isUnauthorized());
        mvc.perform(
            post("/api/rag/consultas/stream")
                .with(csrf())
                .contentType("application/json")
                .content("{\"pregunta\":\"consulta\"}")
        ).andExpect(status().isUnauthorized());
        mvc.perform(
            post("/api/rag/sesiones")
                .contentType("application/json")
                .content("{\"usuario\":\"cliente\",\"clave\":\"Cliente-local-2026!\"}")
        ).andExpect(status().isForbidden());
    }

    @Test
    void clientCannotAdministerEvenDirectly() throws Exception {
        mvc.perform(get("/api/rag/documentos").with(user("cliente").roles("CLIENTE"))).andExpect(
            status().isForbidden()
        );
        mvc.perform(
            delete("/api/rag/documentos/123").with(csrf()).with(user("cliente").roles("CLIENTE"))
        ).andExpect(status().isForbidden());
    }

    @Test
    void unknownRouteIsNotReportedAsAServiceOutage() throws Exception {
        mvc.perform(get("/api/rag/ruta-inexistente").with(user("analista").roles("ANALISTA"))).andExpect(
            status().isNotFound()
        );
        mvc.perform(
            post("/api/rag/sesiones").with(csrf()).contentType("application/json").content("{")
        ).andExpect(status().isBadRequest());
    }

    @Test
    void sessionLoginLogout() throws Exception {
        var result = mvc
            .perform(
                post("/api/rag/sesiones")
                    .with(csrf())
                    .contentType("application/json")
                    .content("{\"usuario\":\"cliente\",\"clave\":\"Cliente-local-2026!\"}")
            )
            .andExpect(status().isOk())
            .andReturn();
        var session = (org.springframework.mock.web.MockHttpSession) result.getRequest().getSession();
        mvc.perform(get("/api/rag/sesiones").session(session)).andExpect(jsonPath("$.rol").value("CLIENTE"));
        mvc.perform(delete("/api/rag/sesiones").session(session).with(csrf())).andExpect(status().isOk());
    }

    @Test
    void loginWithBanquitoIdentity() throws Exception {
        when(identidad.buscar("1700000001")).thenReturn(
            Optional.of(new IdentidadBanquito.Usuario("1700000001", "Cliente Demo", "CLIENTE"))
        );
        var result = mvc
            .perform(
                post("/api/rag/sesiones/identidad")
                    .with(csrf())
                    .contentType("application/json")
                    .content("{\"cedula\":\"1700000001\"}")
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.rol").value("CLIENTE"))
            .andReturn();
        var session = (org.springframework.mock.web.MockHttpSession) result.getRequest().getSession();
        mvc.perform(get("/api/rag/sesiones").session(session))
            .andExpect(jsonPath("$.usuario").value("1700000001"))
            .andExpect(jsonPath("$.rol").value("CLIENTE"));
        mvc.perform(get("/api/rag/documentos").session(session)).andExpect(status().isForbidden());
    }

    @Test
    void unknownOrMalformedIdentityIsRejected() throws Exception {
        when(identidad.buscar("1799999999")).thenReturn(Optional.empty());
        mvc.perform(
            post("/api/rag/sesiones/identidad").with(csrf()).contentType("application/json").content("{\"cedula\":\"1799999999\"}")
        ).andExpect(status().isUnauthorized());
        mvc.perform(
            post("/api/rag/sesiones/identidad").with(csrf()).contentType("application/json").content("{\"cedula\":\"12ab\"}")
        ).andExpect(status().isBadRequest());
        mvc.perform(
            post("/api/rag/sesiones/identidad").contentType("application/json").content("{\"cedula\":\"1700000001\"}")
        ).andExpect(status().isForbidden());
    }
}
