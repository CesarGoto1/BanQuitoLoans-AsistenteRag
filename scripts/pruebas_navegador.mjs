import { chromium } from "../.runtime/tools/node_modules/playwright/index.mjs";
import dotenv from "../.runtime/tools/node_modules/dotenv/dist/index.cjs";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";

const root = path.resolve(import.meta.dirname, "..");
const env = dotenv.config({ path: path.join(root, ".env"), quiet: true }).parsed;
const output = path.join(root, "reports/grupo-b");
await fs.mkdir(output, { recursive: true });
const base = `http://127.0.0.1:${env.RAG_WEB_PORT || 5112}`;
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--disable-background-networking", "--disable-sync", "--no-first-run"],
});
const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
const page = await context.newPage();
const consoleErrors = [];
const consoleMessages = [];
const networkErrors = [];
const httpErrors = [];
page.on("pageerror", (error) => consoleErrors.push(error.message));
page.on("console", (message) =>
  consoleMessages.push({ type: message.type(), text: message.text(), url: message.location().url }),
);
page.on("response", (response) => {
  const status = response.status();
  if (status < 400) return;
  const path = new URL(response.url()).pathname;
  const expected =
    ([401, 403].includes(status) && path === "/api/rag/documentos") ||
    (status === 422 && path === "/api/rag/documentos/simulacion");
  httpErrors.push({ url: response.url(), status, esperado: expected });
});
page.on("requestfailed", (request) =>
  networkErrors.push({ url: request.url(), error: request.failure()?.errorText }),
);
const results = [];
async function check(id, action) {
  try {
    await action();
    results.push({ id, estado: "APROBADA", tipo: "Chrome real aislado" });
  } catch (error) {
    results.push({ id, estado: "FALLIDA", error: error.message, tipo: "Chrome real aislado" });
    await page.screenshot({ path: path.join(output, `${id}-error.png`), fullPage: true });
  }
  await fs.writeFile(
    path.join(output, "navegador.json"),
    JSON.stringify({ results, consoleErrors, consoleMessages, networkErrors, httpErrors }, null, 2),
  );
  console.log(id, results.at(-1).estado);
}
async function login(user, password) {
  await page.goto(base);
  await page.locator('input[name="usuario"]').fill(user);
  await page.locator('input[name="clave"]').fill(password);
  await page.getByRole("button", { name: "Ingresar", exact: false }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).waitFor();
}
await check("UI-CLIENTE", async () => {
  await login(env.RAG_CLIENT_USER, env.RAG_CLIENT_PASSWORD);
  assert.equal(await page.getByRole("button", { name: "Gestión documental", exact: true }).count(), 0);
  assert.equal((await page.request.get(base + "/api/rag/documentos")).status(), 403);
  await page.screenshot({ path: path.join(output, "cliente.png"), fullPage: true });
});
await check("UI-RECHAZO-SSE", async () => {
  await page.locator("textarea").fill("¿Cuál es mi saldo personal ahora?");
  await page.getByRole("button", { name: "Consultar", exact: false }).click();
  await page.getByText("No consulto datos personales", { exact: false }).waitFor();
  await page.screenshot({ path: path.join(output, "cliente-rechazo.png"), fullPage: true });
});
await check("UI-CANCELACION-REAL", async () => {
  await page.locator("textarea").fill("Explica las condiciones del credito de consumo de BanQuito.");
  await page.getByRole("button", { name: "Consultar", exact: false }).click();
  await page.getByRole("status").filter({ hasText: "Generando respuesta" }).waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await page.getByText("Consulta cancelada. Puede volver a intentarlo.", { exact: true }).waitFor();
});
await check("UI-LOGOUT", async () => {
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.locator('input[name="usuario"]').waitFor();
  assert.equal((await page.request.get(base + "/api/rag/documentos")).status(), 401);
});
await check("UI-ANALISTA", async () => {
  await login(env.RAG_ANALYST_USER, env.RAG_ANALYST_PASSWORD);
  await page.getByRole("button", { name: "Gestión documental", exact: true }).click();
  await page.getByRole("heading", { name: "Fuentes documentales" }).waitFor();
  await page
    .getByRole("heading", { name: "14. Condiciones-credito-consumo-BanQuito", exact: true })
    .waitFor();
  assert.equal(await page.locator(".bq-documents article").count(), 14);
  await page.screenshot({ path: path.join(output, "analista-documentos.png"), fullPage: true });
});
await check("UI-PDF-DANADO", async () => {
  await page.locator('input[name="archivo"]').setInputFiles({
    name: "prueba-danada.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("PDF invalido aislado para simulacion"),
  });
  await page.locator('input[name="titulo"]').fill("Prueba de archivo dañado sin indexar");
  await page.getByRole("button", { name: "Simular primero" }).click();
  await page.locator('[role="alert"]').filter({ hasText: "Revise los datos" }).waitFor();
});
await check("UI-SIMULACION-REAL", async () => {
  const files = await fs.readdir(path.join(root, "datos/corpus/BanQuito-AsistenteVirtual-GrupoB"));
  const pdf = files.find((name) => name.startsWith("14."));
  await page
    .locator('input[name="archivo"]')
    .setInputFiles(path.join(root, "datos/corpus/BanQuito-AsistenteVirtual-GrupoB", pdf));
  await page.locator('input[name="titulo"]').fill("14. Condiciones-credito-consumo-BanQuito");
  await page.getByRole("button", { name: "Simular primero" }).click();
  await page.getByText("Simulación: 3 páginas, 5 fragmentos", { exact: false }).waitFor();
  await page.screenshot({ path: path.join(output, "analista-simulacion.png"), fullPage: true });
});
await check("UI-INGESTA-DUPLICADA", async () => {
  await page.locator('input[name="version"]').fill("copia-grupo-b");
  await page.getByRole("button", { name: "Cargar e indexar", exact: false }).click();
  await page.getByText("Archivo ya registrado.", { exact: true }).waitFor();
  await page.getByText("Trabajo: COMPLETADO", { exact: true }).waitFor();
  const response = await page.request.get(base + "/api/rag/documentos");
  assert.equal((await response.json()).length, 14);
});
if (process.argv.includes("--consulta-real")) {
  await check("UI-CITA-SSE-REAL", async () => {
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await login(env.RAG_CLIENT_USER, env.RAG_CLIENT_PASSWORD);
    const start = performance.now();
    const stream = page.waitForResponse((response) => response.url().endsWith("/consultas/stream"));
    await page.locator("textarea").fill("Hasta cuanto me presta BanQuito para consumo?");
    await page.getByRole("button", { name: "Consultar", exact: false }).click();
    const streamResponse = await stream;
    const body = await streamResponse.text();
    await fs.writeFile(
      path.join(output, "navegador-sse-protocolo.json"),
      JSON.stringify({ http: streamResponse.status(), cuerpo: body }, null, 2),
    );
    const finalEvent = body.split(/\r?\n\r?\n/).find((event) => /^event:final/m.test(event));
    assert.ok(finalEvent);
    const answer = JSON.parse(
      finalEvent
        .split(/\r?\n/)
        .find((line) => line.startsWith("data:"))
        .slice(5),
    );
    await fs.writeFile(
      path.join(output, "navegador-sse-real.json"),
      JSON.stringify({ total_ms: performance.now() - start, respuesta: answer, rol: "CLIENTE" }, null, 2),
    );
    assert.equal(answer.estado, "RESPONDIDA");
    assert.match(answer.respuesta, /30[.,]000/);
    assert.match(answer.respuesta, /\[\d+\]/);
    await page.getByText("Fuentes autorizadas", { exact: false }).click();
    await page.getByText("14. Condiciones-credito-consumo-BanQuito", { exact: false }).first().waitFor();
    await page.getByRole("button", { name: "Comprobar fuente y acceso" }).first().click();
    await page.getByText("Fuente autorizada y disponible en el índice", { exact: false }).waitFor();
    await fs.writeFile(
      path.join(output, "navegador-sse-real.json"),
      JSON.stringify({ total_ms: performance.now() - start, respuesta: answer, rol: "CLIENTE" }, null, 2),
    );
    await page.screenshot({ path: path.join(output, "cliente-cita-real.png"), fullPage: true });
  });
}
await check("UI-CONSOLA", async () => {
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(
    httpErrors.filter((error) => !error.esperado),
    [],
  );
  const unexpected = consoleMessages.filter(
    (message) =>
      message.type === "error" &&
      !/^Failed to load resource: the server responded with a status of (401|403|422)\b/.test(message.text) &&
      !(message.text.includes("net::ERR_ABORTED") && message.url.endsWith("/consultas/stream")),
  );
  assert.deepEqual(unexpected, []);
});
await browser.close();
process.exitCode = results.some((result) => result.estado === "FALLIDA") ? 1 : 0;
