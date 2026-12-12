// The ledger: append entries, ask it for places, get the entries back word for word.
//
//   recall(question)
//     1. Savant reads the current volume (from its cache, but for the newest entries) and names up to three labels.
//     2. Volumes Savant no longer holds are scanned by Snap.
//     3. Snap gives each named entry the probability that it answers the question; entries under the bar are dropped.
//     4. Code returns the entries that are left, as they were written. No model writes any part of the answer.
//
//   ask(question)
//     Savant reads the record and answers in its own words, naming the entries the answer rests on. Code returns
//     those entries beside the answer. With closed volumes, each volume is asked separately and a last small
//     request combines the answers.
//
// Every request to Savant, and every new attempt of one, goes through the scheduler.
import { askMessages, CHARS_PER_TOKEN, combineMessages, estimateTokens, messages, type Message } from "./context.ts";
import { GOAL_KINDS, goalText, readGoal } from "./goal.ts";
import { label, LedgerRecord, parseLabel, render, sizeOption, type Entry, type NewEntry } from "./record.ts";
import { checkReview, reviewMessages, type ReviewOptions } from "./review.ts";
import { point, read, SavantError, type SavantOptions } from "./savant.ts";
import { Scheduler, type Limits } from "./scheduler.ts";
import { gate, scan, type Reader, type SnapOptions } from "./snap.ts";

export interface LedgerOptions {
  /** Where the record is kept. Without it the record lives in memory only. */
  dir?: string;
  /** One sentence telling Savant what the record is, such as "This is the record of a group of coding agents: every action and every result, in order." */
  describe?: string;
  /**
   * A volume is closed when it passes this many tokens (default 1,000,000). Up to there both recall and ask held in
   * our tests; at 2M ask fell from 13 to 9 of 14. Smaller is faster and allows more requests a minute: 400,000 gave
   * a recall in about 12 s against 26 s, and eleven requests a minute against four.
   */
  volumeTokens?: number;
  /** Entries whose probability of answering the question is below this are dropped (default 0.3). false: no gate. */
  gateAt?: number | false;
  /** Search closed volumes with Snap (default true). */
  scanOlder?: boolean;
  /** Tell Savant the group's goal, if one is set, with the question of an ask (default true). A recall is never told it. */
  goalInAsk?: boolean;
  sealChars?: number;
  maxEntryChars?: number;
  /** Tell Savant that entries are data, not instructions (default true). */
  guard?: boolean;
  savant?: SavantOptions;
  snap?: SnapOptions;
  limits?: Limits;
}

export const VOLUME_TOKENS = 1_000_000;

export interface Recalled {
  label: string;
  entry: Entry;
  /** The gate's probability that this entry answers the question; null when the gate is off. */
  probability: number | null;
  /** Who named it: Savant on the current volume, or Snap's scan of a closed one. */
  from: "savant" | "scan";
}
export interface Recall {
  question: string;
  found: boolean;
  entries: Recalled[];
  /** What was named and not returned, with the reason. */
  dropped: { label: string; from: "savant" | "scan"; why: string }[];
  /** How Savant's request went; absent when the current volume is empty. */
  savant?: { inputTokens: number; cachedTokens: number; seconds: number };
  scannedVolumes: number;
  seconds: number;
}

/** Savant's reading of the record. Unlike a recall, the answer is a model's words, not the record's. */
export interface Reading {
  question: string;
  /** Savant's answer. Treat it as a reading to check, not as a quote: in our test 12 of 14 such answers were exactly right, and the two wrong ones looked just as sure. */
  answer: string;
  /** False when Savant says the record does not hold enough to answer. */
  enough: boolean;
  /** The entries Savant says the answer rests on, as they were written. */
  restsOn: { label: string; entry: Entry }[];
  /** Labels Savant gave that are not entries of the volume it read. */
  dropped: string[];
  /** Entries that were not read for this answer (0 unless `ask` was told to read the current volume only). */
  entriesNotRead: number;
  /** How many volumes were read. With more than one, each was asked separately and the answers were combined. */
  volumesRead: number;
  /** The label of the goal entry Savant was told with the question; absent when no goal is set. */
  goal?: string;
  savant: { inputTokens: number; cachedTokens: number; seconds: number };
}

export class SavantLedger {
  readonly record: LedgerRecord;
  /** Shared with boards that do not supply their own Snap configuration. */
  get snapOptions(): Readonly<SnapOptions> | undefined { return this.options.snap; }
  private readonly scheduler: Scheduler;
  /** Count the first `to` entries of a volume once. Their frozen objects are shared by all its snapshots. */
  private counted: { first?: Entry; to: number; chars: number } = { to: 0, chars: 0 };

  constructor(private readonly options: LedgerOptions = {}) {
    sizeOption("volumeTokens", options.volumeTokens); sizeOption("sealChars", options.sealChars); sizeOption("maxEntryChars", options.maxEntryChars);
    this.record = new LedgerRecord(options.dir);
    this.scheduler = new Scheduler(options.limits);
  }

  /** Characters of the current volume, including what other processes have appended. */
  private currentChars(current: readonly Entry[] = this.record.current): number {
    if (current[0] !== this.counted.first || current.length < this.counted.to) this.counted = { first: current[0], to: 0, chars: 0 };
    for (let i = this.counted.to; i < current.length; i++) this.counted.chars += render(current[i]!, this.options.maxEntryChars).length + 2;
    this.counted.to = current.length;
    return this.counted.chars;
  }

  /** Ordinary, board and goal writes check the same unrounded size under the record's lock. */
  readonly volumePolicy = Object.freeze({
    newVolumeIf: (current: readonly Entry[]) => this.currentChars(current) / CHARS_PER_TOKEN >= (this.options.volumeTokens ?? VOLUME_TOKENS),
  });

  /** Append an entry. It gets the next number; nothing already written changes. */
  append(input: NewEntry): Entry {
    if (GOAL_KINDS.includes(input.kind)) throw new Error(`Entries of kind "${input.kind}" are written by the goal: use board.goal.`);
    return this.record.append(input, this.volumePolicy);
  }

  /** Savant's options for one request: each attempt, the first and any after it, takes its turn in the scheduler and is counted there. */
  private through(msgs: readonly Message[], signal?: AbortSignal): SavantOptions {
    const tokens = estimateTokens(msgs);
    return { ...this.options.savant, schedule: (send) => this.scheduler.run(tokens, send, signal) };
  }

  /** Read the board's frozen volume under the same prefix, limits and retry policy as recall. */
  reviewVolume(entries: readonly Entry[], readers: readonly Reader[], goal?: string, snap?: SnapOptions,
    previousThrough?: string, options: ReviewOptions = {}) {
    const msgs = reviewMessages(entries, readers, { ...this.options, goal }, previousThrough, options);
    return checkReview(entries, readers, msgs, this.through(msgs, options.signal), snap ?? this.options.snap ?? {}, this.options.maxEntryChars, options);
  }

  /** The entry with this label or number, exactly as it was written. */
  get(labelOrNumber: string | number): Entry | undefined {
    const n = typeof labelOrNumber === "number" ? labelOrNumber : parseLabel(labelOrNumber);
    return n === null ? undefined : this.record.get(n);
  }

  /** The whole exchange an entry belongs to: the entry it goes back to and every reply, in order. */
  thread(labelOrNumber: string | number): Entry[] {
    const n = typeof labelOrNumber === "number" ? labelOrNumber : parseLabel(labelOrNumber);
    return n === null ? [] : this.record.thread(n);
  }

  /** Ask for entries that answer a question. Board reads require a resolvable source when Savant claims a hit.
   * Interactive reads keep the rejected labels in `dropped` for inspection. */
  async recall(question: string, options: { requireValidSource?: boolean } = {}): Promise<Recall> {
    const t0 = Date.now();
    const out: Recall = { question, found: false, entries: [], dropped: [], scannedVolumes: 0, seconds: 0 };
    const candidates: { entry: Entry; from: "savant" | "scan" }[] = [];
    // The volumes as they are now. Entries appended while Savant reads are not in the request, and a label it names is looked up among what it was sent.
    const now = this.record.snapshot();
    const current = now.current;
    const older = this.options.scanOlder === false ? [] : now.older.filter((v) => v.length);

    const [pointed, scanned] = await Promise.all([
      current.length ? (async () => { const msgs = messages(current, question, this.options); return point(msgs, this.through(msgs)); })() : null,
      Promise.all(older.map((v) => scan([question], v, this.options.snap))),
    ]);
    if (pointed) {
      out.savant = { inputTokens: pointed.inputTokens, cachedTokens: pointed.cachedTokens, seconds: pointed.seconds };
      for (const x of pointed.unreadable) out.dropped.push({ label: x, from: "savant", why: "not a label" });
      for (const n of pointed.named) {
        const entry = current.find((e) => e.n === n);
        if (entry) candidates.push({ entry, from: "savant" });
        else out.dropped.push({ label: label(n), from: "savant", why: "no such entry in the volume Savant read" });
      }
      // A scan of unrelated older volumes cannot validate a claim about this volume.
      if (options.requireValidSource && !candidates.length && (pointed.named.length || pointed.unreadable.length)) {
        throw new SavantError("Savant claimed a match but named no valid source. Retry the recall.");
      }
    }
    out.scannedVolumes = older.length;
    for (const c of scanned.flatMap((s) => s[0] ?? []).sort((a, b) => b.probability - a.probability).slice(0, 3)) {
      const entry = this.record.get(c.n);
      if (entry) candidates.push({ entry, from: "scan" });
    }

    const bar = this.options.gateAt ?? 0.3;
    const probabilities = bar === false || !candidates.length ? null : await gate(question, candidates.map((c) => c.entry), this.options.snap);
    candidates.forEach((c, i) => {
      const p = probabilities ? probabilities[i]! : null;
      if (p !== null && bar !== false && p < bar) out.dropped.push({ label: label(c.entry.n), from: c.from, why: `the gate gave it ${p.toFixed(2)}, under ${bar}` });
      else out.entries.push({ label: label(c.entry.n), entry: c.entry, probability: p, from: c.from });
    });
    // Best first by the gate's probability. Savant reads only the current volume, so when the answer lies in a closed
    // one it names the nearest thing it can see; ordering by source put those ahead of the right entry from the scan
    // (first entry right for 12 of 20 questions across three volumes; by probability, 15).
    if (probabilities) out.entries.sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0));
    out.found = out.entries.length > 0;
    out.seconds = (Date.now() - t0) / 1000;
    return out;
  }

  /**
   * Ask a question that needs many entries read together: which agents, how many, what happened overall.
   * Savant reads the record and answers in its own words, naming the entries it relied on. When the record has
   * closed volumes, each volume is asked separately (a closed volume never changes, so it stays in the cache for as
   * long as it is asked) and a last small request combines the answers. `currentOnly`: read the current volume only.
   * Use recall when you want the entries themselves.
   */
  async ask(question: string, options: { currentOnly?: boolean } = {}): Promise<Reading> {
    // What is read is the record as it is now: a label is looked up in the volume Savant was shown, not in one that has grown since.
    const now = this.record.snapshot();
    const volumes = (options.currentOnly ? [now.current] : [...now.older, now.current]).filter((v) => v.length);
    const notRead = [...now.older, now.current].reduce((n, v) => n + v.length, 0) - volumes.reduce((n, v) => n + v.length, 0);
    if (!volumes.length) return { question, answer: notRead ? `The current volume is empty. The ${notRead} entries of the record are in closed volumes, which were not read.` : "The record is empty.", enough: false, restsOn: [], dropped: [], entriesNotRead: notRead, volumesRead: 0, savant: { inputTokens: 0, cachedTokens: 0, seconds: 0 } };
    const goal = this.options.goalInAsk === false ? null : this.record.locked(() => readGoal(this.record));
    const context = { ...this.options, ...(goal ? { goal: goalText(goal) } : {}) };
    const t0 = Date.now();
    const parts = await Promise.all(volumes.map((v, i) => {
      const msgs = askMessages(v, question, context, volumes.length > 1 ? { index: i + 1, of: volumes.length } : undefined);
      return read(msgs, this.through(msgs));
    }));
    let answer = parts[0]!.answer, enough = parts[0]!.enough;
    let inputTokens = parts.reduce((n, p) => n + p.inputTokens, 0), cachedTokens = parts.reduce((n, p) => n + p.cachedTokens, 0);
    if (parts.length > 1) {
      const msgs = combineMessages(question, parts, context);
      const whole = await read(msgs, this.through(msgs));
      answer = whole.answer; enough = whole.enough; inputTokens += whole.inputTokens; cachedTokens += whole.cachedTokens;
    }
    const restsOn: Reading["restsOn"] = [];
    const dropped: string[] = [];
    parts.forEach((p, i) => {
      const v = volumes[i]!;
      dropped.push(...p.unreadable);
      for (const n of p.named) {
        const entry = v.find((e) => e.n === n);
        if (entry) restsOn.push({ label: label(n), entry }); else dropped.push(label(n));
      }
    });
    return { question, answer, enough, restsOn, dropped, entriesNotRead: notRead, volumesRead: volumes.length, ...(goal ? { goal: label(goal.n) } : {}), savant: { inputTokens, cachedTokens, seconds: (Date.now() - t0) / 1000 } };
  }

  /**
   * Read the current volume so that it is in Savant's cache (the cache is dropped after some minutes without a
   * request). Savant keeps one cache per reasoning effort, and recall and ask use different efforts, so each is
   * warmed by its own read; pass "recall" or "ask" to warm only one.
   */
  async warm(which: "both" | "recall" | "ask" = "both"): Promise<{ inputTokens: number; cachedTokens: number; seconds: number }[]> {
    const current = this.record.current;
    if (!current.length) return [];
    const out = [];
    if (which !== "ask") { const msgs = messages(current, "Which entry is the first of the record?", this.options); const p = await point(msgs, this.through(msgs)); out.push({ inputTokens: p.inputTokens, cachedTokens: p.cachedTokens, seconds: p.seconds }); }
    if (which !== "recall") { const msgs = askMessages(current, "Which entry is the first of the record?", this.options); const r = await read(msgs, this.through(msgs)); out.push({ inputTokens: r.inputTokens, cachedTokens: r.cachedTokens, seconds: r.seconds }); }
    return out;
  }

  /** `damaged`: lines in the volumes that are not entries (a writer died in the middle of one, or a file was edited). They are passed over; 0 in a sound record. */
  stats(): { entries: number; volumes: number; currentEntries: number; currentTokens: number; volumeTokens: number; damaged: number } {
    const now = this.record.snapshot();
    return { entries: this.record.size, volumes: now.older.length + 1, currentEntries: now.current.length, currentTokens: Math.round(this.currentChars(now.current) / CHARS_PER_TOKEN), volumeTokens: this.options.volumeTokens ?? VOLUME_TOKENS, damaged: this.record.damaged };
  }
}
