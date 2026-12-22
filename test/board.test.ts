import { expect, test } from "vitest";
import { label, LANDMARKS, NUMBERS, scoreAt, type Vec } from "../src/board";
import { apply, findHomography, type Mat3 } from "../src/homography";

const polar = (deg: number, r: number): Vec => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)];

test("every segment and ring, right up to the wires", () => {
  NUMBERS.forEach((n, i) => {
    for (const off of [-8.9, 0, 8.9]) {
      const a = i * 18 + off;
      const at = (r: number) => label(scoreAt(polar(a, r)));
      expect(at(17)).toBe(`${n}`);
      expect(at(97)).toBe(`${n}`);
      expect(at(98)).toBe(`T${n}`);
      expect(at(107)).toBe(`T${n}`);
      expect(at(108)).toBe(`${n}`);
      expect(at(159.5)).toBe(`${n}`);
      expect(at(160.5)).toBe(`D${n}`);
      expect(at(169.5)).toBe(`D${n}`);
      expect(at(170.5)).toBe("Miss");
    }
  });
  expect(label(scoreAt([0, 0]))).toBe("Bull");
  expect(label(scoreAt([0, 7]))).toBe("Bull");
  expect(label(scoreAt([0, 8]))).toBe("25");
  expect(label(scoreAt([16.5, 0]))).toBe("25");
});

const camera: Mat3 = [2.1, 0.3, 900, -0.2, 1.8, 520, 0.0006, -0.0003, 1];
const board = [...LANDMARKS.values()];
const image = board.map((p) => apply(camera, p));

test("maps the camera view back to the board from an angle", () => {
  for (const n of [4, 5, 6]) {
    const m = findHomography(image.slice(0, n), board.slice(0, n))!;
    const [x, y] = apply(m, apply(camera, [40, -99]));
    expect(x).toBeCloseTo(40, 4);
    expect(y).toBeCloseTo(-99, 4);
  }
});

test("ignores one bad landmark, and gives up with too few", () => {
  const bad = image.map((p, i): Vec => (i === 2 ? [p[0] + 60, p[1] - 40] : p));
  const [x, y] = apply(findHomography(bad, board)!, apply(camera, [-60, 120]));
  expect(Math.hypot(x + 60, y - 120)).toBeLessThan(0.1);
  expect(findHomography(image.slice(0, 3), board.slice(0, 3))).toBeNull();
});
