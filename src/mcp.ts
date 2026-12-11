#!/usr/bin/env node
// The ledger as an MCP server, so any agent can write to and ask the same record.
//   savant-ledger-mcp                 over stdio: each agent starts its own copy. Writes are safe (the record is
//                                     locked per append), but each copy queues its own requests to Savant.
//   savant-ledger-mcp --http [port]   one shared server on http://127.0.0.1:<port>/mcp (default 8377). All agents
//                                     share one queue under Savant's limits. Use this for a group. It listens on
//                                     this machine only and has no sign-in: do not expose it to a network.
//   SAVANT_LEDGER_DIR  where the record is kept (default ./ledgers/default)
//   SAVANT_LEDGER_DESCRIBE  one sentence telling Savant what the record is
//   SAVANT_LEDGER_VOLUME_TOKENS  when a volume closes (default 1,000,000)
//   SUBQ_API_KEY
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { z } from "zod";
import { Board } from "./board.ts";
import { SavantLedger } from "./ledger.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
const ledger = new SavantLedger({ dir: process.env.SAVANT_LEDGER_DIR ?? "./ledgers/default", ...(process.env.SAVANT_LEDGER_DESCRIBE ? { describe: process.env.SAVANT_LEDGER_DESCRIBE } : {}), ...(Number(process.env.SAVANT_LEDGER_VOLUME_TOKENS) > 0 ? { volumeTokens: Number(process.env.SAVANT_LEDGER_VOLUME_TOKENS) } : {}) });
const board = new Board(ledger);
const show = (text: string) => ({ content: [{ type: "text" as const, text }] });
const lab = (n: number) => `#${String(n).padStart(5, "0")}`;
const line = (e: { n: number; writer: string; kind: string; at: string; re?: number; text: string }) => `${lab(e.n)}${e.re ? ` (reply to ${lab(e.re)})` : ""} | ${e.writer} | ${e.kind} | ${e.at.slice(0, 16).replace("T", " ")}\n${e.text}`;

// New entries are routed to inboxes in the background, shortly after they are written, so no agent waits for it.
let routing: NodeJS.Timeout | undefined;
const kick = () => { clearTimeout(routing); routing = setTimeout(() => { void board.route({ waitMs: 0 }).catch((e) => console.error(`savant-ledger: routing failed: ${e instanceof Error ? e.message : e}`)); }, 1000); };

function build(): McpServer {
const server = new McpServer({ name: "savant-ledger", version: "0.1.0" });

server.registerTool("ledger_append", {
  description: "Write an entry to the shared record: something you did, a result you got, or a note for the others. Entries are never changed. Write what happened in full; do not summarise.",
  inputSchema: { writer: z.string().describe("Your name in the group"), kind: z.string().describe("What the entry is, such as action, result, finding or note"), text: z.string().describe("The entry, word for word"), reply_to: z.string().optional().describe("The label of the entry this replies to, such as #00041. Its writer is told.") },
}, async ({ writer, kind, text, reply_to }) => {
  const e = ledger.append({ writer, kind, text, ...(reply_to ? { replyTo: reply_to } : {}) });
  kick();
  return show(`Written as ${lab(e.n)}.`);
});

server.registerTool("ledger_get", {
  description: "Read one entry by its label, exactly as it was written, or the whole exchange it belongs to (the entry it goes back to and every reply).",
  inputSchema: { label: z.string().describe("The entry's label, such as #00041"), thread: z.boolean().optional().describe("true: the whole exchange") },
}, async ({ label, thread }) => {
  const found = thread ? ledger.thread(label) : [ledger.get(label)].filter((e) => !!e);
  return show(found.length ? found.map(line).join("\n\n") : "No such entry.");
});

server.registerTool("ledger_recall", {
  description: "Ask the shared record a question, such as whether anyone has already tried something and what came back. Returns the entries that answer it, exactly as they were written, with who wrote them. Ask for one thing at a time. It takes about 10 to 30 seconds.",
  inputSchema: { question: z.string().describe("What you want to find in the record") },
}, async ({ question }) => {
  const r = await ledger.recall(question);
  const text = r.found
    ? r.entries.map((e) => `${e.label} | ${e.entry.writer} | ${e.entry.kind}${e.probability === null ? "" : ` | fits the question: ${e.probability.toFixed(2)}`}\n${e.entry.text}`).join("\n\n")
    : "Nothing in the record answers this.";
  return { content: [{ type: "text", text }] };
});

server.registerTool("ledger_ask", {
  description: "Ask the shared record a question that needs many entries read together: which agents did something, how many, what has happened on a task so far, how far the group is from its goal. A model reads the whole record and answers in its own words, with the entries it relied on. The answer is a reading, not a quote: check it against the entries when it matters. For finding one thing, use ledger_recall. It takes about 30 to 60 seconds.",
  inputSchema: { question: z.string().describe("What you want to know about the record as a whole") },
}, async ({ question }) => {
  const r = await ledger.ask(question);
  const text = `${r.answer}\n\n(A model's reading of the record, not a quote from it.${r.goal ? ` It was told the goal ${r.goal}.` : ""}${r.enough ? "" : " The model says the record does not hold enough to answer."}${r.volumesRead > 1 ? ` The record was read as ${r.volumesRead} volumes and the answers combined, which is less reliable than one volume: check lists and counts.` : ""}${r.entriesNotRead ? ` ${r.entriesNotRead} older entries were not read.` : ""})${r.restsOn.length ? `\n\nIt rests on:\n${r.restsOn.map((e) => `${e.label} | ${e.entry.writer} | ${e.entry.kind}: ${e.entry.text.replace(/\s+/g, " ").slice(0, 200)}`).join("\n")}` : ""}`;
  return { content: [{ type: "text", text }] };
});

server.registerTool("board_focus", {
  description: "Tell the group what you are working on, in a sentence or two. Do this when you start and when your work changes. Others can find it, and new entries that concern it are put in your inbox.",
  inputSchema: { agent: z.string().describe("Your name in the group"), working_on: z.string().describe("What you are working on now") },
}, async ({ agent, working_on }) => {
  const e = board.focus(agent, working_on);
  const goal = board.goal.text({ evidence: true });
  return show(`Noted as ${lab(e.n)}.${goal ? `\n\n${goal}` : ""}`);
});

server.registerTool("board_inbox", {
  description: "What is new for you: entries by others that concern your work, and entries that may answer a question you are waiting on. Reading empties it. Check it before starting something new.",
  inputSchema: { agent: z.string().describe("Your name in the group") },
}, async ({ agent }) => {
  const items = await board.inbox(agent);
  return show(items.length ? items.map((i) => `${i.label} | ${i.entry.writer} | ${i.entry.kind} | ${i.why}${i.question ? ` (${i.questionLabel}: ${i.question})` : ""}\n${i.entry.text}`).join("\n\n") : "Nothing new for you.");
});

server.registerTool("board_watch", {
  description: "Ask a question you would like answered when someone finds out. If the record already answers it you get the entries now. If not, it stays open and entries that may answer it arrive in your inbox; close it with board_close once you have your answer.",
  inputSchema: { agent: z.string().describe("Your name in the group"), question: z.string().describe("What you are waiting to learn") },
}, async ({ agent, question }) => {
  const w = await board.watch(agent, question);
  return show(w.answered ? `Already in the record:\n\n${w.entries.map((e) => `${e.label} | ${e.entry.writer} | ${e.entry.kind}\n${e.entry.text}`).join("\n\n")}` : `Not in the record yet. Open as ${w.question}; possible answers will arrive in your inbox.`);
});

server.registerTool("board_close", {
  description: "Close a question you asked with board_watch, once you have your answer.",
  inputSchema: { agent: z.string().describe("Your name in the group"), question_label: z.string().describe("The label board_watch gave, such as #00041") },
}, async ({ agent, question_label }) => show(board.close(agent, question_label) ? "Closed." : "No open question of yours has that label."));

server.registerTool("goal_set", {
  description: "State what the group is working towards, or change it. The goal is written to the shared record and everyone who has stated a focus is told. Give criteria that an entry in the record can show to hold, such as a passing test run or a confirmed cause: each new entry is checked against every open criterion. A criterion worded as before keeps its state.",
  inputSchema: { writer: z.string().describe("Your name in the group"), statement: z.string().describe("The goal, in a sentence or two"), criteria: z.array(z.string()).optional().describe("The goal is reached when all of these hold"), constraints: z.array(z.string()).optional().describe("Limits the work has to stay within") },
}, async ({ writer, statement, criteria, constraints }) => {
  const g = board.goal.set(writer, { statement, ...(criteria ? { criteria } : {}), ...(constraints ? { constraints } : {}) });
  kick();
  return show(`Written as ${g.label}.\n\n${board.goal.text({ evidence: true })}`);
});

server.registerTool("goal_get", {
  description: "What the group is working towards: the goal, its limits, and each criterion as open or met. For an open criterion it names the entries that may show it holds; these were picked by a model and are to be checked, read them with ledger_get.",
  inputSchema: {},
}, async () => {
  await board.route({ waitMs: 0 }).catch(() => undefined);
  const g = board.goal.get();
  return show(g ? `${board.goal.text({ evidence: true })}${g.reached ? "\n\nEvery criterion is met." : ""}` : "No goal is set.");
});

server.registerTool("goal_met", {
  description: "Say that a criterion of the goal is met, naming the one entry that shows it. Read that entry first. Your statement is written to the record as a reply to it, and everyone is told.",
  inputSchema: { writer: z.string().describe("Your name in the group"), criterion: z.number().int().describe("The criterion's number, as goal_get lists it"), evidence: z.string().describe("The label of the entry that shows it, such as #00041"), note: z.string().optional().describe("Anything to add") },
}, async ({ writer, criterion, evidence, note }) => {
  try { const e = board.goal.met(writer, criterion, evidence, note); kick(); return show(`Written as ${lab(e.n)}.${board.goal.get()?.reached ? " Every criterion is met." : ""}`); }
  catch (e) { return show(e instanceof Error ? e.message : String(e)); }
});

server.registerTool("goal_reopen", {
  description: "Take back that a criterion of the goal is met, with the reason. It is checked against new entries again from now on.",
  inputSchema: { writer: z.string().describe("Your name in the group"), criterion: z.number().int().describe("The criterion's number, as goal_get lists it"), reason: z.string().describe("Why it is open again") },
}, async ({ writer, criterion, reason }) => {
  try { const e = board.goal.reopen(writer, criterion, reason); kick(); return show(`Written as ${lab(e.n)}.`); }
  catch (e) { return show(e instanceof Error ? e.message : String(e)); }
});

server.registerTool("ledger_stats", { description: "How many entries the shared record holds.", inputSchema: {} }, async () => ({ content: [{ type: "text", text: JSON.stringify(ledger.stats()) }] }));

return server;
}

const http = process.argv.indexOf("--http");
if (http < 0) await build().connect(new StdioServerTransport());
else {
  const port = Number(process.argv[http + 1]) || 8377;
  // One ledger and one queue for everyone; a fresh MCP server object per request, which holds no state of its own.
  createServer(async (req, res) => {
    if (!req.url?.startsWith("/mcp")) { res.writeHead(404).end(); return; }
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return; }
    try {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const server = build();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => { void transport.close(); void server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"));
    } catch (e) {
      if (!res.headersSent) res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32700, message: e instanceof Error ? e.message : "bad request" }, id: null }));
    }
  }).listen(port, "127.0.0.1", () => console.error(`savant-ledger: one shared record at http://127.0.0.1:${port}/mcp`));
  // Also on a timer: entries written by other processes, and batches a dead process left behind, are picked up.
  setInterval(kick, 20_000).unref();
  kick();
}
