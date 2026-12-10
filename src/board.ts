// The board: the record as a place where agents keep each other up to date without reading everything.
//
//   focus(agent, text)      say what you are working on. It is written to the record, so it is also a claim
//                           others can find ("is anyone already on this?").
//   watch(agent, question)  a standing question. If the record already answers it, you get the entries now.
//                           If not, it stays open, and entries that may answer it are put in your inbox.
//   close(agent, label)     you have your answer: stop sending entries for this question.
//   inbox(agent)            the new entries that concern your work, and the answers to your open questions.
//
// Looking forward and looking back are done by different models. Forward: each new entry goes to Snap once (below).
// Back: when an agent states its focus, Savant is asked once which entries already in the record concern that work,
// so an agent that joins late still hears what was found before it came.
//
// Behind it: each new entry goes to Snap once, with one yes/no per agent ("would they want to know?") and one per
// open question ("does this answer it?"), up to 128 decisions in the request. The cheap model reads everything so
// that the working agents read only what is theirs.
//
// An entry that Snap says answers a question is checked a second time (the ledger's gate) before it is sent, and
// the question stays open: in our test the first entry Snap flagged was the right one for only 7 of 20 questions,
// while a right entry was among the first five sent for 18 of 20. After five the question is paused.
import type { SavantLedger, Recalled } from "./ledger.ts";
import { label, type Entry } from "./record.ts";
import { gate, route, type SnapOptions } from "./snap.ts";

interface State {
  /** Entries up to this number have been routed (or claimed for routing by some process). */
  routedTo: number;
  focus: Record<string, { text: string; n: number; lookedBack?: true }>;
  questions: { n: number; agent: string; text: string; sent: number; closed?: true }[];
  inbox: Record<string, Delivery[]>;
}
interface Delivery { n: number; why: "focus" | "answer"; question?: number; probability: number }
const EMPTY: State = { routedTo: 0, focus: {}, questions: [], inbox: {} };
const FILE = "board.json";

export interface BoardOptions {
  /** An entry is put in an agent's inbox when Snap's probability that they want it is at least this (default 0.5). */
  concernsAt?: number;
  /** An entry is sent as a possible answer when both of Snap's checks give it at least this (default 0.5). */
  answersAt?: number;
  /** A question is paused after this many possible answers were sent (default 5). */
  maxAnswers?: number;
  snap?: SnapOptions;
  parallel?: number;
}
export interface InboxItem { label: string; entry: Entry; why: "concerns your work" | "may answer your question"; question?: string; questionLabel?: string; probability: number }
export interface Watch { answered: boolean; entries: Recalled[]; question?: string }

export class Board {
  constructor(readonly ledger: SavantLedger, private readonly options: BoardOptions = {}) {}
  private get record() { return this.ledger.record; }
  private update<T>(fn: (s: State) => T): T {
    return this.record.locked(() => { const s = this.record.readSide<State>(FILE, structuredClone(EMPTY)); const out = fn(s); this.record.writeSide(FILE, s); return out; });
  }

  /** Say what you are working on. Replaces what you said before. */
  focus(agent: string, text: string): Entry {
    const e = this.ledger.append({ writer: agent, kind: "focus", text });
    this.update((s) => { s.focus[agent] = { text, n: e.n }; });
    return e;
  }

  /** Ask a question that may be answered later. Looks in the record first. */
  async watch(agent: string, question: string): Promise<Watch> {
    const found = await this.ledger.recall(question);
    if (found.found) return { answered: true, entries: found.entries };
    const e = this.ledger.append({ writer: agent, kind: "question", text: question });
    this.update((s) => { s.questions.push({ n: e.n, agent, text: question, sent: 0 }); });
    return { answered: false, entries: [], question: label(e.n) };
  }

  /** Treat everything written so far as already routed: use it when the board is put on a record that has a history. */
  catchUp(): number {
    return this.update((s) => { s.routedTo = Math.max(s.routedTo, this.record.size); return s.routedTo; });
  }

  /** Stop sending entries for a question you asked. Give the label watch returned. */
  close(agent: string, questionLabel: string): boolean {
    return this.update((s) => { const q = s.questions.find((x) => label(x.n) === questionLabel.trim() && x.agent === agent); if (!q || q.closed) return false; q.closed = true; return true; });
  }

  /** Send every entry that has not been routed yet through Snap. Returns how many were routed. */
  async route(): Promise<{ routed: number; decisions: number }> {
    // Claim the range first, so two processes do not route the same entries.
    const claim = this.update((s) => { const from = s.routedTo + 1, to = this.record.size; s.routedTo = Math.max(s.routedTo, to); return { from, to, focus: { ...s.focus }, questions: s.questions.filter((q) => !q.closed && q.sent < (this.options.maxAnswers ?? 5)) }; });
    if (claim.to < claim.from) return { routed: 0, decisions: 0 };
    const pending: Entry[] = [];
    for (let n = claim.from; n <= claim.to; n++) { const e = this.record.get(n); if (e) pending.push(e); }
    const deliveries: { agent: string; d: Delivery }[] = [];
    let decisions = 0, next = 0;
    const concernsAt = this.options.concernsAt ?? 0.5, answersAt = this.options.answersAt ?? 0.5;
    await Promise.all(Array.from({ length: this.options.parallel ?? 8 }, async () => {
      for (let i; (i = next++) < pending.length; ) {
        const e = pending[i]!;
        // Nobody is told about their own entry; a focus or a question is not an answer to a question.
        const readers = Object.entries(claim.focus).filter(([name]) => name !== e.writer).map(([name, f]) => ({ name, workingOn: f.text })).slice(0, 100);
        const standing = e.kind === "question" || e.kind === "focus" ? [] : claim.questions.filter((q) => q.agent !== e.writer && q.n < e.n).slice(0, 128 - readers.length);
        if (!readers.length && !standing.length) continue;
        const p = await route(e, readers, standing.map((q) => ({ id: String(q.n), question: q.text })), this.options.snap);
        decisions += readers.length + standing.length;
        readers.forEach((r, k) => { if (p.readers[k]! >= concernsAt) deliveries.push({ agent: r.name, d: { n: e.n, why: "focus", probability: p.readers[k]! } }); });
        // A second, stricter look at each entry the first pass says answers a question.
        const flagged = standing.filter((_, k) => p.standing[k]! >= answersAt);
        const second = await Promise.all(flagged.map((q) => gate(q.text, [e], this.options.snap).then((x) => x[0]!)));
        decisions += flagged.length;
        flagged.forEach((q, k) => { if (second[k]! >= answersAt) deliveries.push({ agent: q.agent, d: { n: e.n, why: "answer", question: q.n, probability: second[k]! } }); });
      }
    }));
    this.update((s) => {
      for (const { agent, d } of deliveries.sort((a, b) => a.d.n - b.d.n)) {
        if (d.why === "answer") { const q = s.questions.find((x) => x.n === d.question); if (!q || q.closed || q.sent >= (this.options.maxAnswers ?? 5)) continue; q.sent++; }
        (s.inbox[agent] ??= []).push(d);
      }
    });
    return { routed: pending.length, decisions };
  }

  /** What is new for this agent. Routes anything not yet routed, then hands over and empties the agent's inbox. */
  async inbox(agent: string): Promise<InboxItem[]> {
    await this.route();
    await this.lookBack(agent);
    const { items, questions } = this.update((s) => { const items = s.inbox[agent] ?? []; s.inbox[agent] = []; return { items, questions: s.questions }; });
    return items.flatMap((d) => {
      const entry = this.record.get(d.n);
      if (!entry) return [];
      const q = d.question === undefined ? undefined : questions.find((x) => x.n === d.question)?.text;
      return [{ label: label(d.n), entry, why: d.why === "answer" ? ("may answer your question" as const) : ("concerns your work" as const), ...(q ? { question: q, questionLabel: label(d.question!) } : {}), probability: d.probability }];
    });
  }

  /** Once per focus: ask Savant which entries already in the record concern this agent's work, and put them in its inbox. */
  private async lookBack(agent: string): Promise<void> {
    const mine = this.update((s) => { const f = s.focus[agent]; if (!f || f.lookedBack) return null; f.lookedBack = true; return { ...f }; });
    if (!mine || this.record.size <= 1) return;
    const found = await this.ledger.recall(`Someone has just started on this work: ${mine.text}\nWhich earlier entry by someone else reports a finding, a cause or a fix they should know about before they begin?`);
    const fresh = found.entries.filter((e) => e.entry.writer !== agent && e.entry.n < mine.n && e.entry.kind !== "focus" && e.entry.kind !== "question");
    if (fresh.length) this.update((s) => { const box = (s.inbox[agent] ??= []); for (const e of fresh) if (!box.some((d) => d.n === e.entry.n)) box.push({ n: e.entry.n, why: "focus", probability: e.probability ?? 1 }); });
  }

  /** Who is working on what, and which questions are open. */
  status(): { focus: Record<string, string>; open: { label: string; agent: string; question: string; sent: number }[]; waiting: Record<string, number> } {
    const s = this.record.locked(() => this.record.readSide<State>(FILE, structuredClone(EMPTY)));
    return { focus: Object.fromEntries(Object.entries(s.focus).map(([a, f]) => [a, f.text])), open: s.questions.filter((q) => !q.closed).map((q) => ({ label: label(q.n), agent: q.agent, question: q.text, sent: q.sent })), waiting: Object.fromEntries(Object.entries(s.inbox).map(([a, d]) => [a, d.length])) };
  }
}
