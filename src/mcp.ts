#!/usr/bin/env node
// The ledger as an MCP server, so any agent can write to and ask the same record.
//   swarmwire-mcp                 over stdio: each agent starts its own copy. Writes are safe (the record is
//                                     locked per append), but each copy queues its own requests to Savant.
//   swarmwire-mcp --http [port]   one shared server on http://127.0.0.1:<port>/mcp (default 8377). All agents
//                                     share one queue under Savant's limits. Use this for a group. It listens on
//                                     this machine only and has no sign-in: do not expose it to a network. It
//                                     answers only requests addressed to 127.0.0.1 or localhost on its port, refuses
//                                     a browser page from elsewhere (403) and a body over 4 MB (413).
//   SAVANT_LEDGER_DIR  where the record is kept (default ./ledgers/default)
//   SAVANT_LEDGER_DESCRIBE  one sentence telling Savant what the record is
//   SAVANT_LEDGER_VOLUME_TOKENS  when a volume closes (default 1,000,000); a whole number above 0
//   SUBQ_API_KEY  read from the environment or ./.env. Without it the tools that need no model still work.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CancelledNotificationSchema, isInitializeRequest, isJSONRPCRequest, type RequestId } from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { Board } from "./board.ts";
import { SavantLedger } from "./ledger.ts";
import { label, parseLabel } from "./record.ts";
import { reviewHeader } from "./review.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
/** A start that cannot work ends with one line and exit code 1: whoever starts the server reads its stderr, not a stack trace. */
const fail = (why: string): never => { console.error(`swarmwire: ${why}`); process.exit(1); };
// The version an agent is told is the package's, so the two cannot drift. package.json lies one folder up from src/ and from dist/.
const VERSION = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;

const flags = process.argv.slice(2);
const http = flags.indexOf("--http");
const stray = flags.filter((a, i) => i !== http && !(http >= 0 && i === http + 1));
if (stray.length) fail(`unknown argument ${stray[0]}. Usage: swarmwire-mcp [--http [port]]`);
// A port that was given and is not one is an error: falling back to 8377 would start a server nobody is looking for.
const port = http >= 0 && flags[http + 1] !== undefined ? Number(/^\d{1,5}$/.test(flags[http + 1]!) ? flags[http + 1] : NaN) : 8377;
if (!(port >= 1 && port <= 65535)) fail(`--http takes a port from 1 to 65535, not "${flags[http + 1]}".`);
const volume = process.env.SAVANT_LEDGER_VOLUME_TOKENS;
if (volume && !/^[1-9]\d*$/.test(volume.trim())) fail(`SAVANT_LEDGER_VOLUME_TOKENS must be a whole number above 0, not "${volume}".`);

let opened: SavantLedger;
try { opened = new SavantLedger({ dir: process.env.SAVANT_LEDGER_DIR ?? "./ledgers/default", ...(process.env.SAVANT_LEDGER_DESCRIBE ? { describe: process.env.SAVANT_LEDGER_DESCRIBE } : {}), ...(volume ? { volumeTokens: Number(volume) } : {}) }); }
catch (e) { fail(`the record in ${process.env.SAVANT_LEDGER_DIR ?? "./ledgers/default"} cannot be opened: ${e instanceof Error ? e.message : e}`); }
const ledger = opened!;
const board = new Board(ledger);
const show = (text: string) => ({ content: [{ type: "text" as const, text }] });
const line = (e: { n: number; writer: string; kind: string; at: string; re?: number; text: string }) => `${label(e.n)}${e.re ? ` (reply to ${label(e.re)})` : ""} | ${e.writer} | ${e.kind} | ${e.at.slice(0, 16).replace("T", " ")}\n${e.text}`;

// What an agent may send. A name or a kind is trimmed and must not be empty. An entry's text is kept exactly as it
// was sent, so it is only checked: not blank, and no longer than a million characters (the model is shown the first
// 6,000 of an entry in any case). A label must read as one, so a mistyped reply is refused instead of written as a note.
const TEXT_MAX = 1_000_000;
const name = (what: string) => z.string().trim().min(1, "must not be empty").max(200).describe(what);
const words = (what: string, most = 10_000) => z.string().max(most).refine((x) => !!x.trim(), "must not be empty").describe(what);
const labelOf = (what: string) => z.string().trim().refine((x) => parseLabel(x) !== null, "is not a label such as #00041").describe(what);
const criterionNumber = z.number().int().positive().describe("The criterion's number, as goal_get lists it");

// New entries are routed to inboxes in the background, shortly after they are written, so no agent waits for it.
let routing: NodeJS.Timeout | undefined;
const kick = () => { clearTimeout(routing); routing = setTimeout(() => { void board.route({ waitMs: 0 }).catch((e) => console.error(`swarmwire: routing failed: ${e instanceof Error ? e.message : e}`)); }, 1000); };

function build(): McpServer {
// How an agent should work with the record. Clients that show a server's instructions to the model give it this
// without any setup; the README has the same text to paste into CLAUDE.md or AGENTS.md for clients that do not.
const INSTRUCTIONS = `You share this record with other agents. Work with it like this:
- When you start, and whenever your work changes, call board_focus with what you are working on.
- Before you start anything slow or costly, call board_inbox: someone may already have done it or found it.
- Record what you did and what came back with ledger_append, in full. Answer an entry with reply_to.
- To find out whether something was already tried, use ledger_recall. To get an answer later, use board_watch.
- At a handoff, call board_review once: it reads the whole record and sends conflicting reports and repeated work to the inboxes they concern.
- When an entry shows that a criterion of the goal holds, read it with ledger_get and call goal_met.`;
const server = new McpServer({ name: "swarmwire", version: VERSION }, { instructions: INSTRUCTIONS });

server.registerTool("ledger_append", {
  description: "Write an entry to the shared record: something you did, a result you got, or a note for the others. Entries are never changed. Write what happened in full; do not summarise. The kinds goal, goal-met and goal-reopened are written by goal_set, goal_met and goal_reopen only.",
  inputSchema: { writer: name("Your name in the group"), kind: name("What the entry is, such as action, result, finding or note"), text: words("The entry, word for word", TEXT_MAX), reply_to: labelOf("The label of the entry this replies to, such as #00041. Its writer is told. Leave it out when the entry is not a reply.").optional() },
}, async ({ writer, kind, text, reply_to }) => {
  const e = ledger.append({ writer, kind, text, ...(reply_to ? { replyTo: reply_to } : {}) });
  kick();
  return show(`Written as ${label(e.n)}.`);
});

server.registerTool("ledger_get", {
  description: "Read one entry by its label, exactly as it was written, or the whole exchange it belongs to (the entry it goes back to and every reply). No model is called.",
  inputSchema: { label: labelOf("The entry's label, such as #00041"), thread: z.boolean().optional().describe("true: the whole exchange") },
}, async ({ label: asked, thread }) => {
  const found = thread ? ledger.thread(asked) : [ledger.get(asked)].filter((e) => !!e);
  return show(found.length ? found.map(line).join("\n\n") : "No such entry.");
});

server.registerTool("ledger_recall", {
  description: "Ask the shared record a question, such as whether anyone has already tried something and what came back. Returns up to three entries that answer it, exactly as they were written, with who wrote them and how well each fits the question (0 to 1, a second model's check). Ask for one thing at a time. It takes about 10 to 30 seconds.",
  inputSchema: { question: words("What you want to find in the record") },
}, async ({ question }) => {
  const r = await ledger.recall(question);
  const text = r.found
    ? r.entries.map((e) => `${e.label} | ${e.entry.writer} | ${e.entry.kind}${e.probability === null ? "" : ` | fits the question: ${e.probability.toFixed(2)}`}\n${e.entry.text}`).join("\n\n")
    : "Nothing in the record answers this.";
  return { content: [{ type: "text", text }] };
});

server.registerTool("ledger_ask", {
  description: "Ask the shared record a question that needs many entries read together: which agents did something, how many, what has happened on a task so far, how far the group is from its goal. A model reads the record (a long record in several volumes, whose answers are combined; the answer says when that was done) and answers in its own words, with the entries it relied on. It is told the group's goal. The answer is a reading, not a quote: check it against the entries when it matters. For finding one thing, use ledger_recall. It usually takes 30 to 80 seconds; an answer that is a long list can take more than 6 minutes.",
  inputSchema: { question: words("What you want to know about the record as a whole") },
}, async ({ question }) => {
  const r = await ledger.ask(question);
  const text = `${r.answer}\n\n(A model's reading of the record, not a quote from it.${r.goal ? ` It was told the goal ${r.goal}.` : ""}${r.enough ? "" : " The model says the record does not hold enough to answer."}${r.volumesRead > 1 ? ` The record was read as ${r.volumesRead} volumes and the answers combined, which is less reliable than one volume: check lists and counts.` : ""}${r.entriesNotRead ? ` ${r.entriesNotRead} older entries were not read.` : ""})${r.restsOn.length ? `\n\nIt rests on:\n${r.restsOn.map((e) => `${e.label} | ${e.entry.writer} | ${e.entry.kind}: ${e.entry.text.replace(/\s+/g, " ").slice(0, 200)}`).join("\n")}` : ""}`;
  return { content: [{ type: "text", text }] };
});

server.registerTool("board_focus", {
  description: "Tell the group what you are working on, in a sentence or two. Do this when you start and when your work changes. It is written to the record, so others can find it, and new entries that concern it are put in your inbox. The first board_inbox after it also brings what was found before you came. You are told the group's goal, if one is set.",
  inputSchema: { agent: name("Your name in the group"), working_on: words("What you are working on now") },
}, async ({ agent, working_on }) => {
  const e = board.focus(agent, working_on);
  const goal = board.goal.text({ evidence: true });
  return show(`Noted as ${label(e.n)}.${goal ? `\n\n${goal}` : ""}`);
});

server.registerTool("board_review", {
  description: "Review the open volume once for conflicts, invalidated decisions and duplicate investigations. Sends checked pairs to affected inboxes without changing the goal. Returns JSON with exact sources, recipients, snapshot boundaries and counts of excluded closed volumes. Unchanged or in-progress snapshots are skipped. Retry once when malformed.retryable is true. Retry on stale because a goal change suppressed delivery. A newer completed review supersedes older snapshots. Allow several minutes on large records. Set the MCP client timeout to 600 seconds or use the CLI review command.",
  inputSchema: {},
}, async (_args, { signal }) => show(JSON.stringify(await board.review({ signal }))));

server.registerTool("board_inbox", {
  description: "What is new for you: entries by others that concern your work, replies to your entries, pairs of sources flagged by board_review, entries that may answer a question you are waiting on, and news about the group's goal (a new goal, a criterion met or opened again). Each comes with the reason it was sent. Reading empties it. Check it before starting something new. Routing can take 20 seconds or more. Allow extra time for the first read after board_focus.",
  inputSchema: { agent: name("Your name in the group") },
}, async ({ agent }, { signal }) => {
  const { items, routingPending } = await board.inboxWithStatus(agent, { signal });
  const behind = routingPending ? "Newer entries are still being routed and may yet reach you: look again in a moment." : "";
  const text = items.map((i) => reviewHeader(i) + `${i.label} | ${i.entry.writer} | ${i.entry.kind} | ${i.why}${i.question ? ` (${i.questionLabel}: ${i.question})` : ""}\n${i.entry.text}`).join("\n\n");
  return show(items.length ? `${text}${behind ? `\n\n${behind}` : ""}` : behind ? `Nothing has reached you yet. ${behind}` : "Nothing new for you.");
});

server.registerTool("board_watch", {
  description: "Ask a question you would like answered when someone finds out. If the record already answers it you get the entries now. If not, it is written to the record and stays open, and entries that may answer it arrive in your inbox, up to five; close it with board_close once you have your answer. It takes about 10 to 30 seconds.",
  inputSchema: { agent: name("Your name in the group"), question: words("What you are waiting to learn") },
}, async ({ agent, question }) => {
  const w = await board.watch(agent, question);
  return show(w.answered ? `Already in the record:\n\n${w.entries.map((e) => `${e.label} | ${e.entry.writer} | ${e.entry.kind}\n${e.entry.text}`).join("\n\n")}` : `Not in the record yet. Open as ${w.question}; possible answers will arrive in your inbox.`);
});

server.registerTool("board_close", {
  description: "Close a question you asked with board_watch, once you have your answer.",
  inputSchema: { agent: name("Your name in the group"), question_label: labelOf("The label board_watch gave, such as #00041") },
}, async ({ agent, question_label }) => show(board.close(agent, question_label) ? "Closed." : "No open question of yours has that label."));

server.registerTool("goal_set", {
  description: "State what the group is working towards, or change it. The goal is written to the shared record and everyone who has stated a focus is told. Give criteria that an entry in the record can show to hold, such as a passing test run or a confirmed cause: each new entry is checked against every open criterion. A criterion worded as before keeps its state.",
  inputSchema: { writer: name("Your name in the group"), statement: words("The goal, in a sentence or two"), criteria: z.array(words("One criterion", 2000)).max(50).optional().describe("The goal is reached when all of these hold. Leaving a criterion out removes it."), constraints: z.array(words("One limit", 2000)).max(50).optional().describe("Limits the work has to stay within") },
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
  description: "Say that a criterion of the goal is met, naming the one entry that shows it. Read that entry first. Your statement is written to the record as a reply to it, and everyone who has stated a focus is told.",
  inputSchema: { writer: name("Your name in the group"), criterion: criterionNumber, evidence: labelOf("The label of the entry that shows it, such as #00041"), note: z.string().max(10_000).optional().describe("Anything to add") },
}, async ({ writer, criterion, evidence, note }) => {
  // A refusal (no such criterion, no such entry, already met) is thrown, so it reaches the agent marked as an error like any other tool's.
  const e = board.goal.met(writer, criterion, evidence, note);
  kick();
  return show(`Written as ${label(e.n)}.${board.goal.get()?.reached ? " Every criterion is met." : ""}`);
});

server.registerTool("goal_reopen", {
  description: "Take back that a criterion of the goal is met, with the reason. It is checked against new entries again from now on.",
  inputSchema: { writer: name("Your name in the group"), criterion: criterionNumber, reason: words("Why it is open again") },
}, async ({ writer, criterion, reason }) => {
  const e = board.goal.reopen(writer, criterion, reason);
  kick();
  return show(`Written as ${label(e.n)}.`);
});

server.registerTool("ledger_stats", { description: "The size of the shared record, as JSON: entries (all volumes), volumes, currentEntries and currentTokens (the volume a question is asked of), volumeTokens (where a volume closes), and damaged (lines of the record that are not entries, such as one a writer did not finish; normally 0). No model is called.", inputSchema: {} }, async () => ({ content: [{ type: "text", text: JSON.stringify(ledger.stats()) }] }));

return server;
}

if (http < 0) await build().connect(new StdioServerTransport());
else {
  const MAX_BODY = 4 * 1024 * 1024;
  const refuse = (res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...headers }).end(JSON.stringify({ jsonrpc: "2.0", error: { code: status === 400 ? -32700 : -32000, message }, id: null })); };
  // Listening on 127.0.0.1 keeps other machines out, but not a web page open in a browser on this one: a page whose
  // host name is made to resolve to 127.0.0.1 would be talking to its own origin. Such a request still carries the
  // page's name in Host, and a browser names the page in Origin; an agent's MCP client sends this address and no Origin.
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const local = (origin: string) => { try { return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname); } catch { return false; } };
  // Each POST has its own transport. SDK clients cancel in a separate POST and can reuse the same
  // request numbers across sessions. Only keep transports for the lifetime of the outstanding calls.
  const pending = new Map<string, StreamableHTTPServerTransport>();
  const listener = createServer(async (req, res) => {
    if (!hosts.includes(req.headers.host ?? "")) { refuse(res, 403, `This server answers at ${hosts[0]} only, not at ${req.headers.host ?? "an unnamed host"}.`); return; }
    if (req.headers.origin !== undefined && !local(req.headers.origin)) { refuse(res, 403, `Requests from ${req.headers.origin} are not answered.`); return; }
    if (!req.url?.startsWith("/mcp")) { res.writeHead(404).end(); return; }
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return; }
    // A body is held in memory whole, so it has a limit. One that announces more is refused before any of it is read.
    const tooLarge = () => { refuse(res, 413, `A request may be at most ${MAX_BODY} bytes.`, { Connection: "close" }); res.on("finish", () => req.destroy()); };
    if (Number(req.headers["content-length"]) > MAX_BODY) { tooLarge(); return; }
    try {
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const c of req) { bytes += (c as Buffer).length; if (bytes > MAX_BODY) { tooLarge(); return; } chunks.push(c as Buffer); }
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
      if (res.destroyed) return;
      const session = req.headers["mcp-session-id"];
      const key = (id: RequestId) => JSON.stringify([session, id]);
      const call = session && isJSONRPCRequest(body) && body.method === "tools/call" ? key(body.id) : undefined;
      if (call && pending.has(call)) { refuse(res, 400, "Duplicate in-flight request ID."); return; }
      const server = build();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: isInitializeRequest(body) ? () => randomUUID() : undefined,
        enableDnsRebindingProtection: true, allowedHosts: hosts,
      });
      if (session) server.server.setNotificationHandler(CancelledNotificationSchema, async ({ params }) => {
        if (params.requestId !== undefined) await pending.get(key(params.requestId))?.close();
      });
      if (call) pending.set(call, transport);
      res.on("close", () => {
        if (call) pending.delete(call);
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (e) {
      if (!res.headersSent) refuse(res, 400, e instanceof Error ? e.message : "bad request");
    }
  });
  listener.on("error", (e: NodeJS.ErrnoException) => fail(e.code === "EADDRINUSE" ? `port ${port} on 127.0.0.1 is in use. Is the shared server already running? Otherwise choose another: --http <port>` : `cannot listen on 127.0.0.1:${port}: ${e.message}`));
  listener.listen(port, "127.0.0.1", () => {
    console.error(`swarmwire: one shared record at http://127.0.0.1:${port}/mcp`);
    // Also on a timer: entries written by other processes, and batches a dead process left behind, are picked up.
    setInterval(kick, 20_000).unref();
    kick();
  });
}
