import React, { useState, useRef, useEffect, useId } from "react";
import { Icono, Robot } from "./Visuales.jsx";
function TextoSeguro({ text = "" }) {
  return String(text)
    .split(/(https?:\/\/[^\s<>"']+)/g)
    .map((part, index) =>
      index % 2 ? (
        <a key={index} href={part} target="_blank" rel="noopener noreferrer">
          {part}
        </a>
      ) : (
        part
      ),
    );
}
export function AsistenteVirtual({ api, config = {}, onAnswer, onError, onMinimize, visible = true }) {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [phase, setPhase] = useState("");
  const [notice, setNotice] = useState("");
  const active = useRef(null),
    alive = useRef(true),
    scroll = useRef(null),
    atEnd = useRef(true),
    input = useRef(null);
  const questionId = useId();
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      active.current?.abort();
    };
  }, [api]);
  useEffect(() => {
    if (visible && atEnd.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [messages, phase, visible]);
  useEffect(() => {
    if (visible) input.current?.focus();
  }, [visible]);
  async function send(value = question, retryId) {
    const text = value.trim();
    if (!text || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const id = retryId || crypto.randomUUID();
    let delivered = false;
    setQuestion("");
    setNotice("");
    atEnd.current = true;
    setMessages((old) =>
      retryId
        ? old.map((m) => (m.id === id ? { id, type: "assistant", pending: true, question: text } : m))
        : [
            ...old,
            { id: crypto.randomUUID(), type: "user", text },
            { id, type: "assistant", pending: true, question: text },
          ],
    );
    setPhase("Buscando en tus documentos…");
    try {
      await api.stream(
        text,
        (type, data) => {
          if (!alive.current || controller.signal.aborted) return;
          if (type === "progreso")
            setPhase(
              data.fase === "RECUPERACION" ? "Buscando en tus documentos…" : "Preparando tu respuesta…",
            );
          if (type === "provisional") setPhase("Preparando tu respuesta…");
          if (type === "error") throw new Error(data.detalle || "No pudimos completar la respuesta.");
          if (type === "final" && !delivered) {
            delivered = true;
            setNotice("Respuesta lista.");
            setMessages((old) => old.map((m) => (m.id === id ? { ...data, id, type: "assistant" } : m)));
            onAnswer?.(data);
          }
        },
        controller.signal,
      );
      if (!delivered && !controller.signal.aborted)
        throw new Error("La conexión terminó sin una respuesta completa. Puedes reintentar.");
    } catch (error) {
      if (!alive.current) return;
      const detail =
        error.name === "AbortError" ? "Consulta cancelada. Puedes volver a intentarlo." : error.message;
      setMessages((old) =>
        old.map((m) => (m.id === id ? { id, type: "assistant", error: detail, question: text } : m)),
      );
      onError?.(error);
    } finally {
      if (alive.current) {
        setPhase("");
        active.current = null;
      }
    }
  }
  return (
    <section
      className="bq-ui bq-chat"
      aria-label="Asistente BanQuito"
      onKeyDown={(e) => {
        if (e.key === "Escape" && onMinimize) {
          e.stopPropagation();
          onMinimize();
        }
      }}
    >
      <header className="bq-chat-head">
        <span className="bq-chat-avatar">
          <Robot />
        </span>
        <div>
          <h2>Asistente BanQuito</h2>
          <span>Orientación con fuentes documentales</span>
        </div>
        {onMinimize && (
          <button
            className="bq-icon-button"
            type="button"
            onClick={onMinimize}
            aria-label="Minimizar conversación"
          >
            <Icono name="minus" />
          </button>
        )}
      </header>
      <div
        className="bq-messages"
        ref={scroll}
        onScroll={() => {
          const el = scroll.current;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70;
        }}
      >
        <div className="bq-chat-date">Tu conversación de esta sesión</div>
        <article className="bq-message assistant bq-greeting">
          <span className="bq-message-label">Asistente BanQuito</span>
          <p>
            ¡Hola! Soy tu asistente BanQuito. Puedo orientarte sobre condiciones, pagos y requisitos a partir
            de nuestros documentos.
          </p>
        </article>
        {!messages.length && (
          <div className="bq-suggestions">
            {(config.suggestions || ["¿Cuánto puedo solicitar?", "¿Cómo hago un abono?"])
              .slice(0, 2)
              .map((q) => (
                <button
                  type="button"
                  key={q}
                  onClick={() => {
                    setQuestion(q);
                    input.current?.focus();
                  }}
                >
                  {q}
                </button>
              ))}
          </div>
        )}
        {messages.map((m) => (
          <article key={m.id} className={`bq-message ${m.type}${m.error ? " has-error" : ""}`}>
            <span className="bq-message-label">{m.type === "user" ? "Tú" : "Asistente BanQuito"}</span>
            {m.pending ? (
              <div className="bq-thinking">
                <span aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>{phase}</span>
              </div>
            ) : (
              <p>
                <TextoSeguro text={m.text || m.respuesta || m.error} />
              </p>
            )}
            {m.error && (
              <button
                type="button"
                className="bq-text-button"
                disabled={!!phase}
                onClick={() => send(m.question, m.id)}
              >
                Reintentar
              </button>
            )}
            {m.fuentes?.length > 0 && (
              <details className="bq-sources">
                <summary>Fuentes ({m.fuentes.length})</summary>
                {m.fuentes.map((f, n) => (
                  <div className="bq-source" key={f.id}>
                    <strong>
                      [{n + 1}] {f.documento}
                    </strong>
                    <small>
                      Página {f.pagina}
                      {f.paginaFinal !== f.pagina ? `–${f.paginaFinal}` : ""}
                      {f.version ? ` · Versión ${f.version}` : ""}
                    </small>
                    {f.seccion && <small>{f.seccion}</small>}
                    <blockquote>{f.extracto}</blockquote>
                    <button
                      type="button"
                      className="bq-text-button"
                      onClick={async () => {
                        try {
                          await api.request(`/fuentes/${f.id}`);
                          if (alive.current) setNotice("Fuente autorizada y disponible.");
                        } catch (error) {
                          if (alive.current) setNotice(error.message);
                          onError?.(error);
                        }
                      }}
                    >
                      Verificar fuente
                    </button>
                  </div>
                ))}
              </details>
            )}
          </article>
        ))}
      </div>
      <div className="bq-chat-status" role="status" aria-live="polite">
        {phase || notice}
        {phase && (
          <button type="button" className="bq-text-button" onClick={() => active.current?.abort()}>
            Cancelar consulta
          </button>
        )}
      </div>
      <form
        className="bq-composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label className="bq-sr-only" htmlFor={questionId}>
          Escribe tu pregunta
        </label>
        <textarea
          ref={input}
          id={questionId}
          maxLength={2000}
          rows={1}
          value={question}
          placeholder="Escribe tu pregunta…"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              !e.isComposing &&
              e.keyCode !== 229
            ) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button type="submit" className="bq-send" disabled={!!phase || !question.trim()} aria-label="Enviar">
          <Icono name="send" />
        </button>
      </form>
      <div className="bq-chat-disclaimer">Orientación documental. No realiza operaciones bancarias.</div>
    </section>
  );
}
export function AsistenteFlotante(props) {
  const [open, setOpen] = useState(false),
    [unread, setUnread] = useState(false);
  const openRef = useRef(false),
    launcher = useRef(null);
  const id = useId();
  function minimize() {
    openRef.current = false;
    setOpen(false);
    requestAnimationFrame(() => launcher.current?.focus());
  }
  return (
    <div className="bq-ui bq-floating" data-open={open}>
      <button
        ref={launcher}
        className="bq-launcher"
        type="button"
        hidden={open}
        aria-label="Abrir asistente virtual"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          openRef.current = true;
          setUnread(false);
          setOpen(true);
        }}
      >
        <Robot />
        {unread && <span className="bq-unread" aria-label="Respuesta sin leer" />}
      </button>
      <div id={id} className="bq-chat-panel" hidden={!open}>
        <AsistenteVirtual
          {...props}
          visible={open}
          onMinimize={minimize}
          onAnswer={(answer) => {
            if (!openRef.current) setUnread(true);
            props.onAnswer?.(answer);
          }}
        />
      </div>
      <span className="bq-sr-only" role="status">
        {unread ? "Hay una respuesta nueva en el asistente." : ""}
      </span>
    </div>
  );
}
