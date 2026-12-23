// The edition without a camera: plays a leg, and makes sure nothing of the detector or the reports is in it.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { preview } from "vite";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright");

for (const f of readdirSync("dist-hand", { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue;
  assert.doesNotMatch(f.name, /onnx|ort|worker/);
  assert.doesNotMatch(readFileSync(`${f.parentPath}/${f.name}`, "latin1"), /onnx|getUserMedia|api\/log/, f.name);
}
const server = await preview({ build: { outDir: "dist-hand" }, preview: { port: 4198 } });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const asked = [];
page.on("request", (r) => asked.push(`${r.method()} ${r.url()}`));
page.on("pageerror", (e) => { throw e; });
await page.goto("http://localhost:4198");
assert.equal(await page.getByText("camera").count(), 0);
await page.screenshot({ path: "e2e/out/hand-edition.png" });
await page.getByRole("radio", { name: "101", exact: true }).check();
await page.getByText("Game on").click();
for (const d of ["Treble 20", "1", "Double 20"]) await page.getByRole("button", { name: d, exact: true }).click();
assert.equal(await page.locator("[role=dialog] h2").textContent(), "Player 1 wins");
await page.waitForTimeout(4000); // reports used to go out after three seconds
assert.deepEqual(asked.filter((a) => !/^GET (http:\/\/localhost:4198\/|blob:)/.test(a)), []);
console.log("PASS hand edition");
await browser.close();
await server.close();
process.exit(0);
