import { expect, test } from "vitest";
import { gammaFor } from "../src/detect";
import { GRID, Scene } from "../src/scene";

const board = (level: number, at?: number) => {
  const g = new Float32Array(GRID * GRID).fill(120).fill(level, 0, GRID * 50); // dark top half
  if (at !== undefined) g[20 * GRID + 50] = at;
  return g;
};
const near = (from: Float32Array, to: Float32Array, y = 0.2) => {
  const s = new Scene();
  s.update(from);
  s.update(to);
  return s.changedNear([0.5, y], 0.03);
};

test("a dart on a black segment counts as a change", () => {
  expect(near(board(12), board(12, 23))).toBe(true);
  expect(near(board(12), board(12))).toBe(false);
});

test("noise, and small changes on bright segments, do not", () => {
  expect(near(board(12), board(12, 15))).toBe(false);
  expect(near(board(120), board(120, 135))).toBe(false);
});

test("the camera changing exposure does not look like a dart", () => {
  const dimmer = board(12).map((v) => v * 0.75);
  expect(near(board(12), dimmer)).toBe(false);
  expect(near(board(12), dimmer, 0.8)).toBe(false);
});

test("only very dark pictures are brightened for the detector", () => {
  expect(gammaFor(new Float32Array(100).fill(15))).toBeLessThan(1);
  expect(gammaFor(new Float32Array(100).fill(59))).toBe(1);
});
