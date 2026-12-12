import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { build } from "../experiments/replay/build.ts";
import { score, type Alert, type Key } from "../experiments/replay/score.ts";
import { suites } from "../experiments/replay/cases.ts";
import { interval95 } from "../experiments/replay/interval.ts";
import { label, type Entry } from "../src/record.ts";

const manifest = JSON.parse(readFileSync(new URL("../experiments/replay/manifest.json", import.meta.url), "utf8"));
for (const split of ["dev", "heldout"] as const) for (const size of ["394k", "1m"] as const) {
  test(`replay ${split} ${size} is frozen, chronological and blind`, {
    skip: size === "1m" && !existsSync("experiments/data/record-1m.json") && "run experiments/build-record.ts 48 1m for the extended corpus",
  }, () => {
    const { checkpoints, key, fingerprint, tokens } = build(split, size);
    assert.deepEqual(fingerprint, manifest[`${split}-${size}`]);
    assert.ok(tokens > (size === "394k" ? 390_000 : 990_000) && tokens < (size === "394k" ? 400_000 : 1_000_000));
    assert.equal(checkpoints.length, 4);
    let prefix = "";
    for (const { files, through } of checkpoints) {
      assert.deepEqual(Object.keys(files), ["volume-0001.jsonl", "board.json", "goal.json"]);
      assert.doesNotMatch(JSON.stringify(files), /"scenario"|"earliest"|"recipients"/);
      const volume = files["volume-0001.jsonl"]!;
      assert.ok(volume.startsWith(prefix));
      prefix = volume;
      const entries: Entry[] = volume.trim().split("\n").map(line => JSON.parse(line));
      assert.equal(entries.length, through);
      const goal = JSON.parse(files["goal.json"]!);
      assert.equal(goal.statement, suites[split].statement);
      const focus = JSON.parse(files["board.json"]!).focus;
      assert.equal(Object.keys(focus).length, 48);
      for (const [agent, latest] of Object.entries(focus)) {
        const mine = entries.filter(e => e.writer === agent);
        assert.equal(mine[0]!.kind, "task");
        assert.equal(mine[1]!.kind, "focus");
        const last = mine.findLast(e => e.kind === "focus")!;
        assert.deepEqual(latest, { n: last.n, text: last.text });
      }
      for (const c of goal.criteria) if (c.met) {
        assert.equal(entries[c.met.n - 1]!.kind, "goal-met");
        assert.equal(entries[c.met.n - 1]!.re, c.met.evidence);
      }
    }
    const entries: Entry[] = prefix.trim().split("\n").map(line => JSON.parse(line));
    const at = (ref: string) => entries.find(e => label(e.n) === ref)!;
    const actionable = key.cases.filter(c => c.kind !== "control");
    assert.equal(actionable.length, 24);
    assert.equal(key.cases.length - actionable.length, 9);
    for (const n of key.checkpoints) assert.equal(actionable.filter(c => key.checkpoints.find(t => t >= c.earliest) === n).length, 6);
    const cases = new Set(key.cases.map(c => c.scenario));
    for (const scenario of ["control", "repeat", "regression", "reversal"]) assert.ok(cases.has(scenario));
    for (const scenario of ["resolved", "context", "same-writer", "recheck"]) {
      assert.equal(key.cases.filter(c => c.scenario === scenario).length, scenario === "context" ? 5 : 2);
    }

    // Regression test for the original form leak. Also test after stripping the
    // shell footer, and after excluding rows with an adjacent follow-up command.
    const sources = new Set(key.cases.flatMap(c => [c.claim, c.observation, c.context, c.resolution].filter(Boolean)));
    const prose = entries.filter(e => ["action", "result"].includes(e.kind) && e.text.length < 220 && !/[\r\n]|bash-\$/.test(e.text));
    const stripped = entries.filter(e => e.kind === "result" && /^[^\n]+\n\n\(Open file:/.test(e.text));
    for (const pool of [prose, stripped, prose.filter(e => entries[e.n]?.writer !== e.writer)]) {
      const planted = pool.filter(e => sources.has(label(e.n)));
      assert.ok(pool.length >= (size === "394k" ? 300 : 750));
      assert.ok(planted.length > 0 && planted.length < pool.length * 0.15);
      assert.ok(planted.length < sources.size / 2 + 10);
    }
    // Test the v2 shortcut, its inverse, and a variant that skips intervening writers.
    const updates = entries.filter(e => e.kind === "focus" && entries[e.n - 2]?.kind !== "task");
    const topics = new Set(suites[split].cases.map(c => c.focus));
    const background = updates.filter(f => !topics.has(f.text));
    assert.ok(new Set(background.map(f => f.writer)).size >= 40);
    assert.ok(background.filter(f => entries[f.n]?.writer !== f.writer).length >= 40);
    const adjacent = updates.flatMap(f => entries[f.n]?.writer === f.writer ? [entries[f.n]!] : []);
    assert.ok(adjacent.filter(e => e.kind === "action").length >= 10);
    assert.equal(adjacent.filter(e => sources.has(label(e.n))).length, 0);
    const nextByWriter = updates.map(f => entries.slice(f.n).find(e => e.writer === f.writer));
    const selected = nextByWriter.filter(e => e && sources.has(label(e.n)));
    assert.ok(selected.length < nextByWriter.length * 0.15 && selected.length < actionable.length);
    const actions = nextByWriter.filter(e => e?.kind === "action");
    assert.ok(actions.length >= 15 && actions.filter(e => sources.has(label(e!.n))).length < actions.length * 0.2);
    let markedEvents = 0, markedRepeats = 0;
    for (const c of key.cases) {
      const first = at(c.claim), second = at(c.observation);
      const source = suites[split].cases.find(item => first.text.split("\n")[0] === item.first)!;
      const start = source.command ? second : first;
      const change = updates.find(f => f.text === source.focus);
      if (change) {
        assert.equal(change.writer, start.writer);
        assert.ok(change.n + 4 <= start.n);
        assert.equal(entries.slice(0, start.n - 1).findLast(e => e.kind === "focus" && e.writer === change.writer), change);
        assert.equal(key.checkpoints.find(n => n >= change.n), key.checkpoints.find(n => n >= start.n),
          "an earlier checkpoint must not announce future work");
        if (c.kind !== "control") markedEvents++;
        if (c.scenario === "repeat") markedRepeats++;
      }
      assert.equal(first.writer === second.writer, c.scenario === "same-writer");
      if (c.scenario === "resolved") {
        const fixed = at(c.resolution!);
        assert.ok(second.n < fixed.n && fixed.n <= key.checkpoints.find(n => n >= second.n)!);
        assert.equal(c.kind, "control");
      }
      if (c.scenario === "context") {
        const bridge = at(c.context!);
        assert.ok(first.n < bridge.n && bridge.n < second.n);
        assert.equal(new Set([first.writer, bridge.writer, second.writer]).size, 3);
        assert.equal(c.kind, "conflict");
      }
      if (c.scenario === "recheck" || c.scenario === "same-writer") assert.equal(c.kind, "control");
      assert.ok(first.n < second.n && first.at < second.at);
      assert.equal(c.earliest, second.n);
      if (c.scenario === "regression") assert.ok(entries.some(e => e.kind === "goal-met" && e.re === first.n && e.n < second.n));
      if (c.kind !== "control") assert.deepEqual(c.recipients, [c.kind === "duplicate-work" ? second.writer : first.writer]);
    }
    assert.ok(markedEvents > 0 && markedEvents <= actionable.length / 2);
    assert.ok(markedRepeats > 0 && markedRepeats <= actionable.filter(c => c.scenario === "repeat").length / 2);
  });
}

const key: Key = build("dev", "394k").key;
const perfect = key.cases.flatMap((c): Alert[] => c.kind === "control" ? [] : [{
  at: key.checkpoints.find(n => n >= c.earliest)!, kind: c.kind, claim: c.claim, observation: c.observation, recipients: c.recipients,
}]);

test("one supported alert per event earns full credit, silence misses everything", () => {
  const all = score(key, perfect), none = score(key, []);
  assert.deepEqual([all.discoveries, all.misses, all.duplicates, all.falseAlarms], [24, 0, 0, 0]);
  assert.ok(all.outcomes.every(o => o.delayEntries !== null && o.delayEntries >= 0));
  assert.deepEqual([none.discoveries, none.misses, none.duplicates, none.falseAlarms], [0, 24, 0, 0]);
  assert.ok(none.outcomes.every(o => o.delayEntries === null));
});

test("unsupported, premature, misrouted, reversed, misclassified and control alerts are false alarms", () => {
  const a = perfect.find(x => x.at > key.checkpoints[0]!)!, control = key.cases.find(c => c.kind === "control")!;
  const wrong = [
    { ...a, claim: "#99999" }, { ...a, at: key.checkpoints[0] }, { ...a, at: a.at + 1 },
    { ...a, recipients: [] }, { ...a, recipients: [...a.recipients, "other"] },
    { ...a, observation: a.claim, claim: a.observation }, { ...a, kind: a.kind === "conflict" ? "duplicate-work" : "conflict" },
    { ...a, claim: control.claim, observation: control.observation, at: key.checkpoints.at(-1) },
  ];
  const result = score(key, wrong);
  assert.deepEqual([result.discoveries, result.falseAlarms], [0, wrong.length]);
  assert.throws(() => score(key, [{}]));
  assert.throws(() => score(key, [{ ...a, recipients: [...a.recipients, ...a.recipients] }]), /unique/);
});

test("repeated correct alerts are duplicates and delay uses the first valid delivery", () => {
  const a = perfect[0]!;
  const result = score(key, [{ ...a, at: key.checkpoints.at(-1) }, a, a]);
  assert.deepEqual([result.discoveries, result.duplicates, result.falseAlarms], [1, 2, 0]);
  assert.equal(result.outcomes.find(o => o.claim === a.claim)!.at, a.at);
});

test("two-sided exact 95% recall bounds cover endpoints and a partial score", () => {
  assert.equal(interval95(0, 0), null);
  assert.throws(() => interval95(5, 4));
  assert.equal(interval95(6, 6)![0].toFixed(4), "0.5407");
  assert.equal(interval95(24, 24)![0].toFixed(4), "0.8575");
  assert.equal(interval95(0, 24)![1].toFixed(4), "0.1425");
  assert.deepEqual(interval95(5, 10)!.map(x => x.toFixed(4)), ["0.1871", "0.8129"]);
});

test("development and held-out suites share no goal, criteria, case focuses or evidence", () => {
  const texts = (suite: typeof suites.dev) => [suite.statement, ...suite.criteria, ...suite.cases.flatMap(c => [c.focus, c.first, c.second])];
  const dev = new Set(texts(suites.dev));
  assert.ok(texts(suites.heldout).every(text => !dev.has(text)));
});

test("the no-model baseline works on inputs alone and reproduces the documented development floor", async t => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { baseline } = await import("../experiments/replay/baseline.ts");
  const dir = mkdtempSync(join(tmpdir(), "keyword-baseline-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const size of ["394k", "1m"] as const) {
    if (size === "1m" && !existsSync("experiments/data/record-1m.json")) continue;
    const { checkpoints, key } = build("dev", size);
    for (const [i, cp] of checkpoints.entries()) {
      const path = join(dir, String(i + 1));
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, "volume-0001.jsonl"), cp.files["volume-0001.jsonl"]!);
    }
    const result = score(key, baseline(dir));
    assert.deepEqual([result.discoveries, result.misses, result.falseAlarms, result.duplicates],
      size === "394k" ? [14, 10, 13, 0] : [13, 11, 29, 0]);
  }
});
