// The board under load and under failure: large groups, several routing processes, Snap and Savant failing, odd names.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Board } from "../src/board.ts";
import { SavantLedger } from "../src/ledger.ts";
import { gate, route, scan, SnapError, type SnapOptions } from "../src/snap.ts";

type Hooks = { savant?: () => Response | void | Promise<Response | void>; snap?: (body: any) => Response | void | Promise<Response | void> };
// A stand-in for SubQ: Savant names what the test tells it to, Snap gives each decision the probability the test sets.
// A hook runs before the answer: it can hold the request back, fail it, or write to the record meanwhile.
function fakeSubq(named: string[], fits: (state: string, instructions: string) => unknown, hooks: Hooks = {}) {
  const calls: { url: string; body: any }[] = [];
  const fake = (async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith("/chat/completions")) {
      const instead = await hooks.savant?.();
      if (instead) return instead;
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({ found: named.length > 0, entries: named }) } }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 900 } } })}\n\ndata: [DONE]\n\n`, { status: 200 });
    }
    const early = await hooks.snap?.(body);
    if (early) return early;
    const answers: Record<string, unknown> = {};
    for (const [id, q] of Object.entries(body.questions as Record<string, { instructions: string }>)) answers[id] = { type: "noul", noul: fits(body.state, q.instructions) };
    return new Response(JSON.stringify({ answers }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fake, calls };
}
const board = (fake: typeof fetch, options: { dir?: string; maxAnswers?: number } = {}) => new Board(new SavantLedger({ dir: options.dir, savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } }), { maxAnswers: options.maxAnswers });
const stored = (dir: string) => JSON.parse(readFileSync(join(dir, "board.json"), "utf8"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// A Snap whose requests wait until the test lets them through, one at a time or all.
function heldSnap() {
  const waiting: (() => void)[] = [];
  let open = false;
  const { fake } = fakeSubq([], () => 0.9, { snap: () => (open ? undefined : new Promise<void>((r) => waiting.push(r))) });
  return { fake, letThrough: async (n: number) => { for (let i = 0; i < n; i++) { while (!waiting.length) await sleep(5); waiting.shift()!(); await sleep(15); } }, open: () => { open = true; waiting.splice(0).forEach((r) => r()); } };
}

test("every decision about an entry is asked exactly once, whatever the number of readers, questions and criteria, and the answers go to the right ones", async () => {
  // [readers, standing questions, open criteria]
  const cases = [[121, 0, 0], [130, 0, 0], [240, 0, 0], [250, 0, 0], [0, 121, 0], [0, 130, 0], [0, 240, 0], [0, 250, 0], [0, 0, 121], [0, 0, 130], [0, 0, 240], [0, 0, 250],
    [120, 0, 0], [1, 0, 0], [0, 0, 0], [130, 5, 0], [100, 100, 0], [50, 50, 20], [119, 1, 1], [120, 120, 120], [10, 115, 0], [0, 100, 30], [121, 121, 121], [7, 240, 3], [250, 130, 121]] as const;
  // The ones Snap says yes for: the first, the last, both sides of every cut, and some in between.
  const yes = (i: number, of: number) => i === 1 || i === of || i % 120 <= 1 || i % 37 === 0;
  for (const [R, Q, C] of cases) {
    const { fake, calls } = fakeSubq([], (_state, asked) => {
      const r = /working on this: topic (\d+)\n/.exec(asked), q = /waiting for an answer to this: question (\d+)\?\n/.exec(asked), c = /among other things, holds: criterion (\d+)\n/.exec(asked);
      return r ? (yes(Number(r[1]), R) ? 0.9 : 0.1) : q ? (yes(Number(q[1]), Q) ? 0.8 : 0.1) : c ? (yes(Number(c[1]), C) ? 0.7 : 0.1) : 0.95; // 0.95: the second check
    });
    const b = board(fake);
    for (let i = 1; i <= R; i++) b.focus(`agent-${i}`, `topic ${i}`);
    for (let i = 1; i <= Q; i++) await b.watch(`asker-${i}`, `question ${i}?`);
    if (C) b.goal.set("lead", { statement: "Everything", criteria: Array.from({ length: C }, (_, i) => `criterion ${i + 1}`) });
    b.catchUp();
    calls.length = 0;
    const e = b.ledger.append({ writer: "someone", kind: "result", text: "a result" });
    const done = await b.route();
    const first = calls.filter((c) => String(c.body.state).startsWith("A new entry"));
    const asked = first.flatMap((c) => Object.values(c.body.questions as Record<string, { instructions: string }>).map((q) => q.instructions.split("\n")[0]!));
    const name = `${R} readers, ${Q} questions, ${C} criteria`;
    assert.equal(asked.length, R + Q + C, `${name}: every decision is asked`);
    assert.equal(new Set(asked).size, asked.length, `${name}: none is asked twice`);
    assert.equal(first.length, Math.ceil((R + Q + C) / 120), `${name}: in as few requests as 120 a request allow`);
    assert.ok(first.every((c) => Object.keys(c.body.questions).length <= 120), `${name}: no request is over 120`);
    const want = (n: number) => Array.from({ length: n }, (_, i) => i + 1).filter((i) => yes(i, n));
    assert.equal(done.decisions, R + Q + C + want(Q).length + want(C).length, `${name}: the decisions counted are the ones asked, with the second checks`);
    const s = b.status();
    const got = (prefix: string) => Object.keys(s.waiting).filter((a) => a.startsWith(prefix) && s.waiting[a]! > 0).map((a) => Number(a.slice(prefix.length))).sort((x, y) => x - y);
    assert.deepEqual(got("agent-"), want(R), `${name}: the readers Snap said yes for, and no others`);
    assert.deepEqual(got("asker-"), want(Q), `${name}: the questions Snap said yes for`);
    assert.deepEqual(s.open.filter((q) => q.sent > 0).map((q) => Number(/question (\d+)/.exec(q.question)![1])), want(Q), `${name}: each answer is counted for its own question`);
    if (C) assert.deepEqual(b.goal.get()!.criteria.filter((c) => c.evidence.some((x) => x.entry.n === e.n)).map((c) => c.number), want(C), `${name}: evidence for the criteria Snap said yes for`);
  }
});

test("a batch that outlives its lease does not release the claim of the process that took it over, and delivers nothing a second time", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-takeover-"));
  const slowA = heldSnap(), slowB = heldSnap(), { fake: quick } = fakeSubq([], () => 0.9);
  const A = board(slowA.fake, { dir }), B = board(slowB.fake, { dir }), C = board(quick, { dir });
  C.focus("ana", "the parser");                                                              // 1
  await C.watch("ana", "Why does the parser fail?");                                         // 2
  await C.route();
  C.ledger.append({ writer: "cy", kind: "result", text: "the parser fails on leap years" }); // 3
  const a = A.route({ waitMs: 0 });                                                          // A claims 3; Snap is slow
  await sleep(30);
  const claimA = stored(dir).claim;
  assert.equal(claimA.to, 3);
  writeFileSync(join(dir, "board.json"), JSON.stringify({ ...stored(dir), claim: { ...claimA, at: Date.now() - 120_000 } })); // more than 90 seconds pass
  C.ledger.append({ writer: "cy", kind: "note", text: "the parser also fails on DST" });     // 4
  const b = B.route();                                                                       // B takes the batch over: 3 and 4
  await sleep(30);
  const claimB = stored(dir).claim;
  assert.deepEqual([claimB.to, claimB.by !== claimA.by], [4, true]);
  await slowA.letThrough(2);                                                                 // A's request and its second check come back at last
  assert.deepEqual(await a, { routed: 1, decisions: 3, busy: true }, "A writes what it found for 3, then finds B at work and says so");
  let s = stored(dir);
  assert.deepEqual([s.routedTo, s.claim.by, s.questions[0].sent], [3, claimB.by, 1], "B's claim is still there");
  assert.deepEqual(s.inbox.ana.map((d: { n: number; why: string }) => [d.n, d.why]), [[3, "focus"], [3, "answer"]]);
  writeFileSync(join(dir, "board.json"), JSON.stringify({ ...s, inbox: { ana: [] } }));       // ana reads her inbox
  slowB.open();
  assert.deepEqual(await b, { routed: 1, decisions: 6 }, "B asked about both entries and wrote results for the one that had none");
  s = stored(dir);
  assert.deepEqual(s.inbox.ana.map((d: { n: number; why: string }) => [d.n, d.why]), [[4, "focus"], [4, "answer"]], "entry 3 is not delivered again");
  assert.deepEqual([s.routedTo, s.claim, s.questions[0].sent], [4, undefined, 2], "two entries were sent as answers, and two are counted");
  // The other order: the one who took over finishes first, and the slow one then writes nothing.
  const slowD = heldSnap(), D = board(slowD.fake, { dir });
  C.ledger.append({ writer: "cy", kind: "note", text: "and on week numbers" });              // 5
  const d = D.route({ waitMs: 0 });
  await sleep(30);
  writeFileSync(join(dir, "board.json"), JSON.stringify({ ...stored(dir), claim: { ...stored(dir).claim, at: Date.now() - 120_000 } }));
  assert.deepEqual(await C.route(), { routed: 1, decisions: 3 });
  slowD.open();
  assert.deepEqual(await d, { routed: 0, decisions: 3 }, "routed counts only what this call wrote results for");
  assert.deepEqual(stored(dir).inbox.ana.map((x: { n: number }) => x.n), [4, 4, 5, 5]);
});

test("a batch that fails gives its claim back, and a process that gives up waiting for another says so", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-fail-"));
  let fail = false, meanwhile: (() => void) | undefined;
  const { fake } = fakeSubq([], () => 0.9, { snap: () => { meanwhile?.(); return fail ? new Response("bad request", { status: 400 }) : undefined; } });
  const b = board(fake, { dir });
  b.focus("ana", "the parser");
  await b.route();
  b.ledger.append({ writer: "cy", kind: "result", text: "the parser fails on leap years" });
  fail = true;
  await assert.rejects(b.route(), (e: Error) => e instanceof SnapError && /Snap answered 400/.test(e.message));
  assert.deepEqual([stored(dir).routedTo, stored(dir).claim], [1, undefined], "nothing is marked as routed, and nobody has to wait 90 seconds");
  fail = false;
  assert.deepEqual(await board(fake, { dir }).route({ waitMs: 0 }), { routed: 1, decisions: 1 }, "another process routes it at once");
  assert.deepEqual((await b.inbox("ana")).map((i) => i.label), ["#00002"]);
  // A failing batch does not release a claim that is not its own.
  b.ledger.append({ writer: "cy", kind: "result", text: "the parser fails on DST" });
  fail = true;
  const other = { to: 3, at: Date.now(), by: "another-process" };
  meanwhile = () => writeFileSync(join(dir, "board.json"), JSON.stringify({ ...stored(dir), claim: other })); // while its request is under way, its lease runs out and another process takes the batch
  await assert.rejects(b.route(), SnapError);
  assert.deepEqual(stored(dir).claim, other);
  fail = false; meanwhile = undefined;
  const t = Date.now();
  assert.deepEqual(await b.route({ waitMs: 300 }), { routed: 0, decisions: 0, busy: true }, "entries are left unrouted, and the caller is told why");
  assert.ok(Date.now() - t >= 300 && Date.now() - t < 2000);
  assert.equal((await b.route({ waitMs: 0 })).busy, true);
  assert.equal("busy" in (await board(fake).route()), false, "busy is there only when it is true");
});

test("a malformed recall leaves first-focus delivery retryable", async () => {
  let attempts = 0;
  const { fake } = fakeSubq(["#00001"], () => 0.9, {
    savant: () => ++attempts === 1 ? new Response('data: {"choices":[{"delta":{"content":"{}"}}]}\n\n') : undefined,
  });
  const b = board(fake);
  b.ledger.append({ writer: "a", kind: "finding", text: "The daily build failed." });
  b.focus("b", "builds");
  b.catchUp();
  await assert.rejects(b.inbox("b"), /invalid recall/);
  assert.deepEqual((await b.inbox("b")).map(i => i.label), ["#00001"]);
  assert.deepEqual(await b.inbox("b"), []);
  assert.equal(attempts, 2);
});

test("a claimed match needs a real source before it can consume a look back or open a watch", async () => {
  const named = ["garbled"];
  const { fake, calls } = fakeSubq(named, () => 0.9);
  const b = board(fake);
  b.ledger.append({ writer: "a", kind: "finding", text: "The build failed." });
  b.focus("b", "builds");
  b.catchUp();
  await assert.rejects(b.inbox("b"), /no valid source/);
  named[0] = "#99999";
  await assert.rejects(b.inbox("b"), /no valid source/);
  await assert.rejects(b.watch("b", "How is the build?"), /no valid source/);
  assert.deepEqual(b.status().open, []);
  named.push("#00001");
  assert.deepEqual((await b.inbox("b")).map(i => i.label), ["#00001"]);
  assert.equal(calls.filter(c => c.url.endsWith("/systemone")).length, 1);
  const rejected = fakeSubq(named, () => 0.1);
  const other = board(rejected.fake);
  other.ledger.append({ writer: "a", kind: "note", text: "Lunch" });
  other.focus("b", "builds");
  other.catchUp();
  assert.deepEqual(await other.inbox("b"), []);
  assert.deepEqual(await other.inbox("b"), []);
  assert.equal(rejected.calls.length, 2, "one recall and one gate rejection complete the look back");
});

test("a cancelled look back cannot mark replacement replay focus text as read", async t => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-replaced-focus-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const controller = new AbortController();
  const { fake } = fakeSubq(["#00001"], () => 0.9, { savant: () => {
    controller.abort();
    const state = stored(dir);
    state.focus.b.text = "billing";
    writeFileSync(join(dir, "board.json"), JSON.stringify(state));
  } });
  const b = board(fake, { dir });
  b.ledger.append({ writer: "a", kind: "finding", text: "The build failed." });
  b.ledger.append({ writer: "a", kind: "finding", text: "Billing failed." });
  b.focus("b", "builds");
  b.catchUp();
  await assert.rejects(b.inbox("b", { signal: controller.signal }), { name: "AbortError" });
  const retry = board(fakeSubq(["#00002"], () => 0.9).fake, { dir });
  assert.deepEqual((await retry.inbox("b")).map(i => i.label), ["#00002"]);
});

test("the look back is marked as done only when Savant has answered, and only for the focus it was asked for", async () => {
  let down = true, during: (() => void) | undefined;
  const { fake, calls } = fakeSubq(["#00001"], () => 0.9, { savant: () => { during?.(); return down ? new Response("bad request", { status: 400 }) : undefined; } });
  const b = board(fake);
  b.ledger.append({ writer: "ben", kind: "finding", text: "E-4471 is the connection pool: max_connections is 5" }); // 1
  b.ledger.append({ writer: "cy", kind: "note", text: "lunch is at noon" });                                         // 2
  b.catchUp();
  b.focus("eli", "workers stall with E-4471");                                                                       // 3
  b.catchUp();
  await assert.rejects(b.inbox("eli"));
  down = false;
  assert.deepEqual((await b.inbox("eli")).map((i) => [i.label, i.why]), [["#00001", "concerns your work"]], "the look back is asked again after it failed");
  const savant = () => calls.filter((c) => c.url.endsWith("/chat/completions")).length;
  const asked = savant();
  assert.deepEqual(await b.inbox("eli"), []);
  assert.equal(savant(), asked, "and not a third time once it has succeeded");
  // The agent states another focus while Savant is still reading for the first: what comes back is for work it has left.
  b.focus("eli", "the invoice export");                                                                              // 4
  b.catchUp();
  during = () => { during = undefined; b.focus("eli", "the report queue"); b.catchUp(); };                          // 5
  assert.deepEqual(await b.inbox("eli"), [], "found for the focus before: dropped");
  assert.deepEqual((await b.inbox("eli")).map((i) => i.label), ["#00001"], "the focus it has now gets its own look back");
  assert.match(calls.filter((c) => c.url.endsWith("/chat/completions")).at(-1)!.body.messages.at(-1).content, /just started on this work: the report queue/);
});

test("an answer written while watch is looking for one is not lost, whether it was routed meanwhile or not", async () => {
  const fits = (state: string, asked: string) => (/leap year/.test(state) && (/waiting for an answer to this: Why do the date tests fail/.test(asked) || /Does this entry answer the question/.test(asked)) ? 0.9 : 0.05);
  const answer = { writer: "cy", kind: "result", text: "1900 is treated as a leap year, so the date tests fail" };
  // Written during the recall and not routed yet: routing asks it, because the question counts from before the recall.
  {
    let b!: Board, once = true;
    const { fake } = fakeSubq([], fits, { savant: () => { if (once) { once = false; b.ledger.append(answer); } } });
    b = board(fake);
    b.ledger.append({ writer: "x", kind: "note", text: "start" });                         // 1
    b.catchUp();
    const w = await b.watch("ana", "Why do the date tests fail?");                           // the answer is 2, the question 3
    assert.deepEqual([w.answered, w.question, b.ledger.get(2)!.kind], [false, "#00003", "result"]);
    assert.deepEqual((await b.inbox("ana")).map((i) => [i.label, i.why, i.questionLabel]), [["#00002", "may answer your question", "#00003"]]);
  }
  // Written and routed during the recall, by another process: watch checks it itself.
  {
    let b!: Board, once = true;
    const { fake } = fakeSubq([], fits, { savant: async () => { if (once) { once = false; b.ledger.append(answer); b.ledger.append({ writer: "cy", kind: "note", text: "lunch" }); await b.route(); } } });
    b = board(fake);
    b.ledger.append({ writer: "x", kind: "note", text: "start" });                         // 1
    b.catchUp();
    await b.watch("ana", "Why do the date tests fail?");                                     // 2 and 3 are routed already; the question is 4
    assert.deepEqual(b.status().waiting, { ana: 1 }, "found by watch, before anything is routed again");
    assert.deepEqual((await b.inbox("ana")).map((i) => [i.label, i.why]), [["#00002", "may answer your question"]]);
    assert.deepEqual(b.status().open.map((q) => q.sent), [1]);
  }
  // The same, and Snap fails while watch checks: the question is open all the same, and the next routing checks.
  {
    const dir = mkdtempSync(join(tmpdir(), "ledger-behind-"));
    let b!: Board, once = true, fail = false;
    const { fake } = fakeSubq([], fits, { savant: async () => { if (once) { once = false; b.ledger.append(answer); await b.route(); fail = true; } }, snap: () => (fail ? new Response("no", { status: 400 }) : undefined) });
    b = board(fake, { dir });
    b.ledger.append({ writer: "x", kind: "note", text: "start" });                         // 1
    b.catchUp();
    const w = await b.watch("ana", "Why do the date tests fail?");                           // 2 is routed; the question is 3
    assert.equal(w.question, "#00003");
    assert.deepEqual([stored(dir).questions[0].behind, stored(dir).questions[0].since, stored(dir).inbox.ana], [1, 2, undefined], "still to be checked");
    await assert.rejects(b.route(), SnapError);
    assert.equal(stored(dir).questions[0].behind, 1);
    fail = false;
    assert.deepEqual((await board(fake, { dir }).inbox("ana")).map((i) => i.label), ["#00002"], "any process picks it up");
    assert.equal(stored(dir).questions[0].behind, undefined);
    assert.deepEqual(await b.inbox("ana"), [], "once");
  }
});

test("close reads a label in every form a label is read elsewhere", async () => {
  const { fake } = fakeSubq([], () => 0);
  const b = board(fake);
  b.ledger.append({ writer: "x", kind: "note", text: "start" });
  for (const form of ["#00002", "[#00003]", "4", " #5 "]) {
    const w = await b.watch("ana", `question for ${form}?`);
    assert.equal(b.close("ben", form), false, "only the asker closes it");
    assert.equal(b.close("ana", form), true, `${form} closes ${w.question}`);
    assert.equal(b.close("ana", form), false, "it is closed already");
  }
  assert.equal(b.close("ana", "the second one"), false);
  assert.deepEqual(b.status().open, []);
});

test("an agent may have any name: constructor, toString and __proto__ get a focus, an inbox and answers like anyone", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-names-"));
  const names = ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf", "ana"];
  const { fake } = fakeSubq([], () => 0.9);
  const b = board(fake, { dir });
  b.ledger.append({ writer: "x", kind: "note", text: "start" });                             // 1
  for (const name of names) b.focus(name, `the work of ${name}`);                            // 2..7
  await b.watch("__proto__", "Why does the parser fail?");                                   // 8
  await b.watch("constructor", "Who owns the pool config?");                                 // 9
  b.catchUp();
  b.ledger.append({ writer: "cy", kind: "result", text: "the parser fails on leap years" }); // 10
  b.ledger.append({ writer: "toString", kind: "note", text: "the platform team", replyTo: 9 }); // 11: a reply to constructor's question
  const other = board(fake, { dir });                                                        // another process: the state comes from the file
  assert.deepEqual(await other.route(), { routed: 2, decisions: (6 + 2 + 2) + (4 + 2 + 2) });
  assert.deepEqual(other.status().focus, Object.fromEntries(names.map((n) => [n, `the work of ${n}`])));
  assert.deepEqual(Object.keys(other.status().waiting).sort(), [...names].sort());
  assert.deepEqual((await other.inbox("__proto__")).map((i) => [i.label, i.why]), [["#00010", "concerns your work"], ["#00010", "may answer your question"], ["#00011", "concerns your work"], ["#00011", "may answer your question"]]);
  assert.deepEqual((await b.inbox("constructor")).map((i) => [i.label, i.why]), [["#00010", "concerns your work"], ["#00010", "may answer your question"], ["#00011", "replies to your entry"], ["#00011", "may answer your question"]]);
  assert.deepEqual((await b.inbox("toString")).map((i) => i.label), ["#00010"], "nobody is told about their own entry");
  assert.deepEqual(await b.inbox("propertyIsEnumerable"), [], "a name nobody has used has an empty inbox");
  assert.equal(b.close("constructor", "#00009"), true);
  assert.deepEqual(Object.values(b.status().waiting).reduce((x, y) => x + y, 0), 3 * 2, "hasOwnProperty, valueOf and ana have not read their two entries");
  assert.equal(stored(dir).claim, undefined);
});

test("status marks a question that is paused, and the board's file is written only when something changed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-paused-"));
  const { fake } = fakeSubq([], () => 0.9);
  const b = board(fake, { dir, maxAnswers: 2 });
  b.ledger.append({ writer: "x", kind: "note", text: "start" });
  await b.watch("ana", "Why does the parser fail?");
  b.catchUp();
  b.ledger.append({ writer: "cy", kind: "result", text: "it fails on leap years" });
  await b.route();
  assert.deepEqual(b.status().open.map((q) => [q.sent, q.paused]), [[1, undefined]]);
  for (const text of ["and on DST", "and on week numbers"]) b.ledger.append({ writer: "cy", kind: "result", text });
  await b.route();
  assert.deepEqual(b.status().open.map((q) => [q.label, q.sent, q.paused]), [["#00002", 2, true]], "two were sent, the third was not: the question is open and paused");
  assert.equal((await b.inbox("ana")).length, 2);
  // Nothing to route, an empty inbox, a wait for another process: none of them writes the file.
  let writes = 0;
  const record = b.ledger.record, write = record.writeSide.bind(record);
  record.writeSide = (name, value) => { writes++; write(name, value); };
  assert.deepEqual(await b.route(), { routed: 0, decisions: 0 });
  assert.deepEqual(await b.inbox("ana"), []);
  assert.equal(b.close("ana", "#00099"), false);
  b.ledger.append({ writer: "cy", kind: "note", text: "one more" });
  writeFileSync(join(dir, "board.json"), JSON.stringify({ ...stored(dir), claim: { to: 6, at: Date.now(), by: "another-process" } }));
  assert.equal((await b.route({ waitMs: 450 })).busy, true);
  assert.equal(writes, 0);
  assert.equal(b.close("ana", "#00002"), true);
  assert.equal(writes, 1);
});

test("a focus or a question closes a full volume like any other entry", async () => {
  const { fake } = fakeSubq([], () => 0);
  const ledger = new SavantLedger({ volumeTokens: 200, savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  const b = new Board(ledger, { snap: { apiKey: "k", fetch: fake } });
  for (let i = 0; i < 12; i++) b.focus(`agent-${i}`, `topic ${i}: ${"words about the work. ".repeat(10)}`);
  for (let i = 0; i < 6; i++) b.goal.set("lead", { statement: `goal ${i}: ${"words about the goal. ".repeat(10)}` });
  assert.ok(ledger.stats().volumes >= 4, `${ledger.stats().volumes} volumes`);
  assert.deepEqual(Array.from({ length: 18 }, (_, i) => ledger.get(i + 1)!.n), Array.from({ length: 18 }, (_, i) => i + 1));
});

// --- Snap: an answer is used only if it is what was asked for.
const E = (n: number) => ({ n, writer: "w", kind: "note", text: `entry ${n}`, at: "2026-12-10T09:15:00Z" });
const answering = (body: unknown, status = 200): SnapOptions => ({ apiKey: "k", retryMs: 1, fetch: (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch });

test("a Snap answer that is not what was asked for is a failed request, not a 0 and not a pass", async () => {
  assert.deepEqual(await gate("q", [E(1)], answering({ answers: { fits: { noul: 0.25 } } })), [0.25]);
  for (const noul of ["high", "0.9", null, true, {}, undefined]) await assert.rejects(gate("q", [E(1)], answering({ answers: { fits: { noul } } })), (e: Error) => e instanceof SnapError && /no probability for entry #1/.test(e.message), `noul ${JSON.stringify(noul)}`);
  await assert.rejects(gate("q", [E(1)], answering({ answers: {} })), /left 1 of 1 questions unanswered \(fits\)/);
  for (const body of [{ error: "overloaded" }, { answers: null }, { answers: "yes" }, "not json at all"]) await assert.rejects(gate("q", [E(1)], answering(body)), (e: Error) => e instanceof SnapError && /200 without answers/.test(e.message));
  const readers = [{ name: "a", workingOn: "x" }, { name: "b", workingOn: "y" }];
  await assert.rejects(route(E(1), readers, [{ question: "q?" }], answering({ answers: { r0: { noul: 0.9 }, s0: { noul: 0.1 } } })), /left 1 of 3 questions unanswered \(r1\)/);
  await assert.rejects(route(E(1), readers, [{ question: "q?" }], answering({ answers: { r0: { noul: 0.9 }, r1: { noul: 0.2 }, s0: {} } })), /no probability for standing item 1/);
  assert.deepEqual(await route(E(1), readers, [{ question: "q?" }, { question: "c", criterion: true }], answering({ answers: { r0: { noul: 0.9 }, r1: { noul: 0 }, s0: { noul: 1 }, s1: { noul: 0.5 } } })), { readers: [0.9, 0], standing: [1, 0.5] });
  // Through the ledger: a gate answer that is not a number does not let the entry pass.
  const { fake } = fakeSubq(["#00001"], () => "high");
  const ledger = new SavantLedger({ savant: { apiKey: "k", fetch: fake }, snap: { apiKey: "k", fetch: fake } });
  ledger.append({ writer: "cy", kind: "note", text: "only entry" });
  await assert.rejects(ledger.recall("anything?"), SnapError);
  // And through the board: an entry Snap did not decide about is not marked as routed.
  const half = fakeSubq([], () => 0.9, { snap: (body) => (Object.keys(body.questions).length > 1 ? new Response(JSON.stringify({ answers: { r0: { noul: 0.9 } } })) : undefined) });
  const b = board(half.fake);
  b.focus("ana", "x"); b.focus("ben", "y"); b.catchUp();
  b.ledger.append({ writer: "cy", kind: "note", text: "news" });
  await assert.rejects(b.route(), /left 1 of 2 questions unanswered/);
  assert.deepEqual(b.status().waiting, {}, "nobody got half a result");
  assert.equal((await board(fakeSubq([], () => 0.9).fake).route()).routed, 0);
});

test("invalid worker counts cannot consume a batch or silently skip Snap checks", async () => {
  const { fake, calls } = fakeSubq([], () => 0.9);
  const ledger = new SavantLedger({ snap: { apiKey: "k", fetch: fake } });
  new Board(ledger).focus("a", "builds");
  ledger.append({ writer: "b", kind: "result", text: "The build failed." });
  for (const parallel of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => new Board(ledger, { parallel }), RangeError);
    const snap = { apiKey: "k", fetch: fake, parallel };
    await assert.rejects(gate("q", [E(1)], snap), RangeError);
    await assert.rejects(scan(["q"], [E(1)], snap), RangeError);
  }
  assert.equal(calls.length, 0);
  const retry = new Board(ledger, { parallel: Number.MAX_SAFE_INTEGER });
  assert.deepEqual(await retry.route(), { routed: 2, decisions: 1 });
  assert.deepEqual(retry.status().waiting, { a: 1 });
});

test("a board can override the ledger's Snap adapter for routing and second checks", async () => {
  const base = fakeSubq([], () => 0), override = fakeSubq([], () => 0.9);
  const ledger = new SavantLedger({ snap: { apiKey: "k", fetch: base.fake } });
  const b = new Board(ledger, { snap: { apiKey: "k", fetch: override.fake } });
  await b.watch("a", "How is the build?");
  ledger.append({ writer: "b", kind: "result", text: "The build failed." });
  assert.equal((await b.route()).decisions, 2);
  assert.deepEqual(b.status().waiting, { a: 1 });
  assert.deepEqual([base.calls.length, override.calls.length], [0, 2]);
});

test("a scan choice is an entry of the part that was shown, or none", async () => {
  const pick = (choice: unknown, probabilities: unknown = { [String(choice)]: 0.9 }) => scan(["q"], [E(40), E(41)], answering({ answers: { q0: { choice, probabilities } } }));
  assert.deepEqual(await pick("e41"), [[{ n: 41, probability: 0.9 }]]);
  assert.deepEqual(await pick("none"), [[]]);
  assert.deepEqual(await pick("e40", { e40: 0.2 }), [[]], "under the bar");
  for (const choice of ["41", "#00041", "[#00041]", "E41", "e41 ", "e041x", "e9999", "e1", "", null, 41, undefined]) await assert.rejects(pick(choice), (e: Error) => e instanceof SnapError && /not an entry of the part it was shown/.test(e.message), `choice ${JSON.stringify(choice)}`);
  await assert.rejects(pick("e41", {}), /no probability for its choice e41/);
  await assert.rejects(pick("e41", { e41: "0.9" }), SnapError);
  await assert.rejects(scan(["q", "r"], [E(40)], answering({ answers: { q0: { choice: "none" } } })), /left 1 of 2 questions unanswered \(q1\)/);
  // Each part is held to its own entries: 250 entries are two parts, and e5 is no entry of the second.
  const many = Array.from({ length: 250 }, (_, i) => E(i + 1));
  let part = 0;
  const second: SnapOptions = { apiKey: "k", parallel: 1, fetch: (async () => new Response(JSON.stringify({ answers: { q0: part++ === 0 ? { choice: "none" } : { choice: "e5", probabilities: { e5: 0.9 } } } }))) as unknown as typeof fetch };
  await assert.rejects(scan(["q"], many, second), /"e5", which is not an entry of the part/);
});

test("a connection that fails or times out is tried again like a 5xx; a 4xx is not", async () => {
  const failing = (fails: number, how: () => Response | never) => { let attempts = 0; const options: SnapOptions = { apiKey: "k", retryMs: 1, fetch: (async () => { if (attempts++ < fails) return how(); return new Response(JSON.stringify({ answers: { fits: { noul: 0.7 } } })); }) as unknown as typeof fetch }; return { options, attempts: () => attempts }; };
  const down = () => { throw new TypeError("fetch failed"); };
  const twice = failing(2, down);
  assert.deepEqual(await gate("q", [E(1)], twice.options), [0.7]);
  assert.equal(twice.attempts(), 3);
  const always = failing(99, down);
  await assert.rejects(gate("q", [E(1)], always.options), (e: Error) => e instanceof SnapError && /could not be reached: fetch failed/.test(e.message));
  assert.equal(always.attempts(), 4, "three retries, as for a 5xx");
  const busy = failing(3, () => new Response("slow down", { status: 429 }));
  assert.deepEqual(await gate("q", [E(1)], busy.options), [0.7]);
  assert.equal(busy.attempts(), 4);
  const late = failing(99, () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); });
  await assert.rejects(gate("q", [E(1)], { ...late.options, timeoutMs: 50 }), (e: Error) => e instanceof SnapError && /did not answer in 50 ms/.test(e.message));
  assert.equal(late.attempts(), 4, "a request that timed out is tried again, like one that could not be sent");
  const real: SnapOptions = {
    apiKey: "k", retryMs: 1, timeoutMs: 30,
    fetch: async (_url, init) => new Promise<Response>((_, reject) => {
      // Unlike a real socket, AbortSignal.timeout alone does not keep Node 22 alive.
      const deadline = setTimeout(() => reject(new Error("No abort received")), 2_000);
      const signal = init!.signal!;
      signal.addEventListener("abort", () => { clearTimeout(deadline); reject(signal.reason); }, { once: true });
    }),
  };
  await assert.rejects(gate("q", [E(1)], real), /did not answer in 30 ms/);
  const refused = failing(99, () => new Response("bad request", { status: 400 }));
  await assert.rejects(gate("q", [E(1)], refused.options), (e: Error) => e instanceof SnapError && (e as SnapError).status === 400);
  assert.equal(refused.attempts(), 1);
});
