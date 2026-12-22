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
