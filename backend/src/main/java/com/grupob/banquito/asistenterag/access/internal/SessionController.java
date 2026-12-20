package com.grupob.banquito.asistenterag.access.internal;

import jakarta.servlet.http.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.*;
import org.springframework.security.core.*;
import org.springframework.security.core.context.*;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/rag/sesiones")
class SessionController {

    private final UserDetailsService users;
    private final BCryptPasswordEncoder encoder;
    private final IdentidadBanquito identidad;

    SessionController(UserDetailsService u, BCryptPasswordEncoder e, IdentidadBanquito i) {
        users = u;
        encoder = e;
        identidad = i;
    }

    private final Map<String, long[]> attempts = new java.util.concurrent.ConcurrentHashMap<>();

    record Login(String usuario, String clave) {}

    record LoginIdentidad(String cedula) {}

    private void limitarIntentos(HttpServletRequest req) {
        var bucket = attempts.computeIfAbsent(req.getRemoteAddr(), k -> new long[] { 0, 0 });
        synchronized (bucket) {
            long now = System.currentTimeMillis();
            if (now - bucket[0] > 60000) {
                bucket[0] = now;
                bucket[1] = 0;
            }
            if (++bucket[1] > 10) throw new ResponseStatusException(
                HttpStatus.TOO_MANY_REQUESTS,
                "Espere un minuto antes de volver a intentar."
            );
        }
    }

    private static void abrirSesion(String usuario, String rol, HttpServletRequest req, HttpServletResponse res) {
        req.getSession();
        req.changeSessionId();
        var a = UsernamePasswordAuthenticationToken.authenticated(
            usuario,
            null,
            List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority("ROLE_" + rol))
        );
        var ctx = SecurityContextHolder.createEmptyContext();
        ctx.setAuthentication(a);
        SecurityContextHolder.setContext(ctx);
        new HttpSessionSecurityContextRepository().saveContext(ctx, req, res);
    }

    @PostMapping("/identidad")
    Map<String, Object> loginIdentidad(
        @RequestBody LoginIdentidad l,
        HttpServletRequest req,
        HttpServletResponse res
    ) {
        limitarIntentos(req);
        if (l == null || l.cedula() == null || !l.cedula().matches("\\d{10}")) throw new ResponseStatusException(
            HttpStatus.BAD_REQUEST,
            "La cédula debe tener 10 dígitos."
        );
        IdentidadBanquito.Usuario u;
        try {
            u = identidad
                .buscar(l.cedula())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Usuario no registrado en BanQuito."));
        } catch (IllegalStateException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, e.getMessage());
        }
        if (!Set.of("CLIENTE", "ANALISTA").contains(u.rol())) throw new ResponseStatusException(
            HttpStatus.FORBIDDEN,
            "Rol sin acceso al asistente."
        );
        abrirSesion(u.cedula(), u.rol(), req, res);
        return Map.of("usuario", u.cedula(), "nombre", u.nombre() == null ? "" : u.nombre(), "rol", u.rol());
    }

    @GetMapping
    Map<String, Object> session(Authentication a, CsrfToken token) {
        return Map.of(
            "usuario",
            a == null ? "" : a.getName(),
            "rol",
            a == null ? "" : a.getAuthorities().iterator().next().getAuthority().replace("ROLE_", ""),
            "csrf",
            token.getToken()
        );
    }

    @PostMapping
    Map<String, Object> login(@RequestBody Login l, HttpServletRequest req, HttpServletResponse res) {
        limitarIntentos(req);
        try {
            var u = users.loadUserByUsername(l.usuario());
            if (!encoder.matches(l.clave(), u.getPassword())) throw new BadCredentialsException(
                "Credenciales inválidas"
            );
            req.getSession();
            req.changeSessionId();
            var a = UsernamePasswordAuthenticationToken.authenticated(
                u.getUsername(),
                null,
                u.getAuthorities()
            );
            var ctx = SecurityContextHolder.createEmptyContext();
            ctx.setAuthentication(a);
            SecurityContextHolder.setContext(ctx);
            new HttpSessionSecurityContextRepository().saveContext(ctx, req, res);
            return Map.of("usuario", u.getUsername());
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Credenciales inválidas");
        }
    }

    @DeleteMapping
    void logout(HttpServletRequest r) {
        var s = r.getSession(false);
        if (s != null) s.invalidate();
        SecurityContextHolder.clearContext();
    }
}
