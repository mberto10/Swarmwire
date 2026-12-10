// Does asking the whole record still work when the record is larger?
//   node --import tsx experiments/ask-size/run.ts ask <s|1m|2m>
//   node --import tsx experiments/ask-size/run.ts score
//
// The same 14 questions as experiments/dream (each needs many entries combined; answers computed from the record
// by code), asked directly: the whole record and the question in one request, Savant at default effort.
//   s   1,333 entries, about 394K tokens (experiments/dream/record.json). Asked again here to see how much one run varies.
//   1m  4,030 entries, 48 agents, 8 tasks, about 1M tokens
//   2m  8,546 entries, 112 agents, 19 tasks, about 2M tokens      (build both with experiments/build-record.ts)
//
// The rule, fixed before the first run (10 December 2026): asking "holds" at a size when at least 11 of the 14
// answers are exactly right. At 394K the earlier run had 12.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { segments } from "../../src/context.ts";
import type { Entry } from "../../src/record.ts";
import { Scheduler } from "../../src/scheduler.ts";
import { QUESTIONS, truth } from "../dream/questions.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
const here = (p: string) => `experiments/ask-size/${p}`;
mkdirSync(here("results"), { recursive: true });
const load = (size: string): Entry[] => (JSON.parse(readFileSync(size === "s" ? "experiments/dream/record.json" : `experiments/data/record-${size}.json`, "utf8")) as { entries: { agent: string; task: string; kind: string; text: string }[] }).entries.map((e, i) => ({ n: i + 1, writer: e.agent, kind: e.kind, text: e.text, at: "", meta: { task: e.task } }));
const DESCRIBE = "This is the record of a group of coding agents: every action an agent took and every result it got back, in order.";
const ANSWER = { type: "object", additionalProperties: false, required: ["number", "items"], properties: { number: { type: ["integer", "null"] }, items: { type: "array", items: { type: "string" } } } };
const how = (kind: string) => kind === "number" ? "Answer with a whole number in `number` and leave `items` empty." : kind === "agents" ? "Answer with the names of the agents in `items`, as the record names them (such as A07), every one that applies and no other. Leave `number` null." : "Answer with the names of the tasks in `items`, as the record names them, every one that applies and no other. Leave `number` null.";

if (process.argv[2] === "ask") {
  const size = process.argv[3]!;
  const entries = load(size);
  const { sealed, tail } = segments(entries);
  const RECORD = [
    { role: "system", content: "You work from a record. You answer only in the given structure and only from what you are shown." },
    ...[...sealed, ...(tail ? [tail] : [])].map((text, i) => ({ role: "user", content: i === 0 ? `${DESCRIBE} Each entry starts with its label in square brackets, such as [#00041], then who wrote it, what kind of entry it is, and its task.\n\n${text}` : `More of the record, added later:\n\n${text}` })),
  ];
  const tokens = Math.ceil(RECORD.reduce((n, m) => n + m.content.length, 0) / 3.8);
  console.log(`${size}: ${entries.length} entries, about ${tokens} tokens, ${RECORD.length - 1} record messages`);
  const file = here(`results/answers-${size}.json`);
  const saved: Record<string, any> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const scheduler = new Scheduler();
  const queue = QUESTIONS.filter((q) => !saved[q.id]);
  await Promise.all(Array.from({ length: tokens > 900_000 ? 1 : 3 }, async () => {
    for (let q; (q = queue.shift()); ) {
      const messages = [...RECORD, { role: "user", content: `Question: ${q.ask}\n${how(q.kind)}` }];
      saved[q.id] = await scheduler.run(tokens, async () => {
        for (let attempt = 0; ; attempt++) {
          const t0 = Date.now();
          const res = await fetch("https://api.subq.ai/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${process.env.SUBQ_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: "subq-savant-1.4", stream: true, stream_options: { include_usage: true }, messages, response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema: ANSWER } } }), signal: AbortSignal.timeout(30 * 60_000) });
          let content = "", usage: any = null, buffer = "";
          if (res.ok && res.body) { const reader = res.body.getReader(); const dec = new TextDecoder();
            for (;;) { const { done, value } = await reader.read(); if (done) break; buffer += dec.decode(value, { stream: true }); let nl: number;
              while ((nl = buffer.indexOf("\n")) >= 0) { const line = buffer.slice(0, nl).trim(); buffer = buffer.slice(nl + 1); if (!line.startsWith("data:") || line.slice(5).trim() === "[DONE]") continue; let ev: any; try { ev = JSON.parse(line.slice(5)); } catch { continue; } if (ev.usage) usage = ev.usage; const d = ev.choices?.[0]?.delta?.content; if (typeof d === "string") content += d; } } }
          try { return { out: JSON.parse(content), seconds: (Date.now() - t0) / 1000, inputTokens: usage?.prompt_tokens ?? 0, cachedTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0, reasoningTokens: usage?.completion_tokens_details?.reasoning_tokens ?? 0, tries: attempt + 1 }; }
          catch { if (attempt >= 3) return { out: null, failed: `HTTP ${res.status}: ${content.slice(0, 120)}`, seconds: (Date.now() - t0) / 1000, tries: attempt + 1 }; await new Promise((r) => setTimeout(r, res.status === 429 ? 45_000 : 5000)); }
        }
      });
      writeFileSync(file, JSON.stringify(saved, null, 2));
      const a = saved[q.id];
      console.log(`${q.id}: ${a.failed ?? `${a.seconds.toFixed(0)} s, ${a.cachedTokens} of ${a.inputTokens} cached, ${a.reasoningTokens} reasoning tokens`}`);
    }
  }));
}

if (process.argv[2] === "score") {
  const norm = (s: string) => s.trim().toLowerCase().replace(/^agent[\s-]*/, "a").replace(/^a0*(\d+)$/, (_, d) => `a${d}`);
  const out: Record<string, unknown> = {};
  for (const size of ["s", "1m", "2m"]) {
    const file = here(`results/answers-${size}.json`);
    if (!existsSync(file)) continue;
    const entries = load(size), saved = JSON.parse(readFileSync(file, "utf8")) as Record<string, any>;
    const rows = QUESTIONS.map((q) => {
      const t = truth(q, entries), a = saved[q.id]?.out;
      if (!a) return { id: q.id, exact: false, f1: 0, gave: saved[q.id]?.failed ?? "no answer", truth: t };
      if (typeof t === "number") return { id: q.id, exact: a.number === t, f1: a.number === t ? 1 : 0, gave: String(a.number), truth: t };
      const want = new Set(t.map(norm)), got = new Set((a.items ?? []).map(norm));
      const hit = [...got].filter((x) => want.has(x)).length;
      const f1 = want.size === 0 && got.size === 0 ? 1 : hit === 0 ? 0 : (2 * (hit / got.size) * (hit / want.size)) / (hit / got.size + hit / want.size);
      return { id: q.id, exact: hit === want.size && got.size === want.size, f1, gave: `${got.size} named, ${hit} right of ${want.size}`, truth: t.length > 8 ? `${t.length} items` : t.join(",") };
    });
    const secs = QUESTIONS.map((q) => saved[q.id]?.seconds ?? 0).sort((a, b) => a - b);
    const exact = rows.filter((r) => r.exact).length;
    out[size] = { entries: entries.length, exact, of: rows.length, meanF1: Number((rows.reduce((n, r) => n + r.f1, 0) / rows.length).toFixed(2)), holds: exact >= 11, medianSeconds: Math.round(secs[7]!), maxSeconds: Math.round(secs.at(-1)!), wrong: rows.filter((r) => !r.exact).map((r) => `${r.id}: gave ${r.gave}; truth ${r.truth}`) };
  }
  console.log(JSON.stringify(out, null, 2));
  writeFileSync(here("results/scores.json"), JSON.stringify(out, null, 2));
}
