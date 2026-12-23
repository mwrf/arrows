// Plays whole games in the real page with scripted dart positions instead of a camera.
import { createRequire } from "node:module";
import { createServer } from "vite";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright");

const server = await (await createServer({ server: { port: 5199 } })).listen();
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });

const POS = { T20: [0, -102], S20: [0, -130], D20: [0, -165], S1: [40, -123], D18: [97, -133], S5: [-40, -123], Bull: [0, 0], S25: [0, 12], Miss: [0, 200] };

async function game(setup, size = { width: 390, height: 844 }) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => { throw e; });
  await page.addInitScript(() => {
    window.said = [];
    window.played = [];
    const play = HTMLAudioElement.prototype.play;
    HTMLAudioElement.prototype.play = function () { if (!this.muted) window.played.push(this); return play.call(this); };
    speechSynthesis.speak = (u) => { window.said.push(u.text); setTimeout(() => u.onend?.(), 20); };
    window.__script = (h) => { window.h = h; h.vision.status = "watching"; h.play(); };
  });
  await page.goto("http://localhost:5199");
  await setup(page);
  await page.getByRole("button", { name: "Score with the camera" }).click();
  await page.waitForSelector(".play");
  const send = (e) => page.evaluate((e) => window.h.event(e), e);
  return {
    page,
    ready: () => send({ type: "ready" }),
    collected: () => send({ type: "collected" }),
    throw: async (...darts) => { for (const d of darts) await send({ type: "dart", pos: POS[d] }); },
    left: async () => (await page.locator(".scores strong").allTextContents()).map(Number),
    active: () => page.locator(".active h2").evaluate((h) => h.firstChild.textContent),
  };
}
const pick = (page, text) => page.getByRole("radio", { name: text, exact: true }).check();
const options = (page) => page.getByText("Options").click();
async function shot(page, name) {
  await page.screenshot({ path: `e2e/out/${name}.png` });
  const cut = await page.evaluate(() => [...document.querySelectorAll("#app :is(button, input:not([type=file]), h1, h2, p, output, canvas, .face:not(.picture), .out li), #app article strong")]
    .filter((e) => !e.closest("details:not([open])"))
    .filter((e) => !e.closest(".sheet") === !document.querySelector(".sheet"))
    .filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1 || e.scrollWidth > e.clientWidth + 1; })
    .map((e) => e.outerHTML.slice(0, 80)));
  assert.deepEqual(cut, [], `${name}: runs off the screen`);
}

// Two players, 101, double out: bust, then a win, then a rematch.
{
  const g = await game(async (p) => {
    await shot(p, "start");
    await pick(p, "101");
    await p.getByLabel("Player 1 name").fill("Ann <b>");
    await p.getByLabel("Player 2 name").fill("Bo");
  });
  assert.equal(await g.active(), "Ann <b>");
  await g.ready();
  await shot(g.page, "fresh");
  await g.throw("T20", "S1");
  await shot(g.page, "play");
  await g.throw("D20"); // 40 left, minus 40 = finish
  assert.equal(await g.page.locator("[role=dialog] h2").textContent(), "Ann <b> wins");
  await g.page.waitForFunction(() => window.played.length === 1 && window.played[0].currentTime > 0.2);
  await shot(g.page, "win");
  await g.page.getByText("Undo last dart").click();
  assert.deepEqual(await g.left(), [40, 101]);
  assert.ok(await g.page.evaluate(() => window.played[0].paused), "the song stops");
  await g.throw("T20"); // bust
  assert.equal(await g.page.locator("output").textContent(), "Bust");
  assert.deepEqual(await g.left(), [101, 101]);
  await g.throw("D20"); // ignored until the board is cleared
  await g.ready();
  assert.equal(await g.active(), "Bo");
  await g.throw("S20");
  await g.collected(); await g.ready();
  assert.deepEqual(await g.left(), [101, 81]);
  await g.throw("T20", "S1", "D20");
  await g.page.getByText("Next leg").click();
  assert.deepEqual(await g.left(), [101, 101]);
  assert.deepEqual(await g.page.locator(".scores h2 b").allTextContents(), ["1", "0"]);
  await shot(g.page, "legs");
  assert.equal(await g.active(), "Bo");
  const said = await g.page.evaluate(() => window.said);
  assert.ok(said.some((s) => s.startsWith("And the first leg, Ann")), said.join("|"));
  assert.ok(said.some((s) => s.includes("you require")), said.join("|"));
}
// One player, 301, any finish, with a correction by hand. Landscape.
{
  const g = await game(async (p) => { await pick(p, "301"); await pick(p, "1"); await options(p); await pick(p, "Any dart"); }, { width: 844, height: 390 });
  await g.ready();
  await g.throw("T20", "S5");
  await g.page.locator("[data-dart='1']").click();
  await shot(g.page, "picker");
  await g.page.getByRole("button", { name: "Treble 20", exact: true }).click();
  assert.deepEqual(await g.left(), [181]);
  await shot(g.page, "landscape");
  await g.throw("T20"); await g.ready();
  assert.deepEqual(await g.left(), [121]);
  await g.throw("T20", "T20", "S1");
  assert.equal(await g.page.locator("[role=dialog] h2").textContent(), "Player 1 finished");
  // The music fades out by itself after ten seconds.
  await g.page.waitForFunction(() => window.played[0]?.currentTime > 0);
  const began = Date.now();
  await g.page.waitForFunction(() => window.played[0].paused, null, { timeout: 15000 });
  const lasted = (Date.now() - began) / 1000;
  assert.ok(lasted > 9 && lasted < 11, `the song lasted ${lasted} s`);
}
// A longer look at a dart puts its score right, but never over what a person entered.
{
  const g = await game(async (p) => { await pick(p, "101"); });
  await g.ready();
  await g.throw("S20");
  await g.page.evaluate(() => Object.defineProperty(window.h.vision.tracker, "count", { get: () => 1 }));
  const settle = (from, pos) => g.page.evaluate((e) => window.h.event(e), { type: "settled", index: 0, from, pos });
  await settle([0, -130], [0, -105]);
  assert.deepEqual(await g.left(), [41, 101]);
  await g.page.locator("[data-dart='0']").click();
  await g.page.getByRole("button", { name: "5", exact: true }).click();
  await settle([0, -105], [0, -130]);
  assert.deepEqual(await g.left(), [96, 101]);
}
// The smallest common phone, two players, both ways up.
for (const [name, size] of [["small", { width: 320, height: 568 }], ["small-wide", { width: 568, height: 320 }]]) {
  const g = await game(async (p) => {}, size);
  await g.ready();
  await g.throw("T20");
  await shot(g.page, name);
}
// Four players with the camera, both ways up.
for (const [name, size] of [["four", { width: 390, height: 844 }], ["four-wide", { width: 844, height: 390 }]]) {
  const g = await game(async (p) => { await pick(p, "101"); await pick(p, "4"); }, size);
  await g.ready();
  await g.throw("T20");
  await shot(g.page, name);
}
// A song chosen on the phone is kept, plays for the winner, and can be removed. Muted means silent.
{
  const g = await game(async (p) => {
    const wav = Buffer.alloc(44 + 88200); // two seconds of silence
    wav.write("RIFF", 0); wav.writeUInt32LE(36 + 88200, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(22050, 24); wav.writeUInt32LE(44100, 28);
    wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(88200, 40);
    await options(p);
    await p.locator("[name=song]").setInputFiles({ name: "our song.wav", mimeType: "audio/wav", buffer: wav });
    await p.getByText("our song.wav").waitFor();
    await p.reload();
    await options(p);
    await p.getByText("our song.wav").waitFor();
    await p.screenshot({ path: "e2e/out/song.png", fullPage: true });
    await pick(p, "101");
  });
  await g.ready();
  await g.throw("T20", "S1", "D20");
  await g.page.waitForFunction(() => window.played.length === 1);
  assert.ok(await g.page.evaluate(() => Math.abs(window.played[0].duration - 2) < 0.1), "it is the chosen song");
  await g.page.getByText("Undo last dart").click();
  await g.page.getByText("Mute").click();
  await g.throw("D20");
  await g.page.waitForTimeout(300);
  assert.equal(await g.page.evaluate(() => window.played.length), 1);
  await g.page.getByText("New game").click();
  if (!(await g.page.getByText("Remove").isVisible())) await options(g.page);
  await g.page.getByText("Remove").click();
  await g.page.getByText("Built-in tune").waitFor();
}
// By hand: tap the board, change a dart, undo, leave and carry on where it was left.
for (const [name, size, players] of [["hand", { width: 390, height: 844 }, 2], ["hand-small", { width: 320, height: 568 }, 4], ["hand-wide", { width: 844, height: 390 }, 3], ["hand-tablet", { width: 820, height: 1180 }, 2]]) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => { throw e; });
  await page.addInitScript(() => { window.said = []; speechSynthesis.speak = (u) => { window.said.push(u.text); setTimeout(() => u.onend?.(), 20); }; });
  await page.goto("http://localhost:5199");
  if (name !== "hand") await page.screenshot({ path: `e2e/out/start-${name}.png` });
  const tap = async (...darts) => { for (const d of darts) await page.getByRole("button", { name: d, exact: true }).click(); };
  const left = async () => (await page.locator(".scores strong").allTextContents()).map(Number);
  const active = () => page.locator(".active h2").evaluate((h) => h.firstChild.textContent);
  const start = Array(players).fill(101);
  await pick(page, "101"); await pick(page, String(players));
  await tap("Score by hand");
  await tap("Treble 20");
  await shot(page, name);
  await page.locator("[data-dart='0']").click();
  await tap("20", "1");
  assert.deepEqual(await left(), [80, ...start.slice(1)]);
  await tap("Miss");
  assert.equal(await active(), "Player 1"); // the total stays up for a moment
  await tap("Undo", "Miss");
  await page.waitForFunction(() => document.querySelector(".active h2").textContent === "Player 2");
  await tap("Treble 19", "20", "Double 12"); // leaves nothing: 57 + 20 + 24
  assert.equal(await page.locator("[role=dialog] h2").textContent(), "Player 2 wins");
  await shot(page, `${name}-win`);
  await tap("Undo last dart");
  assert.equal((await left())[1], 24);
  await page.reload();
  await page.getByText("Carry on your game").click();
  assert.equal((await left())[1], 24);
  await tap("Leave");
  await page.screenshot({ path: `e2e/out/resume-${name}.png` });
  await page.getByText("Carry on your game").click();
  await tap("Double 12", "Next leg");
  assert.equal(await active(), "Player 2");
  await tap("Treble 20", "Treble 20"); // bust
  await tap("5"); // straight on to the next player without waiting
  assert.equal(await active(), players > 2 ? "Player 3" : "Player 1");
  assert.equal((await left())[players > 2 ? 2 : 0], 96);
  assert.ok((await page.evaluate(() => window.said)).some((s) => s.startsWith("And the first leg, Player 2")));
  await page.close();
}
// Camera refused: a clear message, back at the start.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("", "NotAllowedError")); });
  await page.goto("http://localhost:5199");
  await page.getByRole("button", { name: "Score with the camera" }).click();
  assert.match(await page.locator("[role=alert]").textContent(), /blocked/);
}
console.log("PASS play");
await browser.close();
await server.close();
