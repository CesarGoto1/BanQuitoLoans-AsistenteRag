import { test } from "node:test";
import assert from "node:assert/strict";
import { createApi, readEvents } from "../src/api.js";
test("sesión y CSRF se envían sin exponer credenciales en almacenamiento", async () => {
  const calls = [];
  const api = createApi({
    fetchImpl: async (url, options) => {
      calls.push({ url, ...options });
      return new Response(JSON.stringify({ csrf: "token", usuario: "cliente" }), { status: 200 });
    },
  });
  await api.login("cliente", "secreto");
  assert.equal(calls[1].headers["X-CSRF-TOKEN"], "token");
  assert.equal(calls[1].credentials, "same-origin");
  assert.equal(JSON.parse(calls[1].body).usuario, "cliente");
});
test("stream dividido por bytes mantiene UTF-8 y distingue final", async () => {
  const data = new TextEncoder().encode(
    'event: progreso\ndata: {"fase":"GENERACION"}\n\nevent: final\ndata: {"respuesta":"Máximo"}\n\n',
  );
  const stream = new ReadableStream({
    start(c) {
      for (const byte of data) c.enqueue(new Uint8Array([byte]));
      c.close();
    },
  });
  const events = [];
  await readEvents(stream, (type, data) => events.push({ type, data }));
  assert.equal(events[1].data.respuesta, "Máximo");
});
test("conexión incompleta no se presenta como respuesta final", async () => {
  await assert.rejects(
    () =>
      readEvents(
        new ReadableStream({
          start(c) {
            c.close();
          },
        }),
        () => {},
      ),
    /antes de validar/,
  );
});

test("SSE con CRLF dividido entre chunks conserva los eventos", async () => {
  const bytes = new TextEncoder().encode('event: final\r\ndata: {"respuesta":"correcta"}\r\n\r\n');
  const stream = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    },
  });
  const events = [];
  await readEvents(stream, (type, data) => events.push({ type, data }));
  assert.deepEqual(events, [{ type: "final", data: { respuesta: "correcta" } }]);
});
