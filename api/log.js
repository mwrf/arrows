// Prints the app's text reports so they show up in the Vercel runtime logs.
// The whole site, this included, sits behind Vercel login.
const MAX_BYTES = 16_000;
const MAX_LINES = 40;

export async function POST(request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return new Response(null, { status: 413 });
  const body = await request.text();
  if (body.length > MAX_BYTES) return new Response(null, { status: 413 });
  let report;
  try {
    report = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (typeof report?.session !== "string" || !Array.isArray(report.lines)) return new Response(null, { status: 400 });
  // Re-encoding keeps each entry on one line, whatever was sent.
  for (const line of report.lines.slice(0, MAX_LINES))
    console.log(`arrows ${JSON.stringify(report.session.slice(0, 12))} ${JSON.stringify(line).slice(0, 900)}`);
  return new Response(null, { status: 204 });
}
