import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("routing resumes with cumulative usage and leaves completed measurements intact", t => {
  const cwd = mkdtempSync(join(tmpdir(), "board-experiment-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const dream = join(cwd, "experiments/dream");
  mkdirSync(dream, { recursive: true });
  const entries = ["first", "second"].map(agent => ({ agent, task: "shared", kind: "task", text: `ISSUE: ${agent}` }));
  writeFileSync(join(dream, "record.json"), JSON.stringify({ entries }));
  const mock = join(cwd, "snap.mjs");
  writeFileSync(mock, `
    globalThis.fetch = async (_, init) => {
      const { state, questions } = JSON.parse(init.body);
      if (!state.includes("ISSUE: " + process.env.ALLOW)) return new Response("unexpected row", { status: 400 });
      const answers = Object.fromEntries(Object.keys(questions).map(q => [q, { noul: 0.9 }]));
      return Response.json({ answers, usage: { input_tokens: 1000 } });
    };
  `);
  const script = fileURLToPath(new URL("../experiments/board/run.ts", import.meta.url));
  const run = (action: string, allow = "none") => spawnSync(process.execPath,
    ["--import", import.meta.resolve("tsx"), "--import", mock, script, action, "work"], {
      cwd, encoding: "utf8", env: { ...process.env, SUBQ_API_KEY: "mock", ALLOW: allow },
    });
  const file = join(cwd, "work", "probabilities.json");
  const read = () => readFileSync(file, "utf8");
  assert.match(run("route", "first").stderr, /unexpected row/);
  const partial = JSON.parse(read());
  assert.deepEqual(Object.keys(partial.rows), ["1"]);
  assert.equal(partial.tokens, 1000);
  assert.match(run("score").stderr, /incomplete/);
  writeFileSync(file, JSON.stringify({ ...partial, seconds: 75 }));
  const resumed = run("route", "second");
  assert.equal(resumed.status, 0, resumed.stderr);
  const complete = JSON.parse(read());
  assert.equal(complete.tokens, 2000);
  assert.ok(complete.seconds >= 75);
  assert.deepEqual(Object.keys(complete.rows), ["1", "2"]);
  assert.deepEqual(complete.rows[1], partial.rows[1]);
  const original = JSON.stringify(complete, null, 2) + "\n";
  writeFileSync(file, original);
  const noop = run("route");
  assert.equal(noop.status, 0, noop.stderr);
  assert.equal(read(), original);
  assert.equal(JSON.parse(run("score").stdout).summary.snapTokens, 2000);
  const invalid = JSON.stringify({ ...complete, rows: { ...complete.rows, 1: { readers: [], standing: [] } } });
  writeFileSync(file, invalid);
  for (const action of ["route", "score"]) assert.match(run(action).stderr, /Invalid saved routing row 1/);
  assert.equal(read(), invalid);
  const legacy = JSON.stringify({ rows: partial.rows });
  writeFileSync(file, legacy);
  assert.match(run("route").stderr, /lack usage totals/);
  assert.equal(read(), legacy);
});
