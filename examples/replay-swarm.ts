// A group of coding agents writing to one ledger, replayed from public traces.
//   node --import tsx examples/replay-swarm.ts [--agents 16] [--dir ledgers/swarm] [--ask]
// The traces are SWE-agent trajectories from the Hugging Face dataset nebius/SWE-agent-trajectories. Each trajectory
// is one agent; their steps are appended in turns, as they would arrive from a live group. With --ask, a few recall
// questions are asked while the record grows, to show the cache carrying over each append.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { SavantLedger } from "../src/index.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
const args = process.argv.slice(2);
const value = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const agents = Number(value("agents", "16"));
const dir = value("dir", "ledgers/swarm");

interface Step { role: string; text: string | null }
interface Row { row: { instance_id: string; trajectory: Step[] } }
mkdirSync("examples/data", { recursive: true });
const cacheFile = "examples/data/trajectories.json";
let rows: Row[] = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : [];
for (let i = rows.length / 8; rows.length < agents; i++) {
  const res = await fetch(`https://datasets-server.huggingface.co/rows?dataset=nebius%2FSWE-agent-trajectories&config=default&split=train&offset=${i * 8 * 37}&length=8`);
  if (!res.ok) throw new Error(`Hugging Face answered ${res.status}`);
  rows.push(...((await res.json()) as { rows: Row[] }).rows);
  writeFileSync(cacheFile, JSON.stringify(rows));
  await new Promise((r) => setTimeout(r, 1500));
}

rmSync(dir, { recursive: true, force: true });
const ledger = new SavantLedger({ dir, describe: "This is the record of a group of coding agents: every action an agent took and every result it got back, in order." });
const queues = rows.slice(0, agents).map((r, i) => r.row.trajectory.filter((s) => s.role !== "system" && s.text).map((s, j) => ({ writer: `agent-${String(i + 1).padStart(2, "0")}`, kind: j === 0 ? "task" : s.role === "ai" ? "action" : "result", text: s.text!, meta: { task: r.row.instance_id } })));
const QUESTIONS = [
  "Has any agent seen the DNS hosting provider's API refuse a request as not permitted? Name a tool result that shows it.",
  "Which action opens the DNS provider's source file directly at the line where its login method starts?",
  "Which tool result shows a database migration failing because a column already exists?",
];
const rounds = Math.max(...queues.map((q) => Math.ceil(q.length / 2)));
for (let round = 0; round < rounds; round++) {
  for (const q of queues) for (const step of q.slice(round * 2, round * 2 + 2)) ledger.append(step);
  if (args.includes("--ask") && round > 0 && round % 8 === 0) {
    const s = ledger.stats();
    const r = await ledger.recall(QUESTIONS[(round / 8 - 1) % QUESTIONS.length]!);
    console.log(`\n${s.entries} entries, about ${s.currentTokens} tokens\nQ: ${r.question}`);
    for (const e of r.entries) console.log(`   ${e.label} ${e.entry.writer} ${e.entry.kind} (gate ${e.probability?.toFixed(2)}): ${e.entry.text.replace(/\s+/g, " ").slice(0, 140)}`);
    for (const d of r.dropped) console.log(`   dropped ${d.label}: ${d.why}`);
    if (!r.found) console.log("   Not found.");
    console.log(`   ${r.seconds.toFixed(1)} s; ${r.savant?.cachedTokens} of ${r.savant?.inputTokens} tokens from cache`);
  }
}
console.log(JSON.stringify(ledger.stats()));
