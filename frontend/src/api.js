export function createApi({ base = "/api/rag", fetchImpl = globalThis.fetch, onUnauthorized } = {}) {
  let csrf = "";
  async function transport(url, options) {
    try {
      return await fetchImpl(url, options);
    } catch (failure) {
      if (failure.name === "AbortError") throw failure;
      throw new Error("No pudimos conectar con BanQuito. Revisa tu conexión y vuelve a intentarlo.");
    }
  }

  async function request(path, { method = "GET", body, signal } = {}) {
    const headers = {};
    if (method !== "GET") headers["X-CSRF-TOKEN"] = csrf;
    if (body && !(body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(body);
    }
    const res = await transport(base + path, { method, headers, body, signal, credentials: "same-origin" });
    if (!res.ok) {
      let p = {};
      try {
        p = await res.json();
      } catch {}
      if (res.status === 401) onUnauthorized?.();
      const error = new Error(p.detail || `Error ${res.status}. Intente nuevamente.`);
      error.status = res.status;
      throw error;
    }
    if (res.status === 204 || res.headers.get("content-length") === "0") return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  async function session() {
    const s = await request("/sesiones");
    csrf = s.csrf;
    return s;
  }
  return {
    request,
    session,
    async login(usuario, clave) {
      await session();
      await request("/sesiones", { method: "POST", body: { usuario, clave } });
      return session();
    },
    async logout() {
      await request("/sesiones", { method: "DELETE" });
      csrf = "";
    },
    clear: () => request("/consultas", { method: "DELETE" }),
    async stream(pregunta, onEvent, signal) {
      const r = await transport(base + "/consultas/stream", {
        method: "POST",
        credentials: "same-origin",
        signal,
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": csrf },
        body: JSON.stringify({ pregunta, solicitud: crypto.randomUUID() }),
      });
      if (!r.ok) {
        const p = await r.json();
        if (r.status === 401) onUnauthorized?.();
        const error = new Error(p.detail || `Error ${r.status}`);
        error.status = r.status;
        throw error;
      }
      await readEvents(r.body, onEvent);
    },
  };
}
export async function readEvents(body, onEvent) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "",
    final = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");
      let split;
      while ((split = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        const lines = block.split("\n");
        const event = lines
          .find((x) => x.startsWith("event:"))
          ?.slice(6)
          .trim();
        const data = lines
          .filter((x) => x.startsWith("data:"))
          .map((x) => x.slice(5).trimStart())
          .join("\n");
        if (data) {
          onEvent(event, JSON.parse(data));
          if (event === "final" || event === "error") final = true;
        }
      }
    }
    if (!final) throw new Error("La conexión terminó antes de validar la respuesta.");
  } finally {
    reader.releaseLock();
  }
}
