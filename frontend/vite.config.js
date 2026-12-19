import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.RAG_WEB_PORT || 5112),
    strictPort: true,
    proxy: { "/api/rag": `http://127.0.0.1:${process.env.RAG_HTTP_PORT || 8112}` },
  },
  build: { outDir: "dist-app" },
});
