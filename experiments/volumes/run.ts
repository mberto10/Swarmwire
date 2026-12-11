// Does the ledger remember past one volume?
//   node --import tsx experiments/volumes/run.ts recall    # the 1M record in volumes of 400K: Savant reads the current one, Snap scans the closed ones
//   node --import tsx experiments/volumes/run.ts ask       # the 2M record in volumes of 1M: each volume asked separately, answers combined
//   node --import tsx experiments/volumes/run.ts score
//
// Both go through the package's own recall and ask, not through a prompt of this script.
// recall: the 24 questions of experiments/board (4 without an answer), judged by their pattern tests.
// ask:    the 14 questions of experiments/dream, with the answers computed from the whole record by code. The answer
//         is free text; numbers, agent names and task names are read out of it by pattern.
//
// The rules, fixed before the first run (10 December 2026):
//   recall across volumes: the first entry returned is right for at least 16 of 20, and an entry is returned for at
//                          most 1 of the 4 questions without an answer.
//   ask across volumes:    at least 11 of 14 exactly right. Asked as one 2M request, the same questions had 9.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { SavantLedger } from "../../src/ledger.ts";
import type { Entry } from "../../src/record.ts";
import { QUESTIONS as RECALL } from "../board/questions.ts";
import { QUESTIONS as ASK, truth } from "../dream/questions.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
const here = (p: string) => `experiments/volumes/${p}`;
mkdirSync(here("results"), { recursive: true });
const DESCRIBE = "This is the record of a group of coding agents: every action an agent took and every result it got back, in order.";
function build(size: string, volumeTokens: number) {
  const raw = (JSON.parse(readFileSync(`experiments/data/record-${size}.json`, "utf8")) as { entries: { agent: string; task: string; kind: string; text: string }[] }).entries;
  const ledger = new SavantLedger({ describe: DESCRIBE, volumeTokens });
  for (const e of raw) ledger.append({ writer: e.agent, kind: e.kind, text: e.text, meta: { task: e.task }, at: "2026-12-10T10:00:00.000Z" });
  return ledger;
}
const all = (l: SavantLedger): Entry[] => [...l.record.older.flat(), ...l.record.current];
const command = process.argv[2];

if (command === "recall") {
  const ledger = build("1m", 400_000);
  console.log(JSON.stringify(ledger.stats()), "volume sizes:", [...ledger.record.older, ledger.record.current].map((v) => v.length).join(", "));
  const file = here("results/recall.json");
  const saved: Record<string, any> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  await ledger.warm("recall");
  const queue = RECALL.filter((q) => !saved[q.id]);
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let q; (q = queue.shift()); ) {
      const r = await ledger.recall(q.ask);
      saved[q.id] = { returned: r.entries.map((e) => ({ n: e.entry.n, from: e.from, p: e.probability })), dropped: r.dropped, scanned: r.scannedVolumes, seconds: r.seconds };
      writeFileSync(file, JSON.stringify(saved, null, 2));
      console.log(`${q.id}: ${r.entries.map((e) => `${e.label}(${e.from})`).join(", ") || "none"} in ${r.seconds.toFixed(0)} s`);
    }
  }));
}

if (command === "ask") {
  const ledger = build("2m", 1_000_000);
  console.log(JSON.stringify(ledger.stats()), "volume sizes:", [...ledger.record.older, ledger.record.current].map((v) => v.length).join(", "));
  const file = here("results/ask.json");
  const saved: Record<string, any> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const form = (kind: string) => kind === "number" ? "Answer with the number only." : kind === "agents" ? "Answer with the agents' names only, as the record names them (such as A07), separated by commas." : "Answer with the tasks' names only, as the record writes them, separated by commas.";
  for (const q of ASK) {
    if (saved[q.id]) continue;
    const r = await ledger.ask(`${q.ask} ${form(q.kind)}`);
    saved[q.id] = { answer: r.answer, volumesRead: r.volumesRead, seconds: r.savant.seconds, inputTokens: r.savant.inputTokens, cachedTokens: r.savant.cachedTokens };
    writeFileSync(file, JSON.stringify(saved, null, 2));
    console.log(`${q.id}: ${r.savant.seconds.toFixed(0)} s, ${r.volumesRead} volumes | ${r.answer.replace(/\s+/g, " ").slice(0, 120)}`);
  }
}

if (command === "score") {
  const out: Record<string, unknown> = {};
  if (existsSync(here("results/recall.json"))) {
    const ledger = build("1m", 400_000), saved = JSON.parse(readFileSync(here("results/recall.json"), "utf8")) as Record<string, any>;
    const right = (q: (typeof RECALL)[number], n: number) => { const e = ledger.record.get(n); return !!e && (!q.kind || e.kind === q.kind) && q.all.every((r) => r.test(e.text)); };
    const rows = RECALL.map((q) => { const r = saved[q.id]; const first = r?.returned[0]; return { id: q.id, has: !q.id.startsWith("n"), firstRight: !!first && right(q, first.n), anyRight: (r?.returned ?? []).some((x: any) => right(q, x.n)), from: first?.from ?? null, returned: (r?.returned ?? []).length, seconds: r?.seconds ?? 0 }; });
    const secs = rows.map((r) => r.seconds).sort((a, b) => a - b);
    const withAnswer = rows.filter((r) => r.has);
    out.recall = { volumes: ledger.stats().volumes, firstRight: withAnswer.filter((r) => r.firstRight).length, anyRight: withAnswer.filter((r) => r.anyRight).length, of: 20, firstFromScan: withAnswer.filter((r) => r.firstRight && r.from === "scan").length, firstFromSavant: withAnswer.filter((r) => r.firstRight && r.from === "savant").length, returnedWhereNoAnswer: rows.filter((r) => !r.has && r.returned > 0).length, medianSeconds: Math.round(secs[12]!), wrong: withAnswer.filter((r) => !r.firstRight).map((r) => r.id), rule: withAnswer.filter((r) => r.firstRight).length >= 16 && rows.filter((r) => !r.has && r.returned > 0).length <= 1 ? "passed" : "failed" };
  }
  if (existsSync(here("results/ask.json"))) {
    const ledger = build("2m", 1_000_000), entries = all(ledger), saved = JSON.parse(readFileSync(here("results/ask.json"), "utf8")) as Record<string, any>;
    const tasks = [...new Set(entries.map((e) => e.meta!.task!))];
    const rows = ASK.map((q) => {
      const t = truth(q, entries), a: string = saved[q.id]?.answer ?? "";
      if (typeof t === "number") { const n = Number(/-?\d+/.exec(a.replace(/,(?=\d{3})/g, ""))?.[0] ?? NaN); return { id: q.id, exact: n === t, gave: String(n), truth: String(t) }; }
      const got = new Set(q.kind === "agents" ? (a.match(/\bA\d{2,3}\b/g) ?? []) : tasks.filter((x) => a.includes(x)));
      const hit = [...got].filter((x) => t.includes(x)).length;
      return { id: q.id, exact: hit === t.length && got.size === t.length, gave: `${got.size} named, ${hit} right of ${t.length}`, truth: `${t.length} items` };
    });
    const secs = ASK.map((q) => saved[q.id]?.seconds ?? 0).sort((a, b) => a - b);
    const exact = rows.filter((r) => r.exact).length;
    out.ask = { volumes: ledger.stats().volumes, exact, of: 14, medianSeconds: Math.round(secs[7]!), maxSeconds: Math.round(secs.at(-1)!), wrong: rows.filter((r) => !r.exact).map((r) => `${r.id}: ${r.gave}; truth ${r.truth}`), rule: exact >= 11 ? "passed" : "failed" };
  }
  console.log(JSON.stringify(out, null, 2));
  writeFileSync(here("results/scores.json"), JSON.stringify(out, null, 2));
}
