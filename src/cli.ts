#!/usr/bin/env node
// savant-ledger append <writer> <kind> <text...>   add an entry (--re <label>: as a reply to that entry)
// savant-ledger show <label>                       one entry, as it was written
// savant-ledger thread <label>                     the exchange an entry belongs to
// savant-ledger recall <question...>               the entries that answer a question
// savant-ledger ask <question...>                  Savant's answer to a question that needs many entries read together
// savant-ledger focus <agent> <text...>            say what you are working on
// savant-ledger inbox <agent>                      what is new for you
// savant-ledger watch <agent> <question...>        a question to be told about when someone answers it
// savant-ledger close <agent> <label>              close a question you asked
// savant-ledger board                              who works on what, open questions
// savant-ledger goal                               what the group is working towards, each criterion open or met
// savant-ledger goal set <writer> <statement...>   state or change the goal (--done <criterion>, --within <limit>; both may repeat)
// savant-ledger goal met <writer> <number> <label> [note...]   say a criterion is met, naming the entry that shows it
// savant-ledger goal reopen <writer> <number> <reason...>      take that back
// savant-ledger stats                              how large the record is
// savant-ledger measure                            plant known notes in a copy and report recall, time and cost
// The record is kept in --dir (default ./ledgers/default). SUBQ_API_KEY is read from the environment or ./.env.
// SAVANT_LEDGER_DESCRIBE: one sentence on what the record is. SAVANT_LEDGER_VOLUME_TOKENS: when a volume closes.
import { existsSync } from "node:fs";
import { Board } from "./board.ts";
import { SavantLedger } from "./ledger.ts";
import { measure } from "./measure.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
const args = process.argv.slice(2);
const at = args.indexOf("--dir");
const dir = at >= 0 ? args.splice(at, 2)[1]! : "./ledgers/default";
const reAt = args.indexOf("--re");
const replyTo = reAt >= 0 ? args.splice(reAt, 2)[1] : undefined;
const taken = (flag: string) => { const out: string[] = []; for (let i; (i = args.indexOf(flag)) >= 0; ) out.push(args.splice(i, 2)[1] ?? ""); return out; };
const done = taken("--done"), within = taken("--within");
const [command, ...rest] = args;
const ledger = new SavantLedger({ dir, ...(process.env.SAVANT_LEDGER_DESCRIBE ? { describe: process.env.SAVANT_LEDGER_DESCRIBE } : {}), ...(Number(process.env.SAVANT_LEDGER_VOLUME_TOKENS) > 0 ? { volumeTokens: Number(process.env.SAVANT_LEDGER_VOLUME_TOKENS) } : {}) });
const board = new Board(ledger);
const shown = (e: { writer: string; kind: string; text: string }) => `${e.writer} | ${e.kind}\n${e.text}`;
/** A goal command that cannot be carried out (no such criterion, no such entry) says why and writes nothing. */
const said = (fn: () => string) => { try { console.log(fn()); } catch (e) { console.log(e instanceof Error ? e.message : String(e)); process.exitCode = 1; } };

if (command === "append" && rest.length >= 3) {
  const e = ledger.append({ writer: rest[0]!, kind: rest[1]!, text: rest.slice(2).join(" "), ...(replyTo ? { replyTo } : {}) });
  console.log(`#${String(e.n).padStart(5, "0")}`);
} else if (command === "show" && rest.length === 1) {
  const e = ledger.get(rest[0]!);
  console.log(e ? `#${String(e.n).padStart(5, "0")} | ${e.at.slice(0, 16).replace("T", " ")} | ${shown(e)}` : "No such entry.");
} else if (command === "thread" && rest.length === 1) {
  const t = ledger.thread(rest[0]!);
  console.log(t.length ? t.map((e) => `#${String(e.n).padStart(5, "0")}${e.re ? ` (reply to #${String(e.re).padStart(5, "0")})` : ""} | ${e.at.slice(0, 16).replace("T", " ")} | ${shown(e)}`).join("\n\n") : "No such entry.");
} else if (command === "recall" && rest.length) {
  const r = await ledger.recall(rest.join(" "));
  if (!r.found) console.log("Not found.");
  for (const e of r.entries) console.log(`${e.label}  ${e.entry.writer} | ${e.entry.kind}${e.probability === null ? "" : `  (gate ${e.probability.toFixed(2)})`}\n${e.entry.text}\n`);
  for (const d of r.dropped) console.log(`dropped ${d.label}: ${d.why}`);
  if (r.savant) console.log(`${r.seconds.toFixed(1)} s; Savant read ${r.savant.inputTokens} tokens, ${r.savant.cachedTokens} from cache`);
} else if (command === "ask" && rest.length) {
  const r = await ledger.ask(rest.join(" "));
  console.log(`${r.answer}\n\nThis is Savant's reading of the record, not a quote from it.${r.enough ? "" : " Savant says the record does not hold enough to answer."}`);
  if (r.restsOn.length) console.log(`It rests on: ${r.restsOn.map((e) => e.label).join(", ")}`);
  if (r.goal) console.log(`Savant was told the goal ${r.goal}.`);
  if (r.volumesRead > 1) console.log(`The record was read as ${r.volumesRead} volumes and the answers were combined. That is less reliable than one volume: in our test 8 of 14 exactly right, against 13 of 14.`);
  if (r.entriesNotRead) console.log(`${r.entriesNotRead} entries in closed volumes were not read.`);
  console.log(`${r.savant.seconds.toFixed(1)} s; Savant read ${r.savant.inputTokens} tokens, ${r.savant.cachedTokens} from cache`);
} else if (command === "focus" && rest.length >= 2) {
  console.log(`Noted as #${String(board.focus(rest[0]!, rest.slice(1).join(" ")).n).padStart(5, "0")}.`);
} else if (command === "inbox" && rest.length === 1) {
  const items = await board.inbox(rest[0]!);
  console.log(items.length ? items.map((i) => `${i.label} | ${i.why}${i.question ? ` (${i.questionLabel}: ${i.question})` : ""} | ${shown(i.entry)}`).join("\n\n") : "Nothing new for you.");
} else if (command === "watch" && rest.length >= 2) {
  const w = await board.watch(rest[0]!, rest.slice(1).join(" "));
  console.log(w.answered ? `Already in the record:\n\n${w.entries.map((e) => `${e.label} | ${shown(e.entry)}`).join("\n\n")}` : `Not in the record yet. Open as ${w.question}; possible answers will arrive in your inbox.`);
} else if (command === "close" && rest.length === 2) {
  console.log(board.close(rest[0]!, rest[1]!) ? "Closed." : "No open question of yours has that label.");
} else if (command === "goal" && rest.length === 0) {
  await board.route({ waitMs: 0 }).catch(() => undefined); // without a key the goal is still shown, with the evidence found so far
  const g = board.goal.get();
  console.log(g ? `${board.goal.text({ evidence: true })}${g.reached ? "\n\nEvery criterion is met." : ""}` : "No goal is set.");
} else if (command === "goal" && rest[0] === "set" && rest.length >= 3) {
  said(() => `${board.goal.set(rest[1]!, { statement: rest.slice(2).join(" "), criteria: done, constraints: within }).label}\n${board.goal.text()}`);
} else if (command === "goal" && rest[0] === "met" && rest.length >= 4) {
  said(() => `#${String(board.goal.met(rest[1]!, Number(rest[2]), rest[3]!, rest.slice(4).join(" ")).n).padStart(5, "0")}${board.goal.get()?.reached ? "\nEvery criterion is met." : ""}`);
} else if (command === "goal" && rest[0] === "reopen" && rest.length >= 4) {
  said(() => `#${String(board.goal.reopen(rest[1]!, Number(rest[2]), rest.slice(3).join(" ")).n).padStart(5, "0")}`);
} else if (command === "board") {
  console.log(JSON.stringify(board.status(), null, 2));
} else if (command === "stats") {
  console.log(JSON.stringify(ledger.stats(), null, 2));
} else if (command === "measure") {
  const m = await measure([...ledger.record.older.flat(), ...ledger.record.current], { log: (l) => console.log(l) });
  const { rows: _rows, ...summary } = m;
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log("savant-ledger append <writer> <kind> <text...> [--re <label>] | show <label> | thread <label> | recall <question...> | ask <question...> | focus <agent> <text...> | inbox <agent> | watch <agent> <question...> | close <agent> <label> | board | goal | goal set <writer> <statement...> [--done <criterion>]... [--within <limit>]... | goal met <writer> <number> <label> [note...] | goal reopen <writer> <number> <reason...> | stats | measure   [--dir <folder>]");
  process.exitCode = command ? 1 : 0;
}
