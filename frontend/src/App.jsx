import React, { useEffect, useRef, useState } from "react";
import { AsistenteFlotante, GestionDocumental } from "./index.js";
import { Icono, Marca, Robot } from "./components/Visuales.jsx";
export default function App({ api }) {
  const [session, setSession] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const loggingOut = useRef(false);
  const identityGeneration = useRef(0);
  useEffect(() => {
    let current = true;
    const refresh = async () => {
      if (loggingOut.current) return;
      const generation = identityGeneration.current;
      try {
        const value = await api.session();
        if (current && generation === identityGeneration.current && !loggingOut.current) {
          setSession(value.usuario ? value : null);
          setError("");
        }
      } catch (failure) {
        if (current && generation === identityGeneration.current && !loggingOut.current) {
          if (failure.status === 401) setSession(null);
          setError(failure.message);
        }
      } finally {
        if (current) setLoading(false);
      }
    };
    const expired = () => {
      identityGeneration.current++;
      setSession(null);
      setError("Tu sesión terminó. Ingresa nuevamente para continuar.");
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("bq-session-expired", expired);
    const timer = setInterval(refresh, 60000);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("bq-session-expired", expired);
    };
  }, [api]);
  useEffect(() => {
    document.title = `BanQuito · ${session?.rol === "ANALISTA" ? "Portal del analista" : session ? "Portal del cliente" : "Asistente documental"}`;
  }, [session?.rol]);
  async function login(event) {
    event.preventDefault();
    if (busy) return;
    identityGeneration.current++;
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      const next = await api.login(data.get("usuario"), data.get("clave"));
      setSession(next);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    loggingOut.current = true;
    identityGeneration.current++;
    setSession(null);
    setError("");
    try {
      await api.logout();
    } catch (failure) {
      setError(failure.message);
    } finally {
      loggingOut.current = false;
    }
  }
  if (loading)
    return (
      <div className="bq-ui bq-app bq-initial" role="status">
        Cargando tu espacio BanQuito…
      </div>
    );
  if (!session)
    return (
      <div className="bq-ui bq-app bq-login-layout">
        <section className="bq-login-brand">
          <Marca light />
          <div className="bq-login-story">
            <span className="bq-eyebrow">CERCA DE TI, A CADA PASO</span>
            <h1>
              La información que necesitas.
              <br />
              <em>La confianza de saber.</em>
            </h1>
            <p>Tu orientación sobre créditos, con respuestas respaldadas por documentos.</p>
            <div className="bq-login-rule" />
          </div>
          <span className="bq-login-foot">BanQuito · Asistente documental</span>
        </section>
        <main className="bq-login-main">
          <form onSubmit={login} className="bq-login-form">
            <span className="bq-eyebrow">BIENVENIDO A BANQUITO</span>
            <h2>Ingresa a tu espacio</h2>
            <p>Consulta tus dudas o administra las fuentes del asistente.</p>
            <label>
              Usuario
              <input required name="usuario" autoComplete="username" placeholder="Escribe tu usuario" />
            </label>
            <label>
              Contraseña
              <input
                required
                name="clave"
                type="password"
                autoComplete="current-password"
                placeholder="Escribe tu contraseña"
              />
            </label>
            {error && (
              <p className="bq-alert is-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="bq-button" disabled={busy}>
              {busy ? "Ingresando…" : "Ingresar"}
              <Icono name="arrow" />
            </button>
            <div className="bq-login-help">
              <Icono name="shield" />
              <span>Acceso personal. Tu sesión protege la información que consultas.</span>
            </div>
          </form>
          <small className="bq-login-copyright">© BanQuito · Entorno académico independiente</small>
        </main>
      </div>
    );
  const analyst = session.rol === "ANALISTA";
  return (
    <div className="bq-ui bq-app">
      <a className="bq-skip" href="#contenido">
        Ir al contenido
      </a>
      <header className="bq-header">
        <div className="bq-header-brand">
          <Marca />
          <span className="bq-portal-name">Portal del {analyst ? "analista" : "cliente"}</span>
        </div>
        <div className="bq-account">
          <span className="bq-user-avatar" aria-hidden="true">
            {session.usuario.slice(0, 1).toUpperCase()}
          </span>
          <span className="bq-user-name">
            {session.usuario}
            <small>{analyst ? "Analista" : "Cliente"}</small>
          </span>
          <button type="button" className="bq-button is-secondary is-small" onClick={logout}>
            <Icono name="logout" />
            Cerrar sesión
          </button>
        </div>
      </header>
      <nav className="bq-nav" aria-label="Navegación del portal">
        <a href="#contenido" aria-current="page">
          {analyst ? "Asistente RAG" : "Mi espacio"}
        </a>
      </nav>
      <main id="contenido" className="bq-main" tabIndex={-1}>
        {error && (
          <div role="alert" className="bq-alert is-error">
            {error}
          </div>
        )}
        {analyst ? (
          <GestionDocumental key={`documentos:${session.usuario}`} api={api} />
        ) : (
          <section className="bq-client-home">
            <div className="bq-breadcrumb">
              Mi espacio <span>/</span> Orientación documental
            </div>
            <div className="bq-client-welcome">
              <div>
                <span className="bq-eyebrow">TU BANCO, MÁS CERCA</span>
                <h1>
                  Hola, {session.usuario}.<br />
                  Aclaremos tus dudas.
                </h1>
                <p>
                  Conoce las condiciones de tu crédito, cómo realizar tus pagos y los requisitos que
                  necesitas. El Asistente BanQuito te orienta con información de nuestros documentos.
                </p>
                <a href="#como-consultar" className="bq-inline-link">
                  Conoce cómo consultar <Icono name="arrow" />
                </a>
              </div>
              <div className="bq-home-art" aria-hidden="true">
                <div className="bq-home-orbit" />
                <Robot />
                <span className="bq-art-label">
                  <i />
                  Información con respaldo
                </span>
              </div>
            </div>
            <div className="bq-home-guide" id="como-consultar">
              <div>
                <span className="bq-eyebrow">UNA CONVERSACIÓN, MÁS CLARIDAD</span>
                <h2>Tu orientación empieza aquí</h2>
              </div>
              <ol>
                <li>
                  <span>01</span>
                  <div>
                    <strong>Abre el asistente</strong>
                    <p>Encuéntralo en la esquina inferior derecha.</p>
                  </div>
                </li>
                <li>
                  <span>02</span>
                  <div>
                    <strong>Cuéntanos tu duda</strong>
                    <p>Pregunta sobre condiciones, requisitos o pagos.</p>
                  </div>
                </li>
                <li>
                  <span>03</span>
                  <div>
                    <strong>Consulta las fuentes</strong>
                    <p>Cada respuesta incluye su respaldo documental.</p>
                  </div>
                </li>
              </ol>
            </div>
            <div className="bq-home-note">
              <Icono name="shield" />
              <p>
                Este espacio ofrece orientación documental. No consulta saldos personales ni realiza
                aprobaciones o transacciones.
              </p>
            </div>
          </section>
        )}
      </main>
      <footer className="bq-footer">
        <span>BanQuito · Asistente documental</span>
        <span>Información clara, decisiones informadas.</span>
      </footer>
      {!analyst && <AsistenteFlotante key={`chat:${session.usuario}:${session.rol}`} api={api} />}
    </div>
  );
}
