package com.grupob.banquito.asistenterag.models.internal;

import com.grupob.banquito.asistenterag.configuration.RagConfig;
import java.time.Duration;
import org.springframework.ai.ollama.api.OllamaApi;
import org.springframework.context.annotation.*;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.http.client.reactive.ReactorClientHttpConnector;
import org.springframework.web.client.RestClient;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.netty.http.client.HttpClient;

@Configuration
class HttpConfiguration {

    @Bean
    OllamaApi ollamaApi(RagConfig c) {
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(3));
        factory.setReadTimeout(Duration.ofSeconds(360));
        return OllamaApi.builder()
            .baseUrl(c.ollamaUrl())
            .restClientBuilder(RestClient.builder().requestFactory(factory))
            .webClientBuilder(
                WebClient.builder().clientConnector(
                    new ReactorClientHttpConnector(
                        HttpClient.create()
                            .responseTimeout(Duration.ofSeconds(360))
                            .option(io.netty.channel.ChannelOption.CONNECT_TIMEOUT_MILLIS, 3000)
                    )
                )
            )
            .build();
    }
}
