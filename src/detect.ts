import { DART_CLASS, type Vec } from "./board";

export const INPUT = 800;
const CLASSES = 7;
const MIN_CONFIDENCE = 0.12;
const SAME_TIP = 9; // px of the 800 px input

export interface Detection { cls: number; confidence: number; pos: Vec }

export function toTensor(rgba: Uint8ClampedArray): Float32Array {
  const n = INPUT * INPUT, out = new Float32Array(n * 3);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    out[i] = rgba[j] / 255;
    out[i + n] = rgba[j + 1] / 255;
    out[i + 2 * n] = rgba[j + 2] / 255;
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
