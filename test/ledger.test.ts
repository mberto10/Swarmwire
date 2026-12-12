import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { messages, segments } from "../src/context.ts";
import { Board } from "../src/board.ts";
import { SavantLedger } from "../src/ledger.ts";
import { wordSearch } from "../src/measure.ts";
import { label, LedgerRecord, parseLabel, render } from "../src/record.ts";
import { Scheduler } from "../src/scheduler.ts";

const note = (i: number) => ({ writer: `A${i % 3}`, kind: "note", text: `Entry number ${i} says something about topic ${i * 7}. `.repeat(20) });

test("labels are read as text, and nothing else is a label", () => {
  assert.equal(label(971), "#00971");
  assert.equal(parseLabel("#00971"), 971);
  assert.equal(parseLabel("[#00971]"), 971);
  assert.equal(parseLabel("971"), 971);
  assert.equal(parseLabel("none"), null);
  assert.equal(parseLabel("9, 71"), null);
});

test("the record keeps entries on disk, in order, with numbers that go on across volumes", () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  const a = new LedgerRecord(dir);
  a.append(note(1)); a.append(note(2));
  a.startVolume();
  a.append(note(3));
  const b = new LedgerRecord(dir);
  assert.equal(b.size, 3);
  assert.equal(b.older.length, 1);
  assert.equal(b.current[0]!.n, 3);
  assert.equal(b.get(2)!.text, note(2).text);
  assert.equal(b.get(4), undefined);
  assert.throws(() => b.append({ writer: "x", kind: "note", text: "  " }));
});

test("appending never changes a sealed segment, so the start of the request stays the same", () => {
  const record = new LedgerRecord();
  for (let i = 1; i <= 40; i++) record.append(note(i));
  const before = segments(record.current, 5000);
  for (let i = 41; i <= 60; i++) record.append(note(i));
  const after = segments(record.current, 5000);
  assert.ok(before.sealed.length >= 3);
  assert.deepEqual(after.sealed.slice(0, before.sealed.length), before.sealed);
  const m1 = messages(record.current.slice(0, 40), "q", { sealChars: 5000 });
  const m2 = messages(record.current, "q", { sealChars: 5000 });
  assert.deepEqual(m2.slice(0, before.sealed.length + 1), m1.slice(0, before.sealed.length + 1));
  assert.match(m2.at(-1)!.content, /^It is now .* UTC\.\nQuestion: q/);
});

test("a long entry is cut for the model but kept whole in the record", () => {
  const record = new LedgerRecord();
  const e = record.append({ writer: "A", kind: "result", text: "x".repeat(9000) });
  assert.ok(render(e, 6000).endsWith("[cut]"));
  assert.equal(record.get(1)!.text.length, 9000);
});

test("the scheduler holds requests back under both limits", async () => {
  let now = 0;
  const s = new Scheduler({ perMinute: 1000, atOnce: 600 }, () => now, async (ms) => { now += ms; });
  assert.equal(s.waitFor(2000), 0, "a request larger than a limit runs alone");
  const order: string[] = [];
  let release!: () => void;
  const first = s.run(400, () => new Promise<void>((r) => { release = () => { order.push("first done"); r(); }; }));
  assert.equal(s.waitFor(400), -1, "a second request of 400 does not fit beside the first");
  const second = s.run(400, async () => { order.push("second ran"); });
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, ["first done", "second ran"]);
  assert.ok(s.waitFor(400) > 0, "800 of 1000 used this minute: the third waits for the minute to pass");
  await s.run(400, async () => { order.push("third ran"); });
  assert.ok(now >= 60_000);
});

// A stand-in for SubQ: Savant names what the test tells it to, Snap gives each entry the probability the test sets.
function fakeSubq(named: string[], fits: (state: string, instructions: string) => number, picks: Record<string, number> = {}) {
  const calls: { url: string; body: any }[] = [];
  const fake = (async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith("/chat/completions")) {
      const reading = !!body.response_format.json_schema.schema.properties.answer;
      const content = JSON.stringify(reading ? { enough: true, answer: "Two agents: A1 and A2.", entries: named } : { found: named.length > 0, entries: named });
      const sse = `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 900 } } })}\n\ndata: [DONE]\n\n`;
      return new Response(sse, { status: 200 });
    }
    const answers: Record<string, unknown> = {};
    for (const [id, q] of Object.entries(body.questions as Record<string, { type: string; criteria: Record<string, unknown> }>)) {
      if (q.type === "noul") answers[id] = { type: "noul", noul: fits(body.state, (q as any).instructions) };
      else { const choice = Object.keys(q.criteria).find((k) => picks[k] !== undefined) ?? "none"; answers[id] = { type: "choice", choice, probabilities: { [choice]: picks[choice] ?? 1 } }; }
    }
    return new Response(JSON.stringify({ answers }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fake, calls };
}

test("recall returns entries word for word, drops what is not a label, not in the record, or under the gate", async () => {
  const { fake, calls } = fakeSubq(["#00003", "#00002", "9, 71"], (state) => (state.includes("the tests failed on the date parser") ? 0.97 : 0.02));
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  ledger.append({ writer: "A1", kind: "action", text: "ran the tests" });
  ledger.append({ writer: "A1", kind: "result", text: "the tests failed on the date parser" });
  ledger.append({ writer: "A2", kind: "note", text: "lunch is at noon" });
  const r = await ledger.recall("Did the test run break anywhere?");
  assert.equal(r.found, true);
  assert.deepEqual(r.entries.map((e) => [e.label, e.entry.text, e.entry.writer, e.from]), [["#00002", "the tests failed on the date parser", "A1", "savant"]]);
  assert.equal(r.entries[0]!.probability, 0.97);
  assert.deepEqual(r.dropped.map((d) => d.label).sort(), ["#00003", "9, 71"]);
  const ghost = fakeSubq(["#00099"], () => 1);
  const other = new SavantLedger({ savant: { apiKey: "k", fetch: ghost.fake }, snap: { apiKey: "k", fetch: ghost.fake } });
  other.append({ writer: "A1", kind: "note", text: "only entry" });
  const g = await other.recall("anything?");
  assert.equal(g.found, false);
  assert.match(g.dropped[0]!.why, /no such entry/);
  assert.deepEqual(r.savant, { inputTokens: 1000, cachedTokens: 900, seconds: r.savant!.seconds });
  const savantCall = calls.find((c) => c.url.endsWith("/chat/completions"))!;
  assert.match(savantCall.body.messages.at(-1).content, /^It is now .* UTC\.\nQuestion: Did the test run break anywhere\?/);
  assert.equal(savantCall.body.response_format.json_schema.schema.properties.entries.items.type, "string");
});

test("nothing named means not found, and the gate is not asked", async () => {
  const { fake, calls } = fakeSubq([], () => 1);
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  ledger.append(note(1));
  const r = await ledger.recall("anything?");
  assert.equal(r.found, false);
  assert.equal(calls.filter((c) => c.url.endsWith("/systemone")).length, 0);
});

test("a full volume is closed, and closed volumes are searched by the scan", async () => {
  const { fake, calls } = fakeSubq([], () => 0.9, { e2: 0.8 });
  const ledger = new SavantLedger({ volumeTokens: 300, savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  for (let i = 1; i <= 6; i++) ledger.append(note(i));
  assert.ok(ledger.stats().volumes >= 2);
  const r = await ledger.recall("what about topic 14?");
  assert.equal(r.scannedVolumes, ledger.stats().volumes - 1);
  assert.deepEqual(r.entries.map((e) => [e.label, e.from]), [["#00002", "scan"]]);
  const savantCall = calls.find((c) => c.url.endsWith("/chat/completions"))!;
  assert.ok(!JSON.stringify(savantCall.body.messages).includes("[#00002]"), "Savant reads only the current volume");
});

test("a scan of a closed volume cannot hide invalid look-back citations in the open volume", async () => {
  const named = ["garbled"];
  const { fake } = fakeSubq(named, state => state.includes("Entry number 2") ? 0.9 : 0.1, { e1: 0.8 });
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  const board = new Board(ledger);
  ledger.append(note(1));
  ledger.record.startVolume();
  ledger.append(note(2));
  board.focus("reader", "topic 14");
  board.catchUp();
  await assert.rejects(board.inbox("reader"), /no valid source/);
  named[0] = "#00002";
  assert.deepEqual((await board.inbox("reader")).map(i => i.label), ["#00002"]);
});

test("word search finds an entry by its words and misses a paraphrase", () => {
  const entries = [{ n: 1, text: "The spare key of the server room is in the lower drawer." }, { n: 2, text: "Lunch is at noon on Fridays." }];
  assert.equal(wordSearch(entries, "where is the spare key of the server room"), 1);
  assert.equal(wordSearch(entries, "second opener, machine hall"), null);
});

test("ask returns Savant's own answer, marked as a reading, with the entries it rests on", async () => {
  const { fake, calls } = fakeSubq(["#00001", "#00003", "#00042", "all of them"], () => 1);
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  ledger.append({ writer: "A1", kind: "action", text: "ran the tests" });
  ledger.append({ writer: "A1", kind: "result", text: "the tests failed" });
  ledger.append({ writer: "A2", kind: "action", text: "ran the tests again" });
  const r = await ledger.ask("How many agents ran the tests?");
  assert.equal(r.answer, "Two agents: A1 and A2.");
  assert.equal(r.enough, true);
  assert.deepEqual(r.restsOn.map((e) => [e.label, e.entry.writer]), [["#00001", "A1"], ["#00003", "A2"]]);
  assert.deepEqual(r.dropped.sort(), ["#00042", "all of them"]);
  assert.equal(r.entriesNotRead, 0);
  assert.equal(r.volumesRead, 1);
  const call = calls.find((c) => c.url.endsWith("/chat/completions"))!;
  assert.equal(call.body.reasoning_effort, "high");
  assert.equal(calls.filter((c) => c.url.endsWith("/systemone")).length, 0, "the gate is for recalled entries, not for a reading");
  // The record messages are the same as in a recall; only the effort and the last message differ.
  await ledger.recall("where did the tests fail?");
  const recall = calls.filter((c) => c.url.endsWith("/chat/completions"))[1]!;
  assert.deepEqual(recall.body.messages.slice(0, -1), call.body.messages.slice(0, -1));
});

test("ask on an empty record says so without asking Savant", async () => {
  const { fake, calls } = fakeSubq([], () => 1);
  const r = await new SavantLedger({ savant: { apiKey: "k", fetch: fake } }).ask("anything?");
  assert.equal(r.enough, false);
  assert.equal(calls.length, 0);
});

test("several processes writing at once: every entry gets its own number, in order, and volumes close once", async () => {
  const { spawn } = await import("node:child_process");
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "ledger-many-"));
  const writers = ["w1", "w2", "w3", "w4", "w5"];
  await Promise.all(writers.map((w) => new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "test/writer.ts", dir, w, "60"], { stdio: "inherit" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${w} exited with ${code}`))));
  })));
  const files = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort();
  const all = files.flatMap((f) => readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { n: number; writer: string; text: string }));
  assert.equal(all.length, 300);
  assert.deepEqual(all.map((e) => e.n), Array.from({ length: 300 }, (_, i) => i + 1), "numbers run from 1 to 300 with no gap and no repeat, in file order");
  for (const w of writers) assert.deepEqual(all.filter((e) => e.writer === w).map((e) => Number(/entry (\d+)/.exec(e.text)![1])), Array.from({ length: 60 }, (_, i) => i), `${w}'s entries are all there, in its own order`);
  assert.ok(files.length > 3, "the small volume size made several volumes");
  assert.ok(files.every((f) => readFileSync(join(dir, f), "utf8").length > 0), "no volume was started twice and left empty");
  const reader = new LedgerRecord(dir);
  assert.equal(reader.size, 300);
  assert.equal(reader.get(300)!.n, 300);
});

test("the board routes each new entry to the agents it concerns and to the question it answers", async () => {
  // Snap stand-in: the parser entry concerns whoever works on the parser, and answers the question about dates.
  const { fake, calls } = fakeSubq([], (entry, asked) => {
    if (/working on this: the date parser/.test(asked)) return /date parser/.test(entry) ? 0.9 : 0.1;
    if (/working on this: the invoice export/.test(asked)) return /invoice/.test(entry) ? 0.9 : 0.05;
    if (/waiting for an answer to this: Why do the date tests fail/.test(asked)) return /leap year/.test(entry) ? 0.95 : 0.02;
    if (/Does this entry answer the question/.test(asked)) return /so two tests fail/.test(entry) ? 0.9 : 0.1; // the second check
    return 0;
  });
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  const board = new Board(ledger, { snap: { apiKey: "k", fetch: fake } });
  board.focus("ana", "the date parser");
  board.focus("ben", "the invoice export");
  const w = await board.watch("ana", "Why do the date tests fail?");
  assert.equal(w.answered, false);
  assert.equal(w.question, "#00003");
  ledger.append({ writer: "cy", kind: "result", text: "the date parser treats 1900 as a leap year, so two tests fail" });
  ledger.append({ writer: "cy", kind: "note", text: "the invoice total is rounded twice" });
  ledger.append({ writer: "ana", kind: "note", text: "date parser: I will fix the leap year rule" });

  const ana = await board.inbox("ana");
  assert.deepEqual(ana.map((i) => [i.label, i.why]), [["#00004", "concerns your work"], ["#00004", "may answer your question"]]);
  assert.equal(ana[1]!.question, "Why do the date tests fail?");
  assert.equal(ana[0]!.entry.text, "the date parser treats 1900 as a leap year, so two tests fail");
  const ben = await board.inbox("ben");
  assert.deepEqual(ben.map((i) => i.label), ["#00005"], "ben gets the invoice note and not the parser entries; nobody gets their own entry");
  assert.deepEqual(await board.inbox("ana"), [], "an inbox is emptied when read");
  assert.equal(ana[1]!.questionLabel, "#00003");
  assert.deepEqual(board.status().open.map((q) => [q.label, q.sent]), [["#00003", 1]], "the question stays open until the asker closes it");
  assert.equal(board.close("ben", "#00003"), false, "only the asker can close it");
  assert.equal(board.close("ana", "#00003"), true);
  assert.deepEqual(board.status().open, []);
  assert.deepEqual(board.status().focus, { ana: "the date parser", ben: "the invoice export" });
  const routed = calls.filter((c) => c.url.endsWith("/systemone") && String(c.body.state).startsWith("A new entry"));
  assert.equal(routed.length, 6, "one request per entry, whatever the number of agents and questions");
  assert.equal(calls.filter((c) => c.url.endsWith("/systemone") && String(c.body.state).startsWith("Someone asks")).length, 1, "only the one flagged entry got the second check: ana's own note is never checked against her question");
  assert.equal((await board.route()).routed, 0, "nothing is routed twice");
});

test("a watched question that the record already answers is answered at once and not kept open", async () => {
  const { fake } = fakeSubq(["#00001"], () => 0.9);
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  ledger.append({ writer: "cy", kind: "result", text: "1900 is treated as a leap year" });
  const w = await new Board(ledger, { snap: { apiKey: "k", fetch: fake } }).watch("ana", "Why do the date tests fail?");
  assert.equal(w.answered, true);
  assert.deepEqual(w.entries.map((e) => e.label), ["#00001"]);
  assert.equal(ledger.record.size, 1);
});

test("an agent that joins late hears what was found before it came: Savant looks back once per focus", async () => {
  const { fake, calls } = fakeSubq(["#00001", "#00002"], (entry, asked) => (/Does this entry answer the question/.test(asked) ? (/pool/.test(entry) ? 0.9 : 0.1) : 0));
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  const board = new Board(ledger, { snap: { apiKey: "k", fetch: fake } });
  ledger.append({ writer: "ben", kind: "finding", text: "E-4471 is the connection pool: max_connections is 5 in the shared pool.conf" });
  ledger.append({ writer: "cy", kind: "note", text: "lunch is at noon" });
  await board.route(); // both entries are routed before eli exists
  board.focus("eli", "The report queue keeps growing; workers stall with E-4471");
  const first = await board.inbox("eli");
  assert.deepEqual(first.map((i) => [i.label, i.why, i.entry.writer]), [["#00001", "concerns your work", "ben"]]);
  const savantCalls = () => calls.filter((c) => c.url.endsWith("/chat/completions")).length;
  assert.equal(savantCalls(), 1);
  assert.match(calls.find((c) => c.url.endsWith("/chat/completions"))!.body.messages.at(-1).content, /just started on this work: The report queue keeps growing/);
  assert.deepEqual(await board.inbox("eli"), []);
  assert.equal(savantCalls(), 1, "the look back happens once per focus");
});

test("the model is shown when an entry was written and what it replies to, and is told the time", () => {
  const record = new LedgerRecord();
  record.append({ writer: "ana", kind: "note", text: "the deploy is frozen", at: "2026-12-10T09:15:42.000Z" });
  const reply = record.append({ writer: "ben", kind: "note", text: "until when?", at: "2026-12-10T09:20:00.000Z", replyTo: "#00001" });
  assert.equal(reply.re, 1);
  assert.equal(render(record.get(1)!).split("\n")[0], "[#00001] ana | note | 2026-12-10 09:15");
  assert.equal(render(reply).split("\n")[0], "[#00002] ben | note | 2026-12-10 09:20 | reply to #00001");
  const last = messages(record.current, "What was written this morning?", { now: new Date("2026-12-10T15:02:00Z") }).at(-1)!.content;
  assert.ok(last.startsWith("It is now 2026-12-10 15:02 UTC.\nQuestion: What was written this morning?"));
  assert.throws(() => record.append({ writer: "cy", kind: "note", text: "x", replyTo: "#00009" }), /no entry/);
});

test("a thread is the entry it goes back to and every reply, and an entry can be read by its label", () => {
  const ledger = new SavantLedger();
  ledger.append({ writer: "ana", kind: "question", text: "who owns the pool config?" });      // 1
  ledger.append({ writer: "ben", kind: "note", text: "unrelated" });                           // 2
  ledger.append({ writer: "cy", kind: "note", text: "the platform team", replyTo: 1 });        // 3
  ledger.append({ writer: "ana", kind: "note", text: "thanks, asking them", replyTo: "#00003" }); // 4
  ledger.append({ writer: "dee", kind: "note", text: "it was changed on the 9th", replyTo: 1 }); // 5
  assert.deepEqual(ledger.thread("#00004").map((e) => e.n), [1, 3, 4, 5]);
  assert.deepEqual(ledger.thread(2).map((e) => e.n), [2]);
  assert.equal(ledger.get("#00003")!.text, "the platform team");
  assert.equal(ledger.get("nonsense"), undefined);
  assert.deepEqual(ledger.thread("#00077"), []);
});

test("a reply reaches the writer of the entry it replies to, without asking a model", async () => {
  const { fake, calls } = fakeSubq([], () => 0);
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  const board = new Board(ledger, { snap: { apiKey: "k", fetch: fake } });
  ledger.append({ writer: "ana", kind: "question", text: "who owns the pool config?" });
  ledger.append({ writer: "cy", kind: "note", text: "the platform team", replyTo: 1 });
  const items = await board.inbox("ana");
  assert.deepEqual(items.map((i) => [i.label, i.why, i.entry.writer]), [["#00002", "replies to your entry", "cy"]]);
  assert.equal(calls.length, 0, "ana has stated no focus, so nothing is asked of any model");
});

test("a group larger than one request is routed in several, and nobody is left out", async () => {
  const { fake, calls } = fakeSubq([], (entry, asked) => (/working on this: topic 299$/m.test(asked) || /working on this: topic 7$/m.test(asked) ? 0.9 : 0));
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  const board = new Board(ledger, { snap: { apiKey: "k", fetch: fake } });
  for (let i = 1; i <= 300; i++) board.focus(`agent-${i}`, `topic ${i}`);
  await board.route();
  calls.length = 0;
  ledger.append({ writer: "someone", kind: "result", text: "a result that concerns topics 7 and 299" });
  await board.route();
  const requests = calls.filter((c) => c.url.endsWith("/systemone"));
  assert.equal(requests.length, 3, "300 agents at 120 decisions a request");
  assert.equal(requests.reduce((n, c) => n + Object.keys(c.body.questions).length, 0), 300);
  assert.ok(requests.every((c) => Object.keys(c.body.questions).length <= 128));
  assert.deepEqual(Object.entries(board.status().waiting).filter(([, n]) => n > 0).map(([a]) => a).sort(), ["agent-299", "agent-7"]);
});

test("routing that a process left unfinished is done again by another, and nothing is delivered twice", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-route-"));
  const { fake } = fakeSubq([], (entry, asked) => (/working on this: the parser/.test(asked) ? 0.9 : 0));
  const options = { dir, savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } };
  const first = new Board(new SavantLedger(options), { snap: options.snap });
  first.focus("ana", "the parser");
  await first.route();
  first.ledger.append({ writer: "cy", kind: "result", text: "the parser fails on leap years" });
  // A process claimed the new entry two minutes ago and died before finishing.
  const { readFileSync, writeFileSync } = await import("node:fs");
  const state = JSON.parse(readFileSync(join(dir, "board.json"), "utf8"));
  writeFileSync(join(dir, "board.json"), JSON.stringify({ ...state, claim: { to: 2, at: Date.now() - 120_000 } }));
  const second = new Board(new SavantLedger(options), { snap: options.snap });
  assert.deepEqual(await second.route(), { routed: 1, decisions: 1 });
  assert.deepEqual((await second.inbox("ana")).map((i) => i.label), ["#00002"]);
  // A claim that is still fresh is waited for, not repeated.
  second.ledger.append({ writer: "cy", kind: "result", text: "the parser also fails on DST" });
  const now = JSON.parse(readFileSync(join(dir, "board.json"), "utf8"));
  writeFileSync(join(dir, "board.json"), JSON.stringify({ ...now, claim: { to: 3, at: Date.now() } }));
  assert.deepEqual(await second.route({ waitMs: 300 }), { routed: 0, decisions: 0, busy: true });
});

test("ask reads every volume separately and combines the answers; closed volumes are asked as parts", async () => {
  const { fake, calls } = fakeSubq(["#00001", "#00005"], () => 1);
  const ledger = new SavantLedger({ volumeTokens: 300, savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  for (let i = 1; i <= 6; i++) ledger.append(note(i));
  const volumes = ledger.stats().volumes;
  assert.ok(volumes >= 2);
  const r = await ledger.ask("How many agents wrote something?");
  const sent = calls.filter((c) => c.url.endsWith("/chat/completions"));
  assert.equal(sent.length, volumes + 1, "one request per volume and one to combine");
  assert.equal(r.volumesRead, volumes);
  assert.equal(r.entriesNotRead, 0);
  assert.match(sent[0]!.body.messages.at(-1).content, /This is part 1 of \d+ of a longer record/);
  assert.match(sent[0]!.body.messages.at(-1).content, /do not give a number: list the things you would count/);
  const combine = sent.at(-1)!.body.messages;
  assert.equal(combine.length, 2, "the combining request holds no record, only the partial answers");
  assert.match(combine[1].content, /Answer from part 1:\nTwo agents: A1 and A2\./);
  assert.deepEqual(r.restsOn.map((e) => e.label), ["#00001", "#00005"], "each label is kept only from the volume that holds that entry");
  const only = await ledger.ask("How many agents wrote something?", { currentOnly: true });
  assert.equal(only.volumesRead, 1);
  assert.ok(only.entriesNotRead > 0);
});

test("recalled entries come back best first by the gate, whichever model named them", async () => {
  // Savant names entry 4 from the current volume; the scan finds entry 2 in a closed one; the gate prefers entry 2.
  const { fake } = fakeSubq(["#00006"], (state) => (/topic 14\b/.test(state.slice(state.indexOf("named as the answer"))) ? 0.95 : 0.6), { e2: 0.8 });
  const ledger = new SavantLedger({ volumeTokens: 300, savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  for (let i = 1; i <= 6; i++) ledger.append(note(i));
  const r = await ledger.recall("what about topic 14?");
  assert.deepEqual(r.entries.map((e) => [e.label, e.from]), [["#00002", "scan"], ["#00006", "savant"]]);
});

test("a request that times out is tried again", async () => {
  let tries = 0;
  const base = fakeSubq(["#00001"], () => 0.9).fake;
  const flaky = (async (url: string, init: any) => { if (url.endsWith("/chat/completions") && tries++ === 0) throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); return base(url, init); }) as unknown as typeof fetch;
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: flaky }, snap: { apiKey: "k", fetch: flaky } });
  ledger.append(note(1));
  const r = await ledger.recall("topic 7?");
  assert.equal(tries, 2);
  assert.deepEqual(r.entries.map((e) => e.label), ["#00001"]);
});
