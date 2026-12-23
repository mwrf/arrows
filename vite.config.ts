import { copyFileSync, mkdirSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

// The detector's WASM runtime is served as-is: it loads itself again in threads.
mkdirSync("public/ort", { recursive: true });
for (const ext of ["mjs", "wasm"])
  copyFileSync(`node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.${ext}`, `public/ort/ort-wasm-simd-threaded.asyncify.${ext}`);

// Cross-origin isolation lets the detector use several threads.
const headers = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };

// The bundler also emits its own copy of that 28 MB runtime, which nothing loads.
const dropSpareRuntime: Plugin = {
  name: "drop-spare-runtime",
  generateBundle(_, bundle) {
    for (const f of Object.keys(bundle)) if (f.endsWith(".wasm")) delete bundle[f];
  },
};

export default defineConfig({
  plugins: [dropSpareRuntime],
  worker: { format: "es" },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  server: { headers },
  preview: { headers },
});
