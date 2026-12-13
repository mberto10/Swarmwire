import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Board, SavantLedger } from "../src/index.ts";

const args = ["--import", import.meta.resolve("tsx"), "--import", new URL("./mcp-delivery-mock.mjs", import.meta.url).href, fileURLToPath(new URL("../src/mcp.ts", import.meta.url))];
const inbox = { name: "board_inbox", arguments: { agent: "ana" } };
const review = { name: "board_review", arguments: {} };

async function until(ready: () => boolean, what: string) {
  const end = Date.now() + 10_000;
  while (!ready()) {
    assert.ok(Date.now() < end, `Timed out waiting for ${what}`);
    await wait(10);
  }
}

function setup(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "ledger-delivery-"));
  const env = { SUBQ_API_KEY: "mock", SAVANT_LEDGER_DIR: join(cwd, "record") };
  const board = new Board(new SavantLedger({ dir: env.SAVANT_LEDGER_DIR }));
  const client = new Client({ name: "delivery-test", version: "0" });
  const marked = (file: string) => until(() => existsSync(join(cwd, file)), file);
  const release = () => writeFileSync(join(cwd, "release"), "");
  const connect = () => client.connect(new StdioClientTransport({ command: process.execPath, args, cwd, env }));
  const call = async (params: typeof inbox | typeof review) => {
    const result = await client.callTool(params);
    assert.ok(!result.isError, JSON.stringify(result.content));
    const [item] = result.content as { type: string; text: string }[];
    assert.equal(item?.type, "text");
    return item!.text;
  };
  t.after(async () => {
    release();
    await client.close();
    rmSync(cwd, { force: true, recursive: true });
  });
  return { cwd, env, board, client, connect, marked, release, call };
}

function focusWithReply(board: Board) {
  board.ledger.append({ writer: "ci", kind: "result", text: "Earlier failure" });
  board.catchUp();
  board.focus("ana", "Investigate the release failure");
  board.ledger.append({ writer: "ben", kind: "result", text: "Queued reply", replyTo: 2 });
}

test("a reply to the first focus needs no model because nothing predates it", async () => {
  const board = new Board(new SavantLedger({ savant: { apiKey: "" } }), { snap: { apiKey: "" } });
  board.focus("ana", "Check the release");
  board.ledger.append({ writer: "ci", kind: "result", text: "Build passed", replyTo: 1 });
  assert.deepEqual((await board.inbox("ana")).map(item => item.label), ["#00002"]);
});

test("MCP cancellation during the first look back leaves both the reply and the recalled entry for the next inbox", async t => {
  const { board, client, connect, marked, release, call } = setup(t);
  focusWithReply(board);
  await connect();
  const controller = new AbortController();
  const pending = client.callTool(inbox, undefined, { signal: controller.signal });
  await marked("started");
  assert.equal(board.status().waiting.ana, 1);
  controller.abort();
  await assert.rejects(pending, /abort/i);
  await client.callTool({ name: "ledger_stats", arguments: {} }); // flush the cancellation before the model returns
  release();
  await marked("finished");
  assert.equal(board.status().waiting.ana, 2);
  assert.match(await call(inbox), /Queued reply.*Earlier failure/s);
  assert.equal(await call(inbox), "Nothing new for you.");
});

test("MCP inbox warns about an entry written during look back and returns before routing it", async t => {
  const { board, connect, marked, release, call } = setup(t);
  focusWithReply(board);
  await connect();
  const pending = call(inbox);
  await marked("started");
  board.ledger.append({ writer: "ci", kind: "result", text: "New reply", replyTo: 2 });
  release();
  assert.match(await pending, /Queued reply.*Earlier failure.*still being routed/s);
  assert.equal(board.status().waiting.ana, 0);
  assert.match(await call(inbox), /New reply/);
  assert.equal(await call(inbox), "Nothing new for you.");
});

test("a real SDK timeout cannot silently commit board_review and make the retry skip its findings", async t => {
  const { board, client, connect, marked, release, call } = setup(t);
  board.ledger.append({ writer: "ana", kind: "decision", text: "Ship because main passes" });
  board.ledger.append({ writer: "ci", kind: "result", text: "Main now fails" });
  await connect();
  await assert.rejects(client.callTool(review, undefined, { timeout: 500 }), /Request timed out/);
  await marked("started");
  await client.callTool({ name: "ledger_stats", arguments: {} });
  release();
  await marked("finished");
  assert.equal(board.status().lastReview, undefined);
  assert.equal(board.status().waiting.ana, undefined);
  assert.deepEqual(JSON.parse(await call(review)).findings[0].deliveredTo, ["ana"]);
  assert.equal(JSON.parse(await call(review)).skipped, "unchanged");
  assert.equal(board.status().waiting.ana, 1);
});

async function httpServer(t: TestContext, { cwd, env }: ReturnType<typeof setup>) {
  const port = await new Promise<number>(done => {
    const socket = createServer();
    socket.listen(0, "127.0.0.1", () => {
      const { port } = socket.address() as { port: number };
      socket.close(() => done(port));
    });
  });
  const server = spawn(process.execPath, [...args, "--http", String(port)], { cwd, env, stdio: ["ignore", "ignore", "pipe"] });
  t.after(() => { server.kill(); });
  let log = "";
  server.stderr.on("data", data => { log += data; });
  await until(() => log.includes("one shared record"), "HTTP server");
  return new URL(`http://127.0.0.1:${port}/mcp`);
}

test("disconnecting an HTTP inbox request during look back preserves the deliveries", async t => {
  const fixture = setup(t);
  const { board, marked, release } = fixture;
  focusWithReply(board);
  const url = await httpServer(t, fixture);
  const controller = new AbortController();
  const request = fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: inbox }),
    signal: controller.signal,
  }).then(response => response.text());
  await marked("started");
  controller.abort();
  await assert.rejects(request, /abort/i);
  await marked("closed");
  release();
  await marked("finished");
  assert.equal(board.status().waiting.ana, 2);
});

test("HTTP cancellation only stops the client that sent it, even with identical request IDs", async t => {
  const fixture = setup(t);
  const { board, client, marked, release, call, cwd } = fixture;
  board.ledger.append({ writer: "ci", kind: "result", text: "Earlier failure" });
  board.focus("ana", "release");
  board.focus("ben", "build");
  board.catchUp();
  const url = await httpServer(t, fixture);
  const other = new Client({ name: "ben", version: "0" });
  t.after(() => other.close());
  const ids: number[] = [];
  let acknowledged = false;
  const observe: typeof fetch = async (input, init) => {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    if (body.method === "tools/call") ids.push(body.id);
    const response = await fetch(input, init);
    if (body.method === "notifications/cancelled" && response.ok) acknowledged = true;
    return response;
  };
  await client.connect(new StreamableHTTPClientTransport(url, { fetch: observe }));
  await other.connect(new StreamableHTTPClientTransport(url, { fetch: observe }));
  const controller = new AbortController();
  const first = client.callTool(inbox, undefined, { signal: controller.signal });
  await marked("started");
  rmSync(join(cwd, "started"));
  const second = other.callTool({ name: "board_inbox", arguments: { agent: "ben" } });
  await marked("started");
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
  controller.abort();
  await assert.rejects(first, /abort/i);
  await until(() => acknowledged, "cancellation POST");
  release();
  await marked("finished-again");
  assert.match(JSON.stringify((await second).content), /Earlier failure/);
  assert.deepEqual(board.status().waiting, { ana: 1, ben: 0 });
  assert.match(await call(inbox), /Earlier failure/);
  assert.equal(await call(inbox), "Nothing new for you.");
});

test("the server tells a connecting agent how to work with the record, naming only tools it has", async t => {
  const { client, connect } = setup(t);
  await connect();
  const instructions = client.getInstructions() ?? "";
  const tools = new Set((await client.listTools()).tools.map(tool => tool.name));
  const named = [...new Set(instructions.match(/\b(?:ledger|board|goal)_[a-z]+\b/g) ?? [])];
  assert.ok(named.includes("board_focus") && named.includes("board_inbox") && named.includes("board_review"), instructions);
  for (const name of named) assert.ok(tools.has(name), `${name} is named in the instructions but is not a tool`);
  assert.ok(readFileSync(new URL("../README.md", import.meta.url), "utf8").includes(instructions), "the README shows the instructions the server sends");
});
