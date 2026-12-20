package com.grupob.banquito.asistenterag.configuration;

import jakarta.validation.constraints.*;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("rag")
public record RagConfig(
    @Min(1) @Max(20) int topK,
    @DecimalMin("0") @DecimalMax("1") double similarityThreshold,
    @Min(80) @Max(800) int chunkTokens,
    @Min(0) int overlapTokens,
    @Min(1024) @Max(1024) int embeddingDimensions,
    @NotBlank String embeddingModel,
    @NotBlank String chatModel,
    @NotBlank String ollamaUrl,
    @NotBlank String storage,
    boolean thinking,
    @DecimalMin("0") @DecimalMax("1") double temperature,
    @Min(2048) @Max(8192) int contextTokens,
    @Min(64) @Max(1024) int outputTokens,
    boolean worker,
    @NotBlank String clientUser,
    @Size(min = 12) String clientPassword,
    @NotBlank String analystUser,
    @Size(min = 12) String analystPassword
) {
    public RagConfig {
        if (overlapTokens >= chunkTokens) throw new IllegalArgumentException(
            "El solapamiento debe ser menor al fragmento"
        );
        if (clientUser != null && clientUser.equals(analystUser)) throw new IllegalArgumentException(
            "Las cuentas deben ser distintas"
        );
        if (
            ollamaUrl != null &&
            !java.util.Set.of("127.0.0.1", "localhost", "::1", "[::1]", "host.docker.internal", "ollama").contains(
                java.net.URI.create(ollamaUrl).getHost()
            )
        ) throw new IllegalArgumentException("Ollama debe ser local");
    }

    public String chunkFingerprint() {
        return "physical-page-ocr-spa-v2-char4-" + chunkTokens + "-" + overlapTokens;
    }
}
