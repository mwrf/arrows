import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

// The detector's WASM runtime is served as-is: it loads itself again in threads.
const camera = process.env.VITE_CAMERA !== "off";

if (camera) mkdirSync("public/ort", { recursive: true });
for (const ext of camera ? ["mjs", "wasm"] : [])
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

// The public edition: scoring by hand only, with neither the detector nor its runtime.
const handOnly: Plugin = {
  name: "hand-only",
  enforce: "pre",
  load(id) {
    if (id.endsWith("/src/camera.ts")) return "export const openCamera = null, openRecording = null, closeVideo = () => {}, Detector = null;";
    if (id.endsWith("/src/log.ts")) return "export const log = () => {}, flush = () => {};";
  },
  transformIndexHtml: (html) => html.replace(/(name="description" content=")[^"]*/,
    "$1Darts scoring for your phone. Tap where each dart landed and it keeps score of 501, 301 or 101."),
  writeBundle(options) {
    for (const d of ["model", "ort"]) rmSync(`${options.dir}/${d}`, { recursive: true, force: true });
  },
};

export default defineConfig({
  plugins: camera ? [dropSpareRuntime] : [dropSpareRuntime, handOnly],
  worker: { format: "es" },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  server: { headers },
  preview: { headers },
});
