#!/usr/bin/env node
// The ledger as an MCP server over stdio, so any agent can write to and ask the same record.
//   SAVANT_LEDGER_DIR  where the record is kept (default ./ledgers/default)
//   SAVANT_LEDGER_DESCRIBE  one sentence telling Savant what the record is
//   SUBQ_API_KEY
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { existsSync } from "node:fs";
import { z } from "zod";
import { SavantLedger } from "./ledger.ts";

if (!process.env.SUBQ_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
const ledger = new SavantLedger({ dir: process.env.SAVANT_LEDGER_DIR ?? "./ledgers/default", ...(process.env.SAVANT_LEDGER_DESCRIBE ? { describe: process.env.SAVANT_LEDGER_DESCRIBE } : {}) });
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

server.registerTool("ledger_stats", { description: "How many entries the shared record holds.", inputSchema: {} }, async () => ({ content: [{ type: "text", text: JSON.stringify(ledger.stats()) }] }));

await server.connect(new StdioServerTransport());
