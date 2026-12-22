/** An original tune for the winner, for when no song has been chosen. Returns a WAV file. */
const RATE = 22050;
const BEAT = 60 / 132;
const note = (n: number) => 440 * 2 ** ((n - 69) / 12);

// Eight bars: chord roots, then eight quavers of melody a bar (0 is a rest).
const ROOTS = [48, 53, 57, 55, 48, 53, 55, 48];
const MINOR = new Set([57]);
const LEAD = [
  [72, 0, 76, 79, 0, 76, 79, 0], [77, 0, 81, 79, 0, 77, 76, 0], [76, 0, 72, 76, 0, 81, 79, 0], [74, 74, 0, 79, 0, 78, 79, 0],
  [84, 0, 79, 76, 0, 79, 84, 0], [81, 0, 84, 81, 0, 79, 77, 0], [79, 77, 0, 74, 0, 71, 74, 0], [72, 0, 72, 72, 0, 0, 0, 0],
];

export function winningTune(): Blob {
  const mix = new Float32Array(Math.ceil(ROOTS.length * 4 * BEAT * RATE));
  const add = (at: number, length: number, volume: number, wave: (t: number) => number, fade = 1) => {
    const start = Math.round(at * RATE), n = Math.round(length * RATE);
    for (let i = 0; i < n && start + i < mix.length; i++) {
      const t = i / RATE;
      mix[start + i] += volume * Math.min(1, t * 200) * (1 - i / n) ** fade * wave(t);
    }
  };
  const saw = (f: number) => (t: number) => 2 * ((f * t) % 1) - 1;
  const soft = (f: number) => (t: number) => Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(4 * Math.PI * f * t) + 0.15 * Math.sin(6 * Math.PI * f * t);

  ROOTS.forEach((root, bar) => {
    const at = bar * 4 * BEAT;
    for (let b = 0; b < 4; b++) {
      add(at + b * BEAT, 0.22, 0.6, (t) => Math.sin(2 * Math.PI * (48 * t + 9 * (1 - Math.exp(-t * 28)))), 2); // drum
      add(at + (b + 0.5) * BEAT, 0.05, 0.12, () => Math.random() * 2 - 1, 2);
      add(at + (b + 0.5) * BEAT, BEAT * 0.45, 0.2, saw(note(root - 12)), 1.5); // bass, off the beat
      if (b % 2) add(at + b * BEAT, 0.12, 0.2, () => Math.random() * 2 - 1, 3); // clap
    }
    for (const third of [0, MINOR.has(root) ? 3 : 4, 7]) add(at, 4 * BEAT, 0.07, soft(note(root + 12 + third)), 0.4);
    LEAD[bar].forEach((n, i) => { if (n) add(at + i * BEAT / 2, BEAT * 0.7, 0.2, soft(note(n)), 1.2); });
  });

  const peak = mix.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const wav = new DataView(new ArrayBuffer(44 + mix.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); wav.setUint32(4, 36 + mix.length * 2, true); text(8, "WAVEfmt ");
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
  wav.setUint32(24, RATE, true); wav.setUint32(28, RATE * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true);
  text(36, "data"); wav.setUint32(40, mix.length * 2, true);
  mix.forEach((v, i) => wav.setInt16(44 + i * 2, (v / peak) * 29000, true));
  return new Blob([wav], { type: "audio/wav" });
}
