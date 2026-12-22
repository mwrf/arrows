/**
 * Sends short text reports to `api/log`, to find out why something went wrong on
 * a phone. Never pictures, player names or file names.
 */
const session = Math.random().toString(36).slice(2, 8);
const began = Date.now();
let lines: object[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

export function flush(): void {
  clearTimeout(timer);
  timer = undefined;
  if (!lines.length) return;
  const body = JSON.stringify({ session, lines: lines.splice(0, 40) });
  // Reports are a help, not a need: play carries on if they cannot be sent.
  void fetch("/api/log", { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } }).catch(() => {});
}

export function log(event: string, details: object = {}): void {
  if (lines.length >= 40) return;
  lines.push({ t: Math.round((Date.now() - began) / 100) / 10, event, ...details });
  timer ??= setTimeout(flush, 3000);
}

addEventListener("error", (e) => log("error", { message: String(e.message).slice(0, 300) }));
addEventListener("unhandledrejection", (e) => log("error", { message: String(e.reason?.message ?? e.reason).slice(0, 300) }));
document.addEventListener("visibilitychange", () => document.hidden && flush());
