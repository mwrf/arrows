// Plays the test video through a fake camera and the real detector, in the built app.
// Needs `npm run build` and e2e/out/board.y4m (see make_video.py).
import { createRequire } from "node:module";
import { preview } from "vite";
const { chromium } = createRequire(import.meta.url)("playwright");

const EXPECTED = ["12+4+8", "13+6+Miss"]; // as labelled in the source photos, any order in a turn
const server = await preview({ preview: { port: 4173 } });
const browser = await chromium.launch({ args: [
  "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
  "--use-file-for-fake-video-capture=e2e/out/board.y4m"] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.on("pageerror", (e) => console.log("page error:", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
await page.goto("http://localhost:4173");
console.log("isolated:", await page.evaluate(() => crossOriginIsolated));
await page.getByText("Point at the board").click();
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
const final = turns.at(-1)?.[1];
const ok = final === "477 / 482";
console.log(ok ? "PASS" : `FAIL: expected 477 / 482 (${EXPECTED})`);
process.exit(ok ? 0 : 1);
