// Loaded only by the child MCP process. Hold the model response until the test releases it.
import { subscribe } from "node:diagnostics_channel";
import { existsSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

// Wait for the server to observe an HTTP disconnect before letting the model finish.
subscribe("http.server.request.start", ({ response }) => response.once("close", () => writeFileSync("closed", "")));

let finished = 0;
globalThis.fetch = async (input, init) => {
  if (String(input).endsWith("/systemone")) {
    return Response.json({ answers: { supported: { noul: 0.99 }, fits: { noul: 0.99 } } });
  }
  const name = JSON.parse(init.body).response_format.json_schema.name;
  writeFileSync("started", name);
  while (!existsSync("release")) await wait(10);
  const out = name === "review"
    ? { findings: [{ kind: "conflict", claim: "#00001", observation: "#00002", also: [] }] }
    : { found: true, entries: ["#00001"] };
  // The fake response and gate resolve in microtasks before the next turn of the event loop.
  setImmediate(() => writeFileSync(++finished === 1 ? "finished" : "finished-again", name));
  return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(out) } }] })}\n\n`);
};
