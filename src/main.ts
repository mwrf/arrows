import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/700.css";
import "./style.css";
import { DART_CLASS, DOUBLE_OUTER, label, MISS, scoreAt, type Dart, type Vec } from "./board";
import { callBust, callThrow, callTotal, callWin } from "./caller";
import { checkout } from "./checkout";
import { closeVideo, Detector, openCamera, openRecording } from "./camera";
import type { Detection } from "./detect";
import { hit, pictureBoard, touchBoard } from "./face";
import { Game, type GameConfig } from "./game";
import { apply } from "./homography";
import { log } from "./log";
import { load, save } from "./saved";
import { song } from "./song";
import type { TrackerEvent } from "./tracker";
import { Vision } from "./vision";
import { voice } from "./voice";

const app = document.querySelector<HTMLElement>("#app")!;
const video = document.querySelector<HTMLVideoElement>("#video")!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = <T extends HTMLElement>(q: string) => app.querySelector<T>(q);

/** False in the edition without the detector, which may not be given to the public. */
const CAMERA = import.meta.env.VITE_CAMERA !== "off";
const MOST_PLAYERS = 4;
const remembered = load();
let config: GameConfig = { start: remembered.start ?? 501, players: [], doubleOut: remembered.doubleOut ?? true, first: 0 };
let names = Array.from({ length: MOST_PLAYERS }, (_, i) => remembered.names?.[i] ?? "");
let playerCount = remembered.count ?? 2;
let recording: File | null = null;

let game: Game | null = null;
let vision = new Vision();
let detector: Detector | null = null;
let screen: "start" | "aim" | "play" = "start";
let run = 0; // increases whenever the camera loop must stop
let seen: Detection[] = [];
let loading = 0;
let editing: number | null = null;
/** Scoring by tapping the board on screen, with no camera. */
let byHand = false;
let passing: ReturnType<typeof setTimeout> | undefined;
let lock: WakeLockSentinel | null = null;

// ---------- start screen ----------

let optionsOpen = false;

/** Starts or carries on a game. Must come straight from a tap, as phones only then allow sound. */
function play(next: Game, hand: boolean) {
  song.stop();
  voice.unlock();
  song.unlock();
  game = next;
  config = next.config;
  editing = null;
  byHand = hand;
  if (!CAMERA || hand) startByHand();
  else void begin();
}

function startByHand() {
  stop();
  byHand = true;
  log("byHand", { players: game!.config.players.length });
  void keepAwake();
  if (game!.outcome !== "open") game!.endTurn();
  callNext();
  showPlay();
}

function showStart(error = "") {
  screen = "start";
  const choice = (name: string, value: string | number, text: string, on: boolean) =>
    `<label><input type="radio" name="${name}" value="${value}" ${on ? "checked" : ""}><span>${text}</span></label>`;
  const left = load().game;
  const waiting = left && new Game(left.config, left.turns, left.wins);
  app.innerHTML = `
    <form class="start">
      <header>${pictureBoard()}<h1>Arrows</h1><p>${CAMERA ? "Point your phone at the dartboard. It keeps score." : "Tap where each dart landed. It does the sums."}</p></header>
      ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
      ${waiting ? `<button type="button" class="resume" data-resume><b>Carry on your game</b>
        <span>${waiting.players().map((p) => `${esc(p.name)} ${p.remaining}`).join(", ")}</span></button>` : ""}
      <fieldset class="games"><legend>Game</legend>
        ${[501, 301, 101].map((n) => choice("game", n, String(n), config.start === n)).join("")}</fieldset>
      <fieldset><legend>Players</legend>
        ${[1, 2, 3, 4].map((n) => choice("count", n, String(n), playerCount === n)).join("")}</fieldset>
      <div class="names">${names.map((n, i) => `
        <input name="p${i}" maxlength="14" autocomplete="off" enterkeyhint="done" aria-label="Player ${i + 1} name" placeholder="Player ${i + 1}" value="${esc(n)}" ${i < playerCount ? "" : "hidden"}>`).join("")}
      </div>
      <div class="go">
        ${CAMERA ? `<button class="primary" type="submit" value="camera">Score with the camera</button>
        <button type="submit" value="hand">Score by hand</button>` : `<button class="primary" type="submit" value="hand">Game on</button>`}
      </div>
      <details ${optionsOpen ? "open" : ""}><summary>Options</summary><div>
        <fieldset><legend>Finish on</legend>
          ${choice("finish", "double", "A double", config.doubleOut)}${choice("finish", "any", "Any dart", !config.doubleOut)}</fieldset>
        <div class="song"><p>Winner's song<b>${song.name ? esc(song.name) : "Built-in tune"}</b></p>
          <button type="button" data-song="try">${song.playing ? "Stop" : "Listen"}</button>
          <label class="button">Choose<input type="file" name="song" accept="audio/*" aria-label="Choose a song for the winner"></label>
          ${song.name ? `<button type="button" data-song="remove">Remove</button>` : ""}</div>
        ${CAMERA ? `<label class="quiet">${recording ? esc(recording.name) : "Use a recorded video instead of the camera"}
          <input type="file" accept="video/*"></label>
        <p class="note">The camera picture never leaves your phone.</p>` : ""}
      </div></details>
    </form>`;
  const form = $<HTMLFormElement>("form")!;
  form.querySelector("details")!.ontoggle = (e) => { optionsOpen = (e.target as HTMLDetailsElement).open; };
  const read = () => {
    const d = new FormData(form);
    playerCount = Number(d.get("count"));
    names = names.map((_, i) => String(d.get(`p${i}`) ?? "").trim());
    config = {
      start: Number(d.get("game")) as GameConfig["start"],
      players: names.slice(0, playerCount).map((n, i) => n || `Player ${i + 1}`),
      doubleOut: d.get("finish") === "double",
      first: 0,
    };
    names.forEach((_, i) => { form.querySelector<HTMLInputElement>(`[name=p${i}]`)!.hidden = i >= playerCount; });
    save({ start: config.start, doubleOut: config.doubleOut, count: playerCount, names });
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
  if (CAMERA) form.querySelector<HTMLInputElement>("[type=file][accept^=video]")!.onchange = (e) => {
    recording = (e.target as HTMLInputElement).files?.[0] ?? null;
    read();
    showStart();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    read();
    play(new Game(config), ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "hand");
  };
  if (left && waiting) $("[data-resume]")!.onclick = () => play(waiting, left.byHand);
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
  if (!CAMERA) return;
  const mine = ++run;
  vision = new Vision();
  seen = [];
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
  clearTimeout(passing);
  passing = undefined;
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
  } else if (screen === "aim") {
    pen.beginPath();
    pen.arc(px / 2, px / 2, px * 0.42, 0, 7);
    pen.setLineDash([px / 40, px / 40]);
    pen.lineWidth = px / 130;
    pen.strokeStyle = "#e9dcc0aa";
    pen.stroke();
    pen.setLineDash([]);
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

const AIM_HELP = "Stand the phone on something steady, a little to one side, with the whole board inside the circle.";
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
        <div class="row"><button data-do="quit">Back</button><button data-do="hand">Score by hand</button></div></div>
    </section>`;
  updateAim();
}

function updateAim() {
  const h = screen === "aim" && $("h2");
  if (!h) return;
  const text =
    loading < 1 ? `Getting ready, ${Math.round(loading * 100)}%`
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
  const name = game.config.players[game.turn.player];
  if (byHand) return game.outcome === "bust" ? "Bust" : editing !== null ? `Tap where dart ${editing + 1} landed`
    : `${name} to throw`;
  if (vision.status === "searching" || vision.status === "measuring") return "The phone moved. Finding the board";
  if (vision.tracker.waitingForClear)
    return game.outcome === "bust" ? "Bust. Take out the darts" : game.outcome === "done" ? "Take out the darts" : "Take out any darts to start";
  if (vision.status === "blocked") return "Something is in front of the board";
  return `${name} to throw`;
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
  const held = document.activeElement instanceof Element && app.contains(document.activeElement)
    ? ["data-hit", "data-do", "data-dart"].map((a) => [a, document.activeElement!.getAttribute(a)]).find(([, v]) => v) : null;
  const legs = players.length > 1 && g.wins.some(Boolean);
  const hint = byHand && g.outcome === "open" ? checkout(players[g.turn.player].remaining, 3 - g.turn.darts.length, g.config.doubleOut) : null;
  save({ game: won || (g.turns.length === 1 && !g.turn.darts.length && !legs) ? null : { config: g.config, turns: g.turns, wins: g.wins, byHand } });
  app.innerHTML = `
    <section class="play n${players.length} ${byHand ? "hand" : ""}">
      <div class="scores">
        ${players.map((p, i) => `
          <article class="${i === g.turn.player ? "active" : ""}">
            <h2>${esc(p.name)}${legs ? `<b aria-label="${g.wins[i]} ${g.wins[i] === 1 ? "leg" : "legs"} won">${g.wins[i]}</b>` : ""}</h2>
            <strong>${p.remaining}</strong>
            ${byHand ? "" : outRoute(g, i, p.remaining)}
            ${p.thrown ? `<p>Average ${p.average.toFixed(1)}</p>` : ""}
          </article>`).join("")}
      </div>
      <div class="turn">
        <ol>${[0, 1, 2].map((i) => {
          const d = g.turn.darts[i], next = hint?.[i - g.turn.darts.length];
          const usable = d || (!byHand && i === g.turn.darts.length && g.outcome === "open");
          return `<li><button data-dart="${i}" ${usable ? "" : "disabled"} ${editing === i ? `aria-pressed="true"` : ""} aria-label="Dart ${i + 1}: ${d ? `${label(d)}. Tap to change` : next ? `aim for ${label(next)}` : "not thrown"}">${d ? label(d) : next ? `<i>${label(next)}</i>` : ""}</button></li>`;
        }).join("")}</ol>
        <output>${g.outcome === "bust" ? "Bust" : g.turnTotal}</output>
      </div>
      <p class="status" role="status">${esc(statusText())}</p>
      ${byHand ? touchBoard(editing !== null ? [g.turn.darts[editing]] : g.turn.darts) : `<canvas aria-label="Camera view"></canvas>`}
      <nav>
        ${byHand ? `<button data-hit="0x1">Miss</button>` : ""}
        <button data-do="undo">Undo</button>
        ${byHand ? "" : `<button data-do="next">End turn</button>`}
        <button data-do="mute" aria-pressed="${voice.muted}">${voice.muted ? "Sound on" : "Mute"}</button>
        <button data-do="quit">Leave</button>
      </nav>
      ${won ? winDialog(g) : editing !== null && !byHand ? picker(g) : ""}
    </section>`;
  if (held) $(`[${held[0]}="${held[1]}"]`)?.focus();
}

function winDialog(g: Game): string {
  const all = g.players(), p = all[g.winner!];
  const legs = g.wins.map((w, i) => w + +(i === g.winner));
  return `<div class="sheet"><div role="dialog" aria-label="Game over">
    <h2>${esc(p.name)} ${all.length === 1 ? "finished" : "wins"}</h2>
    <p>${g.config.start} in ${p.thrown} darts, average ${p.average.toFixed(1)}</p>
    ${legs.reduce((a, b) => a + b) > 1 && all.length > 1 ? `<table><caption>Legs won</caption>${all.map((q, i) => `<tr><th scope="row">${esc(q.name)}</th><td>${legs[i]}</td></tr>`).join("")}</table>` : ""}
    <button class="primary" data-do="rematch">${all.length === 1 ? "Play again" : "Next leg"}</button>
    <div class="row"><button data-do="undo">Undo last dart</button>
    <button data-do="quit">New game</button></div></div></div>`;
}

function picker(g: Game): string {
  const dart = g.turn.darts[editing!];
  return `<div class="sheet"><div role="dialog" class="picker" aria-label="Change dart ${editing! + 1}">
    <h2>Where did dart ${editing! + 1} land?</h2>
    ${touchBoard(dart ? [dart] : [])}
    <div class="row"><button data-hit="0x1">Miss</button>
      ${dart ? `<button data-do="remove">Not a dart</button>` : ""}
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
    else if (byHand && before === "open") callResult();
  } else if (before !== "open" && turn === game!.turn) vision.tracker.resumeTurn();
  editing = null;
  clearTimeout(passing);
  passing = byHand && after !== "open" && after !== "win" ? setTimeout(passThrow, PASS_AFTER) : undefined;
  showPlay();
}

const PASS_AFTER = 1800; // ms: long enough to see the total, or to undo

/** By hand there is no board to clear, so the next player is up a moment after the last dart. */
function passThrow() {
  clearTimeout(passing);
  passing = undefined;
  game!.endTurn();
  editing = null;
  callNext();
  showPlay();
}

/** A tap on the drawn board, or on Miss. */
function place(dart: Dart) {
  if (byHand && passing !== undefined && editing === null) passThrow();
  const g = game!, i = editing ?? g.turn.darts.length;
  change(() => {
    if (g.turn.darts[i]) {
      log("corrected", { from: label(g.turn.darts[i]), to: label(dart) });
      g.correct(i, dart);
    } else if (g.add(dart)) vision.tracker.dartAddedByHand();
  });
}

function callResult() {
  const g = game!;
  voice.call(g.outcome === "bust" ? callBust() : callTotal(g.turnTotal));
}

function callNext() {
  const g = game!, p = g.players()[g.turn.player];
  if (g.turn.darts.length) return;
  voice.call(callThrow(p.name, p.remaining, !!checkout(p.remaining, 3, g.config.doubleOut), g.turns.length === 1));
}

/** The call, then the winner's song until someone moves on. */
function celebrate() {
  song.cue();
  const g = game!, many = g.config.players.length > 1;
  voice.call(callWin(g.config.players[g.turn.player], many ? g.wins.reduce((a, b) => a + b, 1) : 0), song.playIfCued);
}

function onEvent(e: TrackerEvent) {
  const g = game!;
  if (e.type === "settled") {
    // Only while the turn is open, and not over a dart someone has put right by hand.
    const was = g.turn.darts[e.index], now = scoreAt(e.pos);
    if (!was || g.outcome !== "open" || g.turn.darts.length !== vision.tracker.count ||
      label(was) !== label(scoreAt(e.from)) || label(was) === label(now)) return;
    log("settled", { from: label(was), to: label(now), mm: e.pos.map(Math.round) });
    g.correct(e.index, now);
    if (g.outcome as string !== "open") {
      vision.tracker.finishTurn();
      if (g.outcome as string === "win") celebrate();
      else callResult();
    }
  } else if (e.type === "dart") {
    const dart = scoreAt(e.pos);
    log("dart", { read: label(dart), mm: e.pos.map(Math.round) });
    if (!g.add(dart)) return;
    if (g.outcome !== "open") {
      vision.tracker.finishTurn();
      if (g.outcome === "win") celebrate();
      else callResult();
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
    callNext();
  }
  if (screen === "play") showPlay();
}

app.onclick = (event) => {
  const b = (event.target as Element).closest<HTMLElement | SVGElement>("button, [data-hit]");
  if (!b || !game) return;
  const g = game;
  if (b.dataset.dart) {
    const i = Number(b.dataset.dart);
    editing = editing === i ? null : i;
    if (byHand) { // hold the throw while a dart is being changed
      clearTimeout(passing);
      passing = editing === null && g.outcome !== "open" ? setTimeout(passThrow, PASS_AFTER) : undefined;
    }
    return showPlay();
  }
  if (b.dataset.hit) return place(b.dataset.hit === "0x1" ? { ...MISS } : hit(b.dataset.hit));
  switch (b.dataset.do) {
    case "undo": return change(() => g.undo());
    case "remove": return change(() => g.correct(editing!, null));
    case "hand": return startByHand();
    case "cancel": editing = null; return showPlay();
    case "next":
      g.endTurn();
      vision.tracker.finishTurn(vision.tracker.hasDarts);
      return showPlay();
    case "mute": voice.toggle(); song.stop(); return showPlay();
    case "rematch":
      game = g.rematch();
      if (byHand) callNext();
      return showPlay();
    case "quit": stop(); song.stop(); game = null; showStart(); return void update();
  }
};

app.onkeydown = (event) => {
  const part = (event.target as Element).closest<SVGElement>("svg [data-hit]");
  if (!part || (event.key !== "Enter" && event.key !== " ")) return;
  event.preventDefault();
  part.dispatchEvent(new MouseEvent("click", { bubbles: true }));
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
