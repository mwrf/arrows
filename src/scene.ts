import type { Vec } from "./board";

/**
 * Compares small greyscale pictures of the board, giving evidence that is
 * independent of the detector: is anything moving, and what has changed since
 * the last dart was counted?
 */
export const GRID = 100;
const PIXEL_CHANGE = 22;
/** Camera noise moves a cell by about 1, so this is still a real change. */
const DARK_CHANGE = 5;

/** Averages a square RGBA image down to a GRID x GRID greyscale one. */
export function toGrid(rgba: Uint8ClampedArray, size: number): Float32Array {
  const cell = Math.floor(size / GRID);
  const out = new Float32Array(GRID * GRID);
  for (let gy = 0; gy < GRID; gy++)
    for (let gx = 0; gx < GRID; gx++) {
      let sum = 0;
      for (let y = 0; y < cell; y += 2)
        for (let x = 0; x < cell; x += 2) {
          const i = ((gy * cell + y) * size + gx * cell + x) * 4;
          sum += rgba[i] * 0.3 + rgba[i + 1] * 0.59 + rgba[i + 2] * 0.11;
        }
      out[gy * GRID + gx] = sum / Math.ceil(cell / 2) ** 2;
    }
  return out;
}

/** Marks changed cells, ignoring an overall brightness shift. */
function compare(a: Float32Array, b: Float32Array): Uint8Array {
  let shift = 0;
  for (let i = 0; i < a.length; i++) shift += a[i] - b[i];
  shift /= a.length;
  return Uint8Array.from(a, (v, i) => (Math.abs(v - b[i] - shift) > PIXEL_CHANGE ? 1 : 0));
}

/**
 * Marks cells where something may have landed. A dart alters a black segment, or
 * a badly lit one, far less than a bright one, so the darker the cell the
 * smaller the change that counts. Shadows and exposure scale with brightness
 * too, so the overall change is taken out as a ratio.
 */
function compareLocal(a: Float32Array, b: Float32Array): Uint8Array {
  let sumA = 0, sumB = 0;
  for (let i = 0; i < a.length; i++) { sumA += a[i]; sumB += b[i]; }
  const gain = sumB ? sumA / sumB : 1;
  return Uint8Array.from(a, (v, i) => {
    const was = b[i] * gain;
    return Math.abs(v - was) > Math.min(PIXEL_CHANGE, DARK_CHANGE + was * 0.2) ? 1 : 0;
  });
}

const fraction = (mask: Uint8Array) => mask.reduce((s, v) => s + v, 0) / mask.length;

export class Scene {
  private last: Float32Array | null = null;
  private reference: Float32Array | null = null;
  private mask: Uint8Array | null = null;
  /** Fraction of the picture that moved since the previous frame. */
  motion = 1;
  /** Fraction that differs from the reference picture. */
  changed = 0;

  update(grid: Float32Array): void {
    this.motion = this.last ? fraction(compare(grid, this.last)) : 1;
    this.last = grid;
    this.reference ??= grid;
    this.mask = compareLocal(grid, this.reference);
    this.changed = fraction(compare(grid, this.reference));
  }

  /** True if anything changed within `radius` of a point (both 0-1 of the picture). */
  changedNear([x, y]: Vec, radius: number): boolean {
    if (!this.mask) return true;
    const cx = x * GRID, cy = y * GRID, r = Math.max(1.5, radius * GRID);
    for (let gy = Math.max(0, Math.floor(cy - r)); gy <= Math.min(GRID - 1, cy + r); gy++)
      for (let gx = Math.max(0, Math.floor(cx - r)); gx <= Math.min(GRID - 1, cx + r); gx++)
        if (this.mask[gy * GRID + gx] && Math.hypot(gx + 0.5 - cx, gy + 0.5 - cy) <= r) return true;
    return false;
  }

  /** Makes the current picture the one to compare against. */
  setReference(): void {
    this.reference = this.last;
    this.mask = null;
  }

  /** Forget everything, e.g. when the camera view changes. */
  reset(): void {
    this.last = this.reference = this.mask = null;
    this.motion = 1;
    this.changed = 0;
  }
}
