import { BOARD_RADIUS, LANDMARKS, type Vec } from "./board";
import { apply, findHomography, invert, type Mat3 } from "./homography";

export interface Landmark { cls: number; pos: Vec; confidence: number }
export interface Crop { x: number; y: number; size: number }

export const ENOUGH = 4; // landmarks needed to place the board
const MIN_CONFIDENCE = 0.35;
const STEADY = 0.012; // fraction of the crop a landmark may wander

/** The landmarks seen well enough to trust. */
export const clear = (landmarks: Landmark[]) => landmarks.filter((l) => l.confidence >= MIN_CONFIDENCE);

/** Finds the board from its landmarks, holds that position, and notices if the phone moves. */
export class Calibration {
  /** Camera pixels to board mm, once locked. */
  toBoard: Mat3 | null = null;
  toCamera: Mat3 | null = null;
  private history: Map<number, Vec>[] = [];

  /** How many landmarks are where they should be, out of six. */
  visible(landmarks: Landmark[], crop: Crop): number {
    return this.toCamera
      ? landmarks.filter((l) => l.confidence >= 0.3 && this.offset(l) < STEADY * 2 * crop.size).length
      : 0;
  }

  private offset(l: Landmark): number {
    const [x, y] = apply(this.toCamera!, LANDMARKS.get(l.cls)!);
    return Math.hypot(l.pos[0] - x, l.pos[1] - y);
  }

  /**
   * Returns true when a new position is adopted, averaged over `frames`. With `force`, re-measures even
   * though the current position still looks right.
   */
  update(landmarks: Landmark[], crop: Crop, frames: number, force = false): boolean {
    const good = clear(landmarks);
    if (!force && this.toBoard && good.filter((l) => this.offset(l) < STEADY * crop.size).length >= good.length - 1) {
      this.history = [];
      return false;
    }
    if (good.length < ENOUGH) {
      this.history = [];
      return false;
    }
    const seen = new Map(good.map((l) => [l.cls, l.pos]));
    const previous = this.history[this.history.length - 1];
    if (previous)
      for (const [cls, p] of seen) {
        const q = previous.get(cls);
        if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) > STEADY * crop.size) {
          this.history = [];
          break;
        }
      }
    this.history.push(seen);
    if (this.history.length < frames) return false;

    const mean = new Map<number, Vec>();
    for (const cls of LANDMARKS.keys()) {
      const ps = this.history.map((h) => h.get(cls)).filter((p) => p !== undefined);
      if (ps.length * 2 < frames) continue;
      mean.set(cls, [
        ps.reduce((s, p) => s + p[0], 0) / ps.length,
        ps.reduce((s, p) => s + p[1], 0) / ps.length,
      ]);
    }
    this.history = [];
    const m = findHomography([...mean.values()], [...mean.keys()].map((c) => LANDMARKS.get(c)!));
    if (!m) return false;
    this.toBoard = m;
    this.toCamera = invert(m);
    return true;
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
