import { MISS, points, type Dart } from "./board";

export interface GameConfig {
  start: 101 | 301 | 501;
  players: string[];
  doubleOut: boolean;
  /** Index of the player who throws first. */
  first: number;
}

export interface Turn {
  player: number;
  darts: Dart[];
}

export type Outcome = "open" | "done" | "bust" | "win";

export interface PlayerState {
  name: string;
  remaining: number;
  thrown: number;
  average: number;
}

/** X01 rules. All scores are derived from the darts, so any correction just works. */
export class Game {
  readonly turns: Turn[];

  constructor(readonly config: GameConfig, turns?: Turn[], readonly wins: number[] = config.players.map(() => 0)) {
    this.turns = turns ?? [{ player: config.first, darts: [] }];
  }

  get turn(): Turn {
    return this.turns[this.turns.length - 1];
  }

  private judge(before: number, darts: Dart[]): { outcome: Outcome; after: number; used: number } {
    let left = before;
    for (let i = 0; i < darts.length; i++) {
      left -= points(darts[i]);
      const finish = !this.config.doubleOut || darts[i].multiplier === 2;
      if (left === 0 && finish) return { outcome: "win", after: 0, used: i + 1 };
      if (left <= 0 || (this.config.doubleOut && left === 1))
        return { outcome: "bust", after: before, used: i + 1 };
    }
    return { outcome: darts.length >= 3 ? "done" : "open", after: left, used: darts.length };
  }

  /** Score a player had before the given turn. */
  private before(turnIndex: number, player: number): number {
    let left: number = this.config.start;
    for (const t of this.turns.slice(0, turnIndex))
      if (t.player === player) left = this.judge(left, t.darts).after;
    return left;
  }

  get outcome(): Outcome {
    return this.judge(this.before(this.turns.length - 1, this.turn.player), this.turn.darts).outcome;
  }

  get winner(): number | null {
    return this.outcome === "win" ? this.turn.player : null;
  }

  /** Points scored this turn, 0 on a bust. */
  get turnTotal(): number {
    return this.outcome === "bust" ? 0 : this.turn.darts.reduce((s, d) => s + points(d), 0);
  }

  players(): PlayerState[] {
    return this.config.players.map((name, p) => {
      let remaining: number = this.config.start, thrown = 0;
      for (const t of this.turns) {
        if (t.player !== p) continue;
        const r = this.judge(remaining, t.darts);
        remaining = r.after;
        // A bust uses up the whole turn for averages.
        thrown += r.outcome === "bust" ? 3 : r.used;
      }
      return { name, remaining, thrown, average: thrown ? ((this.config.start - remaining) / thrown) * 3 : 0 };
    });
  }

  /** Adds a dart. Ignored once the turn is over. */
  add(dart: Dart): boolean {
    if (this.outcome !== "open") return false;
    this.turn.darts.push(dart);
    return true;
  }

  /** Replaces a dart in the current turn, or removes it when `dart` is null. */
  correct(index: number, dart: Dart | null): void {
    if (dart) this.turn.darts[index] = dart;
    else this.turn.darts.splice(index, 1);
  }

  /** Ends the turn, counting unseen darts as misses, and passes the throw. */
  endTurn(): void {
    if (this.winner !== null) return;
    while (this.outcome === "open") this.turn.darts.push({ ...MISS, auto: true });
    this.turns.push({ player: (this.turn.player + 1) % this.config.players.length, darts: [] });
  }

  /** Takes back the last dart; at the start of a turn, reopens the previous one. */
  undo(): void {
    if (this.turn.darts.length === 0) {
      if (this.turns.length === 1) return;
      this.turns.pop();
      const real = this.turn.darts.filter((d) => !d.auto);
      const hadAuto = real.length < this.turn.darts.length;
      this.turn.darts = real;
      if (hadAuto) return;
    }
    this.turn.darts.pop();
  }

  /** The next leg: someone else throws first, and the legs won so far are kept. */
  rematch(): Game {
    return new Game({ ...this.config, first: (this.config.first + 1) % this.config.players.length },
      undefined, this.wins.map((w, i) => w + +(i === this.winner)));
  }
}
