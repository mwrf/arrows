let muted = false;

export const voice = {
  get muted() { return muted; },
  toggle() {
    muted = !muted;
    if (muted) speechSynthesis?.cancel();
  },
  /** iOS only allows speech after it has been used once from a tap. */
  unlock() {
    if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  },
  say(text: string) {
    if (muted || !("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-GB";
    speechSynthesis.speak(u);
  },
};
