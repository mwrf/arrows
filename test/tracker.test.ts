import { beforeEach, expect, test } from "vitest";
import type { Vec } from "../src/board";
import { Tracker, type DartSighting, type TrackerEvent } from "../src/tracker";

let settled: Extract<TrackerEvent, { type: "settled" }>[];
let t: Tracker, now: number, log: string[], last: TrackerEvent[];
const at = (x: number, y: number, confidence = 0.8, changed = true): DartSighting => ({ pos: [x, y], confidence, changed });
const frames = (n: number, darts: DartSighting[], o: { blocked?: boolean; still?: boolean } = {}) => {
  for (let i = 0; i < n; i++) {
    now += 300;
    last = t.update({ time: now, blocked: false, still: true, darts, ...o });
    for (const e of last) if (e.type === "settled") settled.push(e); else log.push(e.type === "dart" ? `dart ${(e.pos as Vec).map(Math.round)}` : e.type);
  }
};
const block = (n = 6) => frames(n, [], { blocked: true, still: false });
const take = () => { const l = log; log = []; return l; };

const A = at(10, -100), B = at(60, 60), C = at(-80, 20);
beforeEach(() => {
  t = new Tracker(); now = 0; log = []; settled = [];
  frames(12, []);
  expect(take()).toEqual(["ready"]);
});

test("a normal turn of three darts, collected", () => {
  frames(5, [A]); frames(5, [A, B]); frames(5, [A, B, C]);
  expect(take()).toEqual(["dart 10,-100", "dart 60,60", "dart -80,20"]);
  t.finishTurn();
  frames(10, [A, B, C]); block(); frames(5, [B]); block(3); frames(3, []);
  expect(take()).toEqual([]);
  frames(1, []);
  expect(take()).toEqual(["ready"]);
});

test("flicker, movement and one-frame ghosts are ignored", () => {
  frames(1, [A]); frames(4, []);
  frames(6, [A], { still: false });
  expect(take()).toEqual([]);
  for (let i = 0; i < 8; i++) frames(1, i % 3 ? [at(10 + (i % 2) * 3, -100)] : []);
  expect(take()).toHaveLength(1);
});

test("double sightings of one dart count once", () => {
  frames(4, [A, at(16, -108, 0.5), at(40, -120, 0.26)]);
  // Counting a dart makes this picture the new reference, so nothing is "changed" any more.
  frames(20, [A, at(16, -108, 0.5, false), at(40, -120, 0.26, false)]);
  expect(take()).toEqual(["dart 10,-100"]);
});

test("a second dart close to the first counts", () => {
  frames(5, [A]);
  frames(5, [{ ...A, changed: false }, at(19, -100, 0.5)]);
  expect(take()).toHaveLength(2);
});

test("a knocked dart is not counted twice", () => {
  frames(5, [A]);
  frames(6, [at(22, -92), at(-5, -104)]);
  expect(take()).toHaveLength(2);
});

test("a dart hiding another still counts as a throw", () => {
  frames(5, [A]);
  frames(6, [at(25, -110)]);
  expect(take()).toHaveLength(2);
  block(2); frames(6, [at(25, -110)]); // someone walks past
  expect(take()).toEqual([]);
});

test("a ghost where nothing changed is ignored unless strong and lasting", () => {
  frames(5, [A]); take();
  frames(20, [A, at(50, 50, 0.4, false)]);
  expect(take()).toEqual([]);
  frames(9, [A, at(-50, 50, 0.8, false)]);
  expect(take()).toEqual(["dart -50,50"]);
});

test("collecting early ends the turn", () => {
  frames(5, [A]); take();
  block(); frames(4, []);
  expect(take()).toEqual(["collected", "ready"]);
});

test("walking past mid-turn does not end it", () => {
  frames(5, [A]); take();
  block(); frames(5, [A]); frames(5, [A, B]);
  expect(take()).toEqual(["dart 60,60"]);
});

test("three misses count when the player walks up, but a passing shadow does not", () => {
  frames(5, []); block(2); frames(6, []);
  expect(take()).toEqual([]);
  frames(25, []); block(8); frames(4, []);
  expect(take()).toEqual(["collected", "ready"]);
});

test("a dart entered by hand is not found again", () => {
  frames(5, [A]); take();
  t.dartAddedByHand();
  frames(20, [A, at(-50, 50, 0.8, false)]);
  expect(take()).toEqual([]);
});

// From a real board: something just below it was taken for a dart, at 13 to 37%, in most pictures.
test("a faint fixture off the board does not hold up the next turn", () => {
  const ghost = (c: number) => at(-25, 179, c, false);
  frames(5, [A, ghost(0.3)]); frames(5, [A, B, ghost(0.34)]); frames(5, [A, B, C, ghost(0.37)]);
  expect(take()).toHaveLength(3);
  t.finishTurn();
  block(); frames(4, [ghost(0.37)]);
  expect(take()).toEqual(["ready"]);
  frames(20, [ghost(0.37)]);
  frames(5, [ghost(0.3), B]);
  expect(take()).toEqual(["dart 60,60"]);
});

test("something that never goes away is ignored after a while", () => {
  const stuck = at(40, 100, 0.8, false);
  frames(5, [A, { ...stuck, confidence: 0.2 }]);
  take();
  t.finishTurn();
  block(); frames(10, [stuck]);
  expect(take()).toEqual([]);
  frames(10, [stuck]);
  expect(take()).toEqual(["ready"]);
  frames(20, [stuck]);
  frames(5, [stuck, B]);
  expect(take()).toEqual(["dart 60,60"]);
});

test("darts left in the board are still waited for", () => {
  frames(5, [A]); frames(5, [A, B]); take();
  t.finishTurn();
  block(); frames(60, [A, B]);
  expect(take()).toEqual([]);
});

test("a dart picked up in only every other picture still counts", () => {
  frames(5, [A]); take();
  for (let i = 0; i < 5; i++) { frames(1, [A, at(60, 60, 0.5)]); frames(1, [A]); }
  expect(take()).toEqual(["dart 60,60"]);
});

test("a dart landing just as another is counted is not forgotten", () => {
  frames(3, [A]);
  frames(1, [A, at(60, 60, 0.5)]); // counts A, and the picture is compared with this one from now on
  frames(6, [at(A.pos[0], A.pos[1], 0.9, false), at(60, 60, 0.5, false)]);
  expect(take()).toHaveLength(2);
});

test("the next player can throw as soon as the darts are out", () => {
  frames(5, [A]); take();
  block(); frames(4, []);
  frames(5, [B]); frames(5, [B, C]);
  expect(take()).toEqual(["collected", "ready", "dart 60,60", "dart -80,20"]);
});

test("a short turn also stops waiting for something that never goes away", () => {
  const stuck = at(40, 100, 0.8, false);
  frames(5, [A]); take();
  block(); frames(30, [stuck]);
  expect(take()).toEqual(["collected", "ready"]);
});

// Real third darts that were left out: seen at 24, 32 and 50%.
test("a dart the detector is unsure of counts if it stays", () => {
  frames(5, [A]); frames(5, [A, B]); take();
  frames(7, [A, B, at(-46, -85, 0.2)]);
  expect(take()).toEqual([]);
  frames(3, [A, B, at(-46, -85, 0.2)]);
  expect(take()).toEqual(["dart -46,-85"]);
});

test("an unsure dart is not lost when the next one lands", () => {
  const weak = (changed = true) => at(-46, -85, 0.2, changed);
  frames(3, [weak()]); frames(4, [weak(), B]);
  frames(8, [weak(false), at(60, 60, 0.8, false)]);
  expect(take()).toEqual(["dart 60,60", "dart -46,-85"]);
});

test("a weak second sighting of a dart, on its flight, does not count", () => {
  const flight = (changed: boolean) => at(40, -60, 0.22, changed);
  frames(4, [A, flight(true)]);
  frames(40, [at(10, -100, 0.8, false), flight(false)]);
  expect(take()).toEqual(["dart 10,-100"]);
});

test("a weak sighting where nothing changed does not count", () => {
  frames(40, [at(-46, -85, 0.22, false)]);
  expect(take()).toEqual([]);
});

// The rest come from one real game.
test("a flight does not take the place of a dart that landed at the same time", () => {
  frames(5, [at(46, -54)]); take();
  frames(1, [at(46, -54), at(36, 4, 0.26)]);
  frames(4, [at(46, -54), at(36, 4, 0.26), at(104, 30, 0.74), at(26, -38, 0.6)]);
  expect(take()).toEqual(["dart 104,30", "dart 26,-38"]);
});

test("a dart passed over when others landed is counted once it is seen well", () => {
  frames(4, [at(102, 28, 0.81), at(76, 7, 0.67), at(30, -97, 0.27)]);
  expect(take()).toHaveLength(2);
  frames(10, [at(102, 28, 0.8, false), at(76, 7, 0.8, false), at(30, -97, 0.56, false)]);
  expect(take()).toEqual(["dart 30,-97"]);
});

test("one dart placed now here, now there, counts once", () => {
  for (let i = 0; i < 10; i++) frames(1, [i % 2 ? at(56, 118, 0.49) : at(42, 116, 0.46)]);
  for (let i = 0; i < 10; i++) frames(1, [at(78, 117, 0.49)]);
  expect(take()).toHaveLength(1);
});

test("the turn goes on when someone passes and a dart is seen a little way off", () => {
  frames(5, [at(-25, -2, 0.33)]); take();
  const there = { unchanged: () => true } as object;
  block(); frames(10, [at(-10, 0, 0.26, false)], there);
  frames(5, [at(-10, 0, 0.26, false), at(100, 80)], there);
  expect(take()).toEqual(["dart 100,80"]);
  // Really taken out: the picture changes there.
  block(); frames(4, []);
  expect(take()).toEqual(["collected", "ready"]);
});

test("a short interruption does not lose a dart that has just landed", () => {
  frames(2, [A]); block(3); frames(2, [A]);
  expect(take()).toEqual(["dart 10,-100"]);
});

test("a counted dart is measured for longer, and unsure sightings count for less", () => {
  frames(4, [at(10, -101)]);
  expect(take()).toEqual(["dart 10,-101"]);
  for (let i = 0; i < 6; i++) { frames(1, [at(10, -97, 0.9)]); frames(1, [at(12, -101, 0.2)]); }
  expect(take()).toEqual([]);
  expect(settled).toHaveLength(1);
  expect(settled[0]).toMatchObject({ index: 0, from: [10, -101] });
  expect(settled[0].pos[1]).toBeCloseTo(-98.6, 0);
  expect(settled[0].pos[0]).toBeLessThan(10.2);
});
