import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, truncateSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Board, CHARS_PER_TOKEN, render, SavantLedger } from "../src/index.ts";

const folder = (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-rollover-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const note = (text: string) => ({ writer: "a", kind: "note", text });
const goal = { statement: "Ship", criteria: ["Tests pass"] };
function setup(dir?: string) {
  const ledger = new SavantLedger({ dir, volumeTokens: 30 });
  ledger.recall = async question => ({ question, found: false, entries: [], dropped: [], scannedVolumes: 0, seconds: 0 });
  return new Board(ledger);
}

for (const storage of ["memory", "disk"]) {
  test(`rejected writes keep a full volume available for review (${storage})`, async t => {
    const dir = storage === "disk" ? folder(t) : undefined;
    const board = setup(dir), { ledger } = board;
    const first = ledger.append(note("The release is scheduled for Friday."));
    const second = ledger.append({ ...note("The release cannot go ahead until Monday."), writer: "b" });
    const before = ledger.record.snapshot();
    assert.equal(before.current.length, 2);
    assert.ok(ledger.stats().currentTokens > 30);

    assert.throws(() => ledger.append({ ...note("reply"), replyTo: "#00003" }), /no entry/);
    assert.deepEqual(ledger.record.snapshot(), before);
    assert.throws(() => board.focus("a", " "), /needs text/);
    assert.deepEqual(ledger.record.snapshot(), before);
    await assert.rejects(board.watch("", "When can we ship?"), /needs a writer/);
    assert.deepEqual(ledger.record.snapshot(), before);
    assert.throws(() => board.goal.met("a", 1, 2), /No goal/);
    assert.deepEqual(ledger.record.snapshot(), before);

    const reader = dir ? setup(dir) : board;
    let reviewed = false;
    reader.ledger.reviewVolume = async entries => {
      assert.deepEqual(entries, [first, second]);
      reviewed = true;
      return { findings: [], dropped: [] };
    };
    assert.equal((await reader.review()).snapshot.volume, 1);
    assert.ok(reviewed);
    const reply = ledger.append({ ...note("Agreed"), replyTo: first.n });
    assert.equal(reply.re, 1);
    assert.deepEqual(ledger.record.snapshot(), { older: [[first, second]], current: [reply] });
  });

  test(`failed goal changes preserve the goal and its evidence volume (${storage})`, t => {
    const board = setup(storage === "disk" ? folder(t) : undefined);
    const original = board.goal.set("lead", goal);
    const evidence = board.ledger.append(note("All tests passed on the release branch."));
    const before = board.ledger.record.snapshot();
    assert.equal(before.current.length, 2);
    assert.ok(board.ledger.stats().currentTokens > 30);
    assert.throws(() => board.goal.met("a", 1, "#00009"), /no entry/);
    assert.throws(() => board.goal.reopen("a", 1, "failed"), /is open/);
    assert.throws(() => board.goal.set(" ", goal), /needs a writer/);
    assert.deepEqual(board.ledger.record.snapshot(), before);
    assert.deepEqual(board.goal.get(), original);
    const met = board.goal.met("a", 1, evidence.n);
    assert.deepEqual(board.ledger.record.snapshot(), { older: [before.current], current: [met] });
    assert.equal(board.goal.get()?.reached, true);
  });
}

const writes = {
  append: (b: Board) => b.ledger.append(note("next")),
  focus: (b: Board) => b.focus("ana", "test"),
  watch: (b: Board) => b.watch("ana", "Ready?"),
  goal: (b: Board) => b.goal.set("ana", goal),
};

for (const [kind, write] of Object.entries(writes)) {
  test(`${kind} uses the unrounded volume size and rotates on the next write`, async () => {
    const board = setup(), { ledger } = board;
    const first = ledger.append(note("x".repeat(74)));
    assert.ok((render(first).length + 2) / CHARS_PER_TOKEN < 30);
    assert.equal(ledger.stats().currentTokens, 30);
    await write(board);
    assert.equal(ledger.stats().volumes, 1);
    await write(board);
    assert.deepEqual(ledger.record.older[0]?.map(e => e.n), [1, 2]);
    assert.deepEqual(ledger.record.current.map(e => e.n), [3]);
  });

  test(`${kind} rechecks the volume another writer opened before it took the lock`, async t => {
    const dir = folder(t), board = setup(dir), other = setup(dir);
    const { record } = board.ledger;
    board.ledger.append(note("x".repeat(100)));
    // A competing append wins the lock just before our writer acquires it.
    const locked = record.locked.bind(record);
    record.locked = fn => {
      record.locked = locked;
      other.ledger.append(note("first in the new volume"));
      return locked(fn);
    };
    await write(board);
    assert.equal(other.ledger.stats().volumes, 2);
    assert.deepEqual(other.ledger.record.current.map(e => e.n), [2, 3]);
  });
}

test("a reply cannot point into a gap left by a damaged line", t => {
  const dir = folder(t), { ledger } = setup(dir);
  const first = ledger.append(note("one"));
  appendFileSync(join(dir, "volume-0001.jsonl"), `broken\n${JSON.stringify({ ...first, n: 3, text: "x".repeat(100) })}\n`);
  assert.equal(ledger.get(2), undefined);
  const before = ledger.record.snapshot();
  assert.throws(() => ledger.append({ ...note("reply"), replyTo: 2 }), /no entry/);
  assert.deepEqual(ledger.record.snapshot(), before);
  assert.equal(ledger.append({ ...note("reply"), replyTo: 3 }).n, 4);
});

test("low-level record writes still rotate only on request", () => {
  const { record } = setup().ledger;
  record.append(note("x".repeat(150)));
  record.append(note("two"));
  record.locked(() => record.appendHeld(note("three")));
  assert.equal(record.current.length, 3);
  record.locked(() => record.appendHeld(note("four"), { newVolumeIf: () => true }));
  assert.deepEqual(record.current.map(e => e.n), [4]);
});

test("a writer that loses the lock during rollover retries against the new volume", t => {
  const dir = folder(t), { ledger } = setup(dir), other = setup(dir);
  ledger.append(note("x".repeat(150)));
  const seen: number[] = [];
  const written = ledger.record.append(note("retry"), {
    newVolumeIf: current => {
      seen.push(current[0]!.n);
      if (seen.length === 1) {
        rmSync(join(dir, ".lock"));
        other.ledger.append(note("another writer"));
        return true;
      }
      return false;
    },
  });
  assert.equal(written.n, 3);
  assert.deepEqual(seen, [1, 2]);
  assert.equal(other.ledger.stats().volumes, 2);
  assert.deepEqual(other.ledger.record.current.map(e => e.text), ["another writer", "retry"]);
});

test("an in-memory rollover callback cannot cause an entry number to be reused", () => {
  const { record } = setup().ledger;
  record.append(note("first"));
  record.append(note("outer"), { newVolumeIf: () => { record.append(note("inner")); return false; } });
  assert.deepEqual(record.current.map(e => [e.n, e.text]), [[1, "first"], [2, "inner"], [3, "outer"]]);
});

test("checking another volume with the same entry numbers cannot change the ledger's count", () => {
  const { ledger } = setup(), other = setup();
  ledger.append(note("one"));
  other.ledger.append(note("x".repeat(150)));
  assert.equal(ledger.volumePolicy.newVolumeIf(other.ledger.record.current), true);
  ledger.append(note("two"));
  assert.equal(ledger.stats().volumes, 1);
});

test("a complete entry missing only its newline keeps its number and can receive a reply", t => {
  const dir = folder(t), path = join(dir, "volume-0001.jsonl");
  const { record } = setup(dir).ledger;
  const first = record.append(note("one"));
  const second = { ...first, n: 2, text: "two 🌍" };
  appendFileSync(path, JSON.stringify(second));
  const other = setup(dir).ledger.record;
  assert.equal(record.size, 2);
  assert.deepEqual(other.get(2), second);
  const third = record.append({ ...note("three"), replyTo: 2 });
  assert.equal(third.n, 3);
  assert.equal(readFileSync(path, "utf8"), [first, second, third].map(e => JSON.stringify(e) + "\n").join(""));
  for (const reader of [record, other, setup(dir).ledger.record]) {
    assert.deepEqual(reader.current, [first, second, third]);
    assert.equal(reader.damaged, 0);
  }
});

test("a reader can see the final brace and newline arrive separately without counting twice", t => {
  const dir = folder(t), path = join(dir, "volume-0001.jsonl");
  const { record } = setup(dir).ledger;
  const line = JSON.stringify({ ...note("one"), n: 1, at: "2026-01-01T10:00:00Z" });
  appendFileSync(path, line.slice(0, -1));
  assert.equal(record.size, 0);
  appendFileSync(path, "}");
  assert.equal(record.size, 1);
  const other = setup(dir).ledger.record;
  assert.equal(other.size, 1);
  appendFileSync(path, "\n");
  assert.equal(record.size, 1);
  const second = other.append(note("two"));
  assert.equal(readFileSync(path, "utf8"), `${line}\n${JSON.stringify(second)}\n`);
  assert.deepEqual(record.current.map(e => e.n), [1, 2]);
  assert.equal(record.damaged, 0);
  assert.equal(other.damaged, 0);
});

test("rejecting a write or closing a volume leaves the recovered entry's original bytes intact", t => {
  for (const manual of [true, false]) {
    const dir = folder(t), path = join(dir, "volume-0001.jsonl");
    const { ledger } = setup(dir);
    const first = ledger.append(note("one"));
    const second = { ...first, n: 2, text: "x".repeat(150) };
    appendFileSync(path, JSON.stringify(second));
    const before = readFileSync(path);
    assert.throws(() => ledger.append({ ...note("invalid"), replyTo: 3 }), /no entry/);
    assert.deepEqual(readFileSync(path), before);
    assert.equal(ledger.stats().volumes, 1);
    if (manual) ledger.record.startVolume();
    const third = ledger.append(note("three"));
    assert.deepEqual(readFileSync(path), before);
    assert.equal(third.n, 3);
    assert.deepEqual(setup(dir).ledger.record.snapshot(), { older: [[first, second]], current: [third] });
  }
});

test("a writer that loses the lock leaves the missing separator to its successor", t => {
  const dir = folder(t), path = join(dir, "volume-0001.jsonl");
  const { record } = setup(dir).ledger, other = setup(dir).ledger.record;
  const first = record.append(note("one"));
  appendFileSync(path, JSON.stringify({ ...first, n: 2, text: "two" }));
  const before = readFileSync(path);
  const seen: number[] = [];
  const fourth = record.append(note("four"), { newVolumeIf: current => {
    seen.push(current.length);
    if (seen.length === 1) {
      rmSync(join(dir, ".lock"));
      assert.deepEqual(readFileSync(path), before);
      assert.equal(other.append(note("three")).n, 3);
    }
    return false;
  } });
  assert.deepEqual(seen, [2, 3]);
  assert.equal(fourth.n, 4);
  assert.deepEqual(other.current.map(e => e.n), [1, 2, 3, 4]);
  assert.equal(other.damaged, 0);
});

test("removing the newline after a writer cached it does not join the next two entries", t => {
  const dir = folder(t), path = join(dir, "volume-0001.jsonl");
  const { record } = setup(dir).ledger;
  const first = record.append(note("one"));
  truncateSync(path, readFileSync(path).length - 1);
  const second = record.append(note("two"));
  const restarted = setup(dir).ledger.record;
  assert.deepEqual(restarted.current, [first, second]);
  assert.equal(restarted.damaged, 0);
});
