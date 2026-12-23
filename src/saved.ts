import type { GameConfig, Turn } from "./game";

/** What this phone remembers between visits. Nothing here is ever sent anywhere. */
export interface Saved {
  start?: GameConfig["start"];
  doubleOut?: boolean;
  count?: number;
  names?: string[];
  muted?: boolean;
  /** A game that was left unfinished. */
  game?: { config: GameConfig; turns: Turn[]; wins: number[]; byHand: boolean } | null;
}

const KEY = "arrows";

export function load(): Saved {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch { return {}; }
}

export function save(change: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...load(), ...change }));
  } catch { /* private browsing: play still works */ }
}
