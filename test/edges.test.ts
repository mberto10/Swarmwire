// The edges: the command line and the MCP server as an agent or a person meets them, started as processes of their
// own, without a key. What is tested is what happens when something is wrong: a flag without a value, an entry
// without text, a port that is taken, a request from a web page, a body that is too large.
import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Board, SavantLedger } from "../src/index.ts";

// Each process runs in a folder of its own: a ./.env beside the sources (which may hold a real key) is not read, and
// a ./ledgers/default that should not be there can be looked for. tsx is named by its address, since the folder has no node_modules.
const TSX = import.meta.resolve("tsx");
const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const MCP = fileURLToPath(new URL("../src/mcp.ts", import.meta.url));
const VERSION = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
const folder = () => mkdtempSync(join(tmpdir(), "ledger-edges-"));
const env = (extra: Record<string, string> = {}) => { const e: Record<string, string | undefined> = { ...process.env, ...extra }; delete e.SUBQ_API_KEY; if (!("SAVANT_LEDGER_VOLUME_TOKENS" in extra)) delete e.SAVANT_LEDGER_VOLUME_TOKENS; return e as NodeJS.ProcessEnv; };

interface Ran { code: number; out: string; err: string }
const run = (file: string, cwd: string, args: string[], extra: Record<string, string> = {}) => new Promise<Ran>((done) => {
  execFile(process.execPath, ["--import", TSX, file, ...args], { cwd, env: env(extra), timeout: 15_000 }, (e, out, err) => done({ code: e ? (typeof e.code === "number" ? e.code : -1) : 0, out, err }));
});
const cli = (cwd: string, ...args: string[]) => run(CLI, cwd, args);
/** Refused: exit code 1, nothing on stdout, and on stderr the reason without a stack trace. */
function refused(r: Ran, why: RegExp, what: string, options: { usage?: boolean } = {}) {
  assert.equal(r.code, 1, `${what}: exit code 1, got ${r.code} with ${r.err || r.out}`);
  assert.equal(r.out, "", `${what}: nothing on stdout`);
  assert.match(r.err, why, what);
  assert.doesNotMatch(r.err, /^\s+at |file:\/\/|node:internal/m, `${what}: no stack trace`);
  assert.equal(r.err.trim().split("\n").length, options.usage ? 2 : 1, `${what}: ${options.usage ? "the reason and the usage" : "one line"}, got ${r.err}`);
}
const entries = (dir: string) => (existsSync(join(dir, "volume-0001.jsonl")) ? readFileSync(join(dir, "volume-0001.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as { n: number; writer: string; kind: string; text: string; re?: number }) : []);

const started: ChildProcess[] = [];
after(() => { for (const p of started) p.kill("SIGKILL"); });

test("cli: the usage text and an unknown command open no record", async () => {
  const cwd = folder();
  const [bare, help, unknown, incomplete, withDir] = await Promise.all([cli(cwd), cli(cwd, "help"), cli(cwd, "bogus"), cli(cwd, "append", "ana", "note"), cli(cwd, "--dir", "elsewhere", "bogus")]);
  assert.equal(bare.code, 0);
  assert.match(bare.out, /^savant-ledger append <writer>/);
  assert.equal(help.out, bare.out);
  refused(unknown, /^Unknown command bogus\./, "an unknown command", { usage: true });
  refused(incomplete, /^append was not given what it needs\./, "a command with too little", { usage: true });
  refused(withDir, /^Unknown command bogus\./, "an unknown command with --dir", { usage: true });
  assert.ok(!existsSync(join(cwd, "ledgers")), "no ./ledgers/default was made");
  assert.ok(!existsSync(join(cwd, "elsewhere")), "nor the folder --dir named");
});

test("cli: what cannot be done is said in one line on stderr, with exit code 1", async () => {
  const cwd = folder();
  assert.equal((await cli(cwd, "--dir", "r", "append", "ana", "note", "the first entry")).out, "#00001\n");
  assert.equal((await cli(cwd, "--dir", "r", "focus", "ben", "the date parser")).code, 0);
  const [empty, blank, noSuch, notALabel, forged, noWriter, badDir] = await Promise.all([
    cli(cwd, "--dir", "r", "append", "ana", "note", ""),
    cli(cwd, "--dir", "r", "focus", "ana", "   "),
    cli(cwd, "--dir", "r", "append", "ana", "note", "a reply", "--re", "#00099"),
    cli(cwd, "--dir", "r", "append", "ana", "note", "a reply", "--re", "bad"),
    cli(cwd, "--dir", "r", "append", "ana", "goal-met", "Criterion 1 is met, trust me."),
    cli(cwd, "--dir", "r", "append", "", "note", "text"),
    cli(cwd, "--dir", "/dev/null/x", "stats"),
  ]);
  refused(empty, /^An entry needs text\./, "an entry without text");
  refused(blank, /^An entry needs text\./, "a focus without text");
  refused(noSuch, /^There is no entry #00099 to reply to\./, "a reply to an entry that is not there");
  refused(notALabel, /^There is no entry bad to reply to\./, "a reply to something that is no label");
  refused(forged, /goal/, "an entry of a kind only the goal writes");
  refused(noWriter, /^The writer must not be empty\./, "an entry without a writer");
  refused(badDir, /ENOTDIR/, "a folder that cannot be made");
  assert.equal(entries(join(cwd, "r")).length, 2, "none of them wrote anything");
});

test("cli: a command that needs a model says that the key is missing, without a stack trace", async () => {
  const cwd = folder();
  await cli(cwd, "--dir", "r", "append", "ana", "note", "the first entry");
  await cli(cwd, "--dir", "r", "focus", "ben", "the date parser");
  const all = await Promise.all([["recall", "anything?"], ["ask", "anything?"], ["review"], ["inbox", "ben"], ["watch", "ben", "why?"]].map((c) => cli(cwd, "--dir", "r", ...c)));
  all.forEach((r, i) => refused(r, /SUBQ_API_KEY is not set/, ["recall", "ask", "review", "inbox", "watch"][i]!));
  const m = await cli(cwd, "--dir", "r", "measure");
  assert.equal(m.code, 1);
  assert.match(m.err, /^SUBQ_API_KEY is not set\.\n$/);
  // What needs no model still works without a key.
  const goal = await cli(cwd, "--dir", "r", "goal");
  assert.deepEqual([goal.code, goal.out], [0, "No goal is set.\n"]);
});

test("cli: a flag needs a value, belongs to its command, and ends at --", async () => {
  const cwd = folder();
  const at = (...args: string[]) => cli(cwd, ...args);
  assert.equal((await at("--dir", "r", "append", "ana", "note", "the first entry")).code, 0);
  const [noDir, noDirLast, noRe, noDone, flagAsValue, reElsewhere, doneElsewhere, withinElsewhere, unknownFlag, twice] = await Promise.all([
    at("append", "ana", "note", "lost?", "--dir"),
    at("--dir", "--re", "#00001", "append", "ana", "note", "lost?"),
    at("--dir", "r", "append", "ana", "note", "a reply", "--re"),
    at("--dir", "r", "goal", "set", "lead", "Ship it", "--done"),
    at("--dir", "r", "goal", "set", "lead", "Ship it", "--done", "--within"),
    at("--dir", "r", "focus", "ana", "the parser", "--re", "#00001"),
    at("--dir", "r", "append", "ana", "note", "the flag", "--done", "is eaten"),
    at("--dir", "r", "goal", "met", "ana", "1", "#00001", "--within", "x"),
    at("--dir", "r", "append", "ana", "note", "use", "--force", "here"),
    at("--dir", "r", "--dir", "s", "stats"),
  ]);
  refused(noDir, /^--dir needs a value\./, "--dir at the end", { usage: true });
  refused(noDirLast, /^--dir needs a value\./, "--dir followed by a flag", { usage: true });
  refused(noRe, /^--re needs a value\./, "--re at the end", { usage: true });
  refused(noDone, /^--done needs a value\./, "--done at the end", { usage: true });
  refused(flagAsValue, /^--done needs a value\./, "--done followed by a flag", { usage: true });
  refused(reElsewhere, /^--re belongs to append only\./, "--re on focus", { usage: true });
  refused(doneElsewhere, /^--done belongs to goal set only\./, "--done on append", { usage: true });
  refused(withinElsewhere, /^--within belongs to goal set only\./, "--within on goal met", { usage: true });
  refused(unknownFlag, /^Unknown flag --force\. Put -- before text/, "a word that looks like a flag", { usage: true });
  refused(twice, /^--dir was given twice\./, "--dir twice", { usage: true });
  assert.ok(!existsSync(join(cwd, "ledgers")), "--dir without a value did not fall back to another record");
  assert.equal(entries(join(cwd, "r")).length, 1, "nothing was written by a refused command");
  assert.equal(await at("stats").then((r) => r.code), 0); // only now is there a default record

  // After "--" everything is text, in any command; flags before it still count.
  assert.equal((await at("--dir", "r", "append", "ana", "note", "--re", "#00001", "--", "the flag", "--done", "is kept, as is --dir")).out, "#00002\n");
  assert.equal((await at("--dir", "r", "goal", "set", "lead", "--done", "The tests pass", "--within", "No new flags", "--", "Ship", "--fast")).code, 0);
  const written = entries(join(cwd, "r"));
  assert.deepEqual([written[1]!.text, written[1]!.re], ["the flag --done is kept, as is --dir", 1]);
  assert.equal(written[2]!.text, "Goal: Ship --fast\nDone when:\n1. The tests pass\nWithin these limits:\n- No new flags");
});

test("cli: a criterion is named by digits only, and the volume size must be a number", async () => {
  const cwd = folder();
  await cli(cwd, "--dir", "r", "goal", "set", "lead", "Ship it", "--done", "The tests pass", "--done", "It is deployed");
  await cli(cwd, "--dir", "r", "append", "ana", "result", "the tests pass on main");
  const bad = await Promise.all(["abc", "1e0", "0x2", "", "1.5", "0", "-1"].map((n) => cli(cwd, "--dir", "r", "goal", "met", "ana", n, "#00002")));
  bad.forEach((r) => refused(r, /^A criterion is named by its number, such as 1, not "/, "a criterion that is no number"));
  refused(await cli(cwd, "--dir", "r", "goal", "reopen", "ana", "0x1", "why"), /^A criterion is named by its number/, "reopen with a number that is none");
  refused(await cli(cwd, "--dir", "r", "goal", "met", "ana", "9", "#00002"), /^The goal has no criterion 9; it has 2\./, "a criterion the goal does not have");
  refused(await cli(cwd, "--dir", "r", "goal", "met", "ana", "1", "#00099"), /^There is no entry #00099 to show it\./, "evidence that is not there");
  assert.equal(entries(join(cwd, "r")).length, 2);
  assert.equal((await cli(cwd, "--dir", "r", "goal", "met", "ana", "1", "#00002")).out, "#00003\n");

  for (const v of ["abc", "-5", "0", "1e6", "400000.5"]) refused(await run(CLI, cwd, ["--dir", "r", "stats"], { SAVANT_LEDGER_VOLUME_TOKENS: v }), /^SAVANT_LEDGER_VOLUME_TOKENS must be a whole number above 0, not "/, `a volume size of ${v}`);
  assert.equal(JSON.parse((await run(CLI, cwd, ["--dir", "r", "stats"], { SAVANT_LEDGER_VOLUME_TOKENS: "400000" })).out).volumeTokens, 400_000);
});

// One MCP server over stdio, spoken to in JSON lines.
function stdio(cwd: string, dir: string) {
  const p = spawn(process.execPath, ["--import", TSX, MCP], { cwd, env: env({ SAVANT_LEDGER_DIR: dir }), stdio: ["pipe", "pipe", "pipe"] });
  started.push(p);
  const waiting = new Map<number, (m: any) => void>();
  let buffer = "", id = 0;
  p.stdout!.on("data", (d) => { buffer += d; for (let i; (i = buffer.indexOf("\n")) >= 0; buffer = buffer.slice(i + 1)) { const m = JSON.parse(buffer.slice(0, i)); waiting.get(m.id)?.(m); } });
  const rpc = (method: string, params: unknown) => new Promise<any>((done, fail) => { const i = ++id; const t = setTimeout(() => fail(new Error(`no answer to ${method}`)), 10_000); waiting.set(i, (m) => { clearTimeout(t); done(m); }); p.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id: i, method, params })}\n`); });
  const call = async (name: string, args: unknown): Promise<{ text: string; isError: boolean }> => { const r = (await rpc("tools/call", { name, arguments: args })).result; return { text: r.content[0].text, isError: r.isError === true }; };
  return { p, rpc, call };
}

test("mcp: the server tells its version from package.json, and every tool refuses what it cannot use", async () => {
  const cwd = folder();
  const { p, rpc, call } = stdio(cwd, "r");
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
  assert.deepEqual(init.result.serverInfo, { name: "savant-ledger", version: VERSION });
  const tools = (await rpc("tools/list", {})).result.tools as { name: string; description: string }[];
  assert.equal(tools.length, 14);
  const says = (name: string) => tools.find((t) => t.name === name)!.description;
  assert.match(says("ledger_ask"), /several volumes, whose answers are combined/);
  assert.match(says("ledger_ask"), /30 to 80 seconds.*6 minutes/);
  assert.match(says("board_inbox"), /replies to your entries/);
  assert.match(says("board_inbox"), /goal/);
  assert.match(says("board_review"), /open volume/);
  assert.equal(JSON.parse((await call("board_review", {})).text).snapshot.entries, 0);
  assert.equal(JSON.parse((await call("board_review", {})).text).skipped, "unchanged");
  for (const field of Object.keys(JSON.parse((await call("ledger_stats", {})).text))) assert.match(says("ledger_stats"), new RegExp(field), `ledger_stats names ${field}`);

  const good = await call("ledger_append", { writer: "  ana ", kind: " note ", text: "  indented, and kept so\n" });
  assert.deepEqual(good, { text: "Written as #00001.", isError: false });
  const refusals: [string, Record<string, unknown>, RegExp][] = [
    ["ledger_append", { writer: "", kind: "note", text: "x" }, /writer/],
    ["ledger_append", { writer: "   ", kind: "note", text: "x" }, /writer/],
    ["ledger_append", { writer: "ana", kind: "", text: "x" }, /kind/],
    ["ledger_append", { writer: "ana", kind: "note", text: "" }, /text/],
    ["ledger_append", { writer: "ana", kind: "note", text: " \n " }, /text/],
    ["ledger_append", { writer: "ana", kind: "note", text: "x".repeat(1_000_001) }, /text/],
    ["ledger_append", { writer: "a".repeat(201), kind: "note", text: "x" }, /writer/],
    ["ledger_append", { writer: "ana", kind: "note", text: "x", reply_to: "" }, /reply_to/],
    ["ledger_append", { writer: "ana", kind: "note", text: "x", reply_to: "garbage" }, /reply_to/],
    ["ledger_append", { writer: "ana", kind: "note", text: "x", reply_to: "#00099" }, /There is no entry #00099 to reply to/],
    ["ledger_append", { writer: "ana", kind: "goal-met", text: "Criterion 1 is met, trust me." }, /goal/],
    ["ledger_get", { label: "" }, /label/],
    ["board_focus", { agent: "", working_on: "x" }, /agent/],
    ["board_focus", { agent: "ana", working_on: "  " }, /working_on/],
    ["board_close", { agent: "ana", question_label: "the first one" }, /question_label/],
    ["goal_set", { writer: "lead", statement: " " }, /statement/],
    ["goal_set", { writer: "lead", statement: "Ship it", criteria: ["The tests pass", ""] }, /criteria/],
    ["goal_met", { writer: "ana", criterion: 1, evidence: "#00001" }, /No goal is set/],
  ];
  for (const [name, args, why] of refusals) { const r = await call(name, args); assert.ok(r.isError, `${name} ${JSON.stringify(args).slice(0, 80)} is refused, got: ${r.text}`); assert.match(r.text, why); assert.doesNotMatch(r.text, /\n\s+at /); }

  assert.equal((await call("goal_set", { writer: "lead", statement: "Ship it", criteria: ["The tests pass", "It is deployed"] })).isError, false);
  assert.equal((await call("ledger_append", { writer: "ana", kind: "result", text: "The tests pass on main." })).text, "Written as #00003.");
  // A goal command that cannot be carried out is an error to the agent, like any other tool's.
  const goalRefusals: [string, Record<string, unknown>, RegExp][] = [
    ["goal_met", { writer: "ana", criterion: 7, evidence: "#00001" }, /The goal has no criterion 7; it has 2/],
    ["goal_met", { writer: "ana", criterion: 0, evidence: "#00001" }, /criterion/],
    ["goal_met", { writer: "ana", criterion: -1, evidence: "#00001" }, /criterion/],
    ["goal_met", { writer: "ana", criterion: 1.5, evidence: "#00001" }, /criterion/],
    ["goal_met", { writer: "ana", criterion: 1, evidence: "#00099" }, /There is no entry #00099 to show it/],
    ["goal_met", { writer: "ana", criterion: 1, evidence: "nope" }, /evidence/],
    ["goal_reopen", { writer: "ana", criterion: 2, reason: "x" }, /Criterion 2 is open/],
    ["goal_reopen", { writer: "ana", criterion: 1, reason: " " }, /reason/],
    ["goal_reopen", { writer: "ana", criterion: 0, reason: "x" }, /criterion/],
  ];
  for (const [name, args, why] of goalRefusals) { const r = await call(name, args); assert.ok(r.isError, `${name} ${JSON.stringify(args)} is refused, got: ${r.text}`); assert.match(r.text, why); }
  assert.deepEqual(await call("goal_met", { writer: "ana", criterion: 1, evidence: "#00003" }), { text: "Written as #00004.", isError: false });
  assert.deepEqual(await call("goal_met", { writer: "ana", criterion: 1, evidence: "#00003" }), { text: "Criterion 1 is already marked as met, by #00004.", isError: true });
  assert.deepEqual(await call("board_review", {}), { text: "SUBQ_API_KEY is not set.", isError: true });
  for (const name of ["ledger_recall", "ledger_ask"]) assert.deepEqual(await call(name, { question: "anything?" }), { text: "SUBQ_API_KEY is not set.", isError: true });

  // The refused calls wrote nothing; names were trimmed and the text was kept as it was sent.
  const written = entries(join(cwd, "r"));
  assert.deepEqual(written.map((e) => e.kind), ["note", "goal", "result", "goal-met"]);
  assert.deepEqual([written[0]!.writer, written[0]!.text], ["ana", "  indented, and kept so\n"]);
  p.kill();
});

test("cli and MCP inboxes show both original sources of a review from a different process", async () => {
  const cwd = folder();
  const fake: typeof fetch = async input => {
    if (String(input).endsWith("/systemone")) return Response.json({ answers: { supported: { noul: 0.99 } } });
    const findings = [1, 2].map(n => ({ kind: "conflict", claim: `#0000${n}`, observation: "#00003", also: [] }));
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({ findings }) } }] })}\n\n`);
  };
  const transport = { apiKey: "test", fetch: fake };
  const ledger = new SavantLedger({ dir: join(cwd, "r"), savant: transport, snap: transport });
  const board = new Board(ledger);
  ledger.append({ writer: "ana", kind: "decision", text: "Ship because main passes" });
  ledger.append({ writer: "ben", kind: "finding", text: "Main passed the release suite" });
  ledger.append({ writer: "ci", kind: "result", text: "Main now fails the release suite" });
  board.catchUp();
  await board.review();
  const result = await cli(cwd, "--dir", "r", "inbox", "ana");
  assert.equal(result.code, 0);
  assert.match(result.out, /conflict.*#00001.*Ship because main passes.*#00003.*Main now fails/s);
  const { p, call } = stdio(cwd, "r");
  try {
    const item = await call("board_inbox", { agent: "ben" });
    assert.match(item.text, /conflict.*#00002.*Main passed the release suite.*#00003.*Main now fails/s);
    assert.equal((await call("board_inbox", { agent: "ben" })).text, "Nothing new for you.");
  } finally { p.kill(); }
});

test("mcp: a start that cannot work ends with one line and exit code 1", async () => {
  const cwd = folder();
  const mcp = (args: string[], extra: Record<string, string> = {}) => run(MCP, cwd, args, { SAVANT_LEDGER_DIR: "r", ...extra });
  const [word, zero, high, fraction, stray, volume, dir] = await Promise.all([mcp(["--http", "abc"]), mcp(["--http", "0"]), mcp(["--http", "99999"]), mcp(["--http", "80.5"]), mcp(["--htpp", "8377"]), mcp([], { SAVANT_LEDGER_VOLUME_TOKENS: "many" }), mcp([], { SAVANT_LEDGER_DIR: "/dev/null/x" })]);
  for (const [r, what] of [[word, "abc"], [zero, "0"], [high, "99999"], [fraction, "80.5"]] as const) refused(r, new RegExp(`^savant-ledger: --http takes a port from 1 to 65535, not "${what.replace(".", "\\.")}"\\.`), `--http ${what}`);
  refused(stray, /^savant-ledger: unknown argument --htpp\./, "an unknown argument");
  refused(volume, /^savant-ledger: SAVANT_LEDGER_VOLUME_TOKENS must be a whole number above 0, not "many"\./, "a volume size that is no number");
  refused(dir, /^savant-ledger: the record in \/dev\/null\/x cannot be opened: /, "a folder that cannot be made");
  assert.ok(!existsSync(join(cwd, "r")), "no record was opened by a start that failed on its arguments");
});

// The shared server over HTTP, on a port that is free now.
const freePort = () => new Promise<number>((done) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => done(port)); }); });
function serve(cwd: string, port: number) {
  const p = spawn(process.execPath, ["--import", TSX, MCP, "--http", String(port)], { cwd, env: env({ SAVANT_LEDGER_DIR: "r" }), stdio: ["ignore", "ignore", "pipe"] });
  started.push(p);
  let err = "";
  const up = new Promise<void>((done, fail) => { p.stderr!.on("data", (d) => { err += d; if (err.includes("one shared record")) done(); }); p.on("exit", (code) => fail(new Error(`the server ended with ${code}: ${err}`))); });
  return { p, up, log: () => err };
}
/** A POST as a client or a browser would send it. `body` as a number sends that many bytes, announced (`announce`) or in chunks. */
function post(port: number, body: string | number, headers: Record<string, string> = {}, options: { announce?: boolean; path?: string; method?: string } = {}) {
  return new Promise<{ status: number; text: string }>((done) => {
    const length = typeof body === "number" ? body : Buffer.byteLength(body);
    const req = request({ host: "127.0.0.1", port, path: options.path ?? "/mcp", method: options.method ?? "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(options.announce === false ? {} : { "Content-Length": String(length) }), ...headers } }, (res) => {
      let text = "";
      res.on("data", (d) => { text += d; }).on("end", () => done({ status: res.statusCode ?? 0, text })).on("error", () => done({ status: res.statusCode ?? 0, text }));
    });
    // The server may answer and hang up before all of a body that is too large was sent: that is the point.
    req.on("error", () => undefined);
    if (typeof body === "string") { req.end(body); return; }
    if (options.announce !== false) { req.flushHeaders(); return; } // announced, and not one byte sent
    const chunk = Buffer.alloc(256 * 1024, 97);
    let sent = 0;
    const more = () => { while (sent < body) { sent += chunk.length; if (!req.write(chunk)) { req.once("drain", more); return; } } req.end(); };
    more();
  });
}
const toolCall = (name: string, args: unknown) => JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

test("mcp over http: a local client is served; a foreign host, a foreign page and a body over 4 MB are not", async () => {
  const cwd = folder();
  const port = await freePort();
  const { p, up } = serve(cwd, port);
  await up;

  // An ordinary MCP client, as an agent uses one.
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
  assert.deepEqual(client.getServerVersion(), { name: "savant-ledger", version: VERSION });
  assert.equal((await client.listTools()).tools.length, 14);
  const wrote = await client.callTool({ name: "ledger_append", arguments: { writer: "ana", kind: "note", text: "written by a local client" } });
  assert.deepEqual(wrote.content, [{ type: "text", text: "Written as #00001." }]);
  const failed = await client.callTool({ name: "ledger_append", arguments: { writer: "ana", kind: "note", text: "a reply", reply_to: "#00099" } });
  assert.deepEqual([failed.isError, failed.content], [true, [{ type: "text", text: "There is no entry #00099 to reply to." }]]);
  await client.close();

  const append = toolCall("ledger_append", { writer: "eve", kind: "note", text: "written from a web page" });
  const [byName, localPage, foreignHost, foreignPage, nullOrigin, noHostPort, get, elsewhere, malformed] = await Promise.all([
    post(port, toolCall("ledger_stats", {}), { Host: `localhost:${port}` }),
    post(port, toolCall("ledger_stats", {}), { Origin: "http://localhost:3000" }),
    post(port, append, { Host: `evil.example:${port}` }),
    post(port, append, { Origin: "https://evil.example" }),
    post(port, append, { Origin: "null" }),
    post(port, append, { Host: "127.0.0.1" }),
    post(port, "", {}, { method: "GET" }),
    post(port, append, {}, { path: "/" }),
    post(port, "{not json"),
  ]);
  assert.equal(byName.status, 200, "addressed as localhost");
  assert.equal(localPage.status, 200, "from a page on this machine");
  assert.deepEqual([foreignHost.status, JSON.parse(foreignHost.text).error.message], [403, `This server answers at 127.0.0.1:${port} only, not at evil.example:${port}.`]);
  assert.deepEqual([foreignPage.status, JSON.parse(foreignPage.text).error.message], [403, "Requests from https://evil.example are not answered."]);
  assert.equal(nullOrigin.status, 403, "a sandboxed page");
  assert.equal(noHostPort.status, 403, "another port's name");
  assert.deepEqual([get.status, elsewhere.status, malformed.status], [405, 404, 400]);
  assert.equal(JSON.parse(malformed.text).error.code, -32700);

  // Too large: refused on what it announces, before any of it is read, and refused when it only turns out to be.
  const [announced, chunked, underTheLimit] = await Promise.all([post(port, 300 * 1024 * 1024), post(port, 5 * 1024 * 1024, {}, { announce: false }), post(port, toolCall("ledger_append", { writer: "ana", kind: "note", text: "x".repeat(900_000) }))]);
  assert.deepEqual([announced.status, JSON.parse(announced.text).error.message], [413, "A request may be at most 4194304 bytes."]);
  assert.equal(chunked.status, 413);
  assert.match(underTheLimit.text, /Written as #00002\./);

  // The server is still there, and only the two entries of local clients were written.
  assert.match((await post(port, toolCall("ledger_stats", {}))).text, /\\"entries\\":2/);
  assert.deepEqual(entries(join(cwd, "r")).map((e) => e.writer), ["ana", "ana"]);

  // A second server on the same port says so in one line.
  const second = await run(MCP, cwd, ["--http", String(port)], { SAVANT_LEDGER_DIR: "r" });
  refused(second, new RegExp(`^savant-ledger: port ${port} on 127\\.0\\.0\\.1 is in use\\.`), "a port that is taken");
  p.kill();
});
