import { points, type Dart } from "./board";

const PER_DART = 2.4; // fewer darts is better, unless it means going for the bull
const cost = (table: Record<number, number>, n: number, other: number) => table[n] ?? other;

const FIRST: { dart: Dart; cost: number }[] = [];
const LAST_DOUBLE: { dart: Dart; cost: number }[] = [];
for (let n = 20; n >= 1; n--) { // highest first, as ties go to the earlier one
  FIRST.push({ dart: { segment: n, multiplier: 1 }, cost: 1 });
  FIRST.push({ dart: { segment: n, multiplier: 3 }, cost: cost({ 20: 2, 19: 2.2, 18: 2.5, 17: 2.5, 16: 3 }, n, 3.5) });
  // The favourite doubles: a miss just inside still leaves another double.
  LAST_DOUBLE.push({
    dart: { segment: n, multiplier: 2 },
    cost: cost({ 16: -0.1, 20: 0, 8: 0.5, 12: 0.5, 18: 0.7, 10: 0.8, 4: 0.8, 14: 1, 6: 1, 2: 1 }, n, 2),
  });
}
FIRST.push({ dart: { segment: 25, multiplier: 1 }, cost: 3 }, { dart: { segment: 25, multiplier: 2 }, cost: 5 });
LAST_DOUBLE.push({ dart: { segment: 25, multiplier: 2 }, cost: 5 });

/** The best way to finish from `left` with the darts in hand, or null if it cannot be done. */
export function checkout(left: number, darts: number, doubleOut: boolean): Dart[] | null {
  const last = doubleOut ? LAST_DOUBLE : [...FIRST, ...LAST_DOUBLE.map((d) => ({ ...d, cost: d.cost + 2 }))];
  let best: { route: Dart[]; cost: number } | null = null;
  const search = (need: number, route: Dart[], spent: number) => {
    for (const l of last)
      if (points(l.dart) === need && (!best || spent + l.cost + PER_DART < best.cost - 1e-6))
        best = { route: [...route, l.dart], cost: spent + l.cost + PER_DART };
    if (route.length + 1 >= darts) return;
    for (const f of FIRST)
      if (points(f.dart) < need) search(need - points(f.dart), [...route, f.dart], spent + f.cost + PER_DART);
  };
  if (left > 0 && left <= (doubleOut ? 170 : 180) && darts > 0) search(left, [], 0);
  return (best as { route: Dart[] } | null)?.route ?? null;
}
