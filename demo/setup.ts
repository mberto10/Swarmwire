// Set up the live demo: two copies of the incident, one for a group that shares nothing and one for a group that
// shares a ledger. The ledger starts with the history of other teams (the 1M-token record of public agent traces),
// so the group's own entries are a small part of a large record.
//   node --import tsx demo/setup.ts          # needs experiments/data/record-1m.json (experiments/build-record.ts 48 1m)
import { chmodSync, cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Board, SavantLedger } from "../src/index.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
const DESCRIBE = "This is the shared record of an engineering organisation: every action its agents took, every result they got back, and their notes and findings, in order.";
rmSync("demo/run", { recursive: true, force: true });
for (const arm of ["none", "ledger"]) cpSync("demo/incident", `demo/run/${arm}`, { recursive: true });

// The history alone is 1M tokens, so the volume limit is set above it: the group's entries stay in the volume Savant reads.
const ledger = new SavantLedger({ dir: "demo/run/ledger/record", describe: DESCRIBE, volumeTokens: 1_300_000 });
const history = (JSON.parse(readFileSync("experiments/data/record-1m.json", "utf8")) as { entries: { agent: string; task: string; kind: string; text: string }[] }).entries;
for (const e of history) ledger.record.append({ writer: e.agent, kind: e.kind, text: e.text, meta: { task: e.task } });
new Board(ledger).catchUp(); // the history is not routed to anyone
writeFileSync("demo/run/ledger/ledger", `#!/bin/bash\n# The group's shared record. Run ./ledger with no arguments for the commands.\ncd "$(dirname "$0")/../../.." && SAVANT_LEDGER_VOLUME_TOKENS=1300000 SAVANT_LEDGER_DESCRIBE="${DESCRIBE}" node --import tsx src/cli.ts --dir demo/run/ledger/record "$@"\n`);
chmodSync("demo/run/ledger/ledger", 0o755);
console.log(JSON.stringify(ledger.stats()));
const warmed = await ledger.warm();
console.log(`warmed: ${warmed.map((w) => `${w.seconds.toFixed(0)} s, ${w.cachedTokens} of ${w.inputTokens} cached`).join(" | ")}`);
