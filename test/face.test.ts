import { expect, test } from "vitest";
import { label, NUMBERS } from "../src/board";
import { hit, touchBoard } from "../src/face";

test("the board to tap offers every score once", () => {
  const all = [...touchBoard([]).matchAll(/data-hit="(\w+)" role/g)].map((m) => label(hit(m[1])));
  expect(new Set(all).size).toBe(62);
  expect(all).toHaveLength(62);
  for (const n of NUMBERS) expect(all).toEqual(expect.arrayContaining([String(n), `D${n}`, `T${n}`]));
  expect(all).toEqual(expect.arrayContaining(["25", "Bull"]));
});
