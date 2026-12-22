import { expect, test, vi } from "vitest";
// @ts-expect-error plain JavaScript, run by Vercel
import { POST } from "../api/log.js";

const send = (body: string) => POST(new Request("http://x/api/log", { method: "POST", body })).then((r: Response) => r.status);

test("reports are printed one per line, and junk is refused", async () => {
  const print = vi.spyOn(console, "log").mockImplementation(() => {});
  expect(await send(JSON.stringify({ session: "abc", lines: [{ event: "dart\nfake" }, { event: "look" }] }))).toBe(204);
  expect(print.mock.calls.map((c) => c[0])).toEqual(['arrows "abc" {"event":"dart\\nfake"}', 'arrows "abc" {"event":"look"}']);
  expect(await send("not json")).toBe(400);
  expect(await send("null")).toBe(400);
  expect(await send("x".repeat(20_000))).toBe(413);
  expect(print).toHaveBeenCalledTimes(2);
  print.mockRestore();
});
