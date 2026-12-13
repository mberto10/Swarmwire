// Re-enact one recorded checkpoint. The saved model decisions replace reviewVolume.
// Everything after that boundary uses the board in a disposable directory.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Board, SavantLedger, label, type Review } from "../../src/index.ts";
import { baseline } from "./baseline.ts";
import { build } from "./build.ts";
import { score, type Alert } from "./score.ts";

interface Checkpoint {
  at: number;
  usage: NonNullable<Review["savant"]>;
  verified: { claim: string; observation: string; probability: number }[];
  alerts: Alert[];
  dropped: Review["dropped"];
}

const read = (file: string) => readFileSync("experiments/replay/" + file, "utf8");
const runs: Checkpoint[] = read("results/dev-1m.jsonl").trim().split("\n").map(line => JSON.parse(line));
if (!existsSync("experiments/data/record-1m.json")) {
  console.error("Downloading the public Nebius background traces from Hugging Face once…");
  execFileSync(process.execPath, ["--import", "tsx", "experiments/build-record.ts", "48", "1m"], { stdio: ["ignore", "ignore", "inherit"] });
}
const { checkpoints, fingerprint, key } = build("dev", "1m");
assert.deepEqual(fingerprint, JSON.parse(read("manifest.json"))["dev-1m"], "Background data differs from the frozen replay.");
assert.deepEqual(runs.map(r => r.at), key.checkpoints);
const alerts = runs.flatMap(r => r.alerts);
assert.deepEqual(alerts, JSON.parse(read("results/dev-1m.json")));
const { discoveries, misses, falseAlarms, duplicates } = score(key, alerts);
const last = runs.at(-1)!;
const dir = mkdtempSync(join(tmpdir(), "swarmwire-release-"));
try {
  // Score the unchanged keyword rule on the exact same four frozen volumes.
  // The baseline gets only the volume text, never the answer key or model output.
  const input = join(dir, "keyword");
  for (const [i, checkpoint] of checkpoints.entries()) {
    const folder = join(input, String(i + 1));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "volume-0001.jsonl"), checkpoint.files["volume-0001.jsonl"]!);
  }
  const keywordAlerts = baseline(input);
  const keywords = score(key, keywordAlerts);
  const { files } = checkpoints.at(-1)!;
  for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
  const offline = async (): Promise<never> => { throw Error("No model calls in this demonstration."); };
  const ledger = new SavantLedger({ dir, savant: { fetch: offline }, snap: { fetch: offline } });
  const board = new Board(ledger);
  const goal = board.goal.get()!;
  const signoff = goal.criteria[1]!.met!;
  assert.ok(goal.reached && signoff.label === "#03904");
  // Only replay review deliveries. Skip ordinary routing and first-focus recall.
  board.catchUp();
  ledger.recall = async question => ({ question, found: false, entries: [], dropped: [], scannedVolumes: 0, seconds: 0 });
  ledger.reviewVolume = async entries => {
    const source = (ref: string) => {
      const entry = entries.find(e => label(e.n) === ref);
      assert.ok(entry, "Missing source " + ref);
      return { label: ref, entry };
    };
    const findings = last.alerts.map(a => {
      const pair = last.verified.find(v => v.claim === a.claim && v.observation === a.observation);
      assert.ok(pair && pair.probability >= 0.8);
      return { kind: a.kind, claim: source(a.claim), observation: source(a.observation),
        probability: pair.probability, affectedAgents: a.recipients, deliveredTo: [] };
    });
    return { findings, dropped: last.dropped };
  };
  const review = await board.review();
  assert.deepEqual(review.findings.map(f => f.deliveredTo), last.alerts.map(a => a.recipients));
  assert.deepEqual(board.goal.get(), goal);
  const owner = signoff.entry.writer;
  const item = (await board.inbox(owner)).find(i => i.review?.claim.label === signoff.evidence.label);
  assert.ok(item?.review && item.label === "#05389" && item.review.kind === "conflict");
  const claim = item.review.claim;
  // Apply the same type, timing and recipient checks to the highlighted pair.
  const example = keywordAlerts.filter(a => a.claim === claim.label && a.observation === item.label);
  const matchedExample = score(key, example).discoveries === 1;
  const before = goal.criteria.filter(c => c.met).length;
  // This is a new operator action. It is not part of the score.
  const reason = "Notarization failed in " + item.label + " on main.";
  const reopened = board.goal.reopen(owner, 2, reason);
  const after = board.goal.get()!.criteria.filter(c => c.met).length;
  assert.equal(reopened.re, signoff.entry.n);
  assert.equal(after, before - 1);
  const info = {
    checkpoints: runs.length, discoveries, misses, falseAlarms, duplicates,
    keyword: { discoveries: keywords.discoveries, falseAlarms: keywords.falseAlarms, matchedExample },
    entries: last.at, agents: Object.keys(JSON.parse(files["board.json"]!).focus).length,
    tokens: last.usage.inputTokens, seconds: last.usage.seconds,
    pass: { writer: claim.entry.writer, label: claim.label, text: claim.entry.text },
    fail: { writer: item.entry.writer, label: item.label, text: item.entry.text },
    owner, signoff: signoff.label, before, scripted: { after, label: label(reopened.n), reason },
  };
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(info, null, 2));
  } else {
    console.log("Swarmwire  /  recorded development replay  /  no model calls");
    const count = (n: number) => n.toLocaleString("en-US");
    console.log("Final checkpoint · " + info.agents + " agents · " + count(info.entries) + " entries · " + count(info.tokens) + " Savant input tokens · " + info.seconds.toFixed(1) + " s recorded");
    console.log("\n" + owner + " marked macOS ready in " + signoff.label);
    for (const e of [info.pass, info.fail]) console.log(e.label + "  " + e.writer + "  " + e.text);
    console.log("\n" + count(item.entry.n - claim.entry.n) + " entries apart · both reports reached " + owner + ".");
    console.log("The keyword rule " + (matchedExample ? "matched" : "missed") + " this pair. All " + before + " checks stayed signed off.");
    const total = discoveries + misses;
    console.log("\nAcross " + runs.length + " reviews of " + total + " planted issues");
    console.log("Swarmwire    " + discoveries + "/" + total + " delivered · " + misses + " misses · " + falseAlarms + " false alarms");
    console.log("Keyword rule " + keywords.discoveries + "/" + total + " delivered · " + keywords.misses + " misses · " + keywords.falseAlarms + " false alarms");
    console.log("\nScripted continuation · " + owner + " reopened macOS in " + info.scripted.label + " → " + after + "/" + before + " signed off");
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
