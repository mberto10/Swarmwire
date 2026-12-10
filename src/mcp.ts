#!/usr/bin/env node
// The ledger as an MCP server, so any agent can write to and ask the same record.
//   savant-ledger-mcp                 over stdio: each agent starts its own copy. Writes are safe (the record is
//                                     locked per append), but each copy queues its own requests to Savant.
//   savant-ledger-mcp --http [port]   one shared server on http://127.0.0.1:<port>/mcp (default 8377). All agents
//                                     share one queue under Savant's limits. Use this for a group. It listens on
//                                     this machine only and has no sign-in: do not expose it to a network.
//   SAVANT_LEDGER_DIR  where the record is kept (default ./ledgers/default)
//   SAVANT_LEDGER_DESCRIBE  one sentence telling Savant what the record is
//   SUBQ_API_KEY
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { z } from "zod";
import { SavantLedger } from "./ledger.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
const ledger = new SavantLedger({ dir: process.env.SAVANT_LEDGER_DIR ?? "./ledgers/default", ...(process.env.SAVANT_LEDGER_DESCRIBE ? { describe: process.env.SAVANT_LEDGER_DESCRIBE } : {}) });

function build(): McpServer {
const server = new McpServer({ name: "savant-ledger", version: "0.1.0" });

server.registerTool("ledger_append", {
  description: "Write an entry to the shared record: something you did, a result you got, or a note for the others. Entries are never changed. Write what happened in full; do not summarise.",
  inputSchema: { writer: z.string().describe("Your name in the group"), kind: z.string().describe("What the entry is, such as action, result or note"), text: z.string().describe("The entry, word for word") },
}, async ({ writer, kind, text }) => {
  const e = ledger.append({ writer, kind, text });
  return { content: [{ type: "text", text: `Written as #${String(e.n).padStart(5, "0")}.` }] };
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
  description: "Ask the shared record a question that needs many entries read together: which agents did something, how many, what has happened on a task so far. A model reads the whole record and answers in its own words, with the entries it relied on. The answer is a reading, not a quote: check it against the entries when it matters. For finding one thing, use ledger_recall. It takes about 30 to 60 seconds.",
  inputSchema: { question: z.string().describe("What you want to know about the record as a whole") },
}, async ({ question }) => {
  const r = await ledger.ask(question);
  const text = `${r.answer}\n\n(A model's reading of the record, not a quote from it.${r.enough ? "" : " The model says the record does not hold enough to answer."}${r.entriesNotRead ? ` ${r.entriesNotRead} older entries were not read.` : ""})${r.restsOn.length ? `\n\nIt rests on:\n${r.restsOn.map((e) => `${e.label} | ${e.entry.writer} | ${e.entry.kind}: ${e.entry.text.replace(/\s+/g, " ").slice(0, 200)}`).join("\n")}` : ""}`;
  return { content: [{ type: "text", text }] };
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
}
