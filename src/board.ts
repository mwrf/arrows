/** Dartboard geometry. Board coordinates are mm from the bull, x right, y down. */
export type Vec = [number, number];

export interface Dart {
  /** 1-20, 25 for the bull, 0 for a miss. */
  segment: number;
  multiplier: 1 | 2 | 3;
  /** A miss filled in when the turn ended, rather than a dart that was seen. */
  auto?: boolean;
}

/** Segment numbers clockwise from the top. */
export const NUMBERS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

export const DOUBLE_OUTER = 170;
export const BOARD_RADIUS = 225.5;
// Bull radii include half the 1.6 mm bull wire. Other rings follow the
// measurements the detector's author found most accurate.
const INNER_BULL = 7.15;
const OUTER_BULL = 16.7;
const TREBLE_INNER = 97.4;
const TREBLE_OUTER = 107.4;
const DOUBLE_INNER = 160;

export const MISS: Dart = { segment: 0, multiplier: 1 };

export function scoreAt([x, y]: Vec): Dart {
  const r = Math.hypot(x, y);
  if (r < INNER_BULL) return { segment: 25, multiplier: 2 };
  if (r < OUTER_BULL) return { segment: 25, multiplier: 1 };
  if (r >= DOUBLE_OUTER) return { ...MISS };
  const clockwise = (Math.atan2(x, -y) * 180) / Math.PI;
  const segment = NUMBERS[Math.floor(((clockwise + 360 + 9) % 360) / 18)];
  if (r >= DOUBLE_INNER) return { segment, multiplier: 2 };
  if (r >= TREBLE_INNER && r < TREBLE_OUTER) return { segment, multiplier: 3 };
  return { segment, multiplier: 1 };
}

export const points = (d: Dart) => d.segment * d.multiplier;

export function label(d: Dart): string {
  if (d.segment === 0) return "Miss";
  if (d.segment === 25) return d.multiplier === 2 ? "Bull" : "25";
  return ["", "", "D", "T"][d.multiplier] + d.segment;
}

export function spoken(d: Dart): string {
  if (d.segment === 0) return "miss";
  if (d.segment === 25) return d.multiplier === 2 ? "bullseye" : "twenty five";
  return ["", "", "double ", "treble "][d.multiplier] + d.segment;
}

/**
 * Detector classes that mark the board. Each is where the wire on the
 * anticlockwise side of a segment meets the outside of the double ring.
 */
const LANDMARK_ANGLES: Record<number, number> = {
  0: 351, // 20
  1: 171, // 3
  2: 261, // 11
  3: 81, // 6
  5: 297, // 9
  6: 117, // 15
};
export const DART_CLASS = 4;

export const LANDMARKS = new Map<number, Vec>(
  Object.entries(LANDMARK_ANGLES).map(([cls, deg]) => {
    const a = (deg * Math.PI) / 180;
    return [Number(cls), [DOUBLE_OUTER * Math.sin(a), -DOUBLE_OUTER * Math.cos(a)] as Vec];
  }),
);
