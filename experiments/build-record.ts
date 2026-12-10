// Build a larger record from public agent traces (the Hugging Face dataset nebius/SWE-agent-trajectories).
//   node --import tsx experiments/build-record.ts <agents> <name>      # writes experiments/data/record-<name>.json
// Each trajectory is one agent; the agents' steps are laid out in turns, two steps at a time, as in
// experiments/dream/record.json (which is the first 1,333 entries of the 48-agent record).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const agents = Number(process.argv[2] ?? 48), name = process.argv[3] ?? "1m";
interface Step { role: string; text: string | null }
interface Row { row: { instance_id: string; trajectory: Step[] } }
mkdirSync("experiments/data", { recursive: true });
const cache = "experiments/data/rows.json";
let rows: Row[] = existsSync(cache) ? JSON.parse(readFileSync(cache, "utf8")) : [];
for (let offset = rows.length; rows.length < agents; offset += 8) {
  const res = await fetch(`https://datasets-server.huggingface.co/rows?dataset=nebius%2FSWE-agent-trajectories&config=default&split=train&offset=${offset * 37}&length=8`);
  if (!res.ok) throw new Error(`Hugging Face answered ${res.status}`);
  rows.push(...((await res.json()) as { rows: Row[] }).rows);
  writeFileSync(cache, JSON.stringify(rows));
  await new Promise((r) => setTimeout(r, 1500));
}
const queues = rows.slice(0, agents).map((r, i) => r.row.trajectory.filter((s) => s.role !== "system" && s.text).map((s, j) => ({ agent: `A${String(i + 1).padStart(2, "0")}`, task: r.row.instance_id, kind: j === 0 ? "task" : s.role === "ai" ? "action" : "result", text: s.text!.length > 4000 ? `${s.text!.slice(0, 4000)} [cut]` : s.text! })));
const entries = [];
for (let round = 0; queues.some((q) => q.length > round * 2); round++) for (const q of queues) entries.push(...q.slice(round * 2, round * 2 + 2));
writeFileSync(`experiments/data/record-${name}.json`, JSON.stringify({ entries }));
console.log(`${entries.length} entries, ${agents} agents, ${new Set(entries.map((e) => e.task)).size} tasks, ${entries.reduce((n, e) => n + e.text.length, 0)} chars`);
