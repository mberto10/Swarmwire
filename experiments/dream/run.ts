// Do pages written in a background pass ("dreaming") help with questions that need many entries combined?
//   node --import tsx experiments/dream/run.ts dream      # Savant proposes pages, writes them with citations; Snap checks every statement
//   node --import tsx experiments/dream/run.ts ask        # 14 questions, four ways
//   node --import tsx experiments/dream/run.ts score [--control <file>]
//
// The record: 48 public agent traces as one group, 1,333 entries, about 394K tokens (experiments/dream/record.json).
// The questions each need many entries: counts, sets of agents, sets of tasks. Their answers are computed from the
// record by code (questions.ts), so no model judges anything.
//
// Four ways to answer, the same answering model (Savant, default effort) in each:
//   recall   the ledger's recall (up to three entries), then answer from those entries
//   pages    answer from the checked pages
//   both     answer from the checked pages and the recalled entries
//   direct   the whole record and the question in one request, no pages
// And one control outside this script: a Sonnet sub-agent that searches the record as a file.
//
// The rule, fixed before the first run (10 December 2026): the upper layers are worth building only if
// "both" answers at least 3 more of the 14 questions exactly than "recall", and no fewer than "direct".
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { segments } from "../../src/context.ts";
import { SavantLedger } from "../../src/ledger.ts";
import { label, parseLabel, render, type Entry } from "../../src/record.ts";
import { Scheduler } from "../../src/scheduler.ts";
import { QUESTIONS, truth } from "./questions.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
const here = (p: string) => `experiments/dream/${p}`;
mkdirSync(here("results"), { recursive: true });
const raw = JSON.parse(readFileSync(here("record.json"), "utf8")) as { entries: { agent: string; task: string; kind: string; text: string }[] };
const DESCRIBE = "This is the record of a group of coding agents: every action an agent took and every result it got back, in order.";
const ledger = new SavantLedger({ describe: DESCRIBE, volumeTokens: Number.MAX_SAFE_INTEGER });
for (const e of raw.entries) ledger.append({ writer: e.agent, kind: e.kind, text: e.text, meta: { task: e.task }, at: "2026-12-10T00:00:00.000Z" });
const entries = ledger.record.current;
const scheduler = new Scheduler();

// The record as messages that stay the same in every request of this experiment, so they are read from the cache.
const { sealed, tail } = segments(entries);
const RECORD = [
  { role: "system", content: "You work from a record. You answer only in the given structure and only from what you are shown." },
  ...[...sealed, ...(tail ? [tail] : [])].map((text, i) => ({ role: "user", content: i === 0 ? `${DESCRIBE} Each entry starts with its label in square brackets, such as [#00041], then who wrote it, what kind of entry it is, and its task.\n\n${text}` : `More of the record, added later:\n\n${text}` })),
];
const recordTokens = Math.ceil(RECORD.reduce((n, m) => n + m.content.length, 0) / 3.8);

interface Asked<T> { out: T; seconds: number; inputTokens: number; cachedTokens: number; outputTokens: number }
async function savant<T>(messages: { role: string; content: string }[], schema: unknown, effort: "low" | "high" = "high"): Promise<Asked<T>> {
  const tokens = Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 3.8);
  return scheduler.run(tokens, async () => {
    for (let attempt = 0; ; attempt++) {
      const t0 = Date.now();
      const res = await fetch("https://api.subq.ai/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${process.env.SUBQ_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: "subq-savant-1.4", reasoning_effort: effort, stream: true, stream_options: { include_usage: true }, messages, response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } } }), signal: AbortSignal.timeout(25 * 60_000) });
      let content = "", usage: any = null, buffer = "";
      if (res.ok && res.body) {
        const reader = res.body.getReader(); const dec = new TextDecoder();
        for (;;) { const { done, value } = await reader.read(); if (done) break; buffer += dec.decode(value, { stream: true }); let nl: number;
          while ((nl = buffer.indexOf("\n")) >= 0) { const line = buffer.slice(0, nl).trim(); buffer = buffer.slice(nl + 1); if (!line.startsWith("data:") || line.slice(5).trim() === "[DONE]") continue; let ev: any; try { ev = JSON.parse(line.slice(5)); } catch { continue; } if (ev.usage) usage = ev.usage; const d = ev.choices?.[0]?.delta?.content; if (typeof d === "string") content += d; } }
      }
      try { return { out: JSON.parse(content) as T, seconds: (Date.now() - t0) / 1000, inputTokens: usage?.prompt_tokens ?? 0, cachedTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0, outputTokens: usage?.completion_tokens ?? 0 }; }
      catch { if (attempt >= 2) throw new Error(`Savant: HTTP ${res.status}, no usable answer after three tries: ${content.slice(0, 200)}`); await new Promise((r) => setTimeout(r, res.status === 429 ? 30_000 : 4000)); }
    }
  });
}
async function snapYesNo(state: string, instructions: string, criteria: { true: string; false: string }): Promise<number> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("https://api.subq.ai/v1/systemone", { method: "POST", headers: { Authorization: `Bearer ${process.env.SUBQ_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: "subq-snap-1.3", state, questions: { a: { type: "noul", instructions, criteria } } }), signal: AbortSignal.timeout(120_000) });
    if (res.ok) return Number(((await res.json()) as any).answers?.a?.noul ?? 0);
    if (attempt >= 3) throw new Error(`Snap: HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 5000));
  }
}
async function pool<T, R>(items: T[], width: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: width }, async () => { for (let i; (i = next++) < items.length; ) out[i] = await fn(items[i]!, i); }));
  return out;
}

interface Statement { text: string; cites: number[]; probability: number }
interface Page { title: string; covers: string; statements: Statement[]; written: number; droppedNoEntry: number; droppedByCheck: number; seconds: number }
const pagesFile = here("results/pages.json");

async function dream() {
  const t0 = Date.now();
  let input = 0, cached = 0, output = 0;
  const add = (a: Asked<unknown>) => { input += a.inputTokens; cached += a.cachedTokens; output += a.outputTokens; };
  // 1. Savant reads the whole record once and says which pages it needs. The questions are not shown to it.
  const plan = await savant<{ pages: { title: string; covers: string }[] }>([...RECORD, { role: "user", content: "Someone who joins this group tomorrow needs to get up to date without reading the whole record. Propose the pages to write for them: one for each piece of work the group is doing, and one for anything that cuts across the work and is worth knowing. Between 5 and 20 pages. For each, a title and one sentence on what it covers." }],
    { type: "object", additionalProperties: false, required: ["pages"], properties: { pages: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "covers"], properties: { title: { type: "string" }, covers: { type: "string" } } } } } });
  add(plan);
  console.log(`plan: ${plan.out.pages.length} pages in ${plan.seconds.toFixed(0)} s: ${plan.out.pages.map((p) => p.title).join(" | ")}`);
  // 2. One request per page: statements, each with the labels of the entries that show it.
  const pages = await pool(plan.out.pages.slice(0, 20), 3, async (p): Promise<Page> => {
    const w = await savant<{ statements: { text: string; cites: string[] }[] }>([...RECORD, { role: "user", content: `Write the page "${p.title}" (${p.covers}) for someone who joins the group tomorrow.\n\nWrite it as a list of statements. Each statement is one thing the record shows: who worked on this, what each agent did, what went wrong and for whom, what was changed, how far each agent got. Name agents and tasks as the record names them. With each statement give the labels of the entries that show it, at least one and at most six, copied exactly, such as #00041. Write only what entries of the record show. Be complete: if something is true of several agents, name all of them. At most 60 statements.` }],
      { type: "object", additionalProperties: false, required: ["statements"], properties: { statements: { type: "array", items: { type: "object", additionalProperties: false, required: ["text", "cites"], properties: { text: { type: "string" }, cites: { type: "array", items: { type: "string" } } } } } } });
    add(w);
    // 3. Snap checks each statement against the entries it cites; code drops the ones that fail.
    let noEntry = 0;
    const cited = w.out.statements.map((s) => ({ text: s.text, cites: [...new Set(s.cites.map(parseLabel).filter((n): n is number => n !== null && !!entries[n - 1]))].slice(0, 6) }));
    const checked = await pool(cited, 8, async (s): Promise<Statement | null> => {
      if (!s.cites.length) { noEntry++; return null; }
      const probability = await snapYesNo(`Statement: ${s.text}\n\nThe entries cited for it:\n\n${s.cites.map((n) => render(entries[n - 1]!, 2500)).join("\n\n")}`, "Do the cited entries show what the statement says?", { true: "Everything the statement says can be read in the cited entries", false: "The statement says something the cited entries do not show, or the entries are about something else" });
      return { ...s, probability };
    });
    const kept = checked.filter((s): s is Statement => !!s && s.probability >= 0.5);
    console.log(`page "${p.title}": ${w.out.statements.length} statements written, ${noEntry} without a real entry, ${checked.filter((s) => s && s.probability < 0.5).length} dropped by the check, ${kept.length} kept (${w.seconds.toFixed(0)} s)`);
    return { title: p.title, covers: p.covers, statements: kept, written: w.out.statements.length, droppedNoEntry: noEntry, droppedByCheck: checked.filter((s) => s && s.probability < 0.5).length, seconds: w.seconds };
  });
  const summary = { pages: pages.length, written: pages.reduce((n, p) => n + p.written, 0), kept: pages.reduce((n, p) => n + p.statements.length, 0), droppedNoEntry: pages.reduce((n, p) => n + p.droppedNoEntry, 0), droppedByCheck: pages.reduce((n, p) => n + p.droppedByCheck, 0), wallSeconds: Math.round((Date.now() - t0) / 1000), recordTokens, inputTokens: input, cachedTokens: cached, outputTokens: output, savantCostUsd: Number((((input - cached) * 0.1 + cached * 0.01 + output * 0.5) / 1e6).toFixed(3)), pagesChars: pagesText(pages).length };
  writeFileSync(pagesFile, JSON.stringify({ summary, pages }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}
const pagesText = (pages: Page[]) => pages.map((p) => `## ${p.title}\n${p.covers}\n\n${p.statements.map((s) => `- ${s.text} [${s.cites.map(label).join(", ")}]`).join("\n")}`).join("\n\n");

const ANSWER = { type: "object", additionalProperties: false, required: ["number", "items"], properties: { number: { type: ["integer", "null"] }, items: { type: "array", items: { type: "string" } } } };
const howToAnswer = (kind: string) => kind === "number" ? "Answer with a whole number in `number` and leave `items` empty." : kind === "agents" ? "Answer with the names of the agents in `items`, as the record names them (such as A07), every one that applies and no other. Leave `number` null." : "Answer with the names of the tasks in `items`, as the record names them, every one that applies and no other. Leave `number` null.";

async function ask() {
  const { pages } = JSON.parse(readFileSync(pagesFile, "utf8")) as { pages: Page[] };
  const text = pagesText(pages);
  const file = here("results/answers.json");
  const saved: Record<string, any> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  await savant([...RECORD, { role: "user", content: "Which entry is the first of the record? Answer with its number in `number`." }], ANSWER, "low"); // the record into the cache
  await pool(QUESTIONS, 3, async (q) => {
    const row: Record<string, any> = saved[q.id] ?? {};
    const small = (context: string) => savant<{ number: number | null; items: string[] }>([{ role: "system", content: "You answer a question about a group of coding agents only from what you are shown. You answer only in the given structure." }, { role: "user", content: `${context}\n\nQuestion: ${q.ask}\n${howToAnswer(q.kind)} If what you are shown is not enough to know, answer with what it does show.` }], ANSWER);
    const t0 = Date.now();
    const r = row.recalled ?? await ledger.recall(q.ask);
    const recallSeconds = row.recallSeconds ?? (Date.now() - t0) / 1000;
    const recalledText = r.entries.length ? r.entries.map((e: any) => render(e.entry, 4000)).join("\n\n") : "(the recall found no entry)";
    row.recalled = { entries: r.entries.map((e: any) => ({ entry: e.entry })) }; row.recallSeconds = recallSeconds;
    row.recall ??= await small(`Entries of the group's record that a recall returned for the question:\n\n${recalledText}`);
    row.pages ??= await small(`Pages about the group's work, written from its record. Labels in brackets name the record entries a statement rests on.\n\n${text}`);
    row.both ??= await small(`Pages about the group's work, written from its record. Labels in brackets name the record entries a statement rests on.\n\n${text}\n\n-----\nEntries of the record that a recall returned for the question:\n\n${recalledText}`);
    row.direct ??= await savant([...RECORD, { role: "user", content: `Question: ${q.ask}\n${howToAnswer(q.kind)}` }], ANSWER);
    saved[q.id] = row;
    writeFileSync(file, JSON.stringify(saved, null, 2));
    console.log(`${q.id}: recall ${row.recall.seconds.toFixed(0)}+${recallSeconds.toFixed(0)} s, pages ${row.pages.seconds.toFixed(0)} s, both ${row.both.seconds.toFixed(0)} s, direct ${row.direct.seconds.toFixed(0)} s`);
  });
}

function score() {
  const saved = JSON.parse(readFileSync(here("results/answers.json"), "utf8")) as Record<string, any>;
  const at = process.argv.indexOf("--control");
  const control = at > 0 ? (JSON.parse(readFileSync(process.argv[at + 1]!, "utf8")) as { answers: { id: string; number: number | null; items: string[] }[] }) : null;
  const norm = (s: string) => s.trim().toLowerCase().replace(/^agent[\s-]*/, "a").replace(/^a0*(\d+)$/, (_, d) => `a${d}`);
  const judge = (q: (typeof QUESTIONS)[number], a: { number: number | null; items: string[] } | undefined) => {
    const t = truth(q, entries);
    if (!a) return { exact: false, f1: 0, gave: "no answer" };
    if (typeof t === "number") return { exact: a.number === t, f1: a.number === t ? 1 : 0, gave: String(a.number) };
    const want = new Set(t.map(norm)), got = new Set((a.items ?? []).map(norm));
    const hit = [...got].filter((x) => want.has(x)).length;
    const f1 = hit === 0 ? 0 : (2 * (hit / got.size) * (hit / want.size)) / (hit / got.size + hit / want.size);
    return { exact: hit === want.size && got.size === want.size, f1, gave: [...got].sort().join(",") };
  };
  const arms = ["recall", "pages", "both", "direct", ...(control ? ["sonnet"] : [])];
  const rows = QUESTIONS.map((q) => ({ id: q.id, kind: q.kind, truth: truth(q, entries), ...Object.fromEntries(arms.map((arm) => [arm, judge(q, arm === "sonnet" ? control!.answers.find((x) => x.id === q.id) : saved[q.id]?.[arm]?.out)])) }));
  const summary = Object.fromEntries(arms.map((arm) => [arm, { exact: rows.filter((r: any) => r[arm].exact).length, of: rows.length, meanF1: Number((rows.reduce((n, r: any) => n + r[arm].f1, 0) / rows.length).toFixed(2)), medianSeconds: arm === "sonnet" ? null : median(QUESTIONS.map((q) => (saved[q.id]?.[arm]?.seconds ?? 0) + (arm === "recall" || arm === "both" ? saved[q.id]?.recallSeconds ?? 0 : 0))) }]));
  const s = summary as any;
  const rule = s.both.exact - s.recall.exact >= 3 && s.both.exact >= s.direct.exact ? "passed" : "failed";
  for (const r of rows as any[]) console.log(`${r.id} ${r.kind} truth=${Array.isArray(r.truth) ? r.truth.join(",") : r.truth}\n   ${arms.map((a) => `${a}: ${r[a].exact ? "RIGHT" : `wrong (${r[a].gave})`}`).join(" | ")}`);
  console.log(JSON.stringify({ summary, rule }, null, 2));
  writeFileSync(here("results/scores.json"), JSON.stringify({ summary, rule, rows }, null, 2));
}
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return Number((s[Math.floor(s.length / 2)] ?? 0).toFixed(1)); };

const command = process.argv[2];
if (command === "dream") await dream();
else if (command === "ask") await ask();
else if (command === "score") score();
else if (command === "export") writeFileSync(process.argv[3]!, entries.map((e) => render(e, 100_000)).join("\n\n") + "\n");
else console.log("dream | ask | score [--control <file>] | export <file>");
