// Development adapter. It reads only the successive input directories, never
// the generator, manifest, case descriptions or scoring key.
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Board, SavantLedger } from "../../src/index.ts";
import type { Alert } from "./score.ts";

const [inputs, output] = process.argv.slice(2);
if (!inputs || !output) throw new Error("Usage: node --env-file=.env --import tsx experiments/replay/review.ts <inputs> <new-alerts.json>");
if (existsSync(output)) throw new Error(`Choose a new results file. ${output} already exists.`);
const alerts: Alert[] = [];
const dir = mkdtempSync(join(tmpdir(), "review-"));
try {
  let prefix = "";
  const ledger = new SavantLedger({ dir });
  const board = new Board(ledger);
  for (let i = 1; i <= 4; i++) {
    const source = join(inputs, String(i));
    // Refresh only the visible focuses. Inboxes, review boundaries and
    // previously delivered pairs belong to this runner and must survive.
    const incoming = JSON.parse(readFileSync(join(source, "board.json"), "utf8"));
    ledger.record.locked(() => {
      const current = ledger.record.readSide("board.json", incoming);
      ledger.record.writeSide("board.json", { ...current, focus: incoming.focus });
    });
    const volume = "volume-0001.jsonl";
    const next = readFileSync(join(source, volume), "utf8");
    if (!next.startsWith(prefix) || next.length === prefix.length) throw new Error("Checkpoint does not extend the preceding record.");
    prefix = next;
    copyFileSync(join(source, volume), join(dir, volume));
    copyFileSync(join(source, "goal.json"), join(dir, "goal.json"));
    const at = ledger.record.size;
    const first = await board.review();
    // Keep both requests in the trace and never replace a failed checkpoint by a fresh run.
    const retry = !first.stale && first.malformed?.retryable;
    const r = retry ? await board.review() : first;
    if (!r.savant || r.stale || r.skipped || r.snapshot.volume !== 1) throw new Error(`Incomplete review at checkpoint ${i}.`);
    for (const f of r.findings) if (f.deliveredTo.length) {
      alerts.push({ at, kind: f.kind, claim: f.claim.label, observation: f.observation.label, recipients: f.deliveredTo });
    }
    console.log(JSON.stringify({ at, usage: r.savant,
      ...(retry ? { firstAttempt: { usage: first.savant, dropped: first.dropped } } : {}),
      ...(r.malformed ? { malformed: r.malformed } : {}),
      verified: r.findings.map(f => ({ claim: f.claim.label, observation: f.observation.label, probability: f.probability })),
      dropped: r.dropped, alerts: alerts.filter(a => a.at === at) }));
  }
  writeFileSync(output, JSON.stringify(alerts, null, 2) + "\n", { flag: "wx" });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
