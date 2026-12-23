import { expect, test } from "vitest";
import type { Dart } from "../src/board";
import { Game, type GameConfig } from "../src/game";

const d = (s: string): Dart => {
  if (s === "B") return { segment: 25, multiplier: 2 };
  const m = /^([DT]?)(\d+)$/.exec(s)!;
  return { segment: Number(m[2]), multiplier: m[1] === "D" ? 2 : m[1] === "T" ? 3 : 1 };
};
const make = (c: Partial<GameConfig> = {}) => new Game({ start: 101, players: ["A", "B"], doubleOut: true, first: 0, ...c });
const turn = (g: Game, s: string) => { s.split(" ").forEach((x) => g.add(d(x))); const o = g.outcome; g.endTurn(); return o; };
const left = (g: Game) => g.players().map((p) => p.remaining);

test("scores and alternates players", () => {
  const g = make({ start: 501 });
  expect(turn(g, "T20 T20 T20")).toBe("done");
  expect(g.turn.player).toBe(1);
  turn(g, "20 5 1");
  expect(left(g)).toEqual([321, 475]);
  expect(g.players()[0].average).toBe(180);
  expect(make({ start: 301 }).players()[0].remaining).toBe(301);
});

test("double out: needs a double, and leaving 1 busts", () => {
  const g = make({ players: ["A"] });
  turn(g, "T20 1 0"); // 40
  expect(turn(g, "20 20")).toBe("bust"); // zero without a double
  expect(left(g)).toEqual([40]);
  expect(turn(g, "20 19")).toBe("bust"); // leaves 1
  expect(turn(g, "T20")).toBe("bust"); // below zero
  expect(left(g)).toEqual([40]);
  g.add(d("D20"));
  expect(g.winner).toBe(0);
  expect(g.add(d("1"))).toBe(false);
});

test("the bull finishes, the outer bull does not", () => {
  const g = make({ players: ["A"] });
  turn(g, "20 20 11"); // 50
  g.add(d("25"));
  expect(turn(g, "25")).toBe("bust");
  g.add(d("B"));
  expect(g.winner).toBe(0);
});

test("straight out finishes on anything and allows leaving 1", () => {
  const g = make({ players: ["A"], doubleOut: false });
  expect(turn(g, "T20 20 20")).toBe("done");
  expect(left(g)).toEqual([1]);
  g.add(d("1"));
  expect(g.winner).toBe(0);
});

test("unseen darts are misses, and undo reopens the turn", () => {
  const g = make();
  g.add(d("20"));
  g.endTurn();
  expect(g.turns[0].darts).toHaveLength(3);
  g.undo();
  expect(g.turn).toMatchObject({ player: 0, darts: [d("20")] });
  g.undo();
  expect(left(g)).toEqual([101, 101]);
  g.undo();
  expect(g.turns).toHaveLength(1);
});

test("undo steps back into a full turn, and corrections can lift a bust or win", () => {
  const g = make();
  turn(g, "20 20 20");
  g.undo();
  expect(g.turn.darts).toHaveLength(2);
  g.endTurn(); turn(g, "1 1 1");
  g.add(d("T20"));
  g.add(d("1"));
  expect(g.outcome).toBe("bust");
  g.correct(0, d("20"));
  expect(g.outcome).toBe("open");
  g.correct(1, d("D20")); // 61-20-40 = 1
  expect(g.outcome).toBe("bust");
  g.correct(1, null);
  expect(g.turn.darts).toHaveLength(1);
});

test("a rematch swaps who starts", () => {
  expect(make().rematch().turn.player).toBe(1);
  expect(make({ players: ["A"] }).rematch().turn.player).toBe(0);
});

test("legs are counted from one game to the next", () => {
  const g = make({ start: 101 });
  g.add({ segment: 20, multiplier: 3 }); g.add({ segment: 1, multiplier: 1 }); g.add({ segment: 20, multiplier: 2 });
  expect(g.rematch().wins).toEqual([1, 0]);
});
