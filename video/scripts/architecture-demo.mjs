// npm run demo:architecture. Three processes share a disposable ledger.
// The film supplies the entries. Scripted responses stand in for the two models.
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Board, SavantLedger, label } from "../../src/index.ts";
import {
  entries,
  approvals,
  assignments,
  checks,
  record,
  ref,
  id,
} from "../src/overview/sequence.ts";

const [, , phase, dir] = process.argv;
if (!phase) {
  console.log(
    "Swarmwire · " +
      assignments.length +
      " agents · scripted Savant and Snap responses",
  );
  const path = mkdtempSync(join(tmpdir(), "sw-arch-verify-"));
  try {
    for (const step of ["start", "handoff", "resume"]) {
      execFileSync(
        process.execPath,
        ["--import", "tsx", fileURLToPath(import.meta.url), step, path],
        { stdio: "inherit" },
      );
    }
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
  process.exit(0);
}
assert.ok(["start", "handoff", "resume"].includes(phase) && dir);
const show = ({ n, writer, text }) =>
  console.log("  " + id(n) + "  " + writer + "  " + text);

// Read the actual engine requests, then supply the responses from the story.
const asked = "How far ahead was db-2?";
let verified = false;
let routingRows = 0;
let checkedAnswer = false;
function savant({ messages, response_format }) {
  const name = response_format.json_schema.name;
  const question = messages.at(-1).content;
  let answer;
  if (name === "recall") {
    answer = question.includes(asked)
      ? { found: true, entries: [label(ref.finding)] }
      : { found: false, entries: [] };
  } else {
    assert.ok(["reading", "review"].includes(name));
    const review = name === "review";
    const through = review ? ref.exception : ref.rollout;
    const recordText = messages
      .slice(1, -1)
      .map((m) => m.content)
      .join("\n");
    const numbers = [...recordText.matchAll(/^\[(#\d{5})\] \S+ \|/gm)].map(
      (x) => x[1],
    );
    assert.deepEqual(
      numbers,
      entries.slice(0, through).map((e) => label(e.n)),
    );
    const has = (m, n) => m.content.includes("[" + label(n) + "]");
    assert.ok(has(messages[1], ref.sealed) && !has(messages[1], ref.clock));
    assert.ok(has(messages[2], ref.clock));
    const prefix = join(dir, "test-prefix.json");
    if (review) {
      // The section ending at #57 is exactly the same in both requests.
      assert.deepEqual(
        messages.slice(0, 2),
        JSON.parse(readFileSync(prefix, "utf8")),
      );
      assert.ok(recordText.includes(record(ref.rollout).text));
      assert.ok(recordText.includes(record(ref.exception).text));
      assert.ok(!question.includes("api-3"));
      answer = {
        findings: [
          {
            kind: "conflict",
            claim: label(ref.rollout),
            observation: label(ref.exception),
            also: [],
          },
        ],
      };
    } else {
      writeFileSync(prefix, JSON.stringify(messages.slice(0, 2)));
      assert.match(question, /left to do/);
      answer = {
        enough: true,
        answer: "One hour of monitoring remains.",
        entries: [label(ref.clock), label(ref.rollout)],
      };
    }
  }
  const data = JSON.stringify({
    choices: [{ delta: { content: JSON.stringify(answer) } }],
  });
  return new Response("data: " + data + "\n\ndata: [DONE]\n\n");
}

function snap({ state, questions }) {
  const flags = Object.entries(questions);
  const clockReport = state.includes(record(ref.finding).text);
  if (clockReport && flags.some(([k]) => k.startsWith("r"))) {
    routingRows++;
    const readers = flags.filter(([k]) => k.startsWith("r"));
    const standing = flags.filter(([k]) => k.startsWith("s"));
    assert.equal(readers.length, 49);
    assert.equal(standing.length, 4);
    assert.deepEqual(
      new Set(readers.map(([, q]) => q.instructions.split(" ")[0])),
      new Set(assignments.slice(1).map((_, i) => "A" + (i + 2))),
    );
    for (const text of [record(ref.question).text, ...checks]) {
      assert.ok(standing.some(([, q]) => q.instructions.includes(text)));
    }
  }
  const answers = Object.fromEntries(
    flags.map(([k, q]) => {
      let yes = k === "supported" || k === "fits";
      if (k === "supported") {
        verified = true;
        assert.ok(
          state.includes(record(ref.rollout).text) &&
            state.includes(record(ref.exception).text),
        );
      }
      if (k === "fits" && clockReport) checkedAnswer = true;
      if (/^r[0-9]+$/.test(k))
        yes = clockReport && q.instructions.startsWith("A4 ");
      if (/^s[0-9]+$/.test(k))
        yes =
          (clockReport && q.instructions.includes(record(ref.question).text)) ||
          approvals.some(
            (a) =>
              state.includes(record(a.source).text) &&
              q.instructions.includes(checks[a.criterion - 1]),
          );
      return [k, { noul: yes ? 0.97 : 0.02 }];
    }),
  );
  return Response.json({ answers });
}

const mock = async (url, init) => {
  const body = JSON.parse(init.body);
  if (String(url).endsWith("/chat/completions")) return savant(body);
  assert.ok(String(url).endsWith("/systemone"));
  return snap(body);
};
const client = { apiKey: "offline", fetch: mock };
// Use a short segment to make the screen example's #57 boundary reproducible.
// This checks the request structure, never a provider cache hit.
const ledger = new SavantLedger({
  dir,
  savant: client,
  snap: client,
  sealChars: 3400,
});
const board = new Board(ledger);
const add = (n) => {
  const { kind, writer, text } = record(n);
  const e = ledger.append({ kind, writer, text });
  assert.equal(e.n, n);
  return e;
};
const sign = (n) => {
  const { criterion, source, signoff } = approvals[n - 1];
  const e = board.goal.met("Lead", criterion, source);
  assert.equal(e.n, signoff);
};
const evidence = () =>
  board.goal.get().criteria.map((c) => c.met?.evidence.entry.n ?? null);
const signed = [ref.clock, ref.rollout, null];
if (phase === "start") {
  assert.equal(new Set(assignments).size, 50);
  board.goal.set("Lead", { statement: record(1).text, criteria: checks });
  for (const { n, writer, text } of entries.filter((e) => e.kind === "focus"))
    assert.equal(board.focus(writer, text).n, n);
  await board.inbox("A2");
  for (let n = assignments.length + 2; n < ref.question; n++) add(n);
  const q = await board.watch("A4", record(ref.question).text);
  assert.equal(q.question, label(ref.question));
  add(ref.finding);
  const batch = await board.inbox("A4");
  assert.equal(routingRows, 1);
  assert.ok(checkedAnswer);
  const answer = batch.find((item) => item.questionLabel === q.question);
  assert.equal(answer?.label, label(ref.finding));
  assert.equal(answer.entry.text, record(ref.finding).text);
  board.close("A4", q.question);
  // A4's answer was not broadcast to the other 48 peers, nor to its author.
  for (let i = 1; i <= assignments.length; i++) {
    if (i === 4) continue;
    assert.ok(
      !(await board.inbox("A" + i)).some((d) => d.label === label(ref.finding)),
    );
  }
  for (let n = ref.finding + 1; n <= ref.rollout; n++) add(n);
  await board.route();
  const recall = await ledger.recall(asked);
  assert.deepEqual(
    recall.entries.map((r) => r.entry.text),
    [record(ref.finding).text],
  );
  const reading = await ledger.ask("What’s left to do?");
  assert.deepEqual(
    reading.restsOn.map((e) => e.label),
    [label(ref.clock), label(ref.rollout)],
  );
  sign(1);
  sign(2);
  await board.route();
  await board.inbox("A2");
  assert.deepEqual(evidence(), signed);
  console.log("\n1  " + board.goal.get().statement);
  show(ledger.get(q.question));
  show(answer.entry);
  console.log("  Only A4 received the finding. It can skip the diagnostic.");
  show(ledger.get(ref.clock));
}
if (phase === "handoff") {
  add(ref.exception);
  await board.route();
  const before = board.goal.get();
  const review = await board.review();
  assert.ok(verified);
  assert.deepEqual(
    review.findings.map((f) => f.deliveredTo),
    [["A2"]],
  );
  assert.deepEqual(board.goal.get(), before);
  assert.deepEqual(evidence(), signed);
  assert.equal(ledger.record.size, ref.exception);
  console.log("\n2  Review the log while A2 is offline");
  const [conflict] = review.findings;
  show(conflict.claim.entry);
  show(conflict.observation.entry);
  console.log(
    "  Both reports go to " +
      conflict.deliveredTo.join(", ") +
      ". The goal stays unchanged.",
  );
}
if (phase === "resume") {
  assert.deepEqual(evidence(), signed);
  const items = await board.inbox("A2");
  const item = items.find((i) => i.review?.claim.label === label(ref.rollout));
  assert.ok(item && item.label === label(ref.exception));
  assert.equal(item.review.claim.entry.text, record(ref.rollout).text);
  assert.equal(item.entry.text, record(ref.exception).text);
  assert.deepEqual(await board.inbox("A2"), []);
  add(ref.correction);
  add(ref.errors);
  await board.route();
  sign(3);
  assert.deepEqual(evidence(), [ref.clock, ref.rollout, ref.errors]);
  assert.equal(ledger.record.size, entries.length);
  assert.ok(board.goal.get().reached);
  console.log("\n3  Resume in a new process");
  console.log(
    "  A2 reads " +
      id(item.review.claim.entry.n) +
      " and " +
      id(item.entry.n) +
      " from its inbox.",
  );
  show(ledger.get(ref.correction));
  show(ledger.get(ref.errors));
  console.log(
    "  Goal reached. The sign-offs cite " +
      evidence().map(id).join(", ") +
      "; " +
      id(ref.correction) +
      " confirms the rollout after the fix.",
  );
}
