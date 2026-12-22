import { expect, test } from "vitest";
import { LANDMARKS } from "../src/board";
import { GRID } from "../src/scene";
import { Vision } from "../src/vision";

/** A camera picture whose board is only seen when it fills most of the area examined, like the real detector. */
function look(vision: Vision, board: { x: number; y: number; width: number }, frames: number, msPerFrame = 100) {
  for (let i = 0; i < frames && vision.status !== "watching"; i++) {
    const crop = vision.nextCrop(1080, 1920), view = vision.view(1080, 1920);
    const half = board.width / 2;
    const inside = board.x - half * 0.8 > crop.x && board.x + half * 0.8 < crop.x + crop.size &&
      board.y - half * 0.8 > crop.y && board.y + half * 0.8 < crop.y + crop.size;
    const detections = inside && board.width / crop.size > 0.6
      ? [...LANDMARKS].map(([cls, [x, y]]) => ({ cls, confidence: 0.9,
          pos: [board.x + (x * board.width) / 451, board.y + (y * board.width) / 451] as [number, number] }))
      : [];
    vision.observe({ time: 1000 + i * msPerFrame, crop, detections, grid: new Float32Array(GRID * GRID).fill(90) }, view);
  }
  return vision.status;
}

test.each([
  ["filling the picture", { x: 540, y: 960, width: 1000 }],
  ["half the width", { x: 540, y: 960, width: 540 }],
  ["small and off centre", { x: 670, y: 1050, width: 480 }],
  ["a third of the width", { x: 540, y: 960, width: 370 }],
])("finds a board %s", (_, board) => {
  expect(look(new Vision(), board, 60)).toBe("watching");
});

test("a slow phone still gets through measuring", () => {
  expect(look(new Vision(), { x: 540, y: 960, width: 1000 }, 30, 1500)).toBe("watching");
});
