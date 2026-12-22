import type { Vec } from "./board";

export interface DartSighting {
  pos: Vec; // board mm
  confidence: number;
  /** The picture itself changed here since the last counted dart. */
  changed: boolean;
}

export interface TrackerFrame {
  time: number; // ms
  /** Something is covering the board. */
  blocked: boolean;
  /** Nothing is moving. */
  still: boolean;
  darts: DartSighting[];
}

export type TrackerEvent =
  | { type: "dart"; pos: Vec }
  /** The darts were pulled out, or a turn of misses was walked up to. */
  | { type: "collected" }
  /** The board is empty and the next turn can start. */
  | { type: "ready" };

const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const SEEN = 0.25; // lowest confidence for a new dart
const FAINT = 0.12; // enough to say a dart we know about is still there
const EXTRA = 0.45; // a second dart arriving in the same instant
const STRONG = 0.6; // enough without any change in the picture
const SAME = 8; // mm: the same dart seen again
const DUPLICATE = 12; // mm: too close to be a second dart without its own throw
const NUDGE = 25; // mm: how far a dart may be knocked by another
const CONFIRM = 4; // frames, one of each framing
const CONFIRM_UNCHANGED = 8;
const CLEAR = 4;
const CLEAR_UNBLOCKED = 12;
const ZERO_TURN_AGE = 8000; // ms
const ZERO_TURN_BLOCK = 1500;

interface Candidate {
  pos: Vec;
  hits: number;
  misses: number;
  confidence: number;
  changed: boolean;
}

/** Turns noisy per-frame sightings into darts landing and turns ending. */
export class Tracker {
  private state: "clearing" | "armed" = "clearing";
  private darts: Vec[] = [];
  private candidates: Candidate[] = [];
  private needBlock = false;
  private turnStart = 0;
  private emptyRun = 0;
  private goneRun = 0;
  private presentRun = 0;
  private blockRun = 0;
  private blockStart = 0;
  private walkedUp: { start: number; length: number } | null = null;
  private manual = false;
  /** Darts that could be seen before the view was blocked; others prove nothing by their absence. */
  private inView: boolean[] = [];

  get hasDarts(): boolean {
    return this.darts.length > 0;
  }

  get waitingForClear(): boolean {
    return this.state === "clearing";
  }

  /** Stop counting until the darts have been pulled out. */
  finishTurn(needBlock = true): void {
    if (this.state === "clearing") return;
    this.state = "clearing";
    this.needBlock = needBlock;
    this.walkedUp = null;
    this.clearRuns();
  }

  /** The turn was reopened by a correction: carry on counting. */
  resumeTurn(): void {
    this.state = "armed";
    this.walkedUp = null;
    this.clearRuns();
  }

  /** Someone entered a dart by hand: do not find it again later. */
  dartAddedByHand(): void {
    this.manual = true;
  }

  private clearRuns() {
    this.candidates = [];
    this.emptyRun = this.goneRun = this.presentRun = this.blockRun = 0;
  }

  update(f: TrackerFrame): TrackerEvent[] {
    if (f.blocked) {
      if (this.blockRun === 0) this.blockStart = f.time;
      this.blockRun++;
      this.candidates = [];
      this.emptyRun = this.goneRun = this.presentRun = 0;
      if (this.blockRun >= 2) {
        const start = this.walkedUp?.start ?? this.blockStart;
        const length = Math.max(this.walkedUp?.length ?? 0, f.time - this.blockStart);
        this.walkedUp = { start, length };
      }
      return [];
    }
    this.blockRun = 0;
    if (!f.still) return [];

    const known = this.darts.map((d) => f.darts.some((s) => s.confidence >= FAINT && dist(s.pos, d) < DUPLICATE));
    const empty = !known.includes(true) && !f.darts.some((s) => s.confidence >= SEEN);
    this.emptyRun = empty ? this.emptyRun + 1 : 0;

    if (this.state === "clearing") {
      const enough = this.needBlock && !this.walkedUp ? CLEAR_UNBLOCKED : CLEAR;
      if (this.emptyRun < enough) return [];
      this.state = "armed";
      this.darts = [];
      this.walkedUp = null;
      this.manual = false;
      this.turnStart = f.time;
      this.clearRuns();
      return [{ type: "ready" }];
    }

    if (this.walkedUp) {
      const { start, length } = this.walkedUp;
      if (this.darts.length) {
        const allThere = known.every((k, i) => k || !this.inView[i]) && !empty;
        this.goneRun = allThere ? 0 : this.goneRun + 1;
        this.presentRun = allThere ? this.presentRun + 1 : 0;
        if (this.goneRun >= CLEAR) {
          this.finishTurn(false);
          return [{ type: "collected" }];
        }
        if (this.presentRun >= CONFIRM) this.walkedUp = null; // just passing by
        return [];
      }
      if (this.emptyRun >= CLEAR) {
        this.walkedUp = null;
        if (this.manual || (length >= ZERO_TURN_BLOCK && start - this.turnStart >= ZERO_TURN_AGE)) {
          this.finishTurn(false);
          return [{ type: "collected" }];
        }
      } else if (!empty) this.walkedUp = null;
      else return [];
    }

    this.inView = known;
    return this.findNewDarts(f.darts);
  }

  private findNewDarts(sightings: DartSighting[]): TrackerEvent[] {
    // Pair each known dart with its nearest sighting, closest pairs first.
    const pairs = this.darts
      .flatMap((d, i) => sightings.map((s, j) => ({ i, j, d: dist(d, s.pos) })))
      .filter((p) => p.d < SAME)
      .sort((a, b) => a.d - b.d);
    const usedDart = new Set<number>(), usedSighting = new Set<number>();
    for (const { i, j } of pairs) {
      if (usedDart.has(i) || usedSighting.has(j)) continue;
      usedDart.add(i);
      usedSighting.add(j);
    }
    const fresh = sightings.filter((s, j) => !usedSighting.has(j) && s.confidence >= SEEN);

    // Follow each unexplained sighting over several frames.
    const matched = new Set<Candidate>();
    for (const s of [...fresh].sort((a, b) => b.confidence - a.confidence)) {
      const near = this.candidates
        .filter((c) => !matched.has(c) && dist(c.pos, s.pos) < SAME)
        .sort((a, b) => dist(a.pos, s.pos) - dist(b.pos, s.pos))[0];
      if (near) {
        const k = 1 / (near.hits + 1);
        near.pos = [near.pos[0] + (s.pos[0] - near.pos[0]) * k, near.pos[1] + (s.pos[1] - near.pos[1]) * k];
        near.confidence += (s.confidence - near.confidence) * k;
        near.hits++;
        near.changed ||= s.changed;
        matched.add(near);
      } else {
        const c = { pos: s.pos, hits: 1, misses: 0, confidence: s.confidence, changed: s.changed };
        this.candidates.push(c);
        matched.add(c);
      }
    }
    for (const c of this.candidates) if (!matched.has(c)) c.misses++;
    this.candidates = this.candidates.filter((c) => c.misses < 2 || c.misses < c.hits);

    const believable = (c: Candidate) =>
      c.changed
        ? c.hits >= CONFIRM
        : !this.manual && c.hits >= CONFIRM_UNCHANGED && c.confidence >= STRONG &&
          this.darts.every((d) => dist(d, c.pos) > DUPLICATE);
    if (!this.candidates.some(believable)) return [];

    // Something landed. Settle everything that appeared with it in one go.
    let arrivals = this.candidates
      .filter((c) => believable(c) || (c.changed && c.hits >= 2))
      .sort((a, b) => b.confidence - a.confidence);
    this.candidates = [];

    // A throw adds one dart, so if there are more new positions than that and a
    // known dart has vanished, it was knocked rather than thrown again.
    this.darts.forEach((d, i) => {
      if (usedDart.has(i) || arrivals.length < 2) return;
      const moved = arrivals
        .filter((c) => dist(c.pos, d) < NUDGE)
        .sort((a, b) => dist(a.pos, d) - dist(b.pos, d))[0];
      if (!moved) return;
      this.darts[i] = moved.pos;
      arrivals = arrivals.filter((c) => c !== moved);
    });

    const events: TrackerEvent[] = [];
    arrivals.forEach((c, i) => {
      if (i > 0 && (c.confidence < EXTRA || this.darts.some((d) => dist(d, c.pos) < DUPLICATE))) return;
      this.darts.push(c.pos);
      events.push({ type: "dart", pos: c.pos });
    });
    return events;
  }
}
