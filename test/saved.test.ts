import { beforeEach, expect, test, vi } from "vitest";
import { load, save } from "../src/saved";

let kept: Record<string, string>;
beforeEach(() => {
  kept = {};
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } });
});
const config = { start: 501 as const, players: ["A", "B"], doubleOut: true, first: 0 };

test("keeps a game, and changes one thing without losing the rest", () => {
  save({ names: ["A", "B"], game: { config, turns: [{ player: 0, darts: [] }], wins: [1, 0], byHand: true } });
  save({ muted: true });
  expect(load()).toMatchObject({ muted: true, names: ["A", "B"], game: { wins: [1, 0] } });
});

test("a damaged or foreign game is dropped, and the rest kept", () => {
  for (const game of [{}, { config }, { config, turns: [], wins: [0, 0] }, { config, turns: [{ player: 7, darts: [] }], wins: [0, 0] }, 5]) {
    kept.arrows = JSON.stringify({ count: 2, game });
    expect(load()).toEqual({ count: 2 });
  }
  kept.arrows = "nonsense{";
  expect(load()).toEqual({});
});
