import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const outDir = fileURLToPath(new URL("../dist/web", import.meta.url));

/**
 * Excalidraw fetches its fonts from a CDN unless EXCALIDRAW_ASSET_PATH points elsewhere.
 * The studio must work offline and never call out, so the fonts ship with the build.
 */
function excalidrawFonts(): Plugin {
  return {
    name: "kbx-excalidraw-fonts",
    apply: "build",
    closeBundle() {
      const entry = createRequire(import.meta.url).resolve("@excalidraw/excalidraw"); // …/dist/prod/index.js
      cpSync(path.join(path.dirname(entry), "fonts"), path.join(outDir, "excalidraw/fonts"), { recursive: true });
    },
  };
}

// Built into ../dist/web and served by the studio server. Dev: `vite --config web/vite.config.ts`
// with `kbx studio --port 4321` running for the API.
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), excalidrawFonts()],
  build: {
    outDir,
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
  },
  server: { proxy: { "/api": "http://localhost:4321" } },
});
