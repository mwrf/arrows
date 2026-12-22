import { expect, test } from "vitest";
import { label, points } from "../src/board";
import { callThrow, callTotal } from "../src/caller";
import { checkout } from "../src/checkout";

const out = (n: number, darts = 3, double = true) => checkout(n, darts, double)?.map(label).join(" ") ?? null;

test("every route adds up, ends on a double and uses the darts in hand", () => {
  const impossible = [];
  for (let n = 2; n <= 180; n++) {
    const r = checkout(n, 3, true);
    if (!r) { impossible.push(n); continue; }
    expect(r.reduce((s, d) => s + points(d), 0)).toBe(n);
    expect(r[r.length - 1].multiplier).toBe(2);
    expect(r.length).toBeLessThanOrEqual(3);
  }
  // The well-known numbers with no three-dart finish.
  expect(impossible).toEqual([159, 162, 163, 165, 166, 168, 169, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180]);
});

test("the usual routes are chosen", () => {
  expect(out(170)).toBe("T20 T20 Bull");
  expect(out(167)).toBe("T20 T19 Bull");
  expect(out(160)).toBe("T20 T20 D20");
  expect(out(100)).toBe("T20 D20");
  expect(out(96)).toBe("T20 D18");
  expect(out(81)).toBe("T19 D12");
  expect(out(60)).toBe("20 D20");
  expect(out(50)).toBe("18 D16");
  expect(out(40)).toBe("D20");
  expect(out(3)).toBe("1 D1");
});

test("fewer darts in hand change or rule out the finish", () => {
  expect(out(50, 1)).toBe("Bull");
  expect(out(100, 1)).toBe(null);
  expect(out(170, 2)).toBe(null);
  expect(out(1)).toBe(null);
  expect(out(0)).toBe(null);
});

test("any dart can finish when doubles are not needed", () => {
  expect(out(1, 3, false)).toBe("1");
  expect(out(20, 1, false)).toBe("20");
  expect(out(180, 3, false)).toBe("T20 T20 T20");
});

test("calls", () => {
  const say = (n: number) => callTotal(n).map((c) => c.text).join(" ");
  expect(say(180)).toBe("One hundred and eighty!");
  expect(say(45)).toBe("forty five");
  expect(say(0)).toBe("No score");
  expect(callThrow("Ann", 96, true, false)[0].text).toBe("Ann, you require 96");
});
