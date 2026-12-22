import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/700.css";
import "./style.css";
import { DART_CLASS, DOUBLE_OUTER, label, NUMBERS, scoreAt, type Dart, type Vec } from "./board";
import { callBust, callThrow, callTotal, callWin } from "./caller";
import { checkout } from "./checkout";
import { closeVideo, Detector, openCamera, openRecording } from "./camera";
import type { Detection } from "./detect";
import { Game, type GameConfig } from "./game";
import { apply } from "./homography";
import { log } from "./log";
import { song } from "./song";
import type { TrackerEvent } from "./tracker";
import { Vision } from "./vision";
import { voice } from "./voice";

const app = document.querySelector<HTMLElement>("#app")!;
const video = document.querySelector<HTMLVideoElement>("#video")!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = <T extends HTMLElement>(q: string) => app.querySelector<T>(q);

let config: GameConfig = { start: 501, players: ["Player 1", "Player 2"], doubleOut: true, first: 0 };
let names = ["", ""];
let playerCount = 2;
let recording: File | null = null;

let game: Game | null = null;
let vision = new Vision();
let detector: Detector | null = null;
let screen: "start" | "aim" | "play" = "start";
let run = 0; // increases whenever the camera loop must stop
let seen: Detection[] = [];
let loading = 0;
let editing: number | null = null;
let multiplier: 1 | 2 | 3 = 1;
let lock: WakeLockSentinel | null = null;

// ---------- start screen ----------

function showStart(error = "") {
  screen = "start";
  const choice = (name: string, value: string | number, text: string, on: boolean) =>
    `<label><input type="radio" name="${name}" value="${value}" ${on ? "checked" : ""}><span>${text}</span></label>`;
  app.innerHTML = `
    <form class="start">
      <h1>Arrows</h1>
      ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
      <fieldset class="games"><legend>Game</legend>
        ${[501, 301, 101].map((n) => choice("game", n, String(n), config.start === n)).join("")}</fieldset>
      <fieldset><legend>Players</legend>
        ${choice("count", 1, "One", playerCount === 1)}${choice("count", 2, "Two", playerCount === 2)}</fieldset>
      <div class="names">
        <input name="p0" maxlength="14" autocomplete="off" aria-label="Player 1 name" placeholder="Player 1" value="${esc(names[0])}">
        <input name="p1" maxlength="14" autocomplete="off" aria-label="Player 2 name" placeholder="Player 2" value="${esc(names[1])}" ${playerCount === 1 ? "hidden" : ""}>
      </div>
      <fieldset><legend>Finish on</legend>
        ${choice("finish", "double", "A double", config.doubleOut)}${choice("finish", "any", "Any dart", !config.doubleOut)}</fieldset>
      <button class="primary" type="submit">Point at the board</button>
      <div class="song"><label class="quiet">${song.name ? `Winner's song: ${esc(song.name)}` : "Choose a song for the winner"}
        <input type="file" name="song" accept="audio/*" hidden></label>
        <button type="button" data-song="try">${song.playing ? "Stop" : "Listen"}</button>
        ${song.name ? `<button type="button" data-song="remove">Remove</button>` : ""}</div>
      <label class="quiet">${recording ? esc(recording.name) : "Use a recorded video instead"}
        <input type="file" accept="video/*" hidden></label>
    </form>`;
  const form = $<HTMLFormElement>("form")!;
  const read = () => {
    const d = new FormData(form);
    playerCount = Number(d.get("count"));
    names = [String(d.get("p0") ?? "").trim(), String(d.get("p1") ?? "").trim()];
    config = {
      start: Number(d.get("game")) as GameConfig["start"],
      players: names.slice(0, playerCount).map((n, i) => n || `Player ${i + 1}`),
      doubleOut: d.get("finish") === "double",
      first: 0,
    };
    form.querySelector<HTMLInputElement>("[name=p1]")!.hidden = playerCount === 1;
  };
  form.onchange = read;
  form.querySelector<HTMLInputElement>("[name=song]")!.onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    read();
    if (!file) return;
    const kept = await song.choose(file);
    if (screen === "start") showStart(kept ? "" : "There is no room to keep that song, so it will be forgotten when you close this page.");
  };
  form.querySelectorAll<HTMLButtonElement>("[data-song]").forEach((b) => {
    b.onclick = async () => {
      read();
      if (b.dataset.song === "remove") await song.choose(null);
      else if (song.playing) song.stop();
      else song.play();
      showStart();
    };
  });
  form.querySelector<HTMLInputElement>("[type=file][accept^=video]")!.onchange = (e) => {
    recording = (e.target as HTMLInputElement).files?.[0] ?? null;
    read();
    showStart();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    read();
    song.stop();
    voice.unlock();
    song.unlock();
    void begin();
  };
}

// ---------- staying up to date ----------

const script = document.querySelector<HTMLScriptElement>("script[type=module][src]")?.getAttribute("src") ?? "";

/** Reloads if a newer version has been published. Only between games, never during one. */
async function update() {
  try {
    const page = await fetch("/", { cache: "no-store" });
    if (!page.ok || page.redirected || (await page.text()).includes(script)) return;
    if (screen === "start") location.reload();
  } catch { /* offline: carry on with this version */ }
}

// ---------- camera loop ----------

const MARKERS = ["20", "3", "11", "6", "dart", "9", "15"]; // by detector class

async function begin() {
  const mine = ++run;
  game = new Game(config);
  vision = new Vision();
  seen = [];
  editing = null;
  showAim();
  try {
    await (recording ? openRecording(video, recording) : openCamera(video));
    if (mine !== run) return;
    log("camera", { version: script.replace(/^.*index-|\.js$/g, ""), recorded: !!recording, width: video.videoWidth, height: video.videoHeight, agent: navigator.userAgent });
    void keepAwake();
    const scripted = import.meta.env.DEV ? window.__script : undefined;
    if (scripted) return void scripted({ event: onEvent, play: showPlay, vision });
    detector ??= new Detector((f) => { loading = f; updateAim(); });
    log("detector", { runsOn: await detector.ready, isolated: crossOriginIsolated });
    loading = 1;
    let frames = 0, spent = 0, reported = performance.now();
    while (mine === run) {
      if (document.hidden || video.readyState < 2 || (video.paused && !video.ended)) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
      const began = performance.now();
      const crop = vision.nextCrop(video.videoWidth, video.videoHeight);
      const view = vision.view(video.videoWidth, video.videoHeight);
      const found = await detector.detect(video, crop, view);
      if (mine !== run) return;
      seen = found.detections;
      const before = vision.status;
      frames++;
      spent += performance.now() - began;
      for (const e of vision.observe({ time: began, crop, ...found }, view)) onEvent(e);
      if (before !== vision.status) log("status", { from: before, to: vision.status });
      if (vision.tracker.uncounted.length) {
        log("uncounted", { darts: vision.tracker.uncounted });
        vision.tracker.uncounted = [];
      }
      if (performance.now() - reported > (screen === "aim" ? 3000 : 15000)) {
        log("look", {
          status: vision.status, waiting: vision.tracker.waitingForClear, counted: vision.tracker.count, pending: vision.tracker.pending, frames, msPerFrame: Math.round(spent / frames),
          brightness: Math.round(found.grid.reduce((s, v) => s + v, 0) / found.grid.length),
          missing: vision.status === "measuring" ? vision.calibration.missing().map((c) => MARKERS[c]) : undefined,
          area: [crop.x, crop.y, crop.size].map(Math.round),
          // [number beside the marker or "dart", confidence %, x, y]
          sees: seen.slice(0, 12).map((d) => [MARKERS[d.cls], Math.round(d.confidence * 100), ...d.pos.map(Math.round)]),
        });
        frames = spent = 0;
        reported = performance.now();
      }
      if (screen === "aim") {
        if (vision.status === "watching") showPlay();
        else updateAim();
      } else if (before !== vision.status) updateStatus();
      await new Promise((r) => setTimeout(r, Math.max(20, 120 - (performance.now() - began))));
    }
  } catch (e) {
    if (mine !== run) return;
    log("failed", { message: e instanceof Error ? e.message : String(e) });
    detector?.close();
    detector = null;
    stop();
    showStart(e instanceof Error ? e.message : String(e));
  }
}

function stop() {
  run++;
  closeVideo(video);
  void lock?.release();
  lock = null;
}

async function keepAwake() {
  try {
    lock = (await navigator.wakeLock?.request("screen")) ?? null;
  } catch { /* the phone may refuse on low battery; play still works */ }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (screen === "start") return void update();
  void keepAwake();
  void video.play().catch(() => {});
});

/** Draws what the camera sees, with what has been recognised. */
function draw() {
  requestAnimationFrame(draw);
  const canvas = $<HTMLCanvasElement>("canvas");
  if (!canvas || !video.videoWidth) return;
  const px = Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio));
  if (canvas.width !== px) canvas.width = canvas.height = px;
  const crop = vision.view(video.videoWidth, video.videoHeight);
  const pen = canvas.getContext("2d")!;
  const k = px / crop.size;
  const at = ([x, y]: Vec): Vec => [(x - crop.x) * k, (y - crop.y) * k];
  pen.clearRect(0, 0, px, px);
  pen.drawImage(video, -crop.x * k, -crop.y * k, video.videoWidth * k, video.videoHeight * k);
  const inverse = vision.calibration.toCamera;
  if (inverse && vision.status !== "searching") {
    pen.beginPath();
    for (let a = 0; a <= 360; a += 6) {
      const r = (a * Math.PI) / 180;
      pen.lineTo(...at(apply(inverse, [DOUBLE_OUTER * Math.cos(r), DOUBLE_OUTER * Math.sin(r)])));
    }
    pen.lineWidth = px / 130;
    pen.strokeStyle = vision.status === "blocked" ? "#e9dcc066" : "#e9dcc0";
    pen.stroke();
  }
  for (const d of seen) {
    if (d.confidence < 0.3) continue;
    pen.beginPath();
    pen.arc(...at(d.pos), d.cls === DART_CLASS ? px / 45 : px / 70, 0, 7);
    pen.lineWidth = px / 180;
    pen.strokeStyle = d.cls === DART_CLASS ? "#ffd23e" : "#e9dcc0";
    pen.stroke();
  }
}

// ---------- aim screen ----------

const AIM_HELP = "Stand the phone so the whole board fills the picture. A little to one side is best, out of the way of your throw. It must not move during play.";
const SLOW_HELP = "Still looking. Move the phone closer or more square to the board, keep all the numbers in the picture, and check nothing bright is glaring behind it.";
const SLOW_SEARCH = 12_000;
let lookingSince = 0;

function showAim() {
  lookingSince = 0;
  screen = "aim";
  app.innerHTML = `
    <section class="aim">
      <canvas aria-label="Camera view"></canvas>
      <div><h2 role="status"></h2>
        <p></p>
        <button data-do="quit">Back</button></div>
    </section>`;
  updateAim();
}

function updateAim() {
  const h = screen === "aim" && $("h2");
  if (!h) return;
  const text =
    loading < 1 ? `Loading the dart detector ${Math.round(loading * 100)}%`
    : vision.status === "searching" ? "Looking for the board"
    : "Board found, hold still";
  if (h.textContent !== text) h.textContent = text;
  lookingSince = vision.status === "searching" && loading >= 1 ? lookingSince || Date.now() : 0;
  const slow = lookingSince && Date.now() - lookingSince > SLOW_SEARCH;
  const p = $(".aim p")!;
  const missing = vision.status === "measuring" ? vision.calibration.missing().map((c) => MARKERS[c]) : [];
  const help = vision.unsure && missing.length ? `Cannot make out the edge of the board near ${missing.join(" and ")}. Check for glare, shadow or something in the way.`
    : slow ? `${SLOW_HELP} Last look: ${vision.landmarksSeen} of 6 board markers, 3 needed to start.` : AIM_HELP;
  if (p.textContent !== help) p.textContent = help;
}

// ---------- play screen ----------

function statusText(): string {
  if (!game) return "";
  if (vision.status === "searching" || vision.status === "measuring") return "The phone moved. Finding the board again";
  if (vision.tracker.waitingForClear)
    return game.outcome === "bust" ? "Bust. Take out the darts" : game.outcome === "done" ? "Take out the darts" : "Waiting for a clear board";
  if (vision.status === "blocked") return "Board is covered";
  return `${game.config.players[game.turn.player]} to throw`;
}

function updateStatus() {
  const el = $(".status");
  if (el) el.textContent = statusText();
}

/** How to finish from here: with the darts still in hand, or a full turn for whoever is waiting. */
function outRoute(g: Game, player: number, left: number): string {
  const inHand = player === g.turn.player && g.outcome === "open" ? 3 - g.turn.darts.length : 3;
  const route = checkout(left, inHand, g.config.doubleOut);
  return route ? `<ul class="out" aria-label="To finish">${route.map((d) => `<li>${label(d)}</li>`).join("")}</ul>` : "";
}

function showPlay() {
  screen = "play";
  const g = game!;
  const players = g.players();
  const won = g.winner !== null;
  if (!won) song.stop();
  app.innerHTML = `
    <section class="play ${players.length === 1 ? "solo" : ""}">
      <div class="scores">
        ${players.map((p, i) => `
          <article class="${i === g.turn.player ? "active" : ""}">
            <h2>${esc(p.name)}</h2>
            <strong>${p.remaining}</strong>
            ${outRoute(g, i, p.remaining)}
            <p>${p.thrown} ${p.thrown === 1 ? "dart" : "darts"}, average ${p.average.toFixed(1)}</p>
          </article>`).join("")}
      </div>
      <div class="turn">
        <ol>${[0, 1, 2].map((i) => {
          const d = g.turn.darts[i];
          const usable = d || (i === g.turn.darts.length && g.outcome === "open");
          return `<li><button data-dart="${i}" ${usable ? "" : "disabled"} aria-label="Dart ${i + 1}: ${d ? label(d) : "not thrown"}. Tap to change">${d ? label(d) : ""}</button></li>`;
        }).join("")}</ol>
        <output>${g.outcome === "bust" ? "Bust" : g.turnTotal}</output>
      </div>
      <p class="status" role="status">${esc(statusText())}</p>
      <canvas aria-label="Camera view"></canvas>
      <nav>
        <button data-do="undo">Undo</button>
        <button data-do="next">End turn</button>
        <button data-do="mute" aria-pressed="${voice.muted}">${voice.muted ? "Sound on" : "Mute"}</button>
        <button data-do="quit">Quit</button>
      </nav>
      ${won ? winDialog(g) : editing !== null ? picker() : ""}
    </section>`;
}

function winDialog(g: Game): string {
  const p = g.players()[g.winner!];
  return `<div class="sheet"><div role="dialog" aria-label="Game over">
    <h2>${esc(p.name)} ${g.config.players.length === 1 ? "finished" : "wins"}</h2>
    <p>${g.config.start} in ${p.thrown} darts, average ${p.average.toFixed(1)}</p>
    <button class="primary" data-do="rematch">Play again</button>
    <button data-do="hush">Stop the music</button>
    <button data-do="undo">Undo last dart</button>
    <button data-do="quit">New game</button></div></div>`;
}

function picker(): string {
  const numbers = [...NUMBERS].sort((a, b) => a - b);
  return `<div class="sheet"><div role="dialog" aria-label="Change dart ${editing! + 1}">
    <h2>Dart ${editing! + 1}</h2>
    <div class="multipliers">${(["Single", "Double", "Treble"] as const).map((t, i) =>
      `<button data-multiplier="${i + 1}" aria-pressed="${multiplier === i + 1}">${t}</button>`).join("")}</div>
    <div class="numbers">${numbers.map((n) => `<button data-set="${n}">${n}</button>`).join("")}
      <button data-set="25">25</button><button data-set="50">Bull</button><button data-set="0">Miss</button></div>
    <div class="row">${game!.turn.darts[editing!] ? `<button data-do="remove">Not a dart</button>` : ""}
      <button data-do="cancel">Cancel</button></div></div></div>`;
}

/** Applies a manual change, then keeps the dart tracker in step with the game. */
function change(edit: () => void) {
  const before = game!.outcome;
  const turn = game!.turn;
  edit();
  const after = game!.outcome;
  if (after !== "open") {
    vision.tracker.finishTurn();
    if (after === "win" && before !== "win") celebrate();
  } else if (before !== "open" && turn === game!.turn) vision.tracker.resumeTurn();
  editing = null;
  showPlay();
}

/** The call, then the winner's song until someone moves on. */
function celebrate() {
  song.cue();
  voice.call(callWin(game!.config.players[game!.turn.player]), song.playIfCued);
}

function onEvent(e: TrackerEvent) {
  const g = game!;
  if (e.type === "dart") {
    const dart = scoreAt(e.pos);
    log("dart", { read: label(dart), mm: e.pos.map(Math.round) });
    if (!g.add(dart)) return;
    if (g.outcome !== "open") {
      vision.tracker.finishTurn();
      if (g.outcome === "win") celebrate();
      else voice.call(g.outcome === "bust" ? callBust() : callTotal(g.turnTotal));
    }
  } else if (e.type === "collected") {
    log("collected", { darts: g.turn.darts.map(label), ...vision.tracker.lastTurn });
    if (g.winner !== null) return;
    voice.call(callTotal(g.turnTotal));
    g.endTurn();
    editing = null;
  } else if (g.winner === null) {
    if (g.outcome !== "open") {
      g.endTurn();
      editing = null;
    }
    if (g.turn.darts.length === 0) {
      const p = g.players()[g.turn.player];
      voice.call(callThrow(p.name, p.remaining, !!checkout(p.remaining, 3, g.config.doubleOut), g.turns.length === 1));
    }
  }
  if (screen === "play") showPlay();
}

app.onclick = (event) => {
  const b = (event.target as HTMLElement).closest("button");
  if (!b || !game) return;
  const g = game;
  if (b.dataset.dart) {
    editing = Number(b.dataset.dart);
    multiplier = g.turn.darts[editing]?.multiplier ?? 1;
    return showPlay();
  }
  if (b.dataset.multiplier) {
    multiplier = Number(b.dataset.multiplier) as 1 | 2 | 3;
    return showPlay();
  }
  if (b.dataset.set) {
    const n = Number(b.dataset.set), i = editing!;
    const dart: Dart = n === 50 ? { segment: 25, multiplier: 2 } : { segment: n, multiplier: n === 0 || n === 25 ? 1 : multiplier };
    return change(() => {
      if (g.turn.darts[i]) {
        log("corrected", { from: label(g.turn.darts[i]), to: label(dart) });
        g.correct(i, dart);
      } else if (g.add(dart)) vision.tracker.dartAddedByHand();
    });
  }
  switch (b.dataset.do) {
    case "undo": return change(() => g.undo());
    case "remove": return change(() => g.correct(editing!, null));
    case "hush": return song.stop();
    case "cancel": editing = null; return showPlay();
    case "next":
      g.endTurn();
      vision.tracker.finishTurn(vision.tracker.hasDarts);
      return showPlay();
    case "mute": voice.toggle(); song.stop(); return showPlay();
    case "rematch": game = g.rematch(); return showPlay();
    case "quit": stop(); song.stop(); game = null; showStart(); return void update();
  }
};

declare global {
  interface Window {
    /** Development only: drives the game without a camera, for tests. */
    __script?: (hooks: { event: typeof onEvent; play: typeof showPlay; vision: Vision }) => void;
  }
}

draw();
showStart();
song.onstop = () => app.querySelectorAll('[data-song="try"]').forEach((b) => { b.textContent = "Listen"; });
void song.restore().then(() => { if (screen === "start" && song.name && !app.contains(document.activeElement)) showStart(); });
