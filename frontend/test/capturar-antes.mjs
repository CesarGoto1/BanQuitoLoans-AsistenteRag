import { chromium } from "../../.runtime/tools/node_modules/playwright/index.mjs";
import dotenv from "../../.runtime/tools/node_modules/dotenv/dist/index.cjs";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "../..");
const env = dotenv.config({ path: path.join(root, ".env"), quiet: true }).parsed;
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://127.0.0.1:5112");
await page.screenshot({ path: path.join(import.meta.dirname, "resultados/antes-login.png"), fullPage: true });
for (const role of ["CLIENT", "ANALYST"]) {
  await page.locator('[name="usuario"]').fill(env[`RAG_${role}_USER`]);
  await page.locator('[name="clave"]').fill(env[`RAG_${role}_PASSWORD`]);
  await page.getByRole("button", { name: "Ingresar", exact: false }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).waitFor();
  if (role === "ANALYST") await page.getByRole("button", { name: "Gestión documental", exact: true }).click();
  await page.screenshot({
    path: path.join(import.meta.dirname, `resultados/antes-${role.toLowerCase()}.png`),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.locator('[name="usuario"]').waitFor();
}
await browser.close();
