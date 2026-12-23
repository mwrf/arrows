import { DART_CLASS, type Vec } from "./board";
import { Calibration, clear, ENOUGH, type Crop } from "./calibration";
import type { Detection } from "./detect";
import { apply } from "./homography";
import { Scene } from "./scene";
import { Tracker, type TrackerEvent } from "./tracker";

export interface Observation {
  time: number;
  crop: Crop;
  /** Positions in camera pixels. */
  detections: Detection[];
  /** Small greyscale picture of `view()`, not of the crop. */
  grid: Float32Array;
}

export type VisionStatus = "searching" | "measuring" | "watching" | "blocked";

const STILL = 0.004; // fraction of the picture
const BUSY = 0.08;
const LOST_AFTER = 3000; // ms without the board before looking further afield
const RELIGHT_AFTER = 3000;
const CHANGE_RADIUS = 0.03; // of the crop, about 14 mm
/**
 * The detector's estimate of a tip shifts by a millimetre or two with how the
 * picture is framed. Cycling through framings lets those errors average out.
 */
const FRAMINGS = [1, 1.12, 0.96, 1.2];
const FIND_FRAMES = 4;
const MEASURE_FRAMES = 8;
// In frames, not time, because some phones manage only one a second.
const MEASURE_SETTLE = 24; // then make do with four landmarks
const MEASURE_TRIES = 40;

/**
 * Where to look for the board: [size, x, y] as fractions of the picture, with
 * x and y the offset of the middle. The detector sees nothing when the board
 * fills less than about two thirds of what it is given, so zoom in by steps.
 */
const PLACES: [number, number, number][] = [1, 0.7, 0.5, 0.35].flatMap((size) => {
  const shift = size === 1 ? 0 : (1 - size) / 2;
  const around: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  return [[size, 0, 0], ...(size < 1 && size >= 0.5 ? around.map(([x, y]) => [size, x * shift, y * shift]) : [])] as
    [number, number, number][];
}).sort((a, b) => Math.hypot(a[1], a[2]) - Math.hypot(b[1], b[2])); // the middle first

/** Everything between raw detections and scoring events. Knows nothing about the game. */
export class Vision {
  readonly calibration = new Calibration();
  readonly tracker = new Tracker();
  status: VisionStatus = "searching";
  private scene = new Scene();
  private lastSeen = 0;
  private lookWide = false;
  private litSince: number | null = null;
  private sceneCrop = "";
  /** The reference picture was taken when the last dart was counted, so it shows the darts. */
  private trusted = false;
  private frame = 0;
  private place = 0;
  private tries = 0;
  private stuck = 0;
  /** Landmarks in the latest picture, out of six, to show while aiming. */
  landmarksSeen = 0;

  /** The area to examine next: the view, framed a little differently each time. */
  nextCrop(width: number, height: number): Crop {
    const v = this.view(width, height);
    if (this.status === "searching" || this.lookWide) {
      const [size, dx, dy] = PLACES[this.place];
      return { x: v.x + v.size * ((1 - size) / 2 + dx), y: v.y + v.size * ((1 - size) / 2 + dy), size: v.size * size };
    }
    const size = v.size * FRAMINGS[this.frame % FRAMINGS.length];
    return { x: v.x + (v.size - size) / 2, y: v.y + (v.size - size) / 2, size };
  }

  /** The part of the camera picture that holds the board. Steady between frames. */
  view(width: number, height: number): Crop {
    const size = Math.min(width, height);
    const wide = { x: (width - size) / 2, y: (height - size) / 2, size };
    return this.status === "searching" || this.lookWide || !this.calibration.toCamera
      ? wide
      : this.calibration.boardCrop(width, height);
  }

  private startMeasuring(time: number): void {
    this.calibration.restart();
    this.status = "measuring";
    this.tries = 0;
    this.lastSeen = time;
    this.lookWide = false;
  }

  /** Measuring is taking longer than it should. */
  get unsure(): boolean {
    return this.status === "measuring" && this.tries > MEASURE_FRAMES + 2;
  }

  observe(o: Observation, view: Crop): TrackerEvent[] {
    this.frame++;
    if (!this.lastSeen) this.lastSeen = o.time;
    const landmarks = o.detections.filter((d) => d.cls !== DART_CLASS);
    this.landmarksSeen = clear(landmarks).length;
    // Stay where the board shows up until it is confirmed; otherwise look elsewhere.
    const found = this.landmarksSeen >= ENOUGH;
    if (this.status === "searching" || this.lookWide) {
      this.stuck = found ? this.stuck + 1 : 0;
      if (!found || this.stuck > 3 * FIND_FRAMES) {
        this.place = (this.place + 1) % PLACES.length;
        this.stuck = 0;
      }
    }

    if (this.status === "searching" || this.status === "measuring") {
      // First place the board roughly, then measure it precisely close up.
      if (this.status === "searching") {
        if (this.calibration.locate(landmarks, o.crop, FIND_FRAMES)) this.startMeasuring(o.time);
      } else if (this.calibration.measure(landmarks, o.crop, MEASURE_FRAMES, ++this.tries >= MEASURE_SETTLE)) {
        this.status = "watching";
        this.lastSeen = o.time;
      } else if (this.tries > MEASURE_TRIES) {
        this.calibration.restart();
        this.status = "searching";
      }
      return [];
    }

    const visible = this.calibration.visible(landmarks, o.crop);
    if (visible) this.lastSeen = o.time;
    const lost = o.time - this.lastSeen > LOST_AFTER;
    if (!visible && this.calibration.relocate(landmarks, o.crop, FIND_FRAMES, this.lookWide ? ENOUGH : 4)) {
      this.startMeasuring(o.time);
      return [];
    }
    // Alternate in runs long enough for a new position to be confirmed.
    if (!(this.lookWide && found)) this.lookWide = lost && Math.floor((o.time - this.lastSeen) / LOST_AFTER) % 2 === 1;

    const key = `${view.x}|${view.y}|${view.size}`;
    if (key !== this.sceneCrop) {
      this.scene.reset();
      this.trusted = false;
      this.sceneCrop = key;
    }
    this.scene.update(o.grid);
    const still = this.scene.motion < STILL;
    const blocked = !visible || (this.scene.changed > BUSY && !still);
    this.status = blocked ? "blocked" : "watching";

    // A lasting change with the board in plain sight is the lighting.
    if (still && !blocked && this.scene.changed > BUSY) {
      this.litSince ??= o.time;
      if (o.time - this.litSince > RELIGHT_AFTER) {
        this.scene.setReference();
        this.trusted = false;
      }
    } else this.litSince = null;

    const events = this.tracker.update({
      time: o.time,
      blocked,
      still,
      unchanged: (pos) => {
        const [x, y] = apply(this.calibration.toCamera!, pos);
        return this.trusted && !this.scene.changedNear([(x - view.x) / view.size, (y - view.y) / view.size], CHANGE_RADIUS);
      },
      darts: o.detections.filter((d) => d.cls === DART_CLASS).map((d) => ({
        pos: apply(this.calibration.toBoard!, d.pos),
        confidence: d.confidence,
        changed: this.scene.changedNear(
          [(d.pos[0] - view.x) / view.size, (d.pos[1] - view.y) / view.size] as Vec, CHANGE_RADIUS),
      })),
    });
    if (events.some((e) => e.type !== "settled")) {
      this.scene.setReference();
      this.trusted = true;
    }
    return events;
  }
}
