import type { Call } from "./caller";
import { log } from "./log";
import { load, save } from "./saved";

let muted = !!load().muted;
let logged = false;

// Deep British voices, as named by Android, Chrome, Apple and Windows.
const DEEP = [/en-gb-x-(rjs|gbd|gbb)/i, /UK English Male/i, /Daniel|Arthur|Ryan|George|Thomas/i];

function pickVoice(): SpeechSynthesisVoice | null {
  const british = speechSynthesis.getVoices().filter((v) => /^en[-_]GB/i.test(v.lang));
  const named = (v: SpeechSynthesisVoice) => `${v.name} ${v.voiceURI}`;
  const best = DEEP.map((d) => british.find((v) => d.test(named(v)))).find(Boolean) ?? british[0] ?? null;
  if (!logged && british.length) {
    logged = true;
    log("voice", { using: best?.name, british: british.slice(0, 12).map(named) });
  }
  return best;
}

export const voice = {
  get muted() { return muted; },
  toggle() {
    muted = !muted;
    save({ muted });
    if (muted) speechSynthesis?.cancel();
  },
  /** iOS only allows speech after it has been used once from a tap. */
  unlock() {
    if (!("speechSynthesis" in window)) return;
    speechSynthesis.getVoices(); // starts loading them
    speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  },
  /** `then` runs once it has all been said, but not when muted. */
  call(calls: Call[], then?: () => void) {
    if (muted) return;
    if (!("speechSynthesis" in window)) return then?.();
    let last: SpeechSynthesisUtterance | null = null;
    const chosen = pickVoice();
    for (const c of calls) {
      const u = new SpeechSynthesisUtterance(c.text);
      u.lang = "en-GB";
      if (chosen) u.voice = chosen;
      u.rate = c.rate;
      u.pitch = c.pitch;
      last = u;
      if (then && c === calls[calls.length - 1]) u.onend = u.onerror = then;
      speechSynthesis.speak(u);
    }
    if (then && last) setTimeout(then, 8000); // some phones never say when they have finished
  },
};
