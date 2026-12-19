import React from "react";
import { createRoot } from "react-dom/client";
import App from "../src/App.jsx";
import "../src/styles.css";
import "../src/app.css";
const documents = Array.from({ length: 24 }, (_, i) => ({
  id: `documento-${i + 1}`,
  title:
    i === 0
      ? "Ley Orgánica para Defender los Derechos de los Clientes del Sistema Financiero Nacional y Evitar Cobros Indebidos y Servicios No Solicitados — documento de prueba"
      : `${String(i + 1).padStart(2, "0")}. ${i % 3 ? "Condiciones de crédito" : "Política de pagos"} ${i + 1}`,
  category: i % 3 ? "Política BanQuito" : "Normativa y circulares de referencia",
  visibility: "PUBLICO",
  enabled: i !== 2,
  state: "ACTIVA",
  version: "1.0",
  pages: i === 0 ? 16 : 3,
  fragments: 5,
  active_version: `version-${i + 1}`,
  created_at: `2026-11-${String(24 - i).padStart(2, "0")}T10:00:00Z`,
}));
let session = null,
  sequence = 0;
const jobs = new Map();
const fixture = {
  calls: [],
  pending: [],
  completed: false,
  failNext: false,
  uploadActive: 0,
  maxUploadActive: 0,
  session,
  docs: documents,
  jobs,
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const source = {
  id: "fuente-prueba",
  documento: "Condiciones del crédito de consumo",
  version: "1.0",
  pagina: 1,
  paginaFinal: 1,
  seccion: "Condiciones",
  extracto: "Monto de USD 500 a USD 30.000. Fuente simulada exclusivamente para pruebas de interfaz.",
};
const api = {
  async session() {
    if (fixture.sessionFailure) {
      fixture.sessionFailure = false;
      throw new Error("No pudimos verificar la conexión. Intenta nuevamente.");
    }
    if (fixture.deferSession) {
      fixture.deferSession = false;
      const previous = session;
      return new Promise((resolve) => (fixture.resolveSession = () => resolve(previous)));
    }
    return session || {};
  },
  async login(usuario) {
    session = { usuario, rol: usuario.startsWith("analista") ? "ANALISTA" : "CLIENTE" };
    return session;
  },
  async logout() {
    session = null;
  },
  async clear() {},
  async stream(question, event, signal) {
    fixture.calls.push({ method: "STREAM", question });
    event("progreso", { fase: "GENERACION" });
    await new Promise((resolve, reject) => {
      const abort = () => reject(new DOMException("Cancelado", "AbortError"));
      signal.addEventListener("abort", abort, { once: true });
      fixture.pending.push({
        question,
        signal,
        finish(failure = false) {
          this.finished = true;
          signal.removeEventListener("abort", abort);
          if (signal.aborted) return;
          if (failure) {
            reject(new Error("Servicio temporalmente no disponible. Intenta nuevamente."));
            return;
          }
          event("provisional", { texto: "borrador privado" });
          event("final", {
            estado: "RESPONDIDA",
            respuesta: fixture.answerOverride || "El monto máximo es USD 30.000. [1]",
            fuentes: [source],
          });
          resolve();
        },
      });
    });
  },
  async request(path, options = {}) {
    const method = options.method || "GET";
    fixture.calls.push({ path, method });
    if (fixture.failNext && (typeof fixture.failNext !== "string" || path.startsWith(fixture.failNext))) {
      fixture.failNext = false;
      throw new Error("No pudimos cargar la información. Intenta nuevamente.");
    }
    if (path.startsWith("/fuentes/")) return source;
    if (path.startsWith("/documentos?page=")) {
      const page = Number(new URLSearchParams(path.split("?")[1]).get("page"));
      return fixture.docs.slice(page * 20, page * 20 + 20).map((doc) => ({ ...doc }));
    }
    if (path.endsWith("/fragmentos"))
      return [
        {
          id: "fragmento-prueba",
          page_start: 1,
          section: "Condiciones",
          content: "Texto simulado para probar la lectura documental sin modificar la base de datos.",
        },
      ];
    if (path === "/documentos/simulacion") return { pages: 3, fragments: [{}, {}, {}], tokens: 100 };
    if (path.includes("/reintentos")) {
      const id = path.split("/")[2];
      jobs.set(id, { ...jobs.get(id), state: "PROCESANDO", error: null, retries: 1 });
      return null;
    }
    if (path.startsWith("/trabajos/")) {
      const job = jobs.get(path.split("/")[2]);
      if (!job) throw new Error("Trabajo no encontrado.");
      if (job.state !== "ERROR" && job.state !== "COMPLETADO") {
        job.reads++;
        if (job.reads > 1) {
          job.state = "COMPLETADO";
          job.progress = job.total;
        }
      }
      return { ...job };
    }
    if (
      method === "POST" &&
      (path === "/documentos" || path.endsWith("/versiones") || path.endsWith("/reindexaciones"))
    ) {
      fixture.uploadActive++;
      fixture.maxUploadActive = Math.max(fixture.maxUploadActive, fixture.uploadActive);
      await pause(80);
      fixture.uploadActive--;
      const file = options.body?.get("archivo");
      const id = `trabajo-${++sequence}`;
      jobs.set(id, {
        id,
        state: file?.name.includes("fallo") ? "ERROR" : "PROCESANDO",
        progress: 2,
        total: 5,
        reads: 0,
        error: file?.name.includes("fallo") ? "No se pudo procesar el archivo de prueba." : null,
      });
      return { trabajo: id, duplicado: false };
    }
    const id = path.split("/")[2];
    const doc = fixture.docs.find((item) => item.id === id);
    if (method === "DELETE") {
      fixture.docs = fixture.docs.filter((item) => item.id !== id);
      return null;
    }
    if (method === "PATCH") {
      Object.assign(doc, options.body);
      return null;
    }
    if (path.endsWith("/activacion")) return null;
    if (doc)
      return {
        ...doc,
        versiones: [
          {
            id: doc.active_version,
            label: "1.0",
            state: "ACTIVA",
            pages: doc.pages,
            job_state: "COMPLETADO",
            progress: 5,
            total: 5,
            valid_from: "2026-01-01",
            job_id: "historico",
          },
          {
            id: "version-antigua",
            label: "0.9",
            state: "RETIRADA",
            pages: doc.pages,
            job_state: "COMPLETADO",
            progress: 4,
            total: 4,
            valid_from: "2025-01-01",
            job_id: "antiguo",
          },
        ],
        cobertura: [{ version_id: doc.active_version, page: 1, status: "RECUPERADA", method: "PDFBOX" }],
      };
    throw new Error("Ruta de prueba no disponible.");
  },
};
fixture.finish = (failure = false) =>
  fixture.pending.findLast((item) => !item.signal.aborted && !item.finished)?.finish(failure);
fixture.expire = () => {
  session = null;
  window.dispatchEvent(new Event("bq-session-expired"));
};
window.fixture = fixture;
createRoot(document.getElementById("root")).render(<App api={api} />);
