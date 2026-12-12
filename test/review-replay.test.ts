import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { build } from "../experiments/replay/build.ts";
import { score, type Alert } from "../experiments/replay/score.ts";
import type { Review } from "../src/index.ts";

interface CheckpointLog {
  at: number;
  usage: NonNullable<Review["savant"]>;
  firstAttempt?: { usage: NonNullable<Review["savant"]>; dropped: Review["dropped"] };
  malformed?: Review["malformed"];
  verified: { claim: string; observation: string; probability: number }[];
  alerts: Alert[];
}

for (const size of ["394k", "1m"] as const) {
  test(`saved ${size} deliveries reproduce the development score and trace`, {
    skip: size === "1m" && !existsSync("experiments/data/record-1m.json") && "run experiments/build-record.ts 48 1m for the extended corpus",
  }, () => {
    const { key } = build("dev", size);
    const base = `experiments/replay/results/dev-${size}`;
    const log: CheckpointLog[] = readFileSync(base + ".jsonl", "utf8").trim().split("\n").map(line => JSON.parse(line));
    const submitted = JSON.parse(readFileSync(base + ".json", "utf8"));
    assert.deepEqual(log.map(r => r.at), key.checkpoints);
    assert.deepEqual(log.flatMap(r => r.alerts), submitted);
    const deliveries = new Set<string>();
    for (const { at, usage, firstAttempt, malformed, verified, alerts } of log) {
      assert.ok(usage.inputTokens > 0 && usage.inputTokens >= usage.cachedTokens);
      if (firstAttempt) {
        assert.ok(firstAttempt.usage.inputTokens > 0 && firstAttempt.dropped.length > 0);
        assert.ok(firstAttempt.dropped.every(d => d.probability === undefined));
      }
      if (malformed) {
        assert.ok(firstAttempt && !malformed.retryable);
        assert.deepEqual([verified.length, alerts.length], [0, 0]);
      }
      assert.ok(verified.length <= 12);
      for (const a of alerts) {
        assert.equal(a.at, at);
        assert.ok(verified.some(v => v.claim === a.claim && v.observation === a.observation && v.probability >= 0.8));
        for (const recipient of a.recipients) {
          const id = [a.claim, a.observation, recipient].join("/");
          assert.ok(!deliveries.has(id), `Repeated delivery of ${id}`);
          deliveries.add(id);
        }
      }
    }
    const r = score(key, submitted);
    const audit = JSON.parse(execFileSync(process.execPath,
      ["--import", "tsx", "experiments/replay/audit-review.ts", size], { encoding: "utf8" }));
    assert.equal(audit.missed.length, r.misses);
    assert.equal(audit.unsupportedAlerts.length, r.falseAlarms);
    assert.deepEqual(audit.usage, log.flatMap(row => row.firstAttempt ? [row.firstAttempt.usage, row.usage] : [row.usage]));
    assert.deepEqual([r.discoveries, r.misses, r.falseAlarms, r.duplicates], size === "394k" ? [19, 5, 1, 0] : [20, 4, 0, 0]);
    assert.equal(r.outcomes.filter(o => o.scenario === "repeat" && o.at !== null).length, 8);
    assert.equal(audit.missed.filter((m: { scenario: string; stage: string }) =>
      m.scenario === "context" && m.stage === "rejected by Snap").length, 4);
  });
}
