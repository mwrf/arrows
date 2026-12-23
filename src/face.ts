import { label, NUMBERS, type Dart } from "./board";

/** Outer edges of the bull, 25, inner single, treble, outer single and double, out of 100. */
const REAL = [4.2, 9.8, 57.3, 63.2, 94.1, 100];
// The same board with rings wide enough for a fingertip.
const TOUCH = [10, 21, 47, 63, 82, 100];

const at = (r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
};
const wedge = (r0: number, r1: number, mid: number) =>
  `M${at(r0, mid - 9)}L${at(r1, mid - 9)}A${r1} ${r1} 0 0 1 ${at(r1, mid + 9)}L${at(r0, mid + 9)}A${r0} ${r0} 0 0 0 ${at(r0, mid - 9)}Z`;

const spoken = (d: Dart) =>
  d.segment === 25 ? (d.multiplier === 2 ? "Bull" : "25") : `${["", "", "Double ", "Treble "][d.multiplier]}${d.segment}`;

function drawing(rings: number[], part: (d: Dart, colour: string, shape: string, spare?: boolean) => string): string {
  const [bull, outer, inner, treble, single, double] = rings;
  const wedges = NUMBERS.map((segment, i) => {
    const dark = i % 2 === 0, plain = dark ? "k" : "w", bright = dark ? "r" : "g";
    return part({ segment, multiplier: 1 }, plain, `path d="${wedge(treble, single, i * 18)}"`) +
      part({ segment, multiplier: 1 }, plain, `path d="${wedge(outer, inner, i * 18)}"`, true) +
      part({ segment, multiplier: 3 }, bright, `path d="${wedge(inner, treble, i * 18)}"`) +
      part({ segment, multiplier: 2 }, bright, `path d="${wedge(single, double, i * 18)}"`);
  }).join("");
  const numbers = NUMBERS.map((n, i) => {
    const [x, y] = at(110, i * 18).split(" ");
    return `<text x="${x}" y="${y}">${n}</text>`;
  }).join("");
  // In halves, as screen readers press the middle of a shape, which for a whole ring is the bull.
  const half = (side: number) => part({ segment: 25, multiplier: 1 }, "g",
    `path d="M0 ${-outer}A${outer} ${outer} 0 0 ${side > 0 ? 1 : 0} 0 ${outer}Z"`, side < 0);
  return `<circle class="rim" r="120"/>${wedges}${half(1)}${half(-1)}` +
    `${part({ segment: 25, multiplier: 2 }, "r", `circle r="${bull}"`)}<g class="numbers" aria-hidden="true">${numbers}</g>`;
}

/** A dartboard to tap. The darts given are lit up. */
export function touchBoard(lit: Dart[]): string {
  const on = new Set(lit.map(label));
  return `<svg class="face touch" viewBox="-120 -120 240 240" role="group" aria-label="Tap where the dart landed">${
    drawing(TOUCH, (d, colour, shape, spare) =>
      `<${shape} class="${colour}${on.has(label(d)) ? " lit" : ""}" data-hit="${d.segment}x${d.multiplier}" ${spare ? `aria-hidden="true"` : `role="button" tabindex="0" aria-label="${spoken(d)}"`}/>`)}</svg>`;
}

export const hit = (value: string): Dart => {
  const [segment, multiplier] = value.split("x").map(Number);
  return { segment, multiplier: multiplier as Dart["multiplier"] };
};

/** The picture on the first screen: three darts in the treble twenty. */
export function pictureBoard(): string {
  const dart = (x: number, y: number, turn: number) => `<g transform="translate(${x} ${y}) rotate(${turn})">
    <path class="shade" d="M0 0L17 25L23 21Z"/>
    <path class="point" d="M-.4 0L.4 0L1 11H-1Z"/><path class="barrel" d="M-1.5 10H1.5L1.9 14V24L1.2 27H-1.2L-1.9 24V14Z"/>
    <path class="glint" d="M-1.1 11H-.3V26H-1Z"/><path class="stem" d="M-.8 27H.8V37H-.8Z"/>
    <path class="flight" d="M0 33L6 38V49L0 46L-6 49V38Z"/><path class="fold" d="M0 33L6 38V49L0 46Z"/></g>`;
  return `<svg class="face picture" viewBox="-120 -120 240 240" aria-hidden="true">${
    drawing(REAL, (_, colour, shape) => `<${shape} class="${colour}"/>`)}${dart(-6, -60, 14)}${dart(1, -61, -4)}${dart(7, -59.5, -22)}</svg>`;
}
