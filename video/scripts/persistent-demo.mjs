// From video/: node --import tsx scripts/persistent-demo.mjs
// Two real processes share a disposable ledger. Inputs are illustrative.
// Verify the separate recorded review against the release fixture and saved run.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Board } from "../../src/board.ts";
import { SavantLedger } from "../../src/ledger.ts";

const blocked = async () => {
  throw Error("This illustration is offline");
};
const open = (dir) =>
  new Board(
    new SavantLedger({
      dir,
      savant: { fetch: blocked },
      snap: { fetch: blocked },
    }),
  );
const summarize = (b) => {
  const view = b.goal.get();
  return {
    goal: view.statement,
    criteria: view.criteria.map(({ text, met }) => ({
      text,
      signed: met?.entry.n ?? null,
      evidence: met?.evidence.entry.n ?? null,
      finding: met?.evidence.entry.text ?? null,
    })),
  };
};
function initialSession(dir) {
  const b = open(dir);
  b.goal.set("Lead", {
    statement: "Migrate the API",
    criteria: ["Tests pass", "Traffic moved", "Stable for 1h"],
  });
  [
    "Implement v2",
    "Test existing clients",
    "Plan the rollout",
    "Watch for errors",
  ].forEach((text, i) => b.focus("A" + (i + 1), text));
  b.ledger.append({
    kind: "result",
    writer: "A1",
    text: "v2 ready on staging",
  });
  const result = b.ledger.append({
    kind: "result",
    writer: "A2",
    text: "36 of 36 tests passed",
  });
  b.goal.met("Lead", 1, result.n);
  return summarize(b);
}
function resume(dir) {
  const b = open(dir);
  const resumed = summarize(b);
  b.focus("A3", "Move traffic to v2");
  const saved = [6, 7].map((n) => ({ n, text: b.ledger.get(n).text }));
  const moved = b.ledger.append({
    writer: "A3",
    kind: "result",
    text: "All traffic on v2",
  });
  b.goal.met("Lead", 2, moved.n);
  const steady = b.ledger.append({
    writer: "A4",
    kind: "result",
    text: "No errors in one hour",
  });
  b.goal.met("Lead", 3, steady.n);
  assert(b.goal.get().reached);
  return { resumed, saved, final: summarize(b) };
}
function illustration() {
  const dir = mkdtempSync(join(tmpdir(), "swarmwire-film-"));
  try {
    const run = (name) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          ["--import", "tsx", fileURLToPath(import.meta.url), name, dir],
          { encoding: "utf8" },
        ),
      );
    const a = run("start");
    const { resumed, saved, final } = run("resume");
    assert.deepEqual(a, resumed);
    assert.deepEqual(
      resumed.criteria.map((c) => c.evidence),
      [7, null, null],
    );
    assert.deepEqual(
      final.criteria.map((c) => c.evidence),
      [7, 10, 12],
    );
    return { goal: final.goal, saved, criteria: final.criteria };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[2] === "start" || process.argv[2] === "resume") {
  console.log(
    JSON.stringify(
      (process.argv[2] === "start" ? initialSession : resume)(process.argv[3]),
    ),
  );
} else {
  const root = new URL("../../", import.meta.url);
  const read = (path) => readFileSync(new URL(path, root), "utf8");
  const film = JSON.parse(read("video/src/release.json"));
  const runs = read("experiments/replay/results/dev-1m.jsonl")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const last = runs.at(-1);
  const pair = last.alerts.find(
    (a) => a.claim === film.pass.label && a.observation === film.fail.label,
  );
  assert.equal(pair?.kind, "conflict");
  assert.deepEqual(pair.recipients, [film.owner]);
  assert.equal(film.owner, film.pass.writer);
  assert(
    last.verified.some(
      (a) =>
        a.claim === pair.claim &&
        a.observation === pair.observation &&
        a.probability >= 0.8,
    ),
  );
  assert.equal(film.checkpoints, runs.length);
  assert.equal(film.entries, last.at);
  assert.equal(film.tokens, last.usage.inputTokens);
  assert.equal(film.seconds, last.usage.seconds);
  // Only the illustrative migration lives here. The film reads the release
  // numbers and report labels directly from the independently tested fixture.
  const json = JSON.stringify(illustration(), null, 2) + "\n";
  const dest = new URL("../src/persistent/evidence.json", import.meta.url);
  if (process.argv.includes("--check"))
    assert.equal(readFileSync(dest, "utf8"), json);
  else writeFileSync(dest, json);
  console.log(
    "Verified the example across two processes and the recorded handoff against the saved review.",
  );
}
