import { chromium } from "../../.runtime/tools/node_modules/playwright/index.mjs";
import dotenv from "../../.runtime/tools/node_modules/dotenv/dist/index.cjs";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const root = path.resolve(import.meta.dirname, "../..");
const output = path.join(import.meta.dirname, "resultados");
const env = dotenv.config({ path: path.join(root, ".env"), quiet: true }).parsed;
const base = "http://127.0.0.1:5112";
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--disable-background-networking", "--disable-sync", "--no-first-run"],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
let realStreamRequests = 0;
page.on("request", (request) => {
  if (request.url().endsWith("/consultas/stream")) realStreamRequests++;
});
const results = [],
  errors = [],
  network = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
page.on("requestfailed", (request) => {
  if (!request.failure()?.errorText.includes("ERR_ABORTED"))
    network.push({ url: request.url(), error: request.failure()?.errorText });
});
async function save() {
  await fs.writeFile(
    path.join(output, "redisenio.json"),
    JSON.stringify({ results, errors, network }, null, 2),
  );
}
async function check(id, run, tipo = "Fixtures aislados de frontend; Chrome real") {
  try {
    await run();
    results.push({ id, estado: "APROBADA", tipo });
  } catch (error) {
    results.push({ id, estado: "FALLIDA", error: error.message, tipo });
    await page.screenshot({ path: path.join(output, `${id}-error.png`), fullPage: true });
  }
  console.log(id, results.at(-1).estado);
  await save();
}
async function login(user, password = "prueba") {
  await page.locator('[name="usuario"]').fill(user);
  await page.locator('[name="clave"]').fill(password);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).waitFor();
}
async function logout() {
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.locator('[name="usuario"]').waitFor();
}
async function shot(name) {
  await page.screenshot({ path: path.join(output, name + ".png"), fullPage: true });
}
async function fits() {
  const size = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, screen: innerWidth }));
  assert.ok(size.doc <= size.screen + 1, JSON.stringify(size));
}
await page.goto(base + "/test/fixture.html");
await check("cliente-inicial", async () => {
  await login("cliente");
  assert.equal(await page.getByRole("button", { name: "Abrir asistente virtual" }).count(), 1);
  assert.equal(await page.getByRole("region", { name: "Asistente BanQuito" }).isVisible(), false);
  await shot("cliente-cerrado");
});
await check("apertura-borrador-teclado", async () => {
  await page.getByRole("button", { name: "Abrir asistente virtual" }).click();
  await page.getByRole("button", { name: "¿Cuánto puedo solicitar?", exact: true }).click();
  const field = page.getByPlaceholder("Escribe tu pregunta…");
  assert.equal(await field.inputValue(), "¿Cuánto puedo solicitar?");
  await field.fill("Mi borrador");
  await field.press("Escape");
  await page.getByRole("button", { name: "Abrir asistente virtual" }).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Abrir asistente virtual" })
      .evaluate((el) => document.activeElement === el),
    true,
  );
  await page.getByRole("button", { name: "Abrir asistente virtual" }).click();
  assert.equal(await field.inputValue(), "Mi borrador");
  await field.fill("¿Cuánto puedo solicitar?");
  await field.press("Enter");
  assert.equal(await page.locator(".bq-message.user").count(), 1);
  assert.equal(await page.getByRole("button", { name: "Enviar", exact: true }).isDisabled(), true);
  await page.getByText("Preparando tu respuesta…", { exact: true }).first().waitFor();
});
await check("minimizar-stream-antes-y-despues", async () => {
  await page.getByRole("button", { name: "Minimizar conversación" }).click();
  await page.getByRole("button", { name: "Abrir asistente virtual" }).click();
  assert.equal(await page.locator(".bq-message.user").count(), 1);
  await page.getByRole("button", { name: "Minimizar conversación" }).click();
  await page.evaluate(() => window.fixture.finish());
  await page.locator('[aria-label="Respuesta sin leer"]').waitFor();
  assert.equal(
    await page.evaluate(() => window.fixture.calls.filter((call) => call.method === "STREAM").length),
    1,
  );
  await page.getByRole("button", { name: "Abrir asistente virtual" }).click();
  await page.getByText("El monto máximo es USD 30.000. [1]", { exact: true }).waitFor();
  assert.equal(await page.locator(".bq-message.user").count(), 1);
  assert.equal(await page.locator(".bq-message.assistant:not(.bq-greeting)").count(), 1);
  assert.equal(await page.locator('[aria-label="Respuesta sin leer"]').count(), 0);
  await page.getByText("Fuentes (1)", { exact: true }).click();
  await page.getByText("[1] Condiciones del crédito de consumo", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Verificar fuente" }).click();
  await page.getByText("Fuente autorizada y disponible.", { exact: true }).waitFor();
  await shot("chat-con-mensajes");
});
await check("red-transitoria-no-elimina-conversacion", async () => {
  await page.evaluate(() => {
    window.fixture.sessionFailure = true;
    window.dispatchEvent(new Event("focus"));
  });
  await page.getByText("No pudimos verificar la conexión. Intenta nuevamente.", { exact: true }).waitFor();
  assert.equal(await page.locator(".bq-message.user").count(), 1);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
});
await check("scroll-y-enter-composicion", async () => {
  const field = page.getByPlaceholder("Escribe tu pregunta…");
  await field.fill("Primera línea");
  await field.press("Shift+Enter");
  await field.type("Segunda línea");
  assert.match(await field.inputValue(), /\n/);
  const before = await page.evaluate(
    () => window.fixture.calls.filter((call) => call.method === "STREAM").length,
  );
  await field.evaluate((el) =>
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true })),
  );
  assert.equal(
    await page.evaluate(() => window.fixture.calls.filter((call) => call.method === "STREAM").length),
    before,
  );
  await field.fill("Una segunda pregunta");
  await field.press("Enter");
  await page.locator(".bq-messages").evaluate((el) => {
    el.scrollTop = 0;
    el.dispatchEvent(new Event("scroll"));
  });
  await page.evaluate(() => window.fixture.finish());
  await page.getByRole("button", { name: "Enviar", exact: true }).isEnabled();
  const y = await page.locator(".bq-messages").evaluate((el) => el.scrollTop);
  assert.ok(y < 5, `Scroll alterado: ${y}`);
});
await check("reintento-sin-duplicar", async () => {
  const field = page.getByPlaceholder("Escribe tu pregunta…");
  await field.fill("Pregunta con error");
  await field.press("Enter");
  await page.evaluate(() => window.fixture.finish(true));
  await page.getByRole("button", { name: "Reintentar", exact: true }).click();
  await page.evaluate(() => window.fixture.finish());
  await page.getByRole("button", { name: "Enviar", exact: true }).waitFor();
  assert.equal(await page.locator(".bq-message.user").count(), 3);
  assert.equal(await page.locator(".bq-message.assistant:not(.bq-greeting)").count(), 3);
});
await check("logout-respuesta-tardia-cambio-cuenta", async () => {
  const field = page.getByPlaceholder("Escribe tu pregunta…");
  await field.fill("Dato que no debe filtrarse");
  await field.press("Enter");
  await logout();
  assert.equal(await page.evaluate(() => window.fixture.pending.at(-1).signal.aborted), true);
  await login("cliente-nuevo");
  await page.getByRole("button", { name: "Abrir asistente virtual" }).click();
  assert.equal(await page.locator(".bq-message.user").count(), 0);
  assert.equal(await field.inputValue(), "");
  await page.evaluate(() => window.fixture.finish());
  assert.equal(await page.locator(".bq-message.assistant:not(.bq-greeting)").count(), 0);
  await field.fill("Antes de caducar");
  await field.press("Enter");
  await page.evaluate(() => window.fixture.expire());
  await page.locator('[name="usuario"]').waitFor();
  assert.equal(await page.evaluate(() => window.fixture.pending.at(-1).signal.aborted), true);
});
await check("analista-solo-documentos", async () => {
  await login("analista");
  await page.getByRole("heading", { name: "Gestión documental", exact: true }).waitFor();
  assert.equal(await page.locator('.bq-nav [aria-current="page"]').innerText(), "Asistente RAG");
  assert.equal(await page.locator(".bq-floating,.bq-chat,textarea").count(), 0);
  await page.evaluate(() => history.replaceState(null, "", "#chat"));
  assert.equal(await page.locator(".bq-floating,.bq-chat").count(), 0);
  assert.equal(await page.locator(".bq-doc-table tbody tr").count(), 10);
  await shot("analista-catalogo");
});
await check("catalogo-filtros-paginacion-detalle", async () => {
  await page.getByRole("button", { name: "Página siguiente" }).click();
  assert.equal(
    await page
      .locator(".bq-pagination")
      .innerText()
      .then((text) => text.includes("Página 2 de 3")),
    true,
  );
  await page.locator(".bq-doc-table .bq-document-link").first().click();
  await page.getByRole("dialog", { name: "Detalle del documento" }).waitFor();
  await page.getByRole("button", { name: "Ver texto disponible" }).click();
  await page.getByText("Texto simulado para probar la lectura documental", { exact: false }).waitFor();
  await shot("analista-detalle");
  await page.getByRole("button", { name: "Cerrar ventana" }).click();
  assert.match(await page.locator(".bq-pagination").innerText(), /Página 2 de 3/);
  await page.getByRole("textbox", { name: "Buscar documentos" }).fill("ley organica");
  assert.equal(await page.locator(".bq-doc-table tbody tr").count(), 1);
  await page.locator(".bq-doc-table .bq-document-link").click();
  await page
    .getByRole("dialog")
    .getByRole("heading", { name: /^Ley Orgánica/ })
    .waitFor();
  await page.getByRole("button", { name: "Cerrar ventana" }).click();
  await page.getByRole("textbox", { name: "Buscar documentos" }).fill("");
  await page.getByLabel("Estado", { exact: true }).selectOption("Inactivo");
  assert.equal(await page.locator(".bq-doc-table tbody tr").count(), 1);
  await page.getByLabel("Estado", { exact: true }).selectOption("");
  await page.getByRole("textbox", { name: "Buscar documentos" }).fill("sin coincidencia");
  await page.getByRole("heading", { name: "No encontramos coincidencias" }).waitFor();
  await page.getByRole("textbox", { name: "Buscar documentos" }).fill("");
});
await check("confirmacion-no-borra-datos", async () => {
  const count = await page.evaluate(() => window.fixture.docs.length);
  await page
    .getByRole("button", { name: /^Eliminar / })
    .first()
    .click();
  await page.getByRole("dialog", { name: "Eliminar documento" }).waitFor();
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  assert.equal(await page.evaluate(() => window.fixture.docs.length), count);
  assert.equal(
    await page.evaluate(() => window.fixture.calls.filter((call) => call.method === "DELETE").length),
    0,
  );
  await page
    .getByRole("button", { name: /^Desactivar / })
    .first()
    .click();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await page.getByText("Disponibilidad actualizada.", { exact: true }).waitFor();
});
await check("carga-multiple-error-progreso-reintento", async () => {
  await page.getByRole("button", { name: "Subir documentos", exact: true }).click();
  const input = page.getByLabel("Seleccionar archivos PDF");
  await input.setInputFiles([
    { name: "condiciones-prueba.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-prueba") },
    { name: "fallo-prueba.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-prueba") },
    { name: "archivo.txt", mimeType: "text/plain", buffer: Buffer.from("texto") },
  ]);
  await page.getByText("Selecciona un archivo PDF.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Retirar archivo.txt" }).click();
  await shot("analista-carga");
  await page.getByRole("button", { name: "Comprobar archivos" }).click();
  await page
    .getByText("3 páginas. Archivo comprobado; todavía no se ha subido.", { exact: true })
    .first()
    .waitFor();
  await page.getByRole("button", { name: "Confirmar subida" }).click();
  await page.getByText("No se pudo procesar el archivo de prueba.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.fixture.maxUploadActive), 1);
  await page.getByRole("button", { name: "Reintentar procesamiento" }).click();
  await page.waitForFunction(() =>
    [...window.fixture.jobs.values()].every((job) => job.state === "COMPLETADO"),
  );
  await page.getByRole("button", { name: "Cerrar ventana" }).click();
});
await check("arrastrar-y-soltar-sin-duplicar", async () => {
  await page.getByRole("button", { name: "Subir documentos", exact: true }).click();
  await page.locator(".bq-dropzone").evaluate((el) => {
    for (let i = 0; i < 2; i++) {
      const transfer = new DataTransfer();
      transfer.items.add(
        new File(["%PDF-fixture"], "arrastrado.pdf", { type: "application/pdf", lastModified: 1 }),
      );
      el.dispatchEvent(
        new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: transfer }),
      );
      el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }
  });
  assert.equal(await page.getByRole("button", { name: "Retirar arrastrado.pdf", exact: true }).count(), 1);
  await page.getByRole("button", { name: "Retirar arrastrado.pdf", exact: true }).click();
  await page.getByRole("button", { name: "Cerrar ventana" }).click();
});
await check("versiones-metadatos-reindexacion", async () => {
  await page.locator(".bq-doc-table .bq-document-link").first().click();
  await page.getByText("Editar datos del documento", { exact: true }).click();
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await page.getByText("Cambios guardados correctamente.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Activar versión", exact: true }).click();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await page.waitForFunction(() => window.fixture.calls.some((call) => call.path?.endsWith("/activacion")));
  await page.getByRole("button", { name: "Reindexar", exact: true }).click();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await page.getByText("Procesamiento solicitado.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Nueva versión", exact: true }).click();
  await page.getByLabel("Seleccionar archivos PDF").setInputFiles({
    name: "version-nueva.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-fixture"),
  });
  await page.getByLabel("Versión", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Confirmar subida", exact: true }).click();
  await page.waitForFunction(() =>
    window.fixture.calls.some((call) => call.method === "POST" && call.path?.endsWith("/versiones")),
  );
  await page.getByRole("button", { name: "Cerrar ventana" }).click();
});
await check("error-de-catalogo-recuperable", async () => {
  await page.evaluate(() => (window.fixture.failNext = "/documentos?page="));
  await page.getByRole("button", { name: "Actualizar catálogo" }).click();
  await page.getByText("No pudimos cargar la información. Intenta nuevamente.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Volver a cargar" }).click();
  await page.getByRole("table").waitFor();
});
await check("tamanos-analista-sin-chat", async () => {
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await fits();
    assert.equal(await page.locator(".bq-floating,.bq-chat").count(), 0);
    await shot(`analista-${width}`);
  }
});
await check("chat-movil-movimiento-reducido", async () => {
  await logout();
  await login("cliente");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const animation = await page
    .getByRole("button", { name: "Abrir asistente virtual" })
    .evaluate((el) => getComputedStyle(el).animationName);
  assert.equal(animation, "none");
  await page.getByRole("button", { name: "Abrir asistente virtual" }).click();
  await page.getByPlaceholder("Escribe tu pregunta…").fill("Consulta móvil");
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await page.evaluate(() => window.fixture.finish());
  await page.getByText("El monto máximo es USD 30.000. [1]", { exact: true }).waitFor();
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1440, 900],
    [390, 460],
    [390, 320],
  ]) {
    await page.setViewportSize({ width, height });
    await fits();
    const button = await page.getByRole("button", { name: "Enviar", exact: true }).boundingBox();
    assert.ok(button.y >= 0 && button.y + button.height <= height, JSON.stringify(button));
    await shot(`chat-${width}-${height}`);
  }
});
await check("contenido-seguro-y-enlaces", async () => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await login("cliente");
  await page.getByRole("button", { name: "Abrir asistente virtual" }).click();
  await page.getByPlaceholder("Escribe tu pregunta…").fill("Texto de prueba");
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await page.evaluate(() => {
    window.fixture.answerOverride =
      "https://example.invalid/documento <img src=x onerror=alert(1)> javascript:alert(1)";
    window.fixture.finish();
  });
  await page.locator('.bq-message a[href="https://example.invalid/documento"]').waitFor();
  assert.equal(await page.locator(".bq-message img, .bq-message script").count(), 0);
  assert.equal(await page.locator('.bq-message a[href^="javascript:"]').count(), 0);
});
await check("consola-fixtures", async () => {
  assert.deepEqual(errors, []);
  assert.deepEqual(network, []);
});
if (!process.argv.includes("--solo-fixtures")) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base);
  await check(
    "real-login-cliente",
    async () => {
      await shot("login-final");
      await login(env.RAG_CLIENT_USER, env.RAG_CLIENT_PASSWORD);
      await shot("cliente-real-cerrado");
      await page.getByRole("button", { name: "Abrir asistente virtual" }).click();
    },
    "API local real; sesión de cliente",
  );
  await check(
    "real-consulta-y-fuentes",
    async () => {
      const start = performance.now();
      await page
        .getByPlaceholder("Escribe tu pregunta…")
        .fill("¿Hasta cuánto me presta BanQuito para consumo?");
      await page.getByRole("button", { name: "Enviar", exact: true }).click();
      await page.getByRole("button", { name: "Cancelar consulta", exact: true }).waitFor();
      await page.getByRole("button", { name: "Minimizar conversación" }).click();
      await page.getByRole("button", { name: "Abrir asistente virtual" }).click();
      assert.equal(await page.locator(".bq-message.user").count(), 1);
      await page.getByRole("button", { name: "Minimizar conversación" }).click();
      await page.locator('[aria-label="Respuesta sin leer"]').waitFor({ timeout: 480000 });
      await page.getByRole("button", { name: "Abrir asistente virtual" }).click();
      assert.equal(realStreamRequests, 1);

      await page
        .locator(".bq-message.assistant:not(.bq-greeting):not(:has(.bq-thinking))")
        .waitFor({ timeout: 480000 });
      const answer = await page.locator(".bq-message.assistant:not(.bq-greeting)").last().innerText();
      assert.match(answer, /30[.,]000/);
      await shot("chat-real-conversacion");
      await page.setViewportSize({ width: 390, height: 844 });
      await fits();
      await shot("chat-movil-real");
      await page.setViewportSize({ width: 1440, height: 900 });

      await page
        .getByText(/^Fuentes \(/)
        .last()
        .click();
      await page.getByRole("button", { name: "Verificar fuente" }).first().click();
      await page.getByText("Fuente autorizada y disponible.", { exact: true }).waitFor();
      await fs.writeFile(
        path.join(output, "consulta-real.json"),
        JSON.stringify(
          {
            tiempo_ms: performance.now() - start,
            respuesta_visible: answer,
            tipo: "Backend, Ollama, BGE-M3 y fuentes reales; sin modificar corpus",
          },
          null,
          2,
        ),
      );
      await shot("chat-real-fuentes");
    },
    "API y generación RAG locales reales",
  );
  await check(
    "real-analista-lectura",
    async () => {
      await logout();
      await login(env.RAG_ANALYST_USER, env.RAG_ANALYST_PASSWORD);
      await page.getByRole("heading", { name: "Gestión documental", exact: true }).waitFor();
      await page.locator(".bq-doc-table tbody tr").first().waitFor();
      assert.equal(await page.locator(".bq-chat,.bq-floating").count(), 0);
      await shot("analista-real-catalogo");
      await page.locator(".bq-doc-table .bq-document-link").first().click();
      await page.getByRole("heading", { name: "Versiones y procesamiento" }).waitFor();
      await shot("analista-real-detalle");
      await page.getByRole("button", { name: "Cerrar ventana" }).click();
      await logout();
    },
    "API local real; lectura documental, sin subir, reindexar ni borrar",
  );
  await check("consola-y-red-final", async () => {
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
  });
}
await browser.close();
await save();
process.exitCode = results.some((item) => item.estado === "FALLIDA") ? 1 : 0;
