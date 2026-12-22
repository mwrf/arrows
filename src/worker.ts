import * as ort from "onnxruntime-web/webgpu";
import { decode, INPUT, toTensor } from "./detect";

ort.env.wasm.wasmPaths = "/ort/";
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
ort.env.logLevel = "error";

let session: ort.InferenceSession;

async function download(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || type.includes("text/html")) throw new Error("The dart detector file is missing from this site.");
  const total = Number(res.headers.get("content-length")) || 12_400_000;
  const parts: Uint8Array[] = [];
  let got = 0;
  for (const reader = res.body!.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    postMessage({ type: "progress", value: Math.min(1, got / total) });
  }
  const all = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}

const run = async (data: Float32Array) => {
  const out = await session.run({ images: new ort.Tensor("float32", data, [1, 3, INPUT, INPUT]) });
  return (await out.output.getData()) as Float32Array;
};

async function start() {
  const model = await download("/model/darts.onnx");
  for (const provider of ["gpu" in navigator ? "webgpu" : null, "wasm"]) {
    if (!provider) continue;
    try {
      session = await ort.InferenceSession.create(model, { executionProviders: [provider] });
      await run(new Float32Array(3 * INPUT * INPUT)); // warm up, and prove it works
      postMessage({ type: "ready", provider });
      return;
    } catch (e) {
      if (provider === "wasm") throw e;
    }
  }
}

const started = start().catch((e) => {
  postMessage({ type: "failed", message: e instanceof Error ? e.message : String(e) });
  throw e;
});
started.catch(() => {});

onmessage = async (e: MessageEvent<{ id: number; pixels: ArrayBuffer; gamma: number }>) => {
  try {
    await started;
    const rgba = new Uint8ClampedArray(e.data.pixels);
    postMessage({ type: "result", id: e.data.id, detections: decode(await run(toTensor(rgba, e.data.gamma))) });
  } catch (err) {
    postMessage({ type: "failed", message: err instanceof Error ? err.message : String(err) });
  }
};
