import React, { useState, useRef, useEffect, useId } from "react";
export function AsistenteVirtual({ api, config = {}, onAnswer, onError }) {
  const [messages, setMessages] = useState([]),
    [question, setQuestion] = useState(""),
    [phase, setPhase] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const active = useRef(null);
  const questionId = useId();
  useEffect(() => () => active.current?.abort(), []);
  async function send(e) {
    e?.preventDefault();
    if (!question.trim() || phase) return;
    const q = question.trim();
    setQuestion("");
    setError("");
    setNotice("");
    setMessages((m) => [...m, { type: "user", text: q }]);
    setPhase("Recuperando evidencia…");
    const controller = new AbortController();
    active.current = controller;
    try {
      await api.stream(
        q,
        (type, data) => {
          if (type === "progreso")
            setPhase(data.fase === "RECUPERACION" ? "Recuperando evidencia…" : "Generando respuesta…");
          if (type === "provisional") setPhase("Preparando borrador; pendiente de validar citas…");
          if (type === "final") {
            setMessages((m) => [...m, { type: "assistant", ...data }]);
            onAnswer?.(data);
          }
          if (type === "error") throw new Error(data.detalle);
        },
        controller.signal,
      );
    } catch (err) {
      const text = err.name === "AbortError" ? "Consulta cancelada. Puede volver a intentarlo." : err.message;
      setError(text);
      onError?.(err);
    } finally {
      setPhase("");
      active.current = null;
    }
  }
  async function clear() {
    active.current?.abort();
    try {
      await api.clear?.();
      setMessages([]);
      setError("");
      setNotice("");
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <section className="bq-rag" aria-label="Asistente virtual">
      <div className="bq-title">
        <div>
          <small>CONSULTAS DOCUMENTALES</small>
          <h2>¿En qué podemos orientarte?</h2>
          <p>Consulta condiciones y requisitos del material académico de BanQuito.</p>
        </div>
        <button className="secondary" onClick={clear} disabled={!!phase}>
          Nueva conversación
        </button>
      </div>
      <div className="bq-notice">
        Corpus documental del Grupo B. Las respuestas no constituyen aprobación de crédito. Reflejan las
        copias cargadas y no acreditan vigencia legal actual.
      </div>
      {!messages.length && (
        <div className="bq-suggestions">
          {(
            config.suggestions || [
              "¿Cuál es el monto máximo del préstamo?",
              "¿Qué diferencia hay entre las dos TEA?",
              "¿Cuáles son los plazos disponibles?",
            ]
          ).map((q) => (
            <button key={q} onClick={() => setQuestion(q)}>
              {q} ↗
            </button>
          ))}
        </div>
      )}
      <div className="bq-messages" aria-live="polite">
        {messages.map((m, i) => (
          <article key={i} className={`bq-message ${m.type}`}>
            <strong>{m.type === "user" ? "Tú" : "Asistente BanQuito"}</strong>
            <p>{m.text || m.respuesta}</p>
            {m.fuentes?.length > 0 && (
              <details>
                <summary>Fuentes autorizadas ({m.fuentes.length})</summary>
                {m.fuentes.map((f, n) => (
                  <div className="bq-source" key={f.id}>
                    <strong>
                      [{n + 1}] {f.documento} · v{f.version}
                    </strong>
                    {f.categoria && <p>{f.categoria}</p>}
                    <p>
                      Página {f.pagina}
                      {f.paginaFinal !== f.pagina ? `–${f.paginaFinal}` : ""} · {f.seccion}
                    </p>
                    <blockquote>{f.extracto}</blockquote>
                    <button
                      onClick={async () => {
                        setError("");
                        setNotice("");
                        try {
                          await api.request(`/fuentes/${f.id}`);
                          setNotice(
                            "Fuente autorizada y disponible en el índice al momento de la comprobación.",
                          );
                        } catch (e) {
                          setError(e.message);
                        }
                      }}
                    >
                      Comprobar fuente y acceso
                    </button>
                  </div>
                ))}
              </details>
            )}
          </article>
        ))}
      </div>
      {phase && (
        <p role="status" className="bq-status">
          ◌ {phase} <button onClick={() => active.current?.abort()}>Cancelar</button>
        </p>
      )}
      {error && (
        <p role="alert" className="bq-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="bq-notice">
          {notice}
        </p>
      )}
      <form onSubmit={send} className="bq-composer">
        <label htmlFor={questionId}>Tu pregunta</label>
        <textarea
          id={questionId}
          maxLength={2000}
          value={question}
          rows={3}
          placeholder="Escribe una pregunta sobre la documentación…"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div>
          <small>Enter para enviar · Shift+Enter para otra línea</small>
          <button disabled={!!phase || !question.trim()}>Consultar →</button>
        </div>
      </form>
    </section>
  );
}
