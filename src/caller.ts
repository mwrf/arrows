/** What a referee calls at a televised match, and how. */
export interface Call {
  text: string;
  /** 1 is ordinary speech. */
  rate: number;
  pitch: number;
}

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const small = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim());

const plain = (text: string): Call => ({ text, rate: 0.9, pitch: 0.6 });

/** Turn totals: brisk for the ordinary ones, drawn out and rising for the big ones. */
export function callTotal(n: number): Call[] {
  if (n === 0) return [plain("No score")];
  if (n < 100) return [{ text: small(n), rate: n >= 60 ? 0.75 : 0.85, pitch: 0.6 }];
  if (n === 100) return [{ text: "One hundred!", rate: 0.6, pitch: 0.75 }];
  const big = n >= 140;
  return [
    { text: "One hundred", rate: big ? 0.65 : 0.75, pitch: 0.65 },
    { text: `and ${small(n - 100)}!`, rate: n === 180 ? 0.35 : big ? 0.5 : 0.65, pitch: n === 180 ? 1 : big ? 0.85 : 0.75 },
  ];
}

export const callBust = (): Call[] => [plain("Bust. No score")];

/** At the start of a turn. A referee only reads out the score when it can be finished. */
export function callThrow(name: string, left: number, canFinish: boolean, opening: boolean): Call[] {
  if (opening) return [plain(`${name} to throw first.`), { text: "Game on!", rate: 0.65, pitch: 0.8 }];
  return [plain(canFinish ? `${name}, you require ${left}` : name)];
}

const LEGS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** `leg` counts from 1, or is 0 for someone playing alone. */
export const callWin = (name: string, leg: number): Call[] => [
  { text: "Game shot!", rate: 0.55, pitch: 0.9 },
  { text: leg ? `And the ${LEGS[leg - 1] ?? "latest"} leg, ${name}!` : `Well done, ${name}!`, rate: 0.7, pitch: 0.7 },
];
