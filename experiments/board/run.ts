// Does routing work? Each new entry goes to Snap once, with one yes/no per agent ("would they want to know?") and
// one per open question ("does this answer it?").
//   node --import tsx experiments/board/run.ts score   # score the published results offline
//   node --import tsx experiments/board/run.ts route experiments/data/my-run   # new paid run or resume
//   node --import tsx experiments/board/run.ts score experiments/data/my-run
//
// The record: 48 public agent traces as one group on 8 tasks (experiments/dream/record.json). Snap is not shown
// which task an entry belongs to. Each agent's focus is the start of the issue it was given.
// Truth for routing: an entry concerns an agent when its writer works on the same task. This is a floor for
// precision: an entry from another task can still be of use, and counts as wrong here.
// Truth for a standing question: the pattern tests of experiments/board/questions.ts; four questions have no answer.
//
// The rules, fixed before the first run (10 December 2026), all at a probability of 0.5:
//   Routing:   of the entries put in inboxes, at least 80% concern the agent (precision), and at least 80% of the
//              entries that concern an agent reach it (recall).
//   Reading:   an agent's inbox holds on average at most a quarter of the tokens it would read to see everything.
//   Questions: at least 16 of the 20 questions with an answer are closed by an entry that answers them, and at
//              most 1 of the 4 without an answer is closed at all.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { render, type Entry } from "../../src/record.ts";
import { Scheduler } from "../../src/scheduler.ts";
import { route } from "../../src/snap.ts";
import { QUESTIONS } from "./questions.ts";

const results = process.argv[3] ?? "experiments/board/results";
const raw = (JSON.parse(readFileSync("experiments/dream/record.json", "utf8")) as { entries: { agent: string; task: string; kind: "task" | "action" | "result"; text: string }[] }).entries;
const entries: Entry[] = raw.map((e, i) => ({ n: i + 1, writer: e.agent, kind: e.kind, text: e.text, at: "" }));
const taskOf = new Map(raw.map((e) => [e.agent, e.task]));
const issue = (text: string) => text.slice(text.indexOf("ISSUE:") + 6).replace(/\s+/g, " ").trim().slice(0, 220);
const readers = [...taskOf.keys()].map((name) => ({ name, workingOn: issue(raw.find((e) => e.agent === name && e.kind === "task")!.text) }));
const standing = QUESTIONS.map((q) => ({ id: q.id, question: q.ask }));
const file = join(results, "probabilities.json");
const decisionsPerEntry = readers.length - 1 + standing.length;
interface Run {
  tokens: number;
  seconds: number;
  decisionsPerEntry: number;
  rows: Record<string, { readers: number[]; standing: number[] }>;
}

function load(): Run {
  const run: Run = JSON.parse(readFileSync(file, "utf8"));
  if (!run?.rows || typeof run.rows !== "object" || Array.isArray(run.rows)) throw new Error("Missing routing rows.");
  if (!Number.isSafeInteger(run.tokens) || run.tokens < 0 || !Number.isFinite(run.seconds) || run.seconds < 0 ||
      (Object.keys(run.rows).length && !run.tokens)) {
    throw new Error("Saved rows lack usage totals. Restore the original measurement or route into a fresh results directory.");
  }
  if (run.decisionsPerEntry !== decisionsPerEntry) throw new Error("Saved decisions do not match this experiment. Use a fresh results directory.");
  const probability = (p: number) => Number.isFinite(p) && p >= 0 && p <= 1;
  for (const [label, row] of Object.entries(run.rows)) {
    const entry = entries[Number(label) - 1];
    if (!entry || String(entry.n) !== label || !Array.isArray(row?.readers) || row.readers.length !== readers.length ||
        !row.readers.every((p, i) => readers[i]!.name === entry.writer ? p === -1 : probability(p)) ||
        !Array.isArray(row.standing) || row.standing.length !== standing.length || !row.standing.every(probability)) {
      throw new Error(`Invalid saved routing row ${label}. Restore it before resuming or scoring.`);
    }
  }
  return run;
}

if (process.argv[2] === "route") {
  const run: Run = existsSync(file) ? load() : { tokens: 0, seconds: 0, decisionsPerEntry, rows: {} };
  const pending = entries.filter(e => !run.rows[e.n]);
  if (!pending.length) console.log(`All ${entries.length} entries already routed. Keeping the saved measurement.`);
  else await routePending(run, pending);
}

async function routePending(run: Run, pending: Entry[]) {
  if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
  mkdirSync(results, { recursive: true });
  const pace = new Scheduler({ perMinute: 5_000_000, atOnce: 400_000 });
  const t0 = Date.now(), priorSeconds = run.seconds;
  let next = 0, done = 0, failed = false;
  function save() {
    run.seconds = priorSeconds + (Date.now() - t0) / 1000;
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(run));
    renameSync(tmp, file);
  }
  const workers = Array.from({ length: Math.min(12, pending.length) }, async () => {
    try {
      while (!failed && next < pending.length) {
        const e = pending[next++]!;
        const mine = readers.filter(r => r.name !== e.writer);
        // Only include usage when the matching row is ready. Other workers may still be in flight.
        let tokens = 0;
        const p = await pace.run(9000, () => route(e, mine, standing, { onUsage: t => { tokens += t; } }));
        if (!Number.isSafeInteger(tokens) || tokens <= 0) throw new Error(`Missing Snap usage for entry ${e.n}.`);
        run.rows[e.n] = { readers: readers.map(r => r.name === e.writer ? -1 : p.readers[mine.findIndex(m => m.name === r.name)]!), standing: p.standing };
        run.tokens += tokens;
        if (++done % 100 === 0) {
          save();
          console.log(`${entries.length - pending.length + done} entries routed, ${run.tokens} tokens, ${run.seconds.toFixed(0)} s`);
        }
      }
    } catch (error) { failed = true; throw error; }
  });
  // Finish the outstanding requests before saving a resumable partial result.
  const settled = await Promise.allSettled(workers);
  if (done) save();
  const failure = settled.find(r => r.status === "rejected");
  if (failure) throw failure.reason;
  console.log(`done: ${entries.length} entries, ${run.tokens} tokens (about $${((run.tokens * 0.04) / 1e6).toFixed(2)}), ${run.seconds.toFixed(0)} s`);
}

if (process.argv[2] === "score") {
  const run = load();
  if (entries.some(e => !run.rows[e.n])) throw new Error("Routing is incomplete. Resume it before scoring.");
  const size = (e: Entry) => Math.ceil(render(e, 4000).length / 3.8);
  const at = (t: number) => {
    let hit = 0, sent = 0, due = 0, inboxTokens = 0, everything = 0, sameTask = 0;
    for (const e of entries) {
      const row = run.rows[e.n]!;
      readers.forEach((r, k) => {
        if (r.name === e.writer) return;
        const concerns = taskOf.get(r.name) === taskOf.get(e.writer), routed = row.readers[k]! >= t;
        everything += size(e);
        if (concerns) { due++; sameTask += size(e); }
        if (routed) { sent++; inboxTokens += size(e); if (concerns) hit++; }
      });
    }
    return { at: t, precision: Number((hit / sent).toFixed(3)), recall: Number((hit / due).toFixed(3)), inboxShareOfEverything: Number((inboxTokens / everything).toFixed(3)), sameTaskShareOfEverything: Number((sameTask / everything).toFixed(3)), tokensPerAgent: { everything: Math.round(everything / readers.length), inbox: Math.round(inboxTokens / readers.length) } };
  };
  const questions = (t: number) => QUESTIONS.map((q, k) => {
    const right = (e: Entry) => (!q.kind || e.kind === q.kind) && q.all.every((r) => r.test(e.text));
    const first = entries.find((e) => run.rows[e.n]!.standing[k]! >= t);
    const firstRight = entries.find(right);
    return { id: q.id, hasAnswer: !q.id.startsWith("n"), closedBy: first?.n ?? null, right: !!first && right(first), firstRightEntry: firstRight?.n ?? null, closedBefore: !!first && !!firstRight && first.n < firstRight.n };
  });
  const q = questions(0.5);
  const routing = at(0.5);
  const summary = {
    entries: entries.length, agents: readers.length, snapTokens: run.tokens, snapCostUsd: Number(((run.tokens * 0.04) / 1e6).toFixed(2)), seconds: run.seconds,
    routing, otherThresholds: [0.3, 0.7, 0.9].map(at),
    questions: { closedByRightEntry: q.filter((x) => x.hasAnswer && x.right).length, closedByWrongEntry: q.filter((x) => x.hasAnswer && x.closedBy && !x.right).map((x) => `${x.id}:#${x.closedBy}`), neverClosed: q.filter((x) => x.hasAnswer && !x.closedBy).map((x) => x.id), of: 20, absentClosed: q.filter((x) => !x.hasAnswer && x.closedBy).map((x) => `${x.id}:#${x.closedBy}`), ofAbsent: 4 },
  };
  const rules = {
    routing: routing.precision >= 0.8 && routing.recall >= 0.8 ? "passed" : "failed",
    reading: routing.inboxShareOfEverything <= 0.25 ? "passed" : "failed",
    questions: summary.questions.closedByRightEntry >= 16 && summary.questions.absentClosed.length <= 1 ? "passed" : "failed",
  };
  console.log(JSON.stringify({ summary, rules }, null, 2));
  writeFileSync(join(results, "scores.json"), JSON.stringify({ summary, rules, questions: q }, null, 2));
}
