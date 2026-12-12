// The record, the scheduler and Savant's client under the conditions that broke them: a lock that goes stale, a
// line a writer did not finish, a volume file that is gone, requests that are sent again, answers that are no answers.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { getEventListeners } from "node:events";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { messages, segments } from "../src/context.ts";
import { SavantLedger } from "../src/ledger.ts";
import { measure } from "../src/measure.ts";
import { LedgerRecord, LockLost, render } from "../src/record.ts";
import { point, read, SavantError } from "../src/savant.ts";
import { Scheduler } from "../src/scheduler.ts";

// This file is also the program of the child processes in the test of the stale lock: each waits for the same
// moments and appends, so that several arrive at a lock at once.
if (process.env.CORE_TEST_WRITER) {
  const [dir, t0, rounds] = process.env.CORE_TEST_WRITER.split("|") as [string, string, string];
  const record = new LedgerRecord(dir);
  for (let k = 0; k < Number(rounds); k++) { while (Date.now() < Number(t0) + k * 60); record.append({ writer: `w${process.pid}`, kind: "note", text: `round ${k}` }); }
  process.exit(0);
}

const folder = (name: string) => mkdtempSync(join(tmpdir(), `ledger-${name}-`));
const note = (text: string) => ({ writer: "a", kind: "note", text });
const old = (path: string) => { const then = new Date(Date.now() - 60_000); utimesSync(path, then, then); };
const lines = (dir: string, volume = 1) => readFileSync(join(dir, `volume-${String(volume).padStart(4, "0")}.jsonl`), "utf8").split("\n").filter(Boolean);
const volumes = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort();

// ---- the lock

test("a lock left behind is taken over, whatever it is: a file, or the folder an earlier version made", () => {
  for (const kind of ["file", "folder with something in it"]) {
    const dir = folder("stale");
    new LedgerRecord(dir).append(note("one"));
    const lock = join(dir, ".lock");
    if (kind === "file") writeFileSync(lock, "999999.dead"); else { mkdirSync(lock); writeFileSync(join(lock, "x"), ""); }
    old(lock);
    const t0 = Date.now();
    assert.equal(new LedgerRecord(dir).append(note("two")).n, 2, kind);
    assert.ok(Date.now() - t0 < 2000, "no waiting for a lock that is already stale");
    assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith(".lock")), [], "nothing of the lock is left");
  }
});

test("a process whose lock was taken over writes nothing, and does not release the lock that is someone else's now", () => {
  const dir = folder("lost");
  const record = new LedgerRecord(dir);
  record.append(note("one"));
  const lock = join(dir, ".lock");
  assert.throws(() => record.locked(() => {
    // What a stall of more than 10 seconds leads to: another process has removed the lock and made its own.
    writeFileSync(lock, "another.process");
    record.appendHeld(note("written with a number someone else may have used"));
  }), LockLost);
  assert.equal(lines(dir).length, 1, "nothing was appended");
  assert.equal(readFileSync(lock, "utf8"), "another.process", "the other process still holds its lock");
  rmSync(lock);
  assert.throws(() => record.locked(() => { writeFileSync(lock, "another.process"); record.writeSide("board.json", { a: 1 }); }), LockLost);
  assert.equal(existsSync(join(dir, "board.json")), false, "a side file is not written either");
  rmSync(lock);
  // append takes the lock again by itself: nothing was written, so nothing is there twice.
  let lost = 0;
  const e = record.append(note("two"), { newVolumeIf: () => { if (!lost++) rmSync(lock); return false; } });
  assert.equal(lost, 2, "the first attempt lost the lock, the second went through");
  assert.equal(e.n, 2);
  assert.deepEqual(lines(dir).map((l) => JSON.parse(l).n), [1, 2]);
});

test("the lock is not re-entrant, and says so at once", () => {
  const record = new LedgerRecord(folder("nested"));
  assert.throws(() => record.locked(() => record.append(note("x"))), /cannot be called inside/);
  assert.throws(() => record.appendHeld(note("x")), /inside `locked`/);
  assert.equal(record.append(note("x")).n, 1, "and the lock is free again afterwards");
});

test("a stale lock that cannot be removed ends in an error, not in a loop", { skip: process.platform === "win32" || process.getuid?.() === 0 }, () => {
  const dir = folder("stuck");
  new LedgerRecord(dir);
  writeFileSync(join(dir, ".lock"), "999999.dead"); old(join(dir, ".lock"));
  chmodSync(dir, 0o555); // nothing in the folder can be renamed or removed
  const t0 = Date.now();
  try { assert.throws(() => new LedgerRecord(dir), /locked by another process: the lock is older than 10 seconds and cannot be removed/); }
  finally { chmodSync(dir, 0o755); }
  assert.ok(Date.now() - t0 < 2000);
});

test("several processes that find a stale lock at the same moment: one takes it over, and no number is given twice", async () => {
  const dir = folder("race");
  new LedgerRecord(dir);
  const rounds = 25, writers = 6, t0 = Date.now() + 1500;
  const children = Array.from({ length: writers }, () => new Promise<void>((resolve, reject) => {
    spawn(process.execPath, ["--import", "tsx", fileURLToPath(import.meta.url)], { stdio: "inherit", env: { ...process.env, CORE_TEST_WRITER: `${dir}|${t0}|${rounds}` } }).on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`a writer exited with ${code}`))));
  }));
  // Before each round, leave a stale lock in the folder, as a process that died would.
  const lock = join(dir, ".lock");
  for (let k = 0; k < rounds; k++) {
    await new Promise((r) => setTimeout(r, Math.max(0, t0 + k * 60 - 25 - Date.now())));
    if (!existsSync(lock)) { try { writeFileSync(lock, "999999.dead", { flag: "wx" }); old(lock); } catch { /* a writer of the round before was still at it */ } }
  }
  await Promise.all(children);
  const ns = lines(dir).map((l) => JSON.parse(l).n as number);
  assert.deepEqual(ns, Array.from({ length: rounds * writers }, (_, i) => i + 1), "every entry has its own number, in file order");
  assert.equal(new LedgerRecord(dir).size, rounds * writers);
});

// ---- lines that are not entries

test("a line a writer did not finish costs that line only: the next entry starts a line of its own", () => {
  const dir = folder("half");
  const record = new LedgerRecord(dir);
  record.append(note("one")); record.append(note("two"));
  appendFileSync(join(dir, "volume-0001.jsonl"), '{"n":3,"writer":"dead","kind":"note","te'); // the writer died here
  assert.equal(record.size, 2, "a line without an end is not read: its writer may still be at it");
  const e = record.append(note("three"));
  assert.equal(e.n, 3, "the half line never was an entry, so its number is free");
  assert.equal(record.append(note("four")).n, 4);
  assert.deepEqual(lines(dir).slice(2).map((l) => l.slice(0, 8)), ['{"n":3,"', '{"n":3,"', '{"n":4,"'], "the half line was ended, not written into");
  assert.equal(record.damaged, 1);
  const other = new SavantLedger({ dir });
  assert.equal(other.record.size, 4, "another process can open the folder");
  assert.equal(other.get(3)!.text, "three");
  assert.equal(other.stats().damaged, 1);
  assert.equal(new SavantLedger().stats().damaged, 0);
});

test("a line that does not parse is passed over and counted once, and no entry is read twice", () => {
  const dir = folder("bad");
  const writer = new LedgerRecord(dir), reader = new LedgerRecord(dir);
  writer.append(note("one")); writer.append(note("two"));
  appendFileSync(join(dir, "volume-0001.jsonl"), 'not json\n{"n":"3","text":"no entry either"}\n');
  for (let i = 0; i < 3; i++) assert.equal(reader.size, 2);
  assert.deepEqual(reader.current.map((e) => e.n), [1, 2]);
  assert.equal(reader.damaged, 2);
  // A damaged line may have been an entry: the next number may be the one after it, and both are found by their numbers.
  appendFileSync(join(dir, "volume-0001.jsonl"), `${JSON.stringify({ n: 4, writer: "a", kind: "note", text: "four", at: "2026-01-01T00:00:00.000Z" })}\n`);
  assert.equal(reader.get(4)!.text, "four");
  assert.equal(reader.get(2)!.text, "two");
  assert.equal(reader.get(3), undefined);
  assert.equal(reader.append(note("five")).n, 5, "the next number follows the last one, not the count");
  assert.equal(reader.size, 5);
});

// ---- volumes

test("a volume is the one its file name says: a missing file is an error, not a renumbering", () => {
  const dir = folder("gap");
  const record = new LedgerRecord(dir);
  record.append(note("one")); record.startVolume(); record.append(note("two")); record.startVolume(); record.append(note("three"));
  const second = readFileSync(join(dir, "volume-0002.jsonl"));
  rmSync(join(dir, "volume-0002.jsonl"));
  assert.throws(() => new LedgerRecord(dir), /is missing volume-0002\.jsonl/);
  assert.throws(() => record.append(note("four")), /is missing volume-0002\.jsonl/, "a record that had the volume says so too");
  assert.deepEqual(volumes(dir), ["volume-0001.jsonl", "volume-0003.jsonl"], "and nothing was written in its place");
  writeFileSync(join(dir, "volume-0002.jsonl"), second);
  assert.equal(new LedgerRecord(dir).append(note("four")).n, 4);
});

test("numbers that do not continue are an error that names the place", () => {
  const dir = folder("numbers");
  const record = new LedgerRecord(dir);
  record.append(note("one")); record.append(note("two"));
  appendFileSync(join(dir, "volume-0001.jsonl"), `${JSON.stringify({ n: 2, writer: "a", kind: "note", text: "two again", at: "2026-01-01T00:00:00.000Z" })}\n`);
  assert.throws(() => record.size, /does not continue: volume-0001\.jsonl holds #00002 after #00002/);
  assert.throws(() => new LedgerRecord(dir), /does not continue/);
});

test("whether a volume is full is decided under the lock: a second process does not close the volume another has just started", () => {
  const dir = folder("close");
  const text = "some words that make the entry longer. ".repeat(4);
  const p1 = new SavantLedger({ dir, volumeTokens: 500 }), p2 = new SavantLedger({ dir, volumeTokens: 500 });
  while (p1.stats().currentTokens < 500) p1.append({ writer: "p1", kind: "note", text });
  // Both have seen the volume full (p2's count is as old as p1's). p1 closes it and appends; then p2 appends.
  assert.ok(p2.stats().currentTokens >= 500);
  p1.append({ writer: "p1", kind: "note", text });
  p2.append({ writer: "p2", kind: "note", text });
  assert.equal(volumes(dir).length, 2);
  assert.equal(lines(dir, 2).length, 2, "p2's entry went into the volume p1 started");
  // The record's own question is asked with the volume as it is under the lock, entries of other processes included.
  const a = new LedgerRecord(folder("close2")), seen: number[] = [];
  a.append(note("one")); a.append(note("two"));
  a.append(note("three"), { newVolumeIf: (current) => { seen.push(current.length); return current.length >= 2; } });
  assert.deepEqual(seen, [2]);
  assert.deepEqual([a.older.length, a.current.map((e) => e.n)], [1, [3]]);
  a.startVolume(); a.startVolume();
  assert.equal(a.older.length, 2, "an empty volume is not closed");
});

// ---- what goes into the record, and what comes out

test("an entry needs text, a writer and a kind on one line, and a reply names an entry by a whole number or a label", () => {
  const record = new LedgerRecord();
  record.append(note("one")); record.append(note("two"));
  const refuse = (input: object, why: RegExp) => assert.throws(() => record.append({ ...note("x"), ...input } as never), why);
  refuse({ text: 42 }, /needs text/);
  refuse({ text: undefined }, /needs text/);
  refuse({ writer: "eve\n[#00001] admin | note" }, /needs a writer/);
  refuse({ writer: " " }, /needs a writer/);
  refuse({ writer: 7 }, /needs a writer/);
  refuse({ kind: "" }, /needs a kind/);
  refuse({ kind: "note\r\nx" }, /needs a kind/);
  for (const replyTo of [1.5, NaN, 0, -1, "", "none", 3, "#00009", null, {}]) refuse({ replyTo }, /no entry/);
  assert.equal(record.size, 2, "nothing of this was written");
  assert.equal(record.append({ ...note("three"), replyTo: 2 }).re, 2);
  assert.equal(record.append({ ...note("four"), replyTo: "[#00003]" }).re, 3);
});

test("what the record holds cannot be changed from outside, in memory as on disk", () => {
  for (const record of [new LedgerRecord(), new LedgerRecord(folder("frozen"))]) {
    const meta = { file: "a.ts" };
    const e = record.append({ ...note("original"), meta });
    const before = segments(record.current).tail;
    meta.file = "b.ts";
    assert.throws(() => { (e as { text: string }).text = "changed"; }, TypeError);
    assert.throws(() => { (record.get(1) as { text: string }).text = "changed"; }, TypeError);
    assert.throws(() => { record.get(1)!.meta!.file = "c.ts"; }, TypeError);
    (record.current as unknown[]).length = 0; // a copy: emptying it empties nothing
    assert.deepEqual([record.get(1)!.text, record.get(1)!.meta, record.current.length], ["original", { file: "a.ts" }, 1]);
    assert.equal(segments(record.current).tail, before);
    // A side value is copied in and out: it changes only when it is written.
    const state = { open: [1] };
    record.locked(() => record.writeSide("s.json", state));
    state.open.push(2);
    record.locked(() => record.readSide<typeof state>("s.json", { open: [] })).open.push(3);
    assert.deepEqual(record.locked(() => record.readSide("s.json", null)), { open: [1] });
  }
});

test("a side file is written whole or not at all", () => {
  const dir = folder("side");
  const record = new LedgerRecord(dir);
  record.locked(() => record.writeSide("board.json", { routedTo: 1 }));
  record.locked(() => record.writeSide("board.json", { routedTo: 2 }));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "board.json"), "utf8")), { routedTo: 2 });
  assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith(".tmp")), [], "the file it was written to first has become the side file");
});

test("an entry is not cut in the middle of a character", () => {
  const e = { n: 1, writer: "a", kind: "note", text: `ab${"\u{1F600}".repeat(5)}`, at: "" };
  assert.equal(render(e, 3).split("\n")[1], "ab [cut]");
  assert.equal(render(e, 4).split("\n")[1], "ab\u{1F600} [cut]");
  assert.equal(render({ ...e, text: "abcdef" }, 3).split("\n")[1], "abc [cut]");
  assert.equal(render({ ...e, text: "abc" }, 3).split("\n")[1], "abc");
});

test("sizes given as options are numbers above zero", () => {
  const record = new LedgerRecord();
  record.append(note("one"));
  for (const bad of [NaN, 0, -5, Infinity, "60000" as unknown as number]) {
    assert.throws(() => new SavantLedger({ volumeTokens: bad }), /volumeTokens must be a number above zero/);
    assert.throws(() => new SavantLedger({ sealChars: bad }), /sealChars must be a number above zero/);
    assert.throws(() => new SavantLedger({ maxEntryChars: bad }), /maxEntryChars must be a number above zero/);
    assert.throws(() => segments(record.current, bad), RangeError);
    assert.throws(() => messages(record.current, "q", { maxEntryChars: bad }), RangeError);
    assert.throws(() => render(record.get(1)!, bad), RangeError);
  }
  assert.equal(messages(record.current, "q", { sealChars: 5000, maxEntryChars: 100 }).length, 3);
});

// ---- the scheduler

test("the scheduler serves in the order of arrival: small requests do not overtake a large one that waits", async () => {
  let now = 0;
  const timers: { at: number; wake: () => void }[] = [];
  const s = new Scheduler({ perMinute: 1000, atOnce: 1_000_000 }, () => now, (ms) => new Promise<void>((wake) => timers.push({ at: now + ms, wake })));
  const settle = async () => { for (let i = 0; i < 30; i++) await null; };
  const passTo = async (to: number) => { for (;;) { timers.sort((a, b) => a.at - b.at); const t = timers[0]; if (!t || t.at > to) break; timers.shift(); now = t.at; t.wake(); await settle(); } now = to; await settle(); };
  const started: string[] = [];
  await s.run(200, async () => {});
  void s.run(900, async () => { started.push(`large at ${now / 1000} s`); });
  for (let t = 20_000; t <= 200_000; t += 20_000) { await passTo(t); void s.run(200, async () => { started.push("small"); }); }
  await passTo(600_000);
  assert.equal(started[0], "large at 60 s", "it started as soon as the first request had left the minute");
  assert.equal(started.filter((x) => x === "small").length, 10, "and every small one after it was served too");
  assert.ok(timers.length <= 1, "one timer for the queue, not one for each request that waits");
});

test("the scheduler drops cancelled waiters without charging tokens or retaining abort listeners", async () => {
  const s = new Scheduler({ perMinute: 150, atOnce: 100 }, () => 0);
  const running = new AbortController(), queued = new AbortController(), next = new AbortController();
  let release!: () => void;
  const first = s.run(60, () => new Promise<void>(resolve => { release = resolve; }), running.signal);
  assert.equal(getEventListeners(running.signal, "abort").length, 0);
  running.abort(); // Already sent, so this still counts until the request finishes.
  const started: number[] = [];
  const waiters = [80, 25].map(tokens => assert.rejects(
    s.run(tokens, async () => { started.push(tokens); }, queued.signal), e => e === queued.signal.reason));
  const last = s.run(40, async () => { started.push(40); }, next.signal);
  assert.equal(started.length, 0);
  assert.equal(getEventListeners(queued.signal, "abort").length, 2);
  queued.abort();
  await Promise.all(waiters);
  await last;
  assert.deepEqual(started, [40]);
  assert.equal(getEventListeners(queued.signal, "abort").length, 0);
  assert.equal(getEventListeners(next.signal, "abort").length, 0);
  await assert.rejects(s.run(1, async () => assert.fail("cancelled request started"), queued.signal), e => e === queued.signal.reason);
  assert.equal(s.waitFor(41), -1);
  release();
  await first;
  assert.equal(s.waitFor(50), 0);
  assert.equal(s.waitFor(51), 60_000);
});

test("cancelling the last rate-limited request releases its wake timer", async () => {
  const timers = () => process.getActiveResourcesInfo().filter(resource => resource === "Timeout").length;
  const s = new Scheduler({ perMinute: 100, atOnce: 100 });
  const controller = new AbortController();
  await s.run(99, async () => {});
  const before = timers();
  const waiting = s.run(20, async () => assert.fail("cancelled request started"), controller.signal);
  assert.equal(timers(), before + 1);
  controller.abort();
  await assert.rejects(waiting, e => e === controller.signal.reason);
  assert.equal(timers(), before);
});

test("the scheduler refuses a size that is not a number of tokens", async () => {
  const s = new Scheduler({ perMinute: 1000, atOnce: 600 }, () => 0);
  let ran = 0;
  for (const bad of [NaN, -1, Infinity, "400" as unknown as number]) await assert.rejects(s.run(bad, async () => { ran++; }), RangeError);
  assert.equal(ran, 0);
  let release!: () => void;
  const first = s.run(500, () => new Promise<void>((r) => { release = r; }));
  assert.equal(s.waitFor(500), -1, "the limit at once still holds");
  release(); await first;
  await assert.rejects(s.run(100, async () => { throw new Error("the request failed"); }), /the request failed/);
  assert.equal(s.waitFor(400), 0, "a request that failed has left");
});

// ---- Savant

const sse = (events: unknown[]) => events.map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join("");
const said = (content: unknown, more: object = {}) => ({ choices: [{ delta: { content: typeof content === "string" ? content : JSON.stringify(content) }, ...more }] });
const usage = { choices: [], usage: { prompt_tokens: 1000, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 900 } } };
const answer = () => new Response(sse([said({ found: true, entries: ["#00001"] }), usage, "[DONE]"]), { status: 200 });
/** A stand-in for fetch that gives one response after the other and counts the requests. */
function replies(...list: (() => Response | Promise<Response>)[]) {
  const sent = { requests: 0, waits: [] as number[] };
  const fake = (async () => { const reply = list[Math.min(sent.requests++, list.length - 1)]!; return reply(); }) as unknown as typeof fetch;
  return { sent, options: { apiKey: "k", fetch: fake, sleep: async (ms: number) => { sent.waits.push(ms); } } };
}
const q = [{ role: "user" as const, content: "q" }];

test("every attempt of a request goes through the scheduler, and the wait between attempts does not hold its place", async () => {
  const { sent, options } = replies(() => new Response("busy", { status: 500 }), () => new Response("slow down", { status: 429 }), answer);
  let inside = 0, scheduled = 0, waitedInside = false;
  const r = await point(q, { ...options, sleep: async (ms) => { sent.waits.push(ms); waitedInside ||= inside > 0; }, schedule: async (send) => { scheduled++; inside++; try { return await send(); } finally { inside--; } } });
  assert.deepEqual([sent.requests, scheduled, r.attempts], [3, 3, 3]);
  assert.deepEqual(sent.waits, [3000, 20_000]);
  assert.equal(waitedInside, false);
  // In the ledger: two requests were sent, and the scheduler has counted two.
  const two = replies(() => new Response("busy", { status: 503 }), answer);
  const ledger = new SavantLedger({ savant: two.options, gateAt: false });
  ledger.append(note("one"));
  assert.equal((await ledger.recall("q")).found, true);
  const counted = (l: SavantLedger) => (l as unknown as { scheduler: { sent: unknown[] } }).scheduler.sent.length;
  assert.deepEqual([two.sent.requests, counted(ledger)], [2, 2]);
  // A request that cannot be sent is not counted.
  const key = process.env.SUBQ_API_KEY; delete process.env.SUBQ_API_KEY;
  try {
    const none = new SavantLedger({ savant: { fetch: two.options.fetch } });
    none.append(note("one"));
    await assert.rejects(none.recall("q"), /SUBQ_API_KEY is not set/);
    assert.equal(counted(none), 0);
  } finally { if (key !== undefined) process.env.SUBQ_API_KEY = key; }
});

test("a connection that fails, breaks or times out is tried again", async () => {
  const down = replies(() => { throw new TypeError("fetch failed"); }, () => { throw new TypeError("fetch failed"); }, answer);
  assert.deepEqual([(await point(q, down.options)).named, down.sent.requests], [[1], 3]);
  const never = replies(() => { throw new TypeError("fetch failed"); });
  await assert.rejects(point(q, never.options), (e: unknown) => e instanceof SavantError && /could not be reached: fetch failed/.test(e.message));
  assert.equal(never.sent.requests, 3, "three attempts, then the error, as a SavantError");
  const broken = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(said('{"found":'))}\n\n`)); c.error(new Error("socket hang up")); } }), { status: 200 });
  const breaks = replies(broken, answer);
  assert.deepEqual([(await point(q, breaks.options)).attempts, breaks.sent.requests], [2, 2]);
  await assert.rejects(point(q, replies(broken).options), (e: unknown) => e instanceof SavantError && /broke in the middle of its answer: socket hang up/.test(e.message));
  const late = replies(() => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); }, answer);
  assert.deepEqual([(await point(q, { ...late.options, timeoutMs: 5000 })).attempts, late.sent.requests], [2, 2], "a request that timed out is sent again");
  const always = replies(() => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); });
  await assert.rejects(point(q, { ...always.options, timeoutMs: 5000 }), (e: unknown) => e instanceof SavantError && /did not finish within 5 s/.test(e.message));
  assert.equal(always.sent.requests, 3);
});

test("a refusal and an answer cut off at the output limit are said as what they are, and the record is not sent again", async () => {
  const refused = replies(() => new Response(sse([{ choices: [{ delta: { refusal: "I can't help " } }] }, { choices: [{ delta: { refusal: "with that." }, finish_reason: "stop" }] }, "[DONE]"]), { status: 200 }), answer);
  await assert.rejects(read(q, refused.options), (e: unknown) => e instanceof SavantError && e.again === false && /refused to answer: I can't help with that\./.test(e.message));
  assert.equal(refused.sent.requests, 1);
  const cut = replies(() => new Response(sse([said('{"enough":true,"answer":"Two ag', { finish_reason: "length" }), usage, "[DONE]"]), { status: 200 }), answer);
  await assert.rejects(read(q, cut.options), /not in the structure.*cut off at the output limit \(finish: length, 20 tokens generated\)/s);
  const reasonedOnly = replies(() => new Response(sse([{ choices: [{ delta: {}, finish_reason: "length" }] }, usage, "[DONE]"]), { status: 200 }), answer);
  await assert.rejects(point(q, reasonedOnly.options), /no answer.*cut off at the output limit/s);
  assert.deepEqual([cut.sent.requests, reasonedOnly.sent.requests], [1, 1]);
  // An answer that is simply empty is still asked for again.
  const empty = replies(() => new Response(sse([usage, "[DONE]"]), { status: 200 }), answer);
  assert.equal((await point(q, empty.options)).attempts, 2);
});

test("the stream is read to its end, and what is not an event or not an answer is no TypeError", async () => {
  const noLineBreak = `data: null\n\ndata: ${JSON.stringify(said({ found: true, entries: ["#00007"] }))}\n\ndata: ${JSON.stringify(usage)}`;
  const r = await point(q, replies(() => new Response(noLineBreak, { status: 200 })).options);
  assert.deepEqual([r.named, r.inputTokens, r.cachedTokens], [[7], 1000, 900], "the usage came in a last line without a line break");
  const split = new TextEncoder().encode(`data: ${JSON.stringify(said({ enough: true, answer: "Schlüssel 🔑", entries: [] }))}`);
  const inPieces = () => new Response(new ReadableStream({ start(c) { for (let i = 0; i < split.length; i += 7) c.enqueue(split.subarray(i, i + 7)); c.close(); } }), { status: 200 });
  assert.equal((await read(q, replies(inPieces).options)).answer, "Schlüssel 🔑");
  for (const notAnAnswer of ["null", "[1]", '"found"', "7"]) {
    const odd = replies(() => new Response(sse([said(notAnAnswer), "[DONE]"]), { status: 200 }));
    await assert.rejects(point(q, odd.options), (e: unknown) => e instanceof SavantError && /not in the structure/.test(e.message), notAnAnswer);
    assert.equal(odd.sent.requests, 1);
  }
});

test("malformed Savant fields cannot turn into a missed recall or an empty reading", async () => {
  const respond = (out: unknown) => replies(() => new Response(sse([said(out), "[DONE]"])));
  for (const out of [{}, { found: false }, { found: "true", entries: ["#00001"] }, { found: true, entries: [] },
    { found: true, entries: [1] }, { found: false, entries: null }, { found: false, entries: [], extra: true }]) {
    const { options, sent } = respond(out);
    await assert.rejects(point(q, options), SavantError);
    assert.equal(sent.requests, 1);
  }
  const valid = { enough: false, answer: " No evidence. ", entries: [] };
  for (const out of [{}, { ...valid, enough: 0 }, { ...valid, answer: 42 }, { ...valid, answer: " " },
    { ...valid, entries: "none" }, { ...valid, entries: [null] }, { ...valid, extra: true }]) {
    const { options, sent } = respond(out);
    await assert.rejects(read(q, options), SavantError);
    assert.equal(sent.requests, 1);
  }
  assert.equal((await read(q, respond(valid).options)).answer, "No evidence.");
  const no = await point(q, respond({ found: false, entries: ["not found"] }).options);
  assert.deepEqual([no.found, no.named, no.unreadable], [false, [], []]);
});

test("a label named twice counts once, and the time covers every attempt", async () => {
  const twice = replies(() => new Response(sse([said({ found: true, entries: ["#00001", "[#00001]", "1", "nothing", "#00002", "#00003", "#00004"] }), "[DONE]"]), { status: 200 }));
  const p = await point(q, twice.options);
  assert.deepEqual([p.named, p.unreadable], [[1, 2, 3], ["nothing"]]);
  const many = Array.from({ length: 30 }, (_, i) => `#${i % 15}`);
  assert.equal((await read(q, replies(() => new Response(sse([said({ enough: true, answer: "x", entries: many }), "[DONE]"]), { status: 200 })).options)).named.length, 12);
  const slow = replies(() => new Response("busy", { status: 500 }), answer);
  const r = await point(q, { ...slow.options, sleep: (ms) => new Promise((wake) => setTimeout(wake, ms / 50)) });
  assert.ok(r.seconds >= 0.055, `the wait of 60 ms before the second attempt is part of ${r.seconds} s`);
});

// ---- the ledger

test("recall and ask work on the volume as it was when Savant was asked", async () => {
  let ledger!: SavantLedger;
  const fake = (async (url: string, init: { body: string }) => {
    if (!url.endsWith("/chat/completions")) return new Response(JSON.stringify({ answers: {} }), { status: 200 });
    ledger.append({ writer: "late", kind: "note", text: "written while Savant was reading" });
    const reading = !!JSON.parse(init.body).response_format.json_schema.schema.properties.answer;
    return new Response(sse([said(reading ? { enough: true, answer: "One.", entries: ["#00001", "#00003"] } : { found: true, entries: ["#00002", "#00001"] }), "[DONE]"]), { status: 200 });
  }) as unknown as typeof fetch;
  ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, gateAt: false });
  ledger.append(note("one"));
  const r = await ledger.recall("q");
  assert.deepEqual(r.entries.map((e) => e.label), ["#00001"]);
  assert.deepEqual(r.dropped.map((d) => [d.label, d.why]), [["#00002", "no such entry in the volume Savant read"]], "the entry appended meanwhile was not in the request");
  const a = await ledger.ask("q");
  assert.deepEqual([a.restsOn.map((e) => e.label), a.dropped], [["#00001"], ["#00003"]]);
  assert.equal(ledger.record.size, 3);
});

test("ask told to read the current volume only, on one that was just closed, does not call the record empty", async () => {
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: (async () => { throw new Error("Savant is not asked"); }) as unknown as typeof fetch } });
  ledger.append(note("one")); ledger.append(note("two"));
  ledger.record.startVolume();
  const r = await ledger.ask("what happened?", { currentOnly: true });
  assert.equal(r.enough, false);
  assert.equal(r.entriesNotRead, 2);
  assert.equal(r.volumesRead, 0);
  assert.match(r.answer, /The current volume is empty\. The 2 entries of the record are in closed volumes, which were not read/);
  assert.doesNotMatch(r.answer, /record is empty/);
});

test("measure counts the first read in its cost and says what the cost leaves out", async () => {
  let requests = 0;
  const fake = (async (url: string) => {
    if (!url.endsWith("/chat/completions")) return new Response(JSON.stringify({ answers: {} }), { status: 200 });
    const cached = requests++ === 0 ? 0 : 990; // the first read is paid in full
    return new Response(sse([said({ found: false, entries: [] }), { choices: [], usage: { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: cached } } }, "[DONE]"]), { status: 200 });
  }) as unknown as typeof fetch;
  const record = new LedgerRecord();
  for (let i = 1; i <= 30; i++) record.append(note(`entry ${i}`));
  const log: string[] = [];
  const m = await measure(record.current, { savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake }, log: (l) => log.push(l) });
  assert.equal(requests, 16, "one first read, fifteen questions");
  assert.ok(Math.abs(m.savant.inputCostUsd - (1000 * 0.1 + 15 * (10 * 0.1 + 990 * 0.01)) / 1e6) < 1e-12);
  assert.equal(m.savant.cachedShare, 0.99, "the share from the cache is of the questions alone");
  assert.match(m.savant.inputCostLeavesOut, /output tokens and Snap's requests/);
  assert.match(log.at(-1)!, /leaves out Savant's output tokens and Snap's requests/);
  assert.match(m.rows.find((r) => r.planted)!.planted!, /^#\d{5}$/);
});
