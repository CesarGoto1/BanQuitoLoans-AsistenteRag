import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist-lib",
    lib: { entry: "src/index.js", formats: ["es"], fileName: "asistente-rag", cssFileName: "asistente-rag" },
    rolldownOptions: { external: ["react", "react-dom", "react/jsx-runtime"] },
  },
});
