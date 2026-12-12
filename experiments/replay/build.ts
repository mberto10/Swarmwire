import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Board } from "../../src/board.ts";
import { SavantLedger } from "../../src/ledger.ts";
import { label, render, type Entry } from "../../src/record.ts";
import { suites, type Case } from "./cases.ts";
import type { Key } from "./score.ts";

export const SEED = 20261212;
export type Split = keyof typeof suites;
export type Size = "394k" | "1m";
interface Trace { agent: string; task: string; kind: string; text: string }
export interface Checkpoint { through: number; files: Record<string, string> }

// Integer operations only, including the Fisher-Yates shuffle.
function sampler(seed: number) {
  function next() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  function shuffle<T>(values: T[]): T[] {
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [values[i], values[j]] = [values[j]!, values[i]!];
    }
    return values;
  }
  return { next, shuffle };
}

const routine = [
  ["Check the package index.", "The mirror refresh completed in 42 seconds and all signatures verified."],
  ["Check release notes.", "I checked the links in the changelog and fixed a typo in the migration guide."],
  ["Maintain build images.", "Pruned expired images on the staging runner. Free space is now 170 GB."],
  ["Review translations.", "The French catalog has no untranslated strings after the latest import."],
  ["Collect runtime logs.", "The log collector uploaded all eleven batches to the internal archive."],
  ["Watch the thumbnail queue.", "The thumbnail queue drained normally after the new images arrived."],
  ["Audit the vendor inventory.", "Two vendor addresses changed this month. Both entries have been updated."],
  ["Plan the staff training.", "I booked an additional training slot for the weekend shift."],
  ["Check file naming conventions.", "The remaining three file names have been converted to lower case."],
  ["Organize incoming mail.", "Today's incoming mail has been sorted by department."],
  ["Inspect the new storage racks.", "The replacement shelf brackets arrived and fit the existing rails."],
  ["Test the visitor counter.", "The visitor counter reported the same total as the manual count."],
  ["Reconcile purchase orders.", "The two outstanding purchase orders now have matching receipts."],
  ["Transfer the research notes.", "I copied the field notes into the shared folder and verified the page count."],
  ["Prepare the equipment register.", "Serial numbers for all the new monitors are now in the register."],
  ["Verify the new paper stock.", "The sample sheets are the correct weight for the office printer."],
] as const;

// Native SWE-agent records put the command after the action, and a shell
// footer after the result. Use the same forms for positives and controls.
function step(writer: string, text: string, directory: string, command?: string) {
  return command
    ? { writer, kind: "action", text: [text, "", "```", command, "```"].join("\n") }
    : { writer, kind: "result", text: !directory ? text : `${text}\n\n(Open file: n/a)\n(Current directory: ${directory})\nbash-$` };
}

// Give ordinary trace prose the same distribution of shapes as the benchmark work.
// Split an agent's opening progress sentence from its command without repeating
// the sentence or moving it ahead of an earlier result.
function background(size: Size, next: () => number): Trace[] {
  const path = size === "394k" ? "experiments/dream/record.json" : "experiments/data/record-1m.json";
  const traces: Trace[] = JSON.parse(readFileSync(path, "utf8")).entries;
  const out: Trace[] = [];
  let chars = 0;
  for (const e of traces) {
    const sentence = e.kind === "action" && e.text.match(/^([^\n]{30,215}?[.!?])(?:\s+|$)/)?.[1];
    const parts = [e];
    if (sentence && e.text.length > sentence.length + 10) {
      const status = step(e.agent, sentence, next() < 0.5 ? directory(e) : "");
      parts.splice(0, 1, { ...e, kind: status.kind, text: status.text }, { ...e, text: e.text.slice(sentence.length).trimStart() });
    }
    for (const part of parts) {
      chars += render({ ...part, writer: part.agent, n: out.length + 1, at: "2026-10-01T00:00Z" }).length + 2;
    }
    if (chars > (size === "394k" ? 385_000 : 987_500) * 3.8) break;
    out.push(...parts);
  }
  // Re-interleave short windows while preserving each agent's own chronology.
  // An immediate follow-up command from the same writer would identify split prose.
  const interleaved: Trace[] = [];
  const { shuffle } = sampler(SEED + 3);
  for (let i = 0; i < out.length; i += 96) {
    const window = out.slice(i, i + 96);
    const queues = new Map<string, Trace[]>();
    for (const e of window) {
      if (!queues.has(e.agent)) queues.set(e.agent, []);
      queues.get(e.agent)!.push(e);
    }
    for (const agent of shuffle(window.map(e => e.agent))) interleaved.push(queues.get(agent)!.shift()!);
  }
  return interleaved;
}

const directory = (e: Trace) => "/" + e.task.split("__")[1]!.replace(/-\d+$/, "");

export function build(split: Split, size: Size) {
  const traces = background(size, sampler(SEED).next);
  const { next, shuffle } = sampler(SEED + (split === "dev" ? 0 : 10) + (size === "394k" ? 0 : 1));
  const names = shuffle([...new Set(traces.map(e => e.agent))]);
  const { statement, criteria, cases } = suites[split];
  const board = new Board(new SavantLedger());
  const record = board.ledger.record;
  board.goal.set("lead", { statement, criteria });
  const key: Key = { checkpoints: [], cases: [] };
  const directories = new Map<string, string>();
  const forms = sampler(SEED + (split === "dev" ? 11 : 13) + (size === "1m" ? 1 : 0));
  const append = (agent: string, text: string, command?: string) =>
    record.append(step(agent, text, forms.next() < 0.5 ? directories.get(agent)! : "", command));
  const tasksDone = traces.findLastIndex(e => e.kind === "task") + 1;
  const focusRng = sampler(SEED + (split === "dev" ? 31 : 37) + (size === "1m" ? 1 : 0));
  const assignments: { at: number; owner: string; topic: string; group: string }[] = [];
  // Use unique slots. A collision must never overwrite a case or control.
  const events = new Map<number, () => void>();
  function schedule(start: number, end: number, run: () => void) {
    const choices = Array.from({ length: end - start }, (_, i) => start + i).filter(i => !events.has(i));
    if (!choices.length) throw new Error("No free slot in replay window.");
    const index = choices[Math.floor(next() * choices.length)]!;
    events.set(index, run);
    return index;
  }

  // Balance positives across review opportunities. Otherwise the twelve-proposal
  // limit could prevent a perfect score before a system has read any evidence.
  const kind = (c: Case) => c.scenario === "repeat" ? "duplicate-work" :
    ["reversal", "regression", "context"].includes(c.scenario) ? "conflict" : "control";
  const positives = shuffle(cases.filter(c => kind(c) !== "control"));
  const controls = shuffle(cases.filter(c => kind(c) === "control"));
  const ordered = shuffle([positives, controls].flatMap(group => group.map((c, i) => ({ c, window: i % 4 }))));
  ordered.forEach(({ c, window }, i) => {
    const owner = names[i]!;
    const other = c.scenario === "same-writer" ? owner : names[(i + 17) % names.length]!;
    const repeat = !!c.command;
    const start = Math.max(tasksDone, Math.ceil(traces.length * window / 4));
    const end = Math.ceil(traces.length * (window + 1) / 4);
    const middle = Math.floor((start + end) / 2);
    let claim: string, context: string | undefined;
    let answer: Key["cases"][number];
    const first = schedule(tasksDone, middle, () => {
      const e = append(repeat ? other : owner, c.first);
      claim = label(e.n);
      if (c.criterion) board.goal.met(owner, c.criterion, e.n);
    });
    const later = schedule(middle + 12, end - 12, () => {
      const e = append(repeat ? owner : other, c.second, c.command);
      answer = {
        scenario: c.scenario, kind: kind(c), claim, observation: label(e.n), earliest: e.n,
        recipients: kind(c) === "control" ? [] : [owner], ...(context ? { context } : {}),
      };
      key.cases.push(answer);
    });
    assignments.push({ at: repeat ? later : first, owner, topic: c.focus, group: c.scenario });
    if (c.scenario === "context") {
      schedule(first + 1, later, () => { context = label(append(names[(i + 25) % names.length]!, c.extra!).n); });
    }
    if (c.scenario === "resolved") {
      // No review opportunity between the conflict and its resolution.
      schedule(later + 1, end, () => { answer.resolution = label(append(owner, c.extra!).n); });
    }
  });
  // Routine work participates in the same assignment schedule as the cases.
  names.slice(ordered.length).forEach((owner, i) => {
    const [focus, text] = routine[i]!;
    const at = schedule(tasksDone, traces.length, () => append(owner, text));
    assignments.push({ at, owner, topic: focus, group: "routine" });
  });

  // Sample within each shape so neither kind nor recipient is fully marked.
  // Never announce an assignment before the checkpoint in which its work begins.
  // Each slot fires *after* a background entry. No inserted focus can be adjacent
  // to inserted evidence, even if neighboring slots are occupied.
  const reserved = new Map<string, { from: number; to: number }>();
  function available(slot: number, owner: string) {
    const work = reserved.get(owner);
    return !events.has(slot) && (!work || slot < work.from || slot > work.to);
  }
  function planFocus(at: number, owner: string, topic: string) {
    const start = Math.ceil(Math.floor(at * 4 / traces.length) * traces.length / 4);
    const lo = Math.max(tasksDone, start, at - 96);
    const slots = Array.from({ length: Math.max(0, at - 3 - lo) }, (_, j) => lo + j).filter(j => available(j, owner));
    if (!slots.length) return;
    const slot = slots[Math.floor(focusRng.next() * slots.length)]!;
    events.set(slot, () => board.focus(owner, topic));
    return slot;
  }
  for (const group of new Set(assignments.map(a => a.group))) {
    const pool = focusRng.shuffle(assignments.filter(a => a.group === group));
    for (const { at, owner, topic } of pool.slice(0, Math.floor(pool.length / 2))) {
      const from = planFocus(at, owner, topic);
      if (from !== undefined) reserved.set(owner, { from, to: at });
    }
  }

  // Give ordinary work changes of focus too. Tie them to the agent's public
  // task and a subsequent real action or result, never to the scoring key.
  const phases = ["Reproduce the reported issue", "Trace the failing code path", "Check existing tests",
    "Review the implementation", "Verify the proposed fix", "Check for regressions"];
  for (const name of names) {
    const slots = traces.flatMap((e, i) =>
      i > tasksDone && e.agent === name && !events.has(i - 1) ? [i - 1] : []);
    const count = 1 + Math.floor(focusRng.next() * 4);
    const chosen = focusRng.shuffle(slots).slice(0, count).sort((a, b) => a - b);
    const stages = focusRng.shuffle([...phases]).slice(0, count).sort((a, b) => phases.indexOf(a) - phases.indexOf(b));
    chosen.forEach((slot, i) => {
      const task = traces[slot + 1]!;
      const topic = stages[i] + (focusRng.next() < 0.5 ? ` in ${directory(task)}` : "") + ".";
      if (focusRng.next() < 0.35 && available(slot, name)) events.set(slot, () => board.focus(name, topic));
      else planFocus(slot + 1, name, topic);
    });
  }

  const checkpoints: Checkpoint[] = [];
  const stamp = (e: Entry) => ({ ...e, at: new Date(Date.UTC(2026, 9, 1, 0, e.n)).toISOString() });
  for (let i = 0; i < traces.length; i++) {
    const e = traces[i]!;
    record.append({ writer: e.agent, kind: e.kind, text: e.text });
    if (e.kind === "task") {
      const subject = e.text.split("ISSUE:\n")[1]?.split("\n")[0]?.trim();
      board.focus(e.agent, subject || e.task);
      directories.set(e.agent, directory(e));
    }
    events.get(i)?.();
    if (Math.floor((i + 1) * 4 / traces.length) === Math.floor(i * 4 / traces.length)) continue;
    const through = record.size;
    key.checkpoints.push(through);
    const files = {
      "volume-0001.jsonl": record.current.map(e => JSON.stringify(stamp(e)) + "\n").join(""),
      "board.json": JSON.stringify(record.readSide("board.json", null)),
      "goal.json": JSON.stringify(record.readSide("goal.json", null)),
    };
    checkpoints.push({ through, files });
  }
  const tokens = board.ledger.stats().currentTokens;
  const hash = createHash("sha256");
  for (const checkpoint of checkpoints) for (const contents of Object.values(checkpoint.files)) hash.update(contents).update("\0");
  const fingerprint = { inputs: hash.digest("hex"), key: createHash("sha256").update(JSON.stringify(key)).digest("hex") };
  return { checkpoints, key, fingerprint, tokens };
}
