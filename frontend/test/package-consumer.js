import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error("Ejecute npm run test:package");
const run = (args, cwd = process.cwd()) =>
  execFileSync(process.execPath, [npmCli, ...args], { cwd, encoding: "utf8" });
const packed = JSON.parse(run(["pack", "--json"]))[0].filename;
mkdirSync(resolve("consumer"), { recursive: true });
const dir = mkdtempSync(resolve("consumer/run-"));
writeFileSync(
  resolve(dir, "package.json"),
  JSON.stringify({
    name: "consumidor-local",
    private: true,
    type: "module",
    dependencies: {
      "@banquito/asistente-rag": `file:${resolve(packed).replaceAll("\\", "/")}`,
      react: "19.3.1",
      "react-dom": "19.3.1",
    },
    devDependencies: { vite: "8.3.7" },
  }),
);
writeFileSync(
  resolve(dir, "index.html"),
  `<html lang="es">
  <div id="root"></div>
  <script type="module" src="/main.js"></script>
</html>
`,
);
writeFileSync(
  resolve(dir, "main.js"),
  `import React from "react";
import { createRoot } from "react-dom/client";
import { AsistenteVirtual, AsistenteFlotante, GestionDocumental } from "@banquito/asistente-rag";
import "@banquito/asistente-rag/styles.css";
createRoot(document.getElementById("root")).render(
  React.createElement(AsistenteVirtual, { api: { stream: async () => {} } }),
);
console.log(GestionDocumental, AsistenteFlotante);
`,
);
run(["install", "--ignore-scripts"], dir);
run(["exec", "vite", "build"], dir);
console.log("Paquete instalado y consumidor React compilado.");
