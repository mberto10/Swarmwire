import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Board } from "../src/board.ts";
import { addEvidence, Goal } from "../src/goal.ts";
import { SavantLedger } from "../src/ledger.ts";

// A stand-in for SubQ: Savant answers a reading and names nothing; Snap gives each decision the probability the test sets.
function fakeSubq(fits: (state: string, instructions: string) => number) {
  const calls: { url: string; body: any }[] = [];
  const fake = (async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith("/chat/completions")) {
      const reading = !!body.response_format.json_schema.schema.properties.answer;
      const content = JSON.stringify(reading ? { enough: true, answer: "One of two criteria is met.", entries: [] } : { found: false, entries: [] });
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 900 } } })}\n\ndata: [DONE]\n\n`, { status: 200 });
    }
    const answers: Record<string, unknown> = {};
    for (const [id, q] of Object.entries(body.questions as Record<string, { instructions: string }>)) answers[id] = { type: "noul", noul: fits(body.state, q.instructions) };
    return new Response(JSON.stringify({ answers }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fake, calls };
}
const GOAL = { statement: "Ship the date parser fix", criteria: ["The date tests pass", "The fix is deployed to production"], constraints: ["No change to the public API"] };

test("a goal is an entry of the record, and a change replies to the goal before", () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-goal-"));
  const ledger = new SavantLedger({ dir });
  const goal = new Goal(ledger);
  assert.equal(goal.get(), null);
  ledger.append({ writer: "ana", kind: "note", text: "starting" });
  const g = goal.set("lead", GOAL);
  assert.equal(g.label, "#00002");
  assert.equal(g.entry.kind, "goal");
  assert.equal(g.entry.text, "Goal: Ship the date parser fix\nDone when:\n1. The date tests pass\n2. The fix is deployed to production\nWithin these limits:\n- No change to the public API");
  assert.deepEqual(g.criteria.map((c) => [c.number, c.text, !!c.met]), [[1, "The date tests pass", false], [2, "The fix is deployed to production", false]]);
  assert.equal(g.reached, false);
  // Another process sees the same goal: it is kept beside the volumes, not in memory.
  assert.equal(new Goal(new SavantLedger({ dir })).get()!.statement, "Ship the date parser fix");
  const changed = goal.set("lead", { statement: "Ship the date parser fix this week", criteria: ["The date tests pass", "The release notes name the fix"] });
  assert.equal(changed.label, "#00003");
  assert.equal(changed.entry.re, 2, "the new goal replies to the old one, which stays in the record");
  assert.equal(ledger.get(2)!.text.startsWith("Goal: Ship the date parser fix\n"), true);
  assert.deepEqual(changed.constraints, []);
  assert.throws(() => goal.set("lead", { statement: " " }), /statement/);
  assert.throws(() => goal.set("lead", { statement: "x", criteria: ["a", "a"] }), /worded the same/);
});

test("a criterion is met when someone says so in the record, naming the entry that shows it", () => {
  const ledger = new SavantLedger();
  const goal = new Goal(ledger);
  assert.throws(() => goal.met("ana", 1, 1), /No goal/);
  goal.set("lead", GOAL);                                                                     // 1
  ledger.append({ writer: "cy", kind: "result", text: "pytest tests/test_dates.py: 14 passed" }); // 2
  assert.throws(() => goal.met("ana", 3, "#00002"), /no criterion 3/);
  assert.throws(() => goal.met("ana", 1, "#00009"), /no entry/);
  const said = goal.met("ana", 1, "#00002", "Run on the release branch.");
  assert.deepEqual([said.n, said.kind, said.writer, said.re], [3, "goal-met", "ana", 2]);
  assert.equal(said.text, "Criterion 1 of the goal #00001 is met: The date tests pass\nShown by #00002.\nRun on the release branch.");
  const g = goal.get()!;
  assert.deepEqual([g.criteria[0]!.met!.label, g.criteria[0]!.met!.evidence.label, g.criteria[0]!.met!.evidence.entry.writer], ["#00003", "#00002", "cy"]);
  assert.equal(g.reached, false);
  assert.throws(() => goal.met("ben", 1, 2), /already marked as met, by #00003/);
  // Rewording the other criterion leaves this one as it is.
  assert.equal(goal.set("lead", { ...GOAL, criteria: ["The date tests pass", "The fix runs in production"] }).criteria[0]!.met!.label, "#00003");
  ledger.append({ writer: "dee", kind: "result", text: "deploy 412 is live in production" }); // 5
  goal.met("dee", 2, 5);
  assert.equal(goal.get()!.reached, true);
  const again = goal.reopen("cy", 1, "test_dst fails on main since this morning.");
  assert.deepEqual([again.kind, again.re], ["goal-reopened", 3]);
  assert.equal(goal.get()!.reached, false);
  assert.equal(goal.get()!.criteria[0]!.met, undefined);
  assert.throws(() => goal.reopen("cy", 1, "again"), /is open/);
});

test("ask tells Savant the goal with the question, and recall does not; the record messages stay as they were", async () => {
  const { fake, calls } = fakeSubq(() => 0);
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  ledger.append({ writer: "cy", kind: "result", text: "pytest tests/test_dates.py: 14 passed" });
  const without = await ledger.ask("How far are we?");
  assert.equal(without.goal, undefined);
  const goal = new Goal(ledger);
  goal.set("lead", GOAL);
  ledger.append({ writer: "cy", kind: "result", text: "pytest tests/test_dates.py: 14 passed, after the fix" });
  goal.met("ana", 1, 3);
  const r = await ledger.ask("How far are we?");
  assert.equal(r.goal, "#00002");
  const asked = calls.filter((c) => c.url.endsWith("/chat/completions"));
  const last = asked[1]!.body.messages.at(-1).content as string;
  assert.match(last, /^It is now .* UTC\.\nThe group's goal, as entry #00002 states it: Ship the date parser fix\nIt is reached when all of these hold:\n1\. The date tests pass \[met \(#00004 says so, shown by #00003\)\]\n2\. The fix is deployed to production \[open\]\nWithin these limits:\n- No change to the public API\n/);
  assert.match(last, /\n\nQuestion: How far are we\?\n/);
  assert.ok(!JSON.stringify(asked[1]!.body.messages.slice(0, -1)).includes("The group's goal, as entry"), "the goal is in the last message only, so the cached start of the request is untouched");
  await ledger.recall("did the date tests pass?");
  assert.match(calls.filter((c) => c.url.endsWith("/chat/completions"))[2]!.body.messages.at(-1).content, /^It is now .* UTC\.\nQuestion: did the date tests pass\?/);
  // A goal set in a volume that has closed is still told.
  const small = new SavantLedger({ volumeTokens: 60, savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  new Goal(small).set("lead", GOAL);
  for (let i = 0; i < 6; i++) small.append({ writer: "cy", kind: "note", text: `note ${i} `.repeat(30) });
  assert.ok(small.stats().volumes >= 2);
  const late = await small.ask("How far are we?");
  assert.equal(late.goal, "#00001");
  const lateCall = calls.at(-1)!.body.messages;
  assert.ok(!JSON.stringify(lateCall.slice(0, -1)).includes("Goal: Ship"), "the goal's entry is in a closed volume");
  assert.match(lateCall.at(-1).content, /Ship the date parser fix/);
  assert.equal((await new SavantLedger({ goalInAsk: false, savant: { apiKey: "k", fetch: fake } }).ask("x")).goal, undefined);
});

test("the board checks each new entry against the open criteria, keeps what passes both checks as evidence, and closes nothing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-goal-board-"));
  const { fake, calls } = fakeSubq((entry, asked) => {
    if (/among other things, holds: The date tests pass/.test(asked)) return /passed|will run/.test(entry) ? 0.9 : 0.05;       // the first check also flags a plan
    if (/among other things, holds: The fix is deployed/.test(asked)) return 0.02;
    if (/Does this entry answer the question/.test(asked)) return /Which entry shows that this holds: The date tests pass/.test(entry) && /14 passed/.test(entry) ? 0.93 : 0.1; // the second check
    return 0;
  });
  const options = { dir, savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } };
  const ledger = new SavantLedger(options);
  const board = new Board(ledger, { snap: options.snap });
  ledger.append({ writer: "cy", kind: "result", text: "pytest: 14 passed (last week's run)" }); // 1: before the goal
  await board.route();
  board.focus("ana", "the date parser");                                                        // 2
  board.focus("ben", "the invoice export");                                                     // 3
  await board.route();
  board.goal.set("ana", GOAL);                                                                  // 4
  ledger.append({ writer: "ana", kind: "note", text: "I will run the date tests next" });       // 5
  ledger.append({ writer: "ana", kind: "result", text: "pytest tests/test_dates.py: 14 passed" }); // 6
  ledger.append({ writer: "ben", kind: "note", text: "the invoice total is rounded twice" });   // 7
  calls.length = 0;
  await board.route();
  const routed = calls.filter((c) => String(c.body.state).startsWith("A new entry"));
  assert.equal(routed.length, 3, "one request per plain entry: the goal entry itself is not sent to Snap");
  assert.deepEqual(Object.keys(routed[0]!.body.questions).sort(), ["r0", "s0", "s1"], "one agent's focus and the two open criteria in one request");
  assert.equal(calls.filter((c) => String(c.body.state).startsWith("Someone asks")).length, 2, "the two flagged entries got the second check");
  const g = board.goal.get()!;
  assert.deepEqual(g.criteria[0]!.evidence.map((e) => [e.label, e.entry.writer, e.probability]), [["#00006", "ana", 0.93]], "the writer's own result counts; the plan did not pass the second check; the run from before the goal was not looked at");
  assert.deepEqual(g.criteria[1]!.evidence, []);
  assert.equal(g.criteria[0]!.met, undefined, "evidence proposes; nobody has said the criterion is met");
  assert.match(board.goal.text({ evidence: true })!, /1\. The date tests pass \[open; may be shown by #00006\]/);
  assert.ok(!/may be shown/.test(board.goal.text()!));
  // The goal reaches everyone with a focus but its writer.
  assert.deepEqual((await board.inbox("ben")).map((i) => [i.label, i.why]), [["#00004", "the group's goal"]]);
  assert.deepEqual((await board.inbox("ana")).filter((i) => i.why === "the group's goal"), []);
  // Once met, a criterion is no longer asked about, and everyone hears that it is met.
  calls.length = 0;
  board.goal.met("ben", 1, "#00006");                                                           // 8
  ledger.append({ writer: "cy", kind: "result", text: "pytest: 14 passed again" });            // 9
  await board.route();
  const after = calls.filter((c) => String(c.body.state).startsWith("A new entry"));
  assert.equal(after.length, 1);
  assert.deepEqual(Object.values(after[0]!.body.questions as Record<string, { instructions: string }>).filter((q) => /among other things/.test(q.instructions)).length, 1, "only the open criterion is asked");
  assert.deepEqual((await board.inbox("ana")).map((i) => [i.label, i.why]), [["#00008", "replies to your entry"]], "ana wrote the evidence, so she hears it as a reply and not twice");
  assert.equal(board.goal.get()!.criteria[0]!.evidence.length, 0);
  assert.equal(JSON.parse(readFileSync(join(dir, "goal.json"), "utf8")).n, 4);
  assert.equal((await board.route()).routed, 0);
});

test("a criterion keeps only the most probable entries as evidence", async () => {
  const { fake } = fakeSubq((entry, asked) => (/among other things/.test(asked) ? 0.9 : /Does this entry answer/.test(asked) ? 0.5 + (Number(/run (\d+)/.exec(entry)?.[1] ?? 0) % 7) / 20 : 0));
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  const board = new Board(ledger, { snap: { apiKey: "k", fetch: fake }, maxEvidence: 3 });
  board.goal.set("lead", { statement: "Green build", criteria: ["The tests pass"] });
  for (let i = 1; i <= 10; i++) ledger.append({ writer: "ci", kind: "result", text: `run ${i}: passed` });
  await board.route();
  const kept = board.goal.get()!.criteria[0]!.evidence;
  assert.equal(kept.length, 3);
  assert.ok(kept.every((e) => e.probability >= 0.7), "the three with the highest probability");
  assert.deepEqual(kept.map((e) => e.entry.n), [...kept.map((e) => e.entry.n)].sort((a, b) => a - b), "in the order they were written");
});

// Run a few lines in a process of its own, against the record in `dir`: `goal` and `ledger` are there. Prints what the lines return, or "error: ...".
const SRC = join(import.meta.dirname, "..", "src");
const inProcess = (dir: string, lines: string) => new Promise<string>((done) => execFile(process.execPath, ["--import", "tsx", "--input-type=module", "-e",
  `import { Goal } from ${JSON.stringify(join(SRC, "goal.ts"))}; import { SavantLedger } from ${JSON.stringify(join(SRC, "ledger.ts"))};
   const ledger = new SavantLedger({ dir: ${JSON.stringify(dir)} }); const goal = new Goal(ledger);
   try { console.log(String((() => { ${lines} })())); } catch (e) { console.log("error: " + e.message); }`], { cwd: join(SRC, "..") }, (_, out, err) => done((out + err).trim())));

test("several processes say at once that a criterion is met: one entry is written, the others are told it is met already", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-goal-met-"));
  const ledger = new SavantLedger({ dir });
  const goal = new Goal(ledger);
  goal.set("lead", GOAL);                                                                     // 1
  ledger.append({ writer: "cy", kind: "result", text: "pytest tests/test_dates.py: 14 passed" }); // 2
  const said = await Promise.all(["ana", "ben", "cy", "dee", "eli"].map((who) => inProcess(dir, `return goal.met("${who}", 1, 2).n;`)));
  assert.deepEqual(said.filter((x) => x === "3").length, 1, `one of them wrote the entry: ${said.join(" | ")}`);
  assert.ok(said.filter((x) => x !== "3").every((x) => /^error: Criterion 1 is already marked as met, by #00003\.$/.test(x)), said.join(" | "));
  assert.equal(ledger.record.size, 3, "who came too late wrote nothing");
  assert.deepEqual(goal.get()!.criteria[0]!.met!.label, "#00003");
  assert.equal(JSON.parse(readFileSync(join(dir, "goal.json"), "utf8")).criteria[0].met.n, 3, "goal.json names the entry that was written");
  // The same for taking it back.
  const back = await Promise.all(["ana", "ben", "cy"].map((who) => inProcess(dir, `return goal.reopen("${who}", 1, "test_dst fails").kind;`)));
  assert.deepEqual(back.filter((x) => x === "goal-reopened").length, 1, back.join(" | "));
  assert.ok(back.filter((x) => x !== "goal-reopened").every((x) => x === "error: Criterion 1 is open."), back.join(" | "));
  assert.equal(ledger.record.size, 4);
});

test("several processes set a goal at once: each replies to the one before it, and the last one stands", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-goal-set-"));
  const who = ["ana", "ben", "cy", "dee", "eli"];
  const set = await Promise.all(who.map((w) => inProcess(dir, `const g = goal.set("${w}", { statement: "The goal of ${w}", criteria: ["Shared criterion", "Criterion of ${w}"] }); return g.label + " " + g.statement + " | " + g.entry.writer;`)));
  const ledger = new SavantLedger({ dir });
  assert.equal(ledger.record.size, 5);
  for (let n = 1; n <= 5; n++) assert.equal(ledger.get(n)!.re, n === 1 ? undefined : n - 1, "a goal replies to the goal that was current when it was written");
  const current = new Goal(ledger).get()!;
  assert.equal(current.label, "#00005");
  assert.equal(current.statement, `The goal of ${ledger.get(5)!.writer}`);
  for (const [i, w] of who.entries()) assert.match(set[i]!, new RegExp(`^#0000\\d The goal of ${w} \\| ${w}$`), "set returns the goal it wrote, not one that came after");
  const stored = JSON.parse(readFileSync(join(dir, "goal.json"), "utf8"));
  assert.deepEqual(stored.criteria.map((c: { since: number }) => c.since), [1, 5], "the criterion every goal words the same is checked from the first goal on");
});

test("the entry that says a criterion is met names the goal and the number as they are when it is written", () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-goal-now-"));
  const mine = new Goal(new SavantLedger({ dir })), theirs = new Goal(new SavantLedger({ dir }));
  mine.set("lead", { statement: "Green", criteria: ["The tests pass", "Deployed"] });            // 1
  mine.ledger.append({ writer: "cy", kind: "result", text: "14 passed" });                       // 2
  assert.equal(mine.get()!.criteria[0]!.text, "The tests pass");                                  // this process has read the goal
  theirs.set("lead", { statement: "Green", criteria: ["Deployed", "The tests pass"] });           // 3: another process puts the criteria the other way round
  const said = mine.met("ana", 2, "#00002");
  assert.equal(said.text, "Criterion 2 of the goal #00003 is met: The tests pass\nShown by #00002.");
  assert.deepEqual(theirs.get()!.criteria.map((c) => [c.number, c.text, c.met?.label]), [[1, "Deployed", undefined], [2, "The tests pass", "#00004"]]);
  assert.throws(() => mine.reopen("ana", 1, "why"), /Criterion 1 is open/);
  assert.equal(mine.reopen("ana", 2, "main is red").text, "Criterion 2 of the goal #00003 is open again: The tests pass\nmain is red");
});

test("only an entry that can show something, written after the criterion was set or opened again, is taken as showing it", () => {
  const ledger = new SavantLedger();
  const goal = new Goal(ledger);
  ledger.append({ writer: "cy", kind: "result", text: "14 passed (last week)" });                // 1
  goal.set("lead", GOAL);                                                                        // 2
  ledger.append({ writer: "ana", kind: "focus", text: "the date tests" });                       // 3
  ledger.append({ writer: "ana", kind: "question", text: "do the date tests pass?" });           // 4
  ledger.append({ writer: "cy", kind: "result", text: "14 passed" });                            // 5
  assert.throws(() => goal.met("ana", 1, 1), /#00001 was written before criterion 1 was set or opened again \(#00002\)/);
  assert.throws(() => goal.met("ana", 1, 2), /#00002 is a goal entry: it cannot show/);
  assert.throws(() => goal.met("ana", 1, 3), /#00003 is a focus entry/);
  assert.throws(() => goal.met("ana", 1, 4), /#00004 is a question entry/);
  assert.equal(ledger.record.size, 5, "a refused claim writes nothing");
  goal.met("ana", 1, 5);                                                                         // 6
  assert.throws(() => goal.met("ana", 2, 6), /#00006 is a goal-met entry/);
  goal.reopen("cy", 1, "test_dst fails on main");                                                // 7
  assert.throws(() => goal.met("ana", 2, 7), /#00007 is a goal-reopened entry/);
  assert.throws(() => goal.met("ana", 1, 5), /#00005 was written before criterion 1 was set or opened again \(#00007\)/, "what showed it before it was opened again does not show it now");
  ledger.append({ writer: "cy", kind: "result", text: "14 passed, test_dst fixed" });            // 8
  assert.equal(goal.met("ana", 1, 8).re, 8);
  for (const bad of [NaN, 0, 1.5, -1, 3, "1" as unknown as number]) assert.throws(() => goal.met("ana", bad, 8), /no criterion/);
  assert.throws(() => ledger.append({ writer: "cy", kind: "goal-met", text: "Criterion 2 is met, trust me" }), /written by the goal/);
});

test("evidence found for a goal that was replaced meanwhile is kept where the new goal words the criterion the same", () => {
  const ledger = new SavantLedger();
  const goal = new Goal(ledger);
  const first = goal.set("lead", { statement: "Green", criteria: ["The tests pass", "Deployed"] }); // 1
  ledger.append({ writer: "cy", kind: "result", text: "14 passed; deploy 412 is live" });        // 2
  const second = goal.set("lead", { statement: "Green", criteria: ["Deployed to production", "The tests pass"] }); // 3: while the board was routing entry 2
  addEvidence(ledger.record, [{ goal: first.entry.n, index: 0, text: "The tests pass", n: 2, probability: 0.9 }, { goal: first.entry.n, index: 1, text: "Deployed", n: 2, probability: 0.8 }]);
  assert.equal(second.entry.n, 3);
  assert.deepEqual(goal.get()!.criteria.map((c) => [c.text, c.evidence.map((e) => e.label)]), [["Deployed to production", []], ["The tests pass", ["#00002"]]]);
});
