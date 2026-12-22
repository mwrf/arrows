import { expect, test } from "vitest";
import { LANDMARKS } from "../src/board";
import { apply, type Mat3 } from "../src/homography";
import { GRID } from "../src/scene";
import { Vision } from "../src/vision";

const view = (dx: number): Mat3 => [1.6, 0.1, 960 + dx, -0.05, 1.5, 540, 0.0003, 0, 1];
const grid = new Float32Array(GRID * GRID).fill(90);

function feed(v: Vision, m: Mat3, n: number, clock: { t: number }) {
  const events: string[] = [];
  for (let i = 0; i < n; i++) {
    clock.t += 300;
    const crop = v.nextCrop(1920, 1080), view_ = v.view(1920, 1080);
    const detections = [...LANDMARKS].map(([cls, p]) => ({ cls, confidence: 0.9, pos: apply(m, p) }))
      .filter(({ pos }) => pos[0] > crop.x && pos[0] < crop.x + crop.size && pos[1] > crop.y && pos[1] < crop.y + crop.size);
    events.push(...v.observe({ time: clock.t, crop, detections, grid }, view_).map((e) => e.type));
  }
  return events;
}

test("finds the board, and finds it again after the phone is bumped", () => {
  const v = new Vision(), clock = { t: 0 };
  feed(v, view(0), 12, clock);
  expect(v.status).toBe("watching");
  expect(feed(v, view(0), 14, clock)).toEqual(["ready"]);
  for (const shift of [40, 200]) {
    feed(v, view(shift), 60, clock);
    expect(v.status).toBe("watching");
    const [x, y] = apply(v.calibration.toBoard!, apply(view(shift), [30, -60]));
    expect(Math.hypot(x - 30, y + 60)).toBeLessThan(0.5);
  }
});

// What a real phone reported: the board square on, 780 px wide, with two landmarks too faint to see from afar.
const real: Mat3 = [1.72, 0.02, 465, -0.02, 1.76, 945, 0.00005, 0.0001, 1];
const NAMES = new Map([[0, 0.63], [2, 0.5], [3, 0.86], [6, 0.89], [5, 0.2], [1, 0.15]]);

function watch(v: Vision, frames: number, hidden: number[] = []) {
  let seed = 7;
  const jitter = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 5;
  for (let i = 0; i < frames; i++) {
    const crop = v.nextCrop(1080, 1920), view_ = v.view(1080, 1920);
    const detections = [...LANDMARKS].filter(([cls]) => !hidden.includes(cls) && 780 / crop.size > 0.6)
      .map(([cls, p]) => ({ cls, confidence: NAMES.get(cls)!, pos: apply(real, p).map((c) => c + jitter()) as [number, number] }))
      .filter((_, j) => (i + j) % 5 !== 0); // each one drops out now and then
    v.observe({ time: 1000 + i * 200, crop, detections, grid }, view_);
  }
  const [x, y] = v.calibration.toBoard ? apply(v.calibration.toBoard, apply(real, [0, 100])) : [99, 99];
  return Math.hypot(x, y - 100);
}

test("copes with faint landmarks that come and go", () => {
  const v = new Vision();
  expect(watch(v, 60)).toBeLessThan(2.5);
  expect(["watching", "blocked"]).toContain(v.status);
});

test("makes do with four landmarks when the others never show", () => {
  const v = new Vision();
  watch(v, 120, [5, 1]);
  expect(["watching", "blocked"]).toContain(v.status);
});

test("tells which of two places a landmark is really in", () => {
  // Reported by a real phone: the 20 marker jumped between the two corners of its segment.
  const seen = new Map<number, [number, number]>([[3, [801, 923]], [2, [232, 1085]], [6, [774, 1149]], [5, [262, 902]]]);
  for (const first of [0, 1]) {
    const v = new Vision();
    for (let i = 0; i < 40; i++) {
      const crop = v.nextCrop(1080, 1920), view_ = v.view(1080, 1920);
      const twenty: [number, number] = i % 3 === first || i < 6 * first ? [535, 694] : [448, 712];
      const detections = [...new Map(seen).set(0, twenty)].map(([cls, pos]) => ({ cls, pos, confidence: 0.8 }));
      v.observe({ time: 1000 + i * 200, crop, detections, grid }, view_);
    }
    expect(v.status).toBe("watching");
    const [x, y] = apply(v.calibration.toCamera!, [0, 0]);
    expect(Math.hypot(x - 489, y - 1012)).toBeLessThan(4);
  }
});

test("is not put off by a poor first guess", () => {
  // From a real phone that was stuck here for half a minute. Only the left side showed at first.
  const all = new Map<number, [number, number]>([[3, [822, 911]], [2, [287, 1035]], [0, [498, 699]], [5, [316, 866]], [6, [791, 1113]]]);
  const v = new Vision();
  let frames = 0;
  for (; frames < 40 && v.status !== "watching"; frames++) {
    const crop = v.nextCrop(1080, 1920), view_ = v.view(1080, 1920);
    const detections = [...all].filter(([cls]) => v.status !== "searching" || [0, 2, 5].includes(cls))
      .map(([cls, pos]) => ({ cls, pos: [pos[0] + (cls === 5 && v.status === "searching" ? -12 : 0), pos[1]] as [number, number], confidence: cls === 6 ? 0.5 : 0.85 }));
    v.observe({ time: 1000 + frames * 200, crop, detections, grid }, view_);
  }
  expect(v.status).toBe("watching");
  expect(frames).toBeLessThan(20);
  const [x, y] = apply(v.calibration.toBoard!, [822, 911]);
  expect(Math.hypot(x - 170 * Math.sin(81 * Math.PI / 180), y + 170 * Math.cos(81 * Math.PI / 180))).toBeLessThan(1);
});
