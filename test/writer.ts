// One of several processes writing to the same record at once (used by the test of concurrent writes).
import { SavantLedger } from "../src/ledger.ts";
const [dir, name, count] = process.argv.slice(2);
const ledger = new SavantLedger({ dir: dir!, volumeTokens: 2000 });
for (let i = 0; i < Number(count); i++) ledger.append({ writer: name!, kind: "note", text: `${name} entry ${i}: ${"some words that make the entry longer. ".repeat(4)}` });
