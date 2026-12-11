// The ledger: append entries, ask it for places, get the entries back word for word.
//
//   recall(question)
//     1. Savant reads the current volume (from its cache, but for the newest entries) and names up to three labels.
//     2. Volumes Savant no longer holds are scanned by Snap.
//     3. Snap gives each named entry the probability that it answers the question; entries under the bar are dropped.
//     4. Code returns the entries that are left, as they were written. No model writes any part of the answer.
import { askMessages, CHARS_PER_TOKEN, estimateTokens, messages } from "./context.ts";
import { goalText, readGoal } from "./goal.ts";
import { label, LedgerRecord, parseLabel, render, type Entry, type NewEntry } from "./record.ts";
import { point, read, type SavantOptions } from "./savant.ts";
import { Scheduler, type Limits } from "./scheduler.ts";
import { gate, scan, type SnapOptions } from "./snap.ts";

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
  /** Entries in closed volumes, which Savant did not read for this answer. */
  entriesNotRead: number;
  /** The label of the goal entry Savant was told with the question; absent when no goal is set. */
  goal?: string;
  savant: { inputTokens: number; cachedTokens: number; seconds: number };
}

export class SavantLedger {
  readonly record: LedgerRecord;
  private readonly scheduler: Scheduler;
  /** The size of the current volume as the model reads it, counted up to entry `countedTo` of the volume starting at `countedFrom`. */
  private counted = { from: 0, to: 0, chars: 0 };

  constructor(private readonly options: LedgerOptions = {}) {
    this.record = new LedgerRecord(options.dir);
    this.scheduler = new Scheduler(options.limits);
  }

  /** Characters of the current volume, including what other processes have appended. */
  private currentChars(): number {
    const current = this.record.current;
    const first = current[0]?.n ?? 0;
    if (first !== this.counted.from) this.counted = { from: first, to: 0, chars: 0 };
    for (let i = this.counted.to; i < current.length; i++) this.counted.chars += render(current[i]!, this.options.maxEntryChars).length + 2;
    this.counted.to = current.length;
    return this.counted.chars;
  }

  /** Append an entry. It gets the next number; nothing already written changes. */
  append(input: NewEntry): Entry {
    if (this.currentChars() / CHARS_PER_TOKEN >= (this.options.volumeTokens ?? VOLUME_TOKENS)) this.record.startVolume();
    return this.record.append(input);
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

  /** Ask the record for the entries that answer a question. */
  async recall(question: string): Promise<Recall> {
    const t0 = Date.now();
    const out: Recall = { question, found: false, entries: [], dropped: [], scannedVolumes: 0, seconds: 0 };
    const candidates: { entry: Entry; from: "savant" | "scan" }[] = [];
    const current = this.record.current;
    const older = this.options.scanOlder === false ? [] : this.record.older.filter((v) => v.length);

    const [pointed, scanned] = await Promise.all([
      current.length ? (async () => { const msgs = messages(current, question, this.options); return this.scheduler.run(estimateTokens(msgs), () => point(msgs, this.options.savant)); })() : null,
      Promise.all(older.map((v) => scan([question], v, this.options.snap))),
    ]);
    if (pointed) {
      out.savant = { inputTokens: pointed.inputTokens, cachedTokens: pointed.cachedTokens, seconds: pointed.seconds };
      for (const x of pointed.unreadable) out.dropped.push({ label: x, from: "savant", why: "not a label" });
      for (const n of pointed.named) {
        const entry = current[n - current[0]!.n];
        if (entry && entry.n === n) candidates.push({ entry, from: "savant" });
        else out.dropped.push({ label: label(n), from: "savant", why: "no such entry in the volume Savant read" });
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
    out.found = out.entries.length > 0;
    out.seconds = (Date.now() - t0) / 1000;
    return out;
  }

  /**
   * Ask a question that needs many entries read together: which agents, how many, what happened overall.
   * Savant reads the whole current volume and answers in its own words, naming the entries it relied on.
   * Use recall when you want the entries themselves.
   */
  async ask(question: string): Promise<Reading> {
    const current = this.record.current;
    const notRead = this.record.size - current.length;
    if (!current.length) return { question, answer: "The record is empty.", enough: false, restsOn: [], dropped: [], entriesNotRead: notRead, savant: { inputTokens: 0, cachedTokens: 0, seconds: 0 } };
    const goal = this.options.goalInAsk === false ? null : this.record.locked(() => readGoal(this.record));
    const msgs = askMessages(current, question, { ...this.options, ...(goal ? { goal: goalText(goal) } : {}) });
    const r = await this.scheduler.run(estimateTokens(msgs), () => read(msgs, this.options.savant));
    const restsOn: Reading["restsOn"] = [];
    const dropped = [...r.unreadable];
    for (const n of r.named) {
      const entry = current[n - current[0]!.n];
      if (entry && entry.n === n) restsOn.push({ label: label(n), entry }); else dropped.push(label(n));
    }
    return { question, answer: r.answer, enough: r.enough, restsOn, dropped, entriesNotRead: notRead, ...(goal ? { goal: label(goal.n) } : {}), savant: { inputTokens: r.inputTokens, cachedTokens: r.cachedTokens, seconds: r.seconds } };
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
    if (which !== "ask") { const msgs = messages(current, "Which entry is the first of the record?", this.options); const p = await this.scheduler.run(estimateTokens(msgs), () => point(msgs, this.options.savant)); out.push({ inputTokens: p.inputTokens, cachedTokens: p.cachedTokens, seconds: p.seconds }); }
    if (which !== "recall") { const msgs = askMessages(current, "Which entry is the first of the record?", this.options); const r = await this.scheduler.run(estimateTokens(msgs), () => read(msgs, this.options.savant)); out.push({ inputTokens: r.inputTokens, cachedTokens: r.cachedTokens, seconds: r.seconds }); }
    return out;
  }

  stats(): { entries: number; volumes: number; currentEntries: number; currentTokens: number; volumeTokens: number } {
    return { entries: this.record.size, volumes: this.record.older.length + 1, currentEntries: this.record.current.length, currentTokens: Math.round(this.currentChars() / CHARS_PER_TOKEN), volumeTokens: this.options.volumeTokens ?? VOLUME_TOKENS };
  }
}
