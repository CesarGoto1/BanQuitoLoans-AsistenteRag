import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { AsistenteVirtual, GestionDocumental, createApi } from "./index.js";
const api = createApi();
function App() {
  const [session, setSession] = useState(null),
    [tab, setTab] = useState("chat"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      .session()
      .then((s) => setSession(s.usuario ? s : null))
      .catch((e) => setError(e.message));
  }, []);
  async function login(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const d = new FormData(e.currentTarget);
    try {
      setSession(await api.login(d.get("usuario"), d.get("clave")));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="bq-app">
      <header>
        <a href="/" className="bq-brand">
          BanQuito<span>Asistente documental</span>
        </a>
        {session && (
          <div>
            <span>
              {session.usuario} · {session.rol}
            </span>
            <button
              onClick={async () => {
                try {
                  await api.logout();
                  setSession(null);
                  setTab("chat");
                } catch (e) {
                  setError(e.message);
                }
              }}
            >
              Cerrar sesión
            </button>
          </div>
        )}
      </header>
      <main>
        {!session ? (
          <section className="bq-login">
            <small>ACCESO LOCAL · DEMOSTRACIÓN</small>
            <h1>
              La información correcta,
              <br />
              con sus fuentes.
            </h1>
            <p>Consulta la documentación de préstamos o administra el conocimiento del asistente.</p>
            <form onSubmit={login}>
              <h2>Iniciar sesión</h2>
              <label>
                Usuario
                <input required name="usuario" autoComplete="username" />
              </label>
              <label>
                Contraseña
                <input required name="clave" type="password" autoComplete="current-password" />
              </label>
              <button disabled={busy}>{busy ? "Ingresando…" : "Ingresar →"}</button>
            </form>
          </section>
        ) : (
          <>
            <nav aria-label="Funciones">
              <button aria-current={tab === "chat" ? "page" : undefined} onClick={() => setTab("chat")}>
                Asistente virtual
              </button>
              {session.rol === "ANALISTA" && (
                <button aria-current={tab === "docs" ? "page" : undefined} onClick={() => setTab("docs")}>
                  Gestión documental
                </button>
              )}
            </nav>
            {tab === "docs" ? <GestionDocumental api={api} /> : <AsistenteVirtual api={api} />}
          </>
        )}
        {error && (
          <p role="alert" className="bq-error">
            {error}
          </p>
        )}
      </main>
      <footer>BanQuito · Corpus documental Grupo B · Procesamiento local</footer>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);

import "./styles.css";
import "./app.css";
