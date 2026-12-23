import { DART_CLASS, type Vec } from "./board";

export const INPUT = 800;
const CLASSES = 7;
const MIN_CONFIDENCE = 0.12;
const SAME_TIP = 9; // px of the 800 px input

export interface Detection { cls: number; confidence: number; pos: Vec }

const BRIGHTEST = 0.98; // fraction of the picture below this level, so a small glare does not count
const WANTED = 230; // of 255
const MOST = 8;

/** How much to multiply a dark picture by. The detector loses darts, and imagines others, in poor light. */
export function gainFor(rgba: Uint8ClampedArray): number {
  const count = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < rgba.length; i += 28, n++) count[Math.max(rgba[i], rgba[i + 1], rgba[i + 2])]++;
  let level = 0;
  for (let below = count[0]; below < n * BRIGHTEST && level < 255; ) below += count[++level];
  return Math.min(MOST, Math.max(1, WANTED / Math.max(1, level)));
}

export function toTensor(rgba: Uint8ClampedArray): Float32Array {
  const gain = gainFor(rgba);
  const level = Float32Array.from({ length: 256 }, (_, v) => Math.min(1, (v / 255) * gain));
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
