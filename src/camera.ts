import type { Crop } from "./calibration";
import { gammaFor, INPUT, type Detection } from "./detect";
import { toGrid } from "./scene";

export async function openCamera(video: HTMLVideoElement): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot use the camera. Open the page over HTTPS in Safari or Chrome.");
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
  } catch (e) {
    const name = (e as DOMException).name;
    throw new Error(
      name === "NotAllowedError" ? "Camera access is blocked. Allow it for this site in your browser settings, then try again."
      : name === "NotFoundError" ? "No camera was found on this device."
      : name === "NotReadableError" ? "Another app is using the camera. Close it, then try again."
      : "The camera could not be started.");
  }
  await video.play();
}

export async function openRecording(video: HTMLVideoElement, file: File): Promise<void> {
  video.srcObject = null;
  video.src = URL.createObjectURL(file);
  try {
    await video.play();
  } catch {
    throw new Error("That video could not be played.");
  }
}

export function closeVideo(video: HTMLVideoElement): void {
  if (video.srcObject instanceof MediaStream) video.srcObject.getTracks().forEach((t) => t.stop());
  if (video.src) URL.revokeObjectURL(video.src);
  video.srcObject = null;
  video.removeAttribute("src");
}

export interface Result { detections: Detection[]; grid: Float32Array }

const THUMB = 400;

function snapshot(pen: CanvasRenderingContext2D, video: HTMLVideoElement, crop: Crop, size: number) {
  const k = size / crop.size;
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, size, size);
  pen.drawImage(video, -crop.x * k, -crop.y * k, video.videoWidth * k, video.videoHeight * k);
  return pen.getImageData(0, 0, size, size).data;
}

const makePen = (size: number) =>
  Object.assign(document.createElement("canvas"), { width: size, height: size })
    .getContext("2d", { willReadFrequently: true })!;

/** Runs the detector in a worker, one frame at a time. */
export class Detector {
  private worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private pen = makePen(INPUT);
  private thumbPen = makePen(THUMB);
  private waiting: { resolve: (r: { detections: Detection[] }) => void; reject: (e: Error) => void } | null = null;
  readonly ready: Promise<string>;

  constructor(onProgress: (fraction: number) => void) {
    this.ready = new Promise((resolve, reject) => {
      const fail = (message: string) => {
        const e = new Error(message);
        reject(e);
        this.waiting?.reject(e);
        this.waiting = null;
      };
      this.worker.onerror = (e) => fail(e.message || "The dart detector could not start.");
      this.worker.onmessage = ({ data }) => {
        if (data.type === "progress") onProgress(data.value);
        else if (data.type === "ready") resolve(data.provider);
        else if (data.type === "failed") fail(data.message);
        else {
          this.waiting?.resolve(data);
          this.waiting = null;
        }
      };
    });
    this.ready.catch(() => {});
  }

  /** Finds landmarks and darts in `crop`, and takes a small picture of `view` for spotting changes. */
  async detect(video: HTMLVideoElement, crop: Crop, view: Crop): Promise<Result> {
    const k = INPUT / crop.size;
    const pixels = snapshot(this.pen, video, crop, INPUT).buffer;
    const grid = toGrid(snapshot(this.thumbPen, video, view, THUMB), THUMB);
    const r = await new Promise<{ detections: Detection[] }>((resolve, reject) => {
      this.waiting = { resolve, reject };
      this.worker.postMessage({ pixels, gamma: gammaFor(grid) }, [pixels]);
    });
    return {
      grid,
      detections: r.detections.map((d) => ({ ...d, pos: [crop.x + d.pos[0] / k, crop.y + d.pos[1] / k] })),
    };
  }

  close(): void {
    this.worker.terminate();
  }
}
