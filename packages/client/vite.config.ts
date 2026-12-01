import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    fs: {
      allow: [path.resolve(__dirname, "..", "..")],
    },
    proxy: {
      "/ws": {
        target: "ws://127.0.0.1:3000",
        ws: true,
      },
      "/api": {
        target: "http://127.0.0.1:3000",
      },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/three/")) return "three";
          if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("/zustand/")) {
            return "react";
          }
          if (id.includes("/zod/")) return "zod";
          return undefined;
        },
      },
    },
  },
});
