// Plays the test video through a fake camera and the real detector, in the built app.
// Needs `npm run build` and a video from make_video.py: node e2e/vision.mjs [video] [port]
import { createRequire } from "node:module";
import { preview } from "vite";
import { POST } from "../api/log.js";
const { chromium } = createRequire(import.meta.url)("playwright");

const [video = "e2e/out/board.y4m", port = "4173"] = process.argv.slice(2);
const EXPECTED = ["12+4+8", "13+6+Miss"]; // as labelled in the source photos, any order in a turn
const server = await preview({ preview: { port: Number(port) } });
const browser = await chromium.launch({ args: [
  "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
  `--use-file-for-fake-video-capture=${video}`] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.on("pageerror", (e) => console.log("page error:", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
// Stand in for Vercel, which runs api/log.js in production.
await page.route("**/api/log", async (route) => {
  const res = await POST(new Request("http://x/api/log", { method: "POST", body: route.request().postData() }));
  await route.fulfill({ status: res.status });
});
await page.goto(`http://localhost:${port}`);
console.log("isolated:", await page.evaluate(() => crossOriginIsolated));
await page.getByRole("button", { name: "Score with the camera" }).click();
await page.waitForSelector(".play", { timeout: 60000 });
console.log("board found");

const began = Date.now(), turns = [];
let last = "", current = "";
while (Date.now() - began < 95000 && turns.length < EXPECTED.length) {
  const s = await page.evaluate(() => ({
    who: document.querySelector(".active h2")?.textContent,
    darts: [...document.querySelectorAll("[data-dart]")].map((b) => b.textContent),
    left: [...document.querySelectorAll(".scores strong")].map((b) => b.textContent).join(" / "),
    status: document.querySelector(".status")?.textContent,
  }));
  const line = JSON.stringify(s);
  if (line !== last) console.log(((Date.now() - began) / 1000).toFixed(1).padStart(5), line);
  last = line;
  const shown = s.darts.filter(Boolean);
  if (current && !shown.length) { turns.push([current, s.left]); current = ""; }
  if (shown.length) {
    if (shown.length === 3 && s.status.startsWith("Take")) await page.screenshot({ path: "e2e/out/vision.png" });
    current = shown.join("+");
  }
  await page.waitForTimeout(100);
}
console.log("turns:", JSON.stringify(turns));
await browser.close();
await server.close();
// The video loops, so either turn can come first.
const tidy = (list) => list.map((t) => t.split("+").sort().join("+")).sort().join(" then ");
const ok = tidy(turns.map((t) => t[0].split("+").concat("Miss", "Miss").slice(0, 3).join("+"))) === tidy(EXPECTED);
console.log(ok ? "PASS" : `FAIL: expected ${EXPECTED.join(" and ")}`);
process.exit(ok ? 0 : 1);
