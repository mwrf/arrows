import { DART_CLASS, type Vec } from "./board";

export const INPUT = 800;
const CLASSES = 7;
const MIN_CONFIDENCE = 0.12;
const SAME_TIP = 9; // px of the 800 px input

export interface Detection { cls: number; confidence: number; pos: Vec }

const DARK_PICTURE = 25; // average brightness, 0-255
const BRIGHTEN = 0.7;

/**
 * Gamma to apply before detection. Brightening helps the detector only when the
 * picture is very dark; in ordinary light it finds fewer darts.
 */
export function gammaFor(grid: Float32Array): number {
  return grid.reduce((s, v) => s + v, 0) / grid.length < DARK_PICTURE ? BRIGHTEN : 1;
}

export function toTensor(rgba: Uint8ClampedArray, gamma = 1): Float32Array {
  const level = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** gamma);
  const n = INPUT * INPUT, out = new Float32Array(n * 3);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    out[i] = level[rgba[j]];
    out[i + n] = level[rgba[j + 1]];
    out[i + 2 * n] = level[rgba[j + 2]];
  }
  return out;
}

/** Reads the [4 + classes, anchors] YOLOv8 output: best of each landmark, and separate dart tips. */
export function decode(out: Float32Array): Detection[] {
  const n = out.length / (4 + CLASSES);
  const found: Detection[] = [];
  for (let i = 0; i < n; i++)
    for (let c = 0; c < CLASSES; c++) {
      const confidence = out[(4 + c) * n + i];
      if (confidence >= MIN_CONFIDENCE) found.push({ cls: c, confidence, pos: [out[i], out[n + i]] });
    }
  found.sort((a, b) => b.confidence - a.confidence);
  const kept: Detection[] = [];
  for (const d of found) {
    const repeat = kept.some((k) => k.cls === d.cls && (d.cls !== DART_CLASS ||
      Math.hypot(k.pos[0] - d.pos[0], k.pos[1] - d.pos[1]) < SAME_TIP));
    if (!repeat) kept.push(d);
  }
  return kept;
}
