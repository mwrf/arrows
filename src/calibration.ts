import { BOARD_RADIUS, LANDMARKS, type Vec } from "./board";
import { apply, findHomography, fitAffine, invert, type Mat3 } from "./homography";

export interface Landmark { cls: number; pos: Vec; confidence: number }
export interface Crop { x: number; y: number; size: number }

export const ENOUGH = 3; // clear landmarks needed to place the board roughly
const CLEAR = 0.35;
const FAINT = 0.12; // enough when the landmark is just where it should be
const STEADY = 0.012; // fraction of the crop a landmark may wander
const EXPECTED = 0.07; // fraction of the crop: how far off the rough position may be

/** The landmarks seen well enough to trust without knowing where the board is. */
export const clear = (landmarks: Landmark[]) => landmarks.filter((l) => l.confidence >= CLEAR);

/** Finds the board from its landmarks, holds that position, and notices if the phone moves. */
export class Calibration {
  /** Camera pixels to board mm: rough after `locate`, exact after `measure`. */
  toBoard: Mat3 | null = null;
  toCamera: Mat3 | null = null;
  private history: Map<number, Vec>[] = [];
  /** How many landmarks the exact position came from. */
  private used = 6;

  /** True if enough landmarks are where they should be for the board to be in plain sight. */
  visible(landmarks: Landmark[], crop: Crop): boolean {
    if (!this.toCamera) return false;
    const there = landmarks.filter((l) => l.confidence >= FAINT && this.offset(l) < STEADY * 2 * crop.size).length;
    return there >= Math.max(3, this.used - 2);
  }

  private offset(l: Landmark): number {
    const [x, y] = apply(this.toCamera!, LANDMARKS.get(l.cls)!);
    return Math.hypot(l.pos[0] - x, l.pos[1] - y);
  }

  /** Board numbers whose landmark has not been seen while measuring. */
  missing(): number[] {
    return [...LANDMARKS.keys()].filter((cls) => !this.history.some((h) => h.has(cls)));
  }

  /** Starts a measurement from nothing. */
  restart(): void {
    this.history = [];
  }

  /**
   * Places the board roughly, once `frames` pictures in a row agree. Straight
   * scaling and skew only: working out perspective from a few landmarks, some
   * of them close together, can put the far side of the board well out.
   */
  locate(landmarks: Landmark[], crop: Crop, frames: number, atLeast = ENOUGH): boolean {
    const seen = new Map(clear(landmarks).map((l) => [l.cls, l.pos]));
    const previous = this.history[this.history.length - 1];
    if (seen.size < atLeast) {
      this.history = [];
      return false;
    }
    if (previous && [...seen].some(([cls, p]) => moved(p, previous.get(cls), crop))) this.history = [];
    this.history.push(seen);
    if (this.history.length < frames) return false;
    const mean = this.average(frames / 2);
    this.history = [];
    const m = mean.size >= 3 && fitAffine([...mean.keys()].map((c) => LANDMARKS.get(c)!), [...mean.values()]);
    if (!m) return false;
    this.toCamera = m;
    this.toBoard = invert(m);
    return true;
  }

  /** True once the phone or board has clearly moved, with the new position adopted roughly. */
  relocate(landmarks: Landmark[], crop: Crop, frames: number, atLeast: number): boolean {
    const good = clear(landmarks);
    if (good.filter((l) => this.offset(l) < STEADY * crop.size).length >= good.length - 1) {
      this.history = [];
      return false;
    }
    return this.locate(landmarks, crop, frames, atLeast);
  }

  /**
   * Measures the board exactly from a rough position. Not every landmark has to
   * show in every picture. Four will do only when `settle` is set, because
   * a fifth shows whether they agree.
   */
  measure(landmarks: Landmark[], crop: Crop, frames: number, settle: boolean): boolean {
    const seen = new Map(landmarks
      .filter((l) => l.confidence >= FAINT && this.offset(l) < EXPECTED * crop.size)
      .map((l) => [l.cls, l.pos]));
    const compared = [...seen].filter(([cls]) => this.lastSeen(cls));
    const shifted = compared.filter(([cls, p]) => moved(p, this.lastSeen(cls), crop));
    if (shifted.length * 2 > compared.length) this.history = []; // everything moved: start again
    else shifted.forEach(([cls]) => seen.delete(cls)); // one stray
    this.history.push(seen);
    if (this.history.length < frames) return false;

    const mean = this.average(3);
    if (mean.size < (settle ? 4 : 5)) return false;
    const m = findHomography([...mean.values()], [...mean.keys()].map((c) => LANDMARKS.get(c)!));
    if (!m) return false;
    this.history = [];
    this.used = mean.size;
    this.toBoard = m;
    this.toCamera = invert(m);
    return true;
  }

  private lastSeen(cls: number): Vec | undefined {
    for (let i = this.history.length - 1; i >= 0; i--) {
      const p = this.history[i].get(cls);
      if (p) return p;
    }
  }

  /** Average position of each landmark seen at least `times`. */
  private average(times: number): Map<number, Vec> {
    const mean = new Map<number, Vec>();
    for (const cls of LANDMARKS.keys()) {
      const ps = this.history.map((h) => h.get(cls)).filter((p) => p !== undefined);
      if (ps.length < times) continue;
      mean.set(cls, [
        ps.reduce((s, p) => s + p[0], 0) / ps.length,
        ps.reduce((s, p) => s + p[1], 0) / ps.length,
      ]);
    }
    return mean;
  }

  /** Square around the whole board, which is how the detector was trained. */
  boardCrop(width: number, height: number): Crop {
    const rim = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * 2 * Math.PI;
      return apply(this.toCamera!, [BOARD_RADIUS * Math.cos(a), BOARD_RADIUS * Math.sin(a)]);
    });
    const xs = rim.map((p) => p[0]), ys = rim.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const size = Math.min(Math.max(x1 - x0, y1 - y0) * 1.02, Math.max(width, height));
    return { x: (x0 + x1 - size) / 2, y: (y0 + y1 - size) / 2, size };
  }
}

const moved = (p: Vec, q: Vec | undefined, crop: Crop) =>
  !!q && Math.hypot(p[0] - q[0], p[1] - q[1]) > STEADY * crop.size;
