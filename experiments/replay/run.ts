import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { baseline } from "./baseline.ts";
import { score, type Key } from "./score.ts";

async function main() {
  const [command, split, size, predictions, ...extra] = process.argv.slice(2);
  if ((split !== "dev" && split !== "heldout") || (size !== "394k" && size !== "1m") ||
      !((command === "build" || command === "baseline") ? predictions === undefined : command === "score" && predictions) || extra.length) {
    throw new Error("Usage: npm run replay -- <build|baseline|score> <dev|heldout> <394k|1m> [alerts.json]");
  }
  const id = `${split}-${size}`;
  const root = "experiments/data/replay";
  const inputs = join(root, "inputs", id);
  if (command === "baseline") {
    console.log(JSON.stringify(baseline(inputs), null, 2));
    return;
  }
  const manifest = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"))[id];
  const keys = join(root, "keys");
  const keyFile = join(keys, id + ".json");
  if (command === "score") {
    const key: Key = JSON.parse(readFileSync(keyFile, "utf8"));
    if (createHash("sha256").update(JSON.stringify(key)).digest("hex") !== manifest.key) throw new Error("Answer key differs from the frozen version.");
    const results = score(key, JSON.parse(readFileSync(predictions!, "utf8")));
    console.log(JSON.stringify({ id, ...results }, null, 2));
    return;
  }
  if (size === "1m" && !existsSync("experiments/data/record-1m.json")) {
    throw new Error("Build the public traces first with node --import tsx experiments/build-record.ts 48 1m");
  }
  const { build, SEED } = await import("./build.ts");
  const { checkpoints, key, fingerprint, tokens } = build(split, size);
  if (fingerprint.inputs !== manifest.inputs || fingerprint.key !== manifest.key) throw new Error("Replay differs from the frozen version. Check the source traces and generator.");
  mkdirSync(keys, { recursive: true });
  writeFileSync(keyFile, JSON.stringify(key, null, 2) + "\n");
  for (const [i, { files }] of checkpoints.entries()) {
    const dir = join(inputs, String(i + 1));
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  }
  console.log(JSON.stringify({ id, seed: SEED, estimatedTokens: tokens, inputs, through: key.checkpoints, sha256: fingerprint.inputs }));
}

try { await main(); } catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}
