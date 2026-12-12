// Offline diagnostics only. The reviewer never imports this file or sees the key.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Review } from "../../src/index.ts";
import { build } from "./build.ts";
import { score, type Alert } from "./score.ts";

type Usage = NonNullable<Review["savant"]>;
interface Checkpoint {
  at: number;
  usage: Usage;
  firstAttempt?: { usage: Usage; dropped: Review["dropped"] };
  verified: { claim: string; observation: string; probability: number }[];
  dropped: Review["dropped"];
  alerts: Alert[];
}

const size = process.argv[2];
if (size !== "394k" && size !== "1m") throw new Error("Usage: node --import tsx experiments/replay/audit-review.ts <394k|1m>");
const { key, fingerprint } = build("dev", size);
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
assert.deepEqual(fingerprint, JSON.parse(read("./manifest.json"))[`dev-${size}`]);
const base = `./results/dev-${size}`;
const rows: Checkpoint[] = read(base + ".jsonl").trim().split("\n").map(line => JSON.parse(line));
const delivered = rows.flatMap(r => r.alerts);
assert.deepEqual(rows.map(r => r.at), key.checkpoints);
assert.deepEqual(delivered, JSON.parse(read(base + ".json")));

const verified = rows.flatMap(r => r.verified);
const dropped = rows.flatMap(r => [...(r.firstAttempt?.dropped ?? []), ...r.dropped]);
const { outcomes, ...metrics } = score(key, delivered);
const events = key.cases.filter(c => c.kind !== "control");
// Report the furthest stage reached by each missed pair across all opportunities.
// A near miss on one label is not evidence that the exact pair was proposed.
const missed = events.flatMap(({ scenario, claim, observation, recipients }, i) => {
  assert.equal(outcomes[i]?.claim, claim);
  if (outcomes[i]!.at !== null) return [];
  const same = (p: { claim?: string; observation?: string }) => p.claim === claim && p.observation === observation;
  const alerts = delivered.filter(same);
  const rejected = dropped.filter(same);
  const otherCitations = dropped.filter(d => !same(d) && (d.claim === claim || d.observation === observation));
  const stage = alerts.length ? "delivered but failed scoring"
    : verified.some(same) ? "verified without delivery"
    : rejected.some(d => d.probability !== undefined) ? "rejected by Snap"
    : rejected.length ? "filtered before verification" : "no exact proposal";
  return [{ scenario, claim, observation, recipients, stage, alerts, rejected, otherCitations }];
});
const usage = rows.flatMap(r => r.firstAttempt ? [r.firstAttempt.usage, r.usage] : [r.usage]);
const falseAlarms = delivered.filter(a => score(key, [a]).falseAlarms > 0);
console.log(JSON.stringify({ size, ...metrics, missed, unsupportedAlerts: falseAlarms, usage }, null, 2));
