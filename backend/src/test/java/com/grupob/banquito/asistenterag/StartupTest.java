package com.grupob.banquito.asistenterag;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(
    properties = {
        "spring.flyway.enabled=false",
        "rag.worker=false",
        "spring.datasource.password=test-only-local",
        "rag.client-password=Cliente-local-2026!",
        "rag.analyst-password=Analista-local-2026!",
    }
)
@AutoConfigureMockMvc
class StartupTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    ChatModel chat;

    @Autowired
    EmbeddingModel embeddings;

    @Test
    void startsWithoutOllamaAndAcceptsRealMaskedCsrf() throws Exception {
        assertThat(chat).isInstanceOf(org.springframework.ai.ollama.OllamaChatModel.class);
        assertThat(embeddings).isInstanceOf(org.springframework.ai.ollama.OllamaEmbeddingModel.class);
        var result = mvc.perform(get("/api/rag/sesiones")).andExpect(status().isOk()).andReturn();
        var session = (MockHttpSession) result.getRequest().getSession();
        String token = new JsonMapper()
            .readTree(result.getResponse().getContentAsString())
            .path("csrf")
            .asText();
        mvc.perform(
            post("/api/rag/sesiones")
                .session(session)
                .header("X-CSRF-TOKEN", token)
                .contentType("application/json")
                .content("{\"usuario\":\"cliente\",\"clave\":\"Cliente-local-2026!\"}")
        ).andExpect(status().isOk());
        mvc.perform(get("/api/rag/estado"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.aplicacion").value("DISPONIBLE"));
    }
}
