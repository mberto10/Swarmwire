// The goal: what the group is working towards, and how anyone can tell that it is reached.
//
//   set(writer, { statement, criteria, constraints })   state the goal, or change it. It is written to the record as
//                                                       an entry of kind "goal"; a change replies to the goal before.
//   get()                                               the current goal, each criterion open or met, and the entries
//                                                       that may show an open criterion holds.
//   met(writer, criterion, evidence)                    say that a criterion is met, naming the entry that shows it.
//   reopen(writer, criterion, reason)                   take that back.
//
// The record keeps every goal that was ever set. Which one is current, and which criteria are met, is kept by code
// in goal.json beside the volumes: no model decides what the goal is or that it is reached.
//
// The goal is given to Savant with the question of an `ask`, in the last message of the request. That message is
// never read from the cache, so a changed goal costs nothing, and the goal is still seen after the volume holding
// its entry has closed. It must not go into the first message: that would make Savant read the whole record anew.
//
// The board treats each open criterion as a standing question (src/board.ts): every new entry is checked against
// it, and entries that pass both checks are kept as possible evidence. Snap also flags entries that are close, so
// evidence only proposes: a criterion is met when someone writes so, as a reply to the entry that shows it.
//
// set, met and reopen each read the goal, write their entry and write goal.json under one lock. Two agents who say
// the same criterion is met at the same moment get one entry and one error, not two entries of which one counts.
import type { SavantLedger } from "./ledger.ts";
import { label, parseLabel, type Entry, type LedgerRecord, type NewEntry } from "./record.ts";

const FILE = "goal.json";
/** Entries of these kinds are sent to every agent that has stated a focus. No model decides that. */
export const GOAL_KINDS: readonly string[] = ["goal", "goal-met", "goal-reopened"];

interface StoredCriterion {
  text: string;
  /** Only entries after this one are checked against the criterion. */
  since: number;
  evidence: { n: number; probability: number }[];
  /** `n`: the entry that says it is met. `evidence`: the entry that shows it. */
  met?: { n: number; evidence: number };
}
export interface StoredGoal { n: number; statement: string; constraints: string[]; criteria: StoredCriterion[] }

export interface NewGoal {
  /** What the group is to reach, in a sentence or two. */
  statement: string;
  /** The goal is reached when all of these hold. Each should be something an entry can show. */
  criteria?: string[];
  /** Limits the work has to stay within. */
  constraints?: string[];
}
export interface Criterion {
  /** From 1, in the order the goal lists them. */
  number: number;
  text: string;
  met?: { label: string; entry: Entry; evidence: { label: string; entry: Entry } };
  /** Entries that may show this holds, in the order they were written. Empty once the criterion is met. */
  evidence: { label: string; entry: Entry; probability: number }[];
}
export interface GoalView {
  label: string;
  entry: Entry;
  statement: string;
  constraints: string[];
  criteria: Criterion[];
  /** True when the goal has criteria and every one is met. */
  reached: boolean;
}

/** The current goal as stored. Call it inside `record.locked`. */
export function readGoal(record: LedgerRecord): StoredGoal | null {
  return record.readSide<StoredGoal | null>(FILE, null);
}

/** The criteria that are still open, for the board's routing. Call it inside `record.locked`. */
export function openCriteria(record: LedgerRecord): { goal: number; index: number; text: string; since: number }[] {
  const g = readGoal(record);
  return g ? g.criteria.flatMap((c, index) => (c.met ? [] : [{ goal: g.n, index, text: c.text, since: c.since }])) : [];
}

/**
 * Keep entries as possible evidence for open criteria. Call it inside `record.locked`. A criterion keeps at most
 * `most` entries, those with the highest probability. If the goal was replaced while the entries were routed, the
 * evidence is kept for a criterion the new goal words the same, and dropped for the others; so is evidence for a
 * criterion that was met meanwhile, or that was opened again after the entry was written.
 */
export function addEvidence(record: LedgerRecord, found: readonly { goal: number; index: number; text: string; n: number; probability: number }[], most = 50): void {
  if (!found.length) return;
  const g = readGoal(record);
  if (!g) return;
  let changed = false;
  for (const f of found) {
    const c = g.n === f.goal ? g.criteria[f.index] : g.criteria.find((x) => x.text === f.text);
    if (!c || c.text !== f.text || c.met || f.n <= c.since || c.evidence.some((x) => x.n === f.n)) continue;
    c.evidence.push({ n: f.n, probability: f.probability });
    if (c.evidence.length > most) c.evidence.splice(c.evidence.reduce((low, x, i, all) => (x.probability < all[low]!.probability ? i : low), 0), 1);
    c.evidence.sort((a, b) => a.n - b.n);
    changed = true;
  }
  if (changed) record.writeSide(FILE, g);
}

/** The goal as its entry states it. */
function entryText(statement: string, criteria: readonly string[], constraints: readonly string[]): string {
  return [
    `Goal: ${statement}`,
    ...(criteria.length ? ["Done when:", ...criteria.map((c, i) => `${i + 1}. ${c}`)] : []),
    ...(constraints.length ? ["Within these limits:", ...constraints.map((c) => `- ${c}`)] : []),
  ].join("\n");
}

/** The goal and the state of each criterion, as a model or an agent is told it. */
export function goalText(g: StoredGoal, options: { evidence?: boolean } = {}): string {
  const state = (c: StoredCriterion) => c.met
    ? `met (${label(c.met.n)} says so, shown by ${label(c.met.evidence)})`
    : `open${options.evidence && c.evidence.length ? `; may be shown by ${c.evidence.map((e) => label(e.n)).join(", ")}` : ""}`;
  return [
    `The group's goal, as entry ${label(g.n)} states it: ${g.statement}`,
    ...(g.criteria.length ? ["It is reached when all of these hold:", ...g.criteria.map((c, i) => `${i + 1}. ${c.text} [${state(c)}]`)] : []),
    ...(g.constraints.length ? ["Within these limits:", ...g.constraints.map((c) => `- ${c}`)] : []),
  ].join("\n");
}

const clean = (list: readonly string[] | undefined) => (list ?? []).map((x) => String(x).trim()).filter(Boolean);

/** An entry of these kinds says what someone works on, asks, or what the goal is: it cannot show that a criterion holds. */
const SHOWS_NOTHING: readonly string[] = [...GOAL_KINDS, "focus", "question"];

export class Goal {
  constructor(readonly ledger: SavantLedger) {}
  private get record() { return this.ledger.record; }
  private stored(): StoredGoal | null { return this.record.locked(() => readGoal(this.record)); }
  /**
   * Read the goal, write an entry and write the goal back, as one step under the lock. Entries of the goal's kinds
   * are written here only; `ledger.append` refuses them, so no one else can write one. `fn` gets the goal as it is
   * now and appends with `write`; what it throws leaves record and goal as they were.
   */
  private change<T>(fn: (now: StoredGoal | null, write: (input: NewEntry) => Entry) => { goal: StoredGoal; out: T }): T {
    // ledger.append starts the next volume when the current one is full; these entries do not go through it.
    const s = this.ledger.stats();
    if (s.currentTokens >= s.volumeTokens) this.record.startVolume();
    return this.record.locked(() => { const { goal, out } = fn(readGoal(this.record), (input) => this.record.appendHeld(input)); this.record.writeSide(FILE, goal); return out; });
  }

  /**
   * State the goal, or change it. A criterion that is worded as before keeps its state and its evidence; a new or
   * reworded one starts open, and only entries written from now on are checked against it. If two agents set a goal
   * at the same moment, the later one replies to the earlier and stands.
   */
  set(writer: string, input: NewGoal): GoalView {
    const statement = String(input.statement ?? "").trim();
    if (!statement) throw new Error("A goal needs a statement.");
    const criteria = clean(input.criteria), constraints = clean(input.constraints);
    if (new Set(criteria).size !== criteria.length) throw new Error("Two criteria are worded the same.");
    return this.view(this.change((now, write) => {
      const e = write({ writer, kind: "goal", text: entryText(statement, criteria, constraints), ...(now ? { replyTo: now.n } : {}) });
      const goal: StoredGoal = { n: e.n, statement, constraints, criteria: criteria.map((text) => now?.criteria.find((c) => c.text === text) ?? { text, since: e.n, evidence: [] }) };
      return { goal, out: goal };
    }))!;
  }

  /** The current goal, or null when none was set. */
  get(): GoalView | null { return this.view(this.stored()); }

  private view(g: StoredGoal | null): GoalView | null {
    const entry = g ? this.record.get(g.n) : undefined;
    if (!g || !entry) return null;
    const at = (n: number) => { const e = this.record.get(n); return e ? { label: label(n), entry: e } : null; };
    const criteria = g.criteria.map((c, i): Criterion => {
      const said = c.met ? at(c.met.n) : null, shown = c.met ? at(c.met.evidence) : null;
      return {
        number: i + 1,
        text: c.text,
        ...(said && shown ? { met: { ...said, evidence: shown } } : {}),
        evidence: c.met ? [] : c.evidence.flatMap((x) => { const e = at(x.n); return e ? [{ ...e, probability: x.probability }] : []; }),
      };
    });
    return { label: label(g.n), entry, statement: g.statement, constraints: g.constraints, criteria, reached: criteria.length > 0 && criteria.every((c) => c.met) };
  }

  /** The goal as text: for an agent with `evidence: true`, which also names the entries that may show an open criterion holds. */
  text(options: { evidence?: boolean } = {}): string | null {
    const g = this.stored();
    return g ? goalText(g, options) : null;
  }

  private criterion(goal: StoredGoal | null, number: number): { goal: StoredGoal; c: StoredCriterion } {
    if (!goal) throw new Error("No goal is set.");
    const c = goal.criteria[number - 1];
    if (!Number.isInteger(number) || !c) throw new Error(`The goal has no criterion ${number}; it has ${goal.criteria.length}.`);
    return { goal, c };
  }

  /**
   * Say that a criterion is met, naming the entry that shows it. This is written to the record as a reply to that
   * entry, so the claim has a writer and an address like everything else.
   *
   * The entry must be one that can show something: not a goal, a focus or a question. And it must have been written
   * after the criterion was set or last opened again: a criterion is opened again because what showed it no longer
   * holds, and the board, too, checks only later entries against it. If an older result still holds, write it again.
   */
  met(writer: string, criterion: number, evidence: string | number, note?: string): Entry {
    return this.change((now, write) => {
      const { goal, c } = this.criterion(now, criterion);
      if (c.met) throw new Error(`Criterion ${criterion} is already marked as met, by ${label(c.met.n)}.`);
      const n = typeof evidence === "number" ? evidence : parseLabel(evidence);
      const shown = n === null ? undefined : this.record.get(n);
      if (!shown) throw new Error(`There is no entry ${String(evidence)} to show it.`);
      if (SHOWS_NOTHING.includes(shown.kind)) throw new Error(`${label(shown.n)} is a ${shown.kind} entry: it cannot show that a criterion holds. Name the entry with the result.`);
      if (shown.n <= c.since) throw new Error(`${label(shown.n)} was written before criterion ${criterion} was set or opened again (${label(c.since)}): name an entry written after that, or write the result again.`);
      const e = write({ writer, kind: "goal-met", text: `Criterion ${criterion} of the goal ${label(goal.n)} is met: ${c.text}\nShown by ${label(shown.n)}.${note?.trim() ? `\n${note.trim()}` : ""}`, replyTo: shown.n });
      c.met = { n: e.n, evidence: shown.n };
      return { goal, out: e };
    });
  }

  /** Take back that a criterion is met. Only entries written from now on are checked against it again. */
  reopen(writer: string, criterion: number, reason: string): Entry {
    return this.change((now, write) => {
      const { goal, c } = this.criterion(now, criterion);
      if (!c.met) throw new Error(`Criterion ${criterion} is open.`);
      if (!reason?.trim()) throw new Error("Say why it is open again.");
      const e = write({ writer, kind: "goal-reopened", text: `Criterion ${criterion} of the goal ${label(goal.n)} is open again: ${c.text}\n${reason.trim()}`, replyTo: c.met.n });
      delete c.met;
      c.since = e.n;
      c.evidence = [];
      return { goal, out: e };
    });
  }
}
