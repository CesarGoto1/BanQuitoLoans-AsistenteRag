package com.grupob.banquito.asistenterag.access.internal;

import com.grupob.banquito.asistenterag.configuration.RagConfig;
import org.springframework.context.annotation.*;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;

@Configuration
@org.springframework.security.config.annotation.web.configuration.EnableWebSecurity
@org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication(
    type = org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication.Type.SERVLET
)
class SecurityConfig {

    @Bean
    UserDetailsService users(RagConfig c) {
        var b = new BCryptPasswordEncoder();
        return new InMemoryUserDetailsManager(
            User.withUsername(c.clientUser()).password(b.encode(c.clientPassword())).roles("CLIENTE").build(),
            User.withUsername(c.analystUser())
                .password(b.encode(c.analystPassword()))
                .roles("ANALISTA")
                .build()
        );
    }

    @Bean
    BCryptPasswordEncoder passwords() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    SecurityFilterChain security(HttpSecurity h) throws Exception {
        return h
            .csrf(c -> c.csrfTokenRepository(new HttpSessionCsrfTokenRepository()))
            .authorizeHttpRequests(a ->
                a
                    .requestMatchers("/api/rag/sesiones", "/api/rag/sesiones/identidad", "/api/rag/estado", "/actuator/health")
                    .permitAll()
                    .requestMatchers(
                        "/api/rag/documentos/**",
                        "/api/rag/trabajos/**",
                        "/api/rag/diagnostico",
                        "/api/rag/evaluaciones/**",
                        "/api/rag/recuperaciones/**",
                        "/v3/api-docs/**",
                        "/swagger-ui/**"
                    )
                    .hasRole("ANALISTA")
                    .anyRequest()
                    .authenticated()
            )
            .exceptionHandling(e ->
                e
                    .authenticationEntryPoint((r, s, x) -> {
                        s.setStatus(401);
                        s.setContentType("application/problem+json");
                        s.getWriter().write("{\"status\":401,\"detail\":\"Inicie sesión.\"}");
                    })
                    .accessDeniedHandler((r, s, x) -> {
                        s.setStatus(403);
                        s.setContentType("application/problem+json");
                        s.getWriter().write(
                            "{\"status\":403,\"detail\":\"Acceso denegado o token CSRF vencido.\"}"
                        );
                    })
            )
            .logout(l -> l.disable())
            .build();
    }
}
