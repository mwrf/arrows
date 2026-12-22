import type { Vec } from "./board";

/** Row-major 3x3 matrix. */
export type Mat3 = number[];

export function apply(m: Mat3, [x, y]: Vec): Vec {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

export function multiply(a: Mat3, b: Mat3): Mat3 {
  const out: Mat3 = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      out.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]);
  return out;
}

export function invert(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d]
    .map((v) => v / det);
}

/** Solves a square linear system by Gaussian elimination, or null if singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-10) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

function normaliser(pts: Vec[]): Mat3 {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const d = pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length || 1;
  const k = Math.SQRT2 / d;
  return [k, 0, -k * cx, 0, k, -k * cy, 0, 0, 1];
}

function fit(from: Vec[], to: Vec[]): Mat3 | null {
  const Nf = normaliser(from), Nt = normaliser(to);
  const rows: number[][] = [], rhs: number[] = [];
  from.forEach((p, i) => {
    const [x, y] = apply(Nf, p), [u, v] = apply(Nt, to[i]);
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]);
    rhs.push(u, v);
  });
  const AtA = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)));
  const Atb = Array.from({ length: 8 }, (_, i) => rows.reduce((s, r, k) => s + r[i] * rhs[k], 0));
  const h = solve(AtA, Atb);
  return h && multiply(invert(Nt), multiply([...h, 1], Nf));
}

export const worstError = (m: Mat3, from: Vec[], to: Vec[]) =>
  Math.max(...from.map((p, i) => {
    const q = apply(m, p);
    return Math.hypot(q[0] - to[i][0], q[1] - to[i][1]);
  }));

/**
 * Best mapping between matched points. With more than four points, drops one
 * bad point if the full fit misses by more than `tolerance`. Returns null when
 * nothing fits.
 */
export function findHomography(from: Vec[], to: Vec[], tolerance = 5): Mat3 | null {
  if (from.length < 4) return null;
  const all = fit(from, to);
  if (all && worstError(all, from, to) <= tolerance) return all;
  if (from.length < 6) return null; // too few left to tell which one is wrong
  let best: Mat3 | null = null, bestError = tolerance;
  for (let skip = 0; skip < from.length; skip++) {
    const f = from.filter((_, i) => i !== skip), t = to.filter((_, i) => i !== skip);
    const m = fit(f, t);
    const e = m ? worstError(m, f, t) : Infinity;
    if (e < bestError) [best, bestError] = [m, e];
  }
  return best;
}

const MOST_SQUASHED = 0.4; // a board seen from 65 degrees to the side

/**
 * Best scale, turn and skew taking `from` to `to`, without perspective. Null if
 * a round board would come out mirrored or implausibly flat.
 */
export function fitAffine(from: Vec[], to: Vec[]): Mat3 | null {
  const sum = (f: (i: number) => number) => from.reduce((s, _, i) => s + f(i), 0);
  const normal = [
    [sum((i) => from[i][0] ** 2), sum((i) => from[i][0] * from[i][1]), sum((i) => from[i][0])],
    [sum((i) => from[i][0] * from[i][1]), sum((i) => from[i][1] ** 2), sum((i) => from[i][1])],
    [sum((i) => from[i][0]), sum((i) => from[i][1]), from.length]];
  const row = (k: 0 | 1) => solve(normal,
    [sum((i) => from[i][0] * to[i][k]), sum((i) => from[i][1] * to[i][k]), sum((i) => to[i][k])]);
  const x = row(0), y = row(1);
  if (!x || !y) return null;
  // Longest and shortest radius of the ellipse a circle becomes.
  const det = x[0] * y[1] - x[1] * y[0];
  const squares = x[0] ** 2 + x[1] ** 2 + y[0] ** 2 + y[1] ** 2;
  const long = Math.sqrt((squares + Math.sqrt(Math.max(0, squares ** 2 - 4 * det ** 2))) / 2);
  return det > 0 && det / long ** 2 > MOST_SQUASHED ? [...x, ...y, 0, 0, 1] : null;
}
