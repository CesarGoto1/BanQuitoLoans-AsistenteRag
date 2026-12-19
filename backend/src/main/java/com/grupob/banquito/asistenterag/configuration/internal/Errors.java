package com.grupob.banquito.asistenterag.configuration.internal;

import org.springframework.http.*;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice
class Errors {

    @ExceptionHandler(org.springframework.web.context.request.async.AsyncRequestNotUsableException.class)
    void disconnected() {}

    @ExceptionHandler(Exception.class)
    ResponseEntity<ProblemDetail> handle(Exception ex) {
        if (!(ex instanceof ErrorResponse) && !(ex instanceof IllegalArgumentException)) {
            org.slf4j.LoggerFactory.getLogger(Errors.class).error("Fallo del servicio local", ex);
        }
        int code =
            ex instanceof ErrorResponse r
                ? r.getStatusCode().value()
                : ex instanceof org.springframework.web.multipart.MaxUploadSizeExceededException
                  ? 413
                  : ex instanceof org.springframework.http.converter.HttpMessageNotReadableException
                    ? 400
                    : ex instanceof IllegalArgumentException ||
                        ex instanceof org.springframework.web.bind.MethodArgumentNotValidException
                      ? 422
                      : 503;
        String message =
            ex instanceof ResponseStatusException r
                ? r.getReason()
                : code == 422 || code == 400
                  ? "Revise los datos de la solicitud."
                  : code == 404
                    ? "Ruta no disponible."
                    : code == 405
                      ? "Método no permitido para esta ruta."
                      : code == 413
                        ? "El PDF supera 20 MB."
                        : "Servicio local no disponible. Revise el diagnóstico.";
        var p = ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(code), message);
        p.setTitle("No se pudo completar la solicitud");
        return ResponseEntity.status(code).body(p);
    }
}
