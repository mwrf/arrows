import { log } from "./log";
import { winningTune } from "./tune";

/** The winner's song: a file chosen on this phone, which never leaves it, or the built-in tune. */
let chosen: File | null = null;
let audio: HTMLAudioElement | null = null;
let cued = false;

function store<T>(mode: IDBTransactionMode, use: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("arrows", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("song");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const t = open.result.transaction("song", mode), r = use(t.objectStore("song"));
      t.oncomplete = () => { resolve(r.result); open.result.close(); };
      t.onerror = t.onabort = () => { reject(t.error); open.result.close(); };
    };
  });
}

function load() {
  if (audio) return audio;
  audio = new Audio(URL.createObjectURL(chosen ?? winningTune()));
  audio.loop = !chosen;
  return audio;
}

function forget() {
  song.stop();
  if (audio) URL.revokeObjectURL(audio.src);
  audio = null;
}

export const song = {
  get name() { return chosen?.name ?? null; },
  get playing() { return !!audio && !audio.paused; },

  async restore() {
    try {
      chosen = (await store<File | undefined>("readonly", (s) => s.get("file"))) ?? null;
      forget();
    } catch { /* private browsing: the built-in tune still works */ }
  },
  /** Takes effect at once; resolves to false if it will be forgotten when the page closes. */
  async choose(file: File | null): Promise<boolean> {
    chosen = file;
    forget();
    try {
      await store<unknown>("readwrite", (s) => (file ? s.put(file, "file") : s.delete("file")));
      return true;
    } catch { return false; }
  },
  /** Phones only allow sound later on if it was first started by a tap. */
  unlock() {
    const a = load();
    a.muted = true;
    a.play().then(() => { if (!cued) a.pause(); }, () => {}).finally(() => { a.currentTime = 0; a.muted = false; });
  },
  /** Get ready to play, once the referee has finished. */
  cue() { cued = true; },
  playIfCued() {
    if (!cued) return;
    cued = false;
    song.play();
  },
  play() {
    const a = load();
    a.currentTime = 0;
    a.play().catch((e) => log("failed", { what: "song", why: String(e?.name) }));
  },
  stop() {
    cued = false;
    audio?.pause();
  },
};
