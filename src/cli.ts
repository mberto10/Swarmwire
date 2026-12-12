#!/usr/bin/env node
// savant-ledger append <writer> <kind> <text...>   add an entry (--re <label>: as a reply to that entry)
// savant-ledger show <label>                       one entry, as it was written
// savant-ledger thread <label>                     the exchange an entry belongs to
// savant-ledger recall <question...>               the entries that answer a question
// savant-ledger ask <question...>                  Savant's answer to a question that needs many entries read together
// savant-ledger focus <agent> <text...>            say what you are working on
// savant-ledger review                             check the open volume for conflicts and repeated work
// savant-ledger inbox <agent>                      what is new for you
// savant-ledger watch <agent> <question...>        a question to be told about when someone answers it
// savant-ledger close <agent> <label>              close a question you asked
// savant-ledger board                              who works on what, open questions, how much waits in each inbox
// savant-ledger goal                               what the group is working towards, each criterion open or met
// savant-ledger goal set <writer> <statement...>   state or change the goal (--done <criterion>, --within <limit>; both may repeat)
// savant-ledger goal met <writer> <number> <label> [note...]   say a criterion is met, naming the entry that shows it
// savant-ledger goal reopen <writer> <number> <reason...>      take that back
// savant-ledger stats                              how large the record is
// savant-ledger measure                            plant known notes in a copy and report recall, time and cost
// The record is kept in --dir <folder> (default ./ledgers/default). A flag needs a value, and a value does not start
// with "--". Everything after a lone "--" is text, so text may hold words that look like flags.
// recall, ask, review, inbox, watch and measure call a model: SUBQ_API_KEY is read from the environment or ./.env.
// SAVANT_LEDGER_DESCRIBE: one sentence on what the record is. SAVANT_LEDGER_VOLUME_TOKENS: when a volume closes (a whole number above 0).
// What is asked for goes to stdout. A command that cannot be carried out says why on stderr in one line and exits with 1.
import { existsSync } from "node:fs";
import { Board } from "./board.ts";
import { SavantLedger } from "./ledger.ts";
import { measure } from "./measure.ts";
import { label } from "./record.ts";
import { reviewHeader } from "./review.ts";

const USAGE = "savant-ledger append <writer> <kind> <text...> [--re <label>] | show <label> | thread <label> | recall <question...> | ask <question...> | focus <agent> <text...> | review | inbox <agent> | watch <agent> <question...> | close <agent> <label> | board | goal | goal set <writer> <statement...> [--done <criterion>]... [--within <limit>]... | goal met <writer> <number> <label> [note...] | goal reopen <writer> <number> <reason...> | stats | measure   [--dir <folder>] [-- <text that holds --words>]";
/** The command line was not understood: the usage is shown under the reason. */
class UsageError extends Error {}

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");

// Flags are read up to a lone "--"; what follows it is text. A flag without a value is an error and never a default:
// "--dir" with nothing after it once wrote to a record kept in memory only, and said the entry was saved.
const FLAGS = ["--dir", "--re", "--done", "--within"];
const given: Record<string, string[]> = {};
const rest: string[] = [];
const argv = process.argv.slice(2);

async function main(): Promise<void> {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--") { rest.push(...argv.slice(i + 1)); break; }
    if (!a.startsWith("--")) { rest.push(a); continue; }
    if (!FLAGS.includes(a)) throw new UsageError(`Unknown flag ${a}. Put -- before text that holds words starting with --.`);
    const value = argv[++i];
    if (value === undefined || value.startsWith("--") || !value.trim()) throw new UsageError(`${a} needs a value.`);
    (given[a] ??= []).push(value);
  }
  const command = rest.shift();
  const sub = command === "goal" && ["set", "met", "reopen"].includes(rest[0] ?? "") ? rest.shift()! : "";
  if (command === undefined || command === "help") { if (Object.keys(given).length) throw new UsageError("No command was given."); console.log(USAGE); return; }
  const only = (flag: string, where: string, ok: boolean) => { if (given[flag] && !ok) throw new UsageError(`${flag} belongs to ${where} only.`); };
  only("--re", "append", command === "append");
  only("--done", "goal set", sub === "set");
  only("--within", "goal set", sub === "set");
  if ((given["--dir"]?.length ?? 0) > 1 || (given["--re"]?.length ?? 0) > 1) throw new UsageError(`${given["--re"]?.[1] ? "--re" : "--dir"} was given twice.`);
  const [replyTo] = given["--re"] ?? [];
  const done = given["--done"] ?? [], within = given["--within"] ?? [];

  // The record is opened by the command that uses it, so the usage text and a mistyped command leave no folder behind.
  let opened: SavantLedger | undefined, pinned: Board | undefined;
  const ledger = () => {
    const volume = process.env.SAVANT_LEDGER_VOLUME_TOKENS;
    if (volume && !/^[1-9]\d*$/.test(volume.trim())) throw new Error(`SAVANT_LEDGER_VOLUME_TOKENS must be a whole number above 0, not "${volume}".`);
    return (opened ??= new SavantLedger({ dir: given["--dir"]?.[0] ?? "./ledgers/default", ...(process.env.SAVANT_LEDGER_DESCRIBE ? { describe: process.env.SAVANT_LEDGER_DESCRIBE } : {}), ...(volume ? { volumeTokens: Number(volume) } : {}) }));
  };
  const board = () => (pinned ??= new Board(ledger()));
  const shown = (e: { writer: string; kind: string; text: string }) => `${e.writer} | ${e.kind}\n${e.text}`;
  /** A writer, an agent or a kind: not empty. */
  const named = (what: string, x: string) => { if (!x.trim()) throw new Error(`The ${what} must not be empty.`); return x.trim(); };
  /** A criterion's number, as digits only: Number() would also take "0x2", "1e0" and "" for 0. */
  const numbered = (x: string) => { if (!/^[1-9]\d{0,5}$/.test(x)) throw new Error(`A criterion is named by its number, such as 1, not "${x}".`); return Number(x); };

  if (command === "append" && rest.length >= 3) {
    const e = ledger().append({ writer: named("writer", rest[0]!), kind: named("kind", rest[1]!), text: rest.slice(2).join(" "), ...(replyTo ? { replyTo } : {}) });
    console.log(label(e.n));
  } else if (command === "show" && rest.length === 1) {
    const e = ledger().get(rest[0]!);
    console.log(e ? `${label(e.n)} | ${e.at.slice(0, 16).replace("T", " ")} | ${shown(e)}` : "No such entry.");
  } else if (command === "thread" && rest.length === 1) {
    const t = ledger().thread(rest[0]!);
    console.log(t.length ? t.map((e) => `${label(e.n)}${e.re ? ` (reply to ${label(e.re)})` : ""} | ${e.at.slice(0, 16).replace("T", " ")} | ${shown(e)}`).join("\n\n") : "No such entry.");
  } else if (command === "recall" && rest.length) {
    const r = await ledger().recall(rest.join(" "));
    if (!r.found) console.log("Not found.");
    for (const e of r.entries) console.log(`${e.label}  ${e.entry.writer} | ${e.entry.kind}${e.probability === null ? "" : `  (gate ${e.probability.toFixed(2)})`}\n${e.entry.text}\n`);
    for (const d of r.dropped) console.log(`dropped ${d.label}: ${d.why}`);
    if (r.savant) console.log(`${r.seconds.toFixed(1)} s; Savant read ${r.savant.inputTokens} tokens, ${r.savant.cachedTokens} from cache`);
  } else if (command === "ask" && rest.length) {
    const r = await ledger().ask(rest.join(" "));
    console.log(`${r.answer}\n\nThis is Savant's reading of the record, not a quote from it.${r.enough ? "" : " Savant says the record does not hold enough to answer."}`);
    if (r.restsOn.length) console.log(`It rests on: ${r.restsOn.map((e) => e.label).join(", ")}`);
    if (r.goal) console.log(`Savant was told the goal ${r.goal}.`);
    if (r.volumesRead > 1) console.log(`The record was read as ${r.volumesRead} volumes and the answers were combined. That is less reliable than one volume: in our test 8 of 14 exactly right, against 13 of 14.`);
    if (r.entriesNotRead) console.log(`${r.entriesNotRead} entries in closed volumes were not read.`);
    console.log(`${r.savant.seconds.toFixed(1)} s; Savant read ${r.savant.inputTokens} tokens, ${r.savant.cachedTokens} from cache`);
  } else if (command === "focus" && rest.length >= 2) {
    console.log(`Noted as ${label(board().focus(named("agent", rest[0]!), rest.slice(1).join(" ")).n)}.`);
  } else if (command === "review" && rest.length === 0) {
    console.log(JSON.stringify(await board().review(), null, 2));
  } else if (command === "inbox" && rest.length === 1) {
    const items = await board().inbox(named("agent", rest[0]!));
    // The inbox waits for another process that is routing, but not for ever. If that one is still at it, "nothing new" would not be true.
    const behind = (await board().route({ waitMs: 0 }).catch(() => null))?.busy ? "Newer entries are still being routed and may yet reach you: look again in a moment." : "";
    const text = items.map((i) => reviewHeader(i) + `${i.label} | ${i.why}${i.question ? ` (${i.questionLabel}: ${i.question})` : ""} | ${shown(i.entry)}`).join("\n\n");
    console.log(items.length ? `${text}${behind ? `\n\n${behind}` : ""}` : behind ? `Nothing has reached you yet. ${behind}` : "Nothing new for you.");
  } else if (command === "watch" && rest.length >= 2) {
    const w = await board().watch(named("agent", rest[0]!), rest.slice(1).join(" "));
    console.log(w.answered ? `Already in the record:\n\n${w.entries.map((e) => `${e.label} | ${shown(e.entry)}`).join("\n\n")}` : `Not in the record yet. Open as ${w.question}; possible answers will arrive in your inbox.`);
  } else if (command === "close" && rest.length === 2) {
    console.log(board().close(rest[0]!, rest[1]!) ? "Closed." : "No open question of yours has that label.");
  } else if (command === "goal" && !sub && rest.length === 0) {
    await board().route({ waitMs: 0 }).catch(() => undefined); // without a key the goal is still shown, with the evidence found so far
    const g = board().goal.get();
    console.log(g ? `${board().goal.text({ evidence: true })}${g.reached ? "\n\nEvery criterion is met." : ""}` : "No goal is set.");
  } else if (sub === "set" && rest.length >= 2) {
    console.log(`${board().goal.set(named("writer", rest[0]!), { statement: rest.slice(1).join(" "), criteria: done, constraints: within }).label}\n${board().goal.text()}`);
  } else if (sub === "met" && rest.length >= 3) {
    const e = board().goal.met(named("writer", rest[0]!), numbered(rest[1]!), rest[2]!, rest.slice(3).join(" "));
    console.log(`${label(e.n)}${board().goal.get()?.reached ? "\nEvery criterion is met." : ""}`);
  } else if (sub === "reopen" && rest.length >= 3) {
    console.log(label(board().goal.reopen(named("writer", rest[0]!), numbered(rest[1]!), rest.slice(2).join(" ")).n));
  } else if (command === "board" && rest.length === 0) {
    console.log(JSON.stringify(board().status(), null, 2));
  } else if (command === "stats" && rest.length === 0) {
    console.log(JSON.stringify(ledger().stats(), null, 2));
  } else if (command === "measure" && rest.length === 0) {
    const m = await measure([...ledger().record.older.flat(), ...ledger().record.current], { log: (l) => console.log(l) });
    const { rows: _rows, ...summary } = m;
    console.log(JSON.stringify(summary, null, 2));
  } else {
    const known = ["append", "show", "thread", "recall", "ask", "focus", "review", "inbox", "watch", "close", "board", "goal", "stats", "measure"].includes(command);
    throw new UsageError(known ? `${[command, sub].filter(Boolean).join(" ")} was not given what it needs.` : `Unknown command ${command}.`);
  }
}

// Whatever goes wrong is said in one line, without a stack trace: the reader is as often an agent as a person.
main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  if (e instanceof UsageError) console.error(USAGE);
  process.exitCode = 1;
});
