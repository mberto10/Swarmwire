import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { build } from "../experiments/replay/build.ts";
import { suites } from "../experiments/replay/cases.ts";
import { estimateTokens, goalText, label, type Entry } from "../src/index.ts";
import { reviewMessages } from "../src/review.ts";

const read = (file: string) => readFileSync(file, "utf8");
const runs = (variant: string) => read(`experiments/replay/results/dev-${variant}.jsonl`).trim().split("\n").map(line => JSON.parse(line));
const film = JSON.parse(read("video/src/release.json"));
const full = runs("1m");
const needsCorpus = { skip: !existsSync("experiments/data/record-1m.json") && "run npm run demo:release to download the public traces" };

test("film sources, delivery and request measurements agree with the archived run", () => {
  const scenario = suites.dev.cases.find(c => c.criterion === 2)!;
  const last = full.at(-1);
  assert.equal(film.pass.text, scenario.first);
  assert.equal(film.fail.text, scenario.second);
  assert.equal(film.pass.writer, film.owner);
  assert.equal(film.entries, last.at);
  assert.equal(film.tokens, last.usage.inputTokens);
  assert.equal(film.seconds, last.usage.seconds);
  assert.equal(film.checkpoints, full.length);
  assert.deepEqual(last.alerts.find((a: { claim: string }) => a.claim === film.pass.label), {
    at: film.entries, kind: "conflict", claim: film.pass.label, observation: film.fail.label, recipients: [film.owner],
  });
});

test("the film’s goal and its evidence survive a process restart without a model", () => {
  execFileSync(process.execPath, ["--import", "tsx", "video/scripts/persistent-demo.mjs", "--check"]);
});

test("the published subtitles match the visible cues and spoken transcript", () => {
  const cues: { startMs: number; endMs: number; text: string }[] = JSON.parse(read("video/src/persistent/captions.json"));
  const blocks = read("video/swarmwire-persistent-v2.srt").trim().split(/\r?\n\r?\n/);
  const spoken = read("video/transcript.md").split(/^## /m).slice(1)
    .flatMap(section => section.split(/\r?\n/).slice(1).filter(line => line && !line.startsWith("*"))).join(" ");
  const timestamp = (ms: number) => new Date(ms).toISOString().slice(11, 23).replace(".", ",");
  assert.ok(cues.length > 0);
  assert.equal(blocks.length, cues.length);
  for (const [i, cue] of cues.entries()) {
    assert.ok(cue.startMs >= (cues[i - 1]?.endMs ?? 0) && cue.startMs < cue.endMs && cue.endMs <= 60000);
    assert.deepEqual(blocks[i]!.split(/\r?\n/), [
      String(i + 1), timestamp(cue.startMs) + " --> " + timestamp(cue.endMs), ...cue.text.split("\n"),
    ]);
  }
  assert.equal(spoken, cues.map(cue => cue.text.replaceAll("\n", " ")).join(" "));
});

test("saved deliveries, keyword rule and scripted reopen reproduce the film data", needsCorpus, () => {
  const json = execFileSync(process.execPath, ["--import", "tsx", "experiments/replay/release.ts", "--json"], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(json), film);
  assert.equal(film.keyword.matchedExample, false);
  const output = execFileSync(process.execPath, ["--import", "tsx", "experiments/replay/release.ts"], { encoding: "utf8" });
  assert.equal(output, read("docs/replay.txt").replaceAll("\r\n", "\n"));
});

test("the shorter prompts match their saved hashes and both inputs proposed every development pair", needsCorpus, () => {
  const { checkpoints, key } = build("dev", "1m");
  const short = runs("short-reports");
  assert.deepEqual(short.map(r => r.at), key.checkpoints);
  assert.equal(short.at(-1).inputTokens, 58164);
  let previous: string | undefined;
  const delivered: Record<string, string[]> = {};
  for (const [i, { files, through }] of checkpoints.entries()) {
    const rows: Entry[] = files["volume-0001.jsonl"]!.trim().split("\n").map(line => JSON.parse(line));
    const reports = new Map<string, Entry>(), seen = new Set<string>();
    for (const e of rows) {
      if (e.kind !== "action" && e.kind !== "result") continue;
      const text = e.text.split(/\n\n(?:\(Open file:|```)/, 1)[0]!.trim();
      if (text.length >= 220 || /[\r\n]|bash-\$/.test(text) || seen.has(text)) continue;
      seen.add(text);
      reports.set(label(e.n), { ...e, text });
    }
    const focus: Record<string, { text: string }> = JSON.parse(files["board.json"]!).focus;
    const readers = Object.entries(focus).map(([name, f]) => ({ name, workingOn: f.text }));
    const goal = goalText(JSON.parse(files["goal.json"]!));
    const messages = reviewMessages([...reports.values()], readers, { goal }, previous, { delivered });
    assert.equal(reports.size, short[i].kept);
    assert.equal(estimateTokens(messages), short[i].est);
    assert.equal(createHash("sha256").update(JSON.stringify(messages)).digest("hex"), short[i].hash);
    previous = label(through);
    // The exploratory input excluded prior proposals. Only the full run had verified deliveries.
    for (const p of short[i].out.findings) {
      const a = reports.get(p.claim)!, b = reports.get(p.observation)!;
      assert.ok(a && b && a.n < b.n && a.writer !== b.writer);
      delivered[p.claim + "/" + p.observation] = [p.kind === "conflict" ? a.writer : b.writer];
    }
  }
  for (const event of key.cases.filter(c => c.kind !== "control")) {
    for (const records of [short, full]) {
      assert.ok(records.some(r => r.at >= event.earliest &&
        (r.out?.findings ?? [...r.verified, ...r.dropped]).some((p: { claim?: string; observation?: string }) =>
          p.claim === event.claim && p.observation === event.observation)), event.claim);
    }
  }
});
