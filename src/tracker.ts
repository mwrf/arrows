import { DOUBLE_OUTER, type Vec } from "./board";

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
  /** True if the picture here is just as it was when the last dart was counted. */
  unchanged?: (pos: Vec) => boolean;
}

export type TrackerEvent =
  | { type: "dart"; pos: Vec }
  /** A longer look at the dart that was counted at `from`, the `index`th of this turn. */
  | { type: "settled"; index: number; from: Vec; pos: Vec }
  /** The darts were pulled out, or a turn of misses was walked up to. */
  | { type: "collected" }
  /** The board is empty and the next turn can start. */
  | { type: "ready" };

const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Confident sightings are the accurate ones, so they count for more. */
function average(a: { pos: Vec; weight: number }, s: DartSighting): void {
  const w = s.confidence ** 2;
  a.weight += w;
  a.pos = [a.pos[0] + ((s.pos[0] - a.pos[0]) * w) / a.weight, a.pos[1] + ((s.pos[1] - a.pos[1]) * w) / a.weight];
}

const SEEN = 0.25; // lowest confidence for a new dart
const WEAK = 0.13; // a new dart the detector is unsure of: counts if the picture changed there and it stays
const FAINT = 0.12; // enough to say a dart we know about is still there
const EXTRA = 0.45; // a second dart arriving in the same instant
const STRONG = 0.6; // enough without any change in the picture
const SAME = 8; // mm: the same dart seen again
const DUPLICATE = 12; // mm: too close to be a second dart without its own throw
const NUDGE = 25; // mm: how far a dart may be knocked by another
const CONFIRM = 4; // frames, one of each framing
const CONFIRM_UNCHANGED = 8;
const CONFIRM_WEAK = 8;
const EARLIER = 3; // frames: long enough before another dart to be a throw of its own
const SETTLED = 16; // sightings: four of each framing
const CLEAR = 4;
const GONE_UNCHANGED = 12; // frames to believe a dart is gone when the picture says otherwise
const HOLD = 5; // frames: a shorter interruption does not start the count of a new dart again
const APART = 40; // mm: closer than this, two darts must be seen together to count as two
const CLEAR_UNBLOCKED = 12;
const LEFTOVER = 0.45; // weaker sightings, away from the turn's darts, do not keep the board from being clear
const GIVE_UP_CLEAR = 5000; // ms after the darts are gone
const OFF_BOARD = DOUBLE_OUTER + 4; // mm: numbers and wall fittings out here can look like darts
const ZERO_TURN_AGE = 8000; // ms
const ZERO_TURN_BLOCK = 1500;

interface Candidate {
  pos: Vec;
  /** Frame it was first seen in. */
  since: number;
  /** Frames it was seen in. */
  frames: Set<number>;
  hits: number;
  misses: number;
  confidence: number;
  /** Sum of the squares of the confidences, by which its position is averaged. */
  weight: number;
  changed: boolean;
}

/** Turns noisy per-frame sightings into darts landing and turns ending. */
export class Tracker {
  private state: "clearing" | "armed" = "clearing";
  private darts: Vec[] = [];
  /** Frames each of them was seen in. */
  private dartFrames: Set<number>[] = [];
  /** Their positions, still being averaged. */
  private better: { pos: Vec; weight: number; hits: number }[] = [];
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
  private clearSince: number | null = null;
  /** Things that look like darts but were there when the turn began. */
  private fixtures: Vec[] = [];
  private frame = 0;
  /** Every spot where a dart was suspected this turn. */
  private spots: { pos: Vec; frames: number; changed: number; confidence: number }[] = [];
  private turnFrames = 0;
  /** For the logs, when a turn ends short: [x, y, frames seen, of which changed, average confidence %]. */
  lastTurn: { frames: number; spots: number[][] } = { frames: 0, spots: [] };
  /** Darts that could be seen before the view was blocked; others prove nothing by their absence. */
  private inView: boolean[] = [];

  get hasDarts(): boolean {
    return this.darts.length > 0;
  }

  /** How many darts are being kept track of, for the logs. */
  get count(): number {
    return this.darts.length;
  }

  /** Seen but not counted yet, for the logs: x, y, frames seen, frames missed, confidence, picture changed. */
  get pending(): number[][] {
    return this.candidates.map((c) =>
      [Math.round(c.pos[0]), Math.round(c.pos[1]), c.hits, c.misses, Math.round(c.confidence * 100), +c.changed]);
  }

  /** The same, for what was still uncounted when the view was last blocked. */
  uncounted: number[][] = [];

  get waitingForClear(): boolean {
    return this.state === "clearing";
  }

  /** Stop counting until the darts have been pulled out. */
  finishTurn(needBlock = true): void {
    if (this.state === "clearing") return;
    this.state = "clearing";
    this.needBlock = needBlock;
    this.walkedUp = null;
    this.clearSince = null;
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
      if (this.blockRun >= HOLD && this.candidates.length) {
        this.uncounted = this.pending;
        this.candidates = [];
      }
      this.emptyRun = this.goneRun = this.presentRun = 0;
      if (this.blockRun >= 2) {
        const start = this.walkedUp?.start ?? this.blockStart;
        const length = Math.max(this.walkedUp?.length ?? 0, f.time - this.blockStart);
        this.walkedUp = { start, length };
      }
      return [];
    }
    this.blockRun = 0;
    this.frame++;
    if (this.state === "armed") this.remember(f.darts);
    if (!f.still) return [];
    const darts = f.darts.filter((s) =>
      (Math.hypot(...s.pos) <= OFF_BOARD || s.confidence >= EXTRA) &&
      (s.changed || !this.fixtures.some((x) => dist(x, s.pos) < SAME)));

    // The detector may place a dart it is unsure of a little way off, so ask the picture too.
    const unchanged = this.darts.map((d) => !!f.unchanged?.(d));
    const known = this.darts.map((d, i) =>
      darts.some((s) => s.confidence >= FAINT && dist(s.pos, d) < (unchanged[i] ? NUDGE : DUPLICATE)));
    const empty = !known.includes(true) &&
      !darts.some((s) => s.confidence >= (this.state === "clearing" ? LEFTOVER : SEEN));
    this.emptyRun = empty ? this.emptyRun + 1 : 0;

    if (this.state === "clearing") {
      const enough = this.needBlock && !this.walkedUp ? CLEAR_UNBLOCKED : CLEAR;
      // Whatever is still seen long after this turn's darts were taken out is not one of them.
      if (known.includes(true) || (this.needBlock && !this.walkedUp)) this.clearSince = null;
      else this.clearSince ??= f.time;
      const waited = this.clearSince !== null && f.time - this.clearSince >= GIVE_UP_CLEAR;
      if (this.emptyRun < enough && !waited) return [];
      this.startTurn(f);
      return [{ type: "ready" }];
    }

    if (this.walkedUp) {
      const { start, length } = this.walkedUp;
      if (this.darts.length) {
        const allThere = known.every((k, i) => k || !this.inView[i]) && !empty;
        this.goneRun = allThere ? 0 : this.goneRun + 1;
        this.presentRun = allThere ? this.presentRun + 1 : 0;
        const doubtful = known.some((k, i) => !k && unchanged[i]);
        if (this.goneRun >= (doubtful ? GONE_UNCHANGED : CLEAR)) {
          return this.collected(f);
        }
        if (this.presentRun >= CONFIRM) this.walkedUp = null; // just passing by
        return [];
      }
      if (this.emptyRun >= CLEAR) {
        this.walkedUp = null;
        if (this.manual || (length >= ZERO_TURN_BLOCK && start - this.turnStart >= ZERO_TURN_AGE)) {
          return this.collected(f);
        }
      } else if (!empty) this.walkedUp = null;
      else return [];
    }

    this.inView = this.darts.map((d) => darts.some((s) => s.confidence >= SEEN && dist(s.pos, d) < DUPLICATE));
    return this.findNewDarts(darts);
  }

  /** The darts are out. If the board is plainly empty the next turn starts at once, as the next dart may come quickly. */
  private collected(f: TrackerFrame): TrackerEvent[] {
    const clear = this.emptyRun >= CLEAR;
    this.lastTurn = {
      frames: this.turnFrames,
      spots: [...this.spots].sort((a, b) => b.frames - a.frames).slice(0, 10).map((s) =>
        [Math.round(s.pos[0]), Math.round(s.pos[1]), s.frames, s.changed, Math.round(s.confidence * 100)]),
    };
    this.finishTurn(false);
    if (!clear) return [{ type: "collected" }];
    this.startTurn(f);
    return [{ type: "collected" }, { type: "ready" }];
  }

  private remember(sightings: DartSighting[]): void {
    this.turnFrames++;
    for (const s of sightings) {
      const spot = this.spots.find((x) => dist(x.pos, s.pos) < SAME);
      if (!spot) {
        this.spots.push({ pos: s.pos, frames: 1, changed: +s.changed, confidence: s.confidence });
        continue;
      }
      spot.frames++;
      spot.changed += +s.changed;
      spot.confidence += (s.confidence - spot.confidence) / spot.frames;
    }
  }

  private startTurn(f: TrackerFrame): void {
    this.spots = [];
    this.turnFrames = 0;
    this.fixtures = f.darts.map((s) => s.pos);
    this.clearSince = null;
    this.state = "armed";
    this.darts = [];
    this.dartFrames = [];
    this.better = [];
    this.walkedUp = null;
    this.manual = false;
    this.turnStart = f.time;
    this.clearRuns();
  }

  private findNewDarts(sightings: DartSighting[]): TrackerEvent[] {
    // Pair each known dart with its nearest sighting, closest pairs first.
    const pairs = this.darts
      .flatMap((d, i) => sightings.map((s, j) => ({ i, j, d: dist(d, s.pos) })))
      .filter((p) => p.d < SAME)
      .sort((a, b) => a.d - b.d);
    const settled: TrackerEvent[] = [];
    const usedDart = new Set<number>(), usedSighting = new Set<number>();
    for (const { i, j } of pairs) {
      if (usedDart.has(i) || usedSighting.has(j)) continue;
      usedDart.add(i);
      this.dartFrames[i].add(this.frame);
      usedSighting.add(j);
      const b = this.better[i];
      average(b, sightings[j]);
      if (++b.hits === SETTLED) settled.push({ type: "settled", index: i, from: this.darts[i], pos: b.pos });
    }
    const fresh = sightings.filter((s, j) => !usedSighting.has(j) && s.confidence >= (s.changed || this.candidates.some((c) => c.changed && dist(c.pos, s.pos) < SAME) ? WEAK : SEEN));

    // Follow each unexplained sighting over several frames.
    const matched = new Set<Candidate>();
    for (const s of [...fresh].sort((a, b) => b.confidence - a.confidence)) {
      const near = this.candidates
        .filter((c) => !matched.has(c) && dist(c.pos, s.pos) < SAME)
        .sort((a, b) => dist(a.pos, s.pos) - dist(b.pos, s.pos))[0];
      if (near) {
        average(near, s);
        near.confidence += (s.confidence - near.confidence) / (near.hits + 1);
        near.hits++;
        near.frames.add(this.frame);
        near.changed ||= s.changed;
        matched.add(near);
      } else {
        const c = { pos: s.pos, since: this.frame, frames: new Set([this.frame]), hits: 1, misses: 0, confidence: s.confidence, weight: s.confidence ** 2, changed: s.changed };
        this.candidates.push(c);
        matched.add(c);
      }
    }
    for (const c of this.candidates) if (!matched.has(c)) c.misses++;
    this.candidates = this.candidates.filter((c) => c.misses < 3 || c.misses < c.hits * 2);

    const believable = (c: Candidate) =>
      c.changed
        ? c.hits >= (c.confidence >= SEEN ? CONFIRM : CONFIRM_WEAK)
        : !this.manual && c.hits >= CONFIRM_UNCHANGED && c.confidence >= EXTRA &&
          this.darts.every((d) => dist(d, c.pos) > (c.confidence >= STRONG ? DUPLICATE : NUDGE));
    if (!this.candidates.some(believable)) return settled;

    // Something landed. Settle everything that appeared with it in one go.
    const landed = this.candidates.filter(believable).sort((a, b) => b.confidence - a.confidence)[0];
    let arrivals = this.candidates
      .filter((c) => believable(c) || (c.changed && c.hits >= 2))
      .sort((a, b) => b.confidence - a.confidence); // a weak one beside a strong one is its flight
    // Keep following a dart that has only just landed, as it will not look new once this
    // one is counted, and one that was there well before and is slow to be confirmed.
    this.candidates = this.candidates.filter((c) => c.changed && !believable(c) && (
      (c.hits === 1 && c.misses === 0 && c.confidence >= SEEN) ||
      (c.confidence < EXTRA && c.hits >= 2 && landed.since - c.since >= EARLIER && dist(c.pos, landed.pos) >= DUPLICATE)));

    // A throw adds one dart, so if there are more new positions than that and a
    // known dart has vanished, it was knocked rather than thrown again.
    this.darts.forEach((d, i) => {
      if (usedDart.has(i) || arrivals.length < 2) return;
      const moved = arrivals
        .filter((c) => dist(c.pos, d) < NUDGE)
        .sort((a, b) => dist(a.pos, d) - dist(b.pos, d))[0];
      if (!moved) return;
      this.darts[i] = moved.pos;
      this.better[i] = { pos: moved.pos, weight: moved.weight, hits: SETTLED }; // it scores where it landed
      arrivals = arrivals.filter((c) => c !== moved);
    });

    const events = settled;
    arrivals.forEach((c, i) => {
      if (i > 0 && (c.confidence < EXTRA || this.darts.some((d) => dist(d, c.pos) < DUPLICATE))) return;
      // One dart can be placed now here, now there. Two darts show up together.
      if (c.confidence < STRONG && this.darts.some((d, j) =>
        dist(d, c.pos) < APART && ![...c.frames].some((n) => this.dartFrames[j].has(n)))) return;
      this.darts.push(c.pos);
      this.dartFrames.push(c.frames);
      this.better.push({ pos: c.pos, weight: c.weight, hits: c.hits });
      events.push({ type: "dart", pos: c.pos });
    });
    return events;
  }
}
