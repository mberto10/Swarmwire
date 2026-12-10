// Does routing work? Each new entry goes to Snap once, with one yes/no per agent ("would they want to know?") and
// one per open question ("does this answer it?").
//   node --import tsx experiments/board/run.ts route     # 1,333 entries, 48 agents, 24 standing questions
//   node --import tsx experiments/board/run.ts score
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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { render, type Entry } from "../../src/record.ts";
import { Scheduler } from "../../src/scheduler.ts";
import { route } from "../../src/snap.ts";
import { QUESTIONS } from "./questions.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
const here = (p: string) => `experiments/board/${p}`;
mkdirSync(here("results"), { recursive: true });
const raw = (JSON.parse(readFileSync("experiments/dream/record.json", "utf8")) as { entries: { agent: string; task: string; kind: "task" | "action" | "result"; text: string }[] }).entries;
const entries: Entry[] = raw.map((e, i) => ({ n: i + 1, writer: e.agent, kind: e.kind, text: e.text, at: "" }));
const taskOf = new Map(raw.map((e) => [e.agent, e.task]));
const issue = (text: string) => text.slice(text.indexOf("ISSUE:") + 6).replace(/\s+/g, " ").trim().slice(0, 220);
const readers = [...taskOf.keys()].map((name) => ({ name, workingOn: issue(raw.find((e) => e.agent === name && e.kind === "task")!.text) }));
const standing = QUESTIONS.map((q) => ({ id: q.id, question: q.ask }));
const file = here("results/probabilities.json");

if (process.argv[2] === "route") {
  const saved: Record<string, { readers: number[]; standing: number[] }> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).rows : {};
  const pace = new Scheduler({ perMinute: 5_000_000, atOnce: 400_000 });
  let tokens = 0, done = 0, next = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: 12 }, async () => {
    for (let i; (i = next++) < entries.length; ) {
      const e = entries[i]!;
      if (saved[e.n]) continue;
      const mine = readers.filter((r) => r.name !== e.writer);
      const p = await pace.run(9000, () => route(e, mine, standing, { onUsage: (t) => { tokens += t; } }));
      // Keep one slot per agent, with -1 for the writer, so that rows line up.
      saved[e.n] = { readers: readers.map((r) => (r.name === e.writer ? -1 : p.readers[mine.findIndex((m) => m.name === r.name)]!)), standing: p.standing };
      if (++done % 100 === 0) { console.log(`${done} entries routed, ${tokens} tokens, ${((Date.now() - t0) / 1000).toFixed(0)} s`); writeFileSync(file, JSON.stringify({ rows: saved })); }
    }
  }));
  writeFileSync(file, JSON.stringify({ tokens, seconds: Math.round((Date.now() - t0) / 1000), decisionsPerEntry: readers.length - 1 + standing.length, rows: saved }));
  console.log(`done: ${done} entries, ${tokens} tokens (about $${((tokens * 0.04) / 1e6).toFixed(2)}), ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

if (process.argv[2] === "score") {
  const run = JSON.parse(readFileSync(file, "utf8")) as { tokens: number; seconds: number; rows: Record<string, { readers: number[]; standing: number[] }> };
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
  writeFileSync(here("results/scores.json"), JSON.stringify({ summary, rules, questions: q }, null, 2));
}
