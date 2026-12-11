// The board: the record as a place where agents keep each other up to date without reading everything.
//
//   focus(agent, text)      say what you are working on. It is written to the record, so it is also a claim
//                           others can find ("is anyone already on this?").
//   watch(agent, question)  a standing question. If the record already answers it, you get the entries now.
//                           If not, it stays open, and entries that may answer it are put in your inbox.
//   close(agent, label)     you have your answer: stop sending entries for this question.
//   inbox(agent)            the new entries that concern your work, and the answers to your open questions.
//   goal                    what the group is working towards (src/goal.ts). A new goal reaches every inbox, and each
//                           open criterion is checked against every new entry, like a standing question.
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
import { addEvidence, Goal, GOAL_KINDS, openCriteria } from "./goal.ts";
import type { SavantLedger, Recalled } from "./ledger.ts";
import { label, type Entry } from "./record.ts";
import { gate, route, type SnapOptions } from "./snap.ts";

interface State {
  /** Entries up to this number have been routed and delivered. */
  routedTo: number;
  /** A process is routing the entries after `routedTo` up to `to`. If it has not finished 90 seconds after `at`, it is taken to have died and another process routes them again. */
  claim?: { to: number; at: number };
  focus: Record<string, { text: string; n: number; lookedBack?: true }>;
  questions: { n: number; agent: string; text: string; sent: number; closed?: true }[];
  inbox: Record<string, Delivery[]>;
}
interface Delivery { n: number; why: "focus" | "answer" | "reply" | "goal"; question?: number; probability: number }
interface OpenCriterion { goal: number; index: number; text: string; since: number }
interface Evidence extends OpenCriterion { n: number; probability: number }
const LEASE_MS = 90_000;
/** Entries routed under one claim, so progress is saved as it is made. */
const BATCH = 40;
/** Decisions per request to Snap (it takes 128). A larger group is asked in several requests. */
const PER_REQUEST = 120;
const EMPTY: State = { routedTo: 0, focus: {}, questions: [], inbox: {} };
const FILE = "board.json";

export interface BoardOptions {
  /** An entry is put in an agent's inbox when Snap's probability that they want it is at least this (default 0.5). */
  concernsAt?: number;
  /** An entry is sent as a possible answer when both of Snap's checks give it at least this (default 0.5). */
  answersAt?: number;
  /** A question is paused after this many possible answers were sent (default 5). */
  maxAnswers?: number;
  /** A criterion of the goal keeps at most this many entries as possible evidence, the most probable ones (default 50). It is not paused: it collects until someone says it is met. */
  maxEvidence?: number;
  snap?: SnapOptions;
  parallel?: number;
}
export interface InboxItem { label: string; entry: Entry; why: "concerns your work" | "may answer your question" | "replies to your entry" | "the group's goal"; question?: string; questionLabel?: string; probability: number }
export interface Watch { answered: boolean; entries: Recalled[]; question?: string }

export class Board {
  /** What the group is working towards. Its open criteria are checked against every new entry, like standing questions. */
  readonly goal: Goal;
  constructor(readonly ledger: SavantLedger, private readonly options: BoardOptions = {}) { this.goal = new Goal(ledger); }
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
    return this.update((s) => { s.routedTo = Math.max(s.routedTo, this.record.size); delete s.claim; return s.routedTo; });
  }

  /** Stop sending entries for a question you asked. Give the label watch returned. */
  close(agent: string, questionLabel: string): boolean {
    return this.update((s) => { const q = s.questions.find((x) => label(x.n) === questionLabel.trim() && x.agent === agent); if (!q || q.closed) return false; q.closed = true; return true; });
  }

  /**
   * Send every entry that has not been routed yet through Snap, a batch at a time. Progress is saved after each
   * batch. If another process is routing, this waits for it (up to `waitMs`, default 20 s) instead of doing the
   * same work; if that process died, its batch is routed again after 90 seconds.
   */
  async route(options: { waitMs?: number } = {}): Promise<{ routed: number; decisions: number }> {
    let routed = 0, decisions = 0;
    const giveUp = Date.now() + (options.waitMs ?? 20_000);
    for (;;) {
      const claim = this.update((s) => {
        const size = this.record.size;
        if (s.routedTo >= size) return "done" as const;
        if (s.claim && Date.now() - s.claim.at < LEASE_MS) return "busy" as const;
        const from = s.routedTo + 1, to = Math.min(size, s.routedTo + BATCH);
        s.claim = { to, at: Date.now() };
        return { from, to, focus: { ...s.focus }, questions: s.questions.filter((q) => !q.closed && q.sent < (this.options.maxAnswers ?? 5)), criteria: openCriteria(this.record) };
      });
      if (claim === "done") break;
      if (claim === "busy") { if (Date.now() > giveUp) break; await new Promise((r) => setTimeout(r, 200)); continue; }
      const batch = await this.routeBatch(claim);
      decisions += batch.decisions;
      this.update((s) => {
        if (s.routedTo >= claim.to) return; // another process took the batch over and finished it
        for (const { agent, d } of batch.deliveries.sort((a, b) => a.d.n - b.d.n)) {
          const box = (s.inbox[agent] ??= []);
          if (box.some((x) => x.n === d.n && x.why === d.why && x.question === d.question)) continue;
          if (d.why === "answer") { const q = s.questions.find((x) => x.n === d.question); if (!q || q.closed || q.sent >= (this.options.maxAnswers ?? 5)) continue; q.sent++; }
          box.push(d);
        }
        addEvidence(this.record, batch.evidence, this.options.maxEvidence);
        s.routedTo = claim.to;
        delete s.claim;
      });
      routed += claim.to - claim.from + 1;
    }
    return { routed, decisions };
  }

  private async routeBatch(claim: { from: number; to: number; focus: State["focus"]; questions: State["questions"]; criteria: OpenCriterion[] }): Promise<{ deliveries: { agent: string; d: Delivery }[]; evidence: Evidence[]; decisions: number }> {
    const pending: Entry[] = [];
    for (let n = claim.from; n <= claim.to; n++) { const e = this.record.get(n); if (e) pending.push(e); }
    const deliveries: { agent: string; d: Delivery }[] = [];
    const evidence: Evidence[] = [];
    let decisions = 0, next = 0;
    const concernsAt = this.options.concernsAt ?? 0.5, answersAt = this.options.answersAt ?? 0.5;
    await Promise.all(Array.from({ length: this.options.parallel ?? 8 }, async () => {
      for (let i; (i = next++) < pending.length; ) {
        const e = pending[i]!;
        // A reply always reaches the writer of the entry it replies to. No model decides that.
        const repliedTo = e.re ? this.record.get(e.re) : undefined;
        if (repliedTo && repliedTo.writer !== e.writer) deliveries.push({ agent: repliedTo.writer, d: { n: e.n, why: "reply", probability: 1 } });
        // A goal, and word that one of its criteria is met or open again, reaches everyone who has stated a focus. No model decides that either.
        if (GOAL_KINDS.includes(e.kind)) {
          for (const name of Object.keys(claim.focus)) if (name !== e.writer && name !== repliedTo?.writer) deliveries.push({ agent: name, d: { n: e.n, why: "goal", probability: 1 } });
          continue;
        }
        // Nobody is told about their own entry; a focus or a question is not an answer to a question, and shows nothing about the goal.
        const readers = Object.entries(claim.focus).filter(([name]) => name !== e.writer && name !== repliedTo?.writer).map(([name, f]) => ({ name, workingOn: f.text }));
        const plain = e.kind !== "question" && e.kind !== "focus";
        // Open criteria of the goal are asked like standing questions. Unlike those, the writer's own entry counts.
        const standing: { text: string; question?: State["questions"][number]; criterion?: OpenCriterion }[] = !plain ? [] : [
          ...claim.questions.filter((q) => q.agent !== e.writer && q.n < e.n).map((q) => ({ text: q.text, question: q })),
          ...claim.criteria.filter((c) => c.since < e.n).map((c) => ({ text: c.text, criterion: c })),
        ];
        // Snap takes 128 decisions in a request: a larger group is asked in several.
        const asks: { readers: typeof readers; standing: typeof standing }[] = [];
        for (let k = 0; k < readers.length; k += PER_REQUEST) asks.push({ readers: readers.slice(k, k + PER_REQUEST), standing: [] });
        for (let k = 0; k < standing.length; k += PER_REQUEST) asks.push({ readers: [], standing: standing.slice(k, k + PER_REQUEST) });
        if (asks.length === 2 && asks[0]!.readers.length + asks[1]!.standing.length <= PER_REQUEST) asks.splice(0, 2, { readers: asks[0]!.readers, standing: asks[1]!.standing });
        for (const ask of asks) {
          const p = await route(e, ask.readers, ask.standing.map((q, k) => ({ id: String(k), question: q.text, ...(q.criterion ? { criterion: true } : {}) })), this.options.snap);
          decisions += ask.readers.length + ask.standing.length;
          ask.readers.forEach((r, k) => { if (p.readers[k]! >= concernsAt) deliveries.push({ agent: r.name, d: { n: e.n, why: "focus", probability: p.readers[k]! } }); });
          // A second, stricter look at each entry the first pass says answers a question.
          const flagged = ask.standing.filter((_, k) => p.standing[k]! >= answersAt);
          const second = await Promise.all(flagged.map((q) => gate(q.criterion ? `Which entry shows that this holds: ${q.text}` : q.text, [e], this.options.snap).then((x) => x[0]!)));
          decisions += flagged.length;
          flagged.forEach((q, k) => {
            if (second[k]! < answersAt) return;
            if (q.question) deliveries.push({ agent: q.question.agent, d: { n: e.n, why: "answer", question: q.question.n, probability: second[k]! } });
            else if (q.criterion) evidence.push({ ...q.criterion, n: e.n, probability: second[k]! });
          });
        }
      }
    }));
    return { deliveries, evidence, decisions };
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
      return [{ label: label(d.n), entry, why: d.why === "answer" ? ("may answer your question" as const) : d.why === "reply" ? ("replies to your entry" as const) : d.why === "goal" ? ("the group's goal" as const) : ("concerns your work" as const), ...(q ? { question: q, questionLabel: label(d.question!) } : {}), probability: d.probability }];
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
