// The board: the record as a place where agents keep each other up to date without reading everything.
//
//   focus(agent, text)      say what you are working on. It is written to the record, so it is also a claim
//                           others can find ("is anyone already on this?").
//   watch(agent, question)  a standing question. If the record already answers it, you get the entries now.
//                           If not, it stays open, and entries that may answer it are put in your inbox.
//   close(agent, label)     you have your answer: stop sending entries for this question.
//   inbox(agent)            the new entries that concern your work, and the answers to your open questions.
//   review()                look for conflicts and repeated work across the open volume, without a question.
//   goal                    what the group is working towards (src/goal.ts). A new goal reaches every inbox, and each
//                           open criterion is checked against every new entry, like a standing question.
//
// Looking forward and looking back are done by different models. Forward: each new entry goes to Snap once (below).
// Back: when an agent states its focus, Savant is asked once which entries already in the record concern that work,
// so an agent that joins late still hears what was found before it came.
//
// Behind it: each new entry goes to Snap once, with one yes/no per agent ("would they want to know?"), one per open
// question ("does this answer it?") and one per open criterion of the goal ("does this show it holds?"). Snap takes
// 128 decisions in a request; the board packs 120 and asks a larger group in several requests. The cheap model reads
// everything so that the working agents read only what is theirs.
//
// An entry that Snap says answers a question is checked a second time (the ledger's gate) before it is sent, and
// the question stays open: in our test the first entry Snap flagged was the right one for only 7 of 20 questions,
// while a right entry was among the first five sent for 18 of 20. After five the question is paused: nothing more
// is sent for it, and `status` says so.
//
// Several processes may route at once. A focus or a question and its entry are written under one lock, so no batch
// can route a later entry without knowing of it. A batch is claimed with a token; a process releases only its own
// claim, and when it writes its results it adds only those for entries nobody has written results for yet.
import { createHash, randomUUID } from "node:crypto";
import { addEvidence, Goal, GOAL_KINDS, goalText, openCriteria, readGoal } from "./goal.ts";
import type { SavantLedger, Recalled } from "./ledger.ts";
import { label, parseLabel, type Entry } from "./record.ts";
import type { Review, ReviewFinding, ReviewSource } from "./review.ts";
import { gate, route, type Reader, type SnapOptions } from "./snap.ts";

interface State {
  /** Entries up to this number have been routed and delivered. */
  routedTo: number;
  /** A process is routing the entries after `routedTo` up to `to`. If it has not finished 90 seconds after `at`, it is taken to have died and another process routes them again. `by` names the claim, so a process that was only slow does not release the claim of the one that took over. */
  claim?: { to: number; at: number; by?: string };
  /** Keyed by the agent's name. Kept without a prototype, so that an agent may be called "constructor" or "__proto__". */
  focus: Record<string, { text: string; n: number; lookedBack?: true }>;
  /**
   * `since`: routing checks the entries after this one against the question (without it: after the question itself).
   * It is the size of the record before watch looked for an answer, so what is written while it looks is not lost.
   * `behind`: the entries after this one up to `since` had been routed, or were being routed, before the question
   * was known; they are still to be checked against it.
   */
  questions: { n: number; agent: string; text: string; sent: number; closed?: true; since?: number; behind?: number }[];
  /** Keyed by the agent's name, like `focus`. */
  inbox: Record<string, Delivery[]>;
  /** Source pair -> agents already notified. Survives inbox reads and process restarts. */
  reviewed?: Record<string, string[]>;
  /** Furthest snapshot successfully reviewed, even if it yielded no findings. */
  lastReview?: Review["snapshot"];
  /** Digest of that boundary and the goal and active focuses used for this review. */
  lastReviewKey?: string;
  /** One correction opportunity per snapshot, independent of successful review progress. */
  malformedReview?: { key: string; exhausted: boolean; through: number };
}
interface Delivery {
  n: number;
  why: "focus" | "answer" | "reply" | "goal" | "review";
  question?: number;
  probability: number;
  review?: { kind: ReviewFinding["kind"]; claim: number; through: string };
}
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
  /** Overrides the ledger's Snap options for routing and shared reviews. */
  snap?: SnapOptions;
  /** How many entries to route at once (positive integer, default 8). */
  parallel?: number;
}
export interface InboxItem {
  label: string;
  entry: Entry;
  why: "concerns your work" | "may answer your question" | "replies to your entry" | "the group's goal" | "shared review";
  question?: string;
  questionLabel?: string;
  probability: number;
  /** For a shared review, entry is the later observation. This is the earlier source. */
  review?: { kind: ReviewFinding["kind"]; claim: ReviewSource; through: string };
}
export interface Watch { answered: boolean; entries: Recalled[]; question?: string }
/** What a batch is routed with: the board as it was when the batch was claimed. */
interface Claim { from: number; to: number; by: string; readers: Reader[]; questions: State["questions"]; criteria: OpenCriterion[] }
const GOAL_NEWS = new Set(GOAL_KINDS);

export class Board {
  /** What the group is working towards. Its open criteria are checked against every new entry, like standing questions. */
  readonly goal: Goal;
  private readonly parallel: number;
  constructor(readonly ledger: SavantLedger, private readonly options: BoardOptions = {}) {
    this.parallel = options.parallel ?? 8;
    if (!Number.isSafeInteger(this.parallel) || this.parallel < 1) throw new RangeError("Board parallelism must be a positive integer.");
    this.goal = new Goal(ledger);
  }
  private get snap() { return this.options.snap ?? this.ledger.snapOptions; }
  private get record() { return this.ledger.record; }
  private get maxAnswers() { return this.options.maxAnswers ?? 5; }
  /** The state as stored. Call it inside `record.locked`. The maps keyed by name are given no prototype: on a plain object `inbox["constructor"]` is a function, not a missing inbox. */
  private read(): State {
    const s = this.record.readSide<State>(FILE, structuredClone(EMPTY));
    s.focus = Object.assign(Object.create(null), s.focus);
    s.inbox = Object.assign(Object.create(null), s.inbox);
    return s;
  }
  /** Change the state under the lock. The file is written only when something changed: a process that waits for another polls five times a second. */
  private update<T>(fn: (s: State) => T): T {
    return this.record.locked(() => { const s = this.read(); const before = JSON.stringify(s); const out = fn(s); if (JSON.stringify(s) !== before) this.record.writeSide(FILE, s); return out; });
  }
  /** Put a delivery in an inbox, unless it is there already or its question is closed or paused. */
  private put(s: State, agent: string, d: Delivery): void {
    const box = (s.inbox[agent] ??= []);
    if (box.some((x) => x.n === d.n && x.why === d.why && x.question === d.question)) return;
    if (d.why === "answer") { const q = s.questions.find((x) => x.n === d.question); if (!q || q.closed || q.sent >= this.maxAnswers) return; q.sent++; }
    box.push(d);
  }

  /** Say what you are working on. Replaces what you said before. */
  focus(agent: string, text: string): Entry {
    // The entry and the focus are written under one lock: a batch claimed in between would route later entries without this reader.
    return this.update((s) => {
      const e = this.record.appendHeld({ writer: agent, kind: "focus", text }, this.ledger.volumePolicy);
      s.focus[agent] = { text, n: e.n };
      return e;
    });
  }

  /** Concurrent calls through the same MCP server share this board. */
  private readonly reviewing = new Map<string, AbortSignal | undefined>();

  /** Take one consistent snapshot and commit all deliveries together. Cancellation leaves it retryable. */
  async review({ signal }: { signal?: AbortSignal } = {}): Promise<Review> {
    signal?.throwIfAborted();
    const { current, snapshot, focus, goal, lastReview, lastReviewKey, reviewed, malformedReview } = this.record.locked(() => {
      const { current, excludedVolumes, excludedEntries } = this.record.openSnapshot();
      const goal = readGoal(this.record);
      const snapshot: Review["snapshot"] = {
        volume: excludedVolumes + 1, entries: current.length,
        from: current.length ? label(current[0]!.n) : null,
        through: current.length ? label(current.at(-1)!.n) : null,
        excludedVolumes, excludedEntries,
        ...(goal ? { goal: label(goal.n) } : {}),
      };
      const { focus, lastReview, lastReviewKey, reviewed, malformedReview } = this.read();
      return { current, snapshot, focus, goal: goal ? goalText(goal) : undefined, lastReview, lastReviewKey, reviewed, malformedReview };
    });
    // Exclude routing state (including lookedBack). Opening an inbox must not bust the cache.
    const keyFor = (focuses: State["focus"]) => {
      const active = Object.entries(focuses).map(([name, f]) => [name, f.n, f.text]);
      return createHash("sha256").update(JSON.stringify([snapshot, goal, active])).digest("hex");
    };
    const key = keyFor(focus);
    const result: Review = { snapshot, findings: [], dropped: [] };
    if (lastReviewKey === key) return { ...result, skipped: "unchanged" };
    if (this.reviewing.has(key) && !this.reviewing.get(key)?.aborted) return { ...result, skipped: "in-progress" };
    const retry = malformedReview?.key === key;
    if (retry && malformedReview.exhausted) return { ...result, skipped: "retry-exhausted" };

    this.reviewing.set(key, signal);
    let onAbort: (() => void) | undefined;
    try {
      if (current.length >= 2) {
        const readers = Object.entries(focus).map(([name, f]) => ({ name, workingOn: f.text }));
        const previous = lastReview?.volume === snapshot.volume && lastReview.entries < snapshot.entries
          ? lastReview.through ?? undefined : undefined;
        const first = current[0]!.n;
        const delivered = Object.fromEntries(Object.entries(reviewed ?? {}).filter(([pair, recipients]) => {
          const claim = parseLabel(pair.split("/")[0]);
          return recipients.length && claim !== null && claim >= first;
        }));
        // Reject promptly even if a custom transport ignores cancellation.
        const cancelled = signal && new Promise<never>((_, reject) => {
          onAbort = () => reject(signal.reason);
          signal.addEventListener("abort", onAbort, { once: true });
        });
        const read = this.ledger.reviewVolume(current, readers, goal, this.options.snap, previous, { delivered, retry, signal });
        Object.assign(result, await (cancelled ? Promise.race([read, cancelled]) : read));
      }
      this.update(s => {
        signal?.throwIfAborted();
        // Every proposal was selected in the context of the old goal. Re-evaluate the whole batch on retry.
        const now = readGoal(this.record);
        if ((now ? goalText(now) : undefined) !== goal) { result.stale = true; return; }
        const last = s.lastReview;
        // A later review may already have seen a resolution.
        const newerBoundary = last && (last.volume > snapshot.volume ||
          (last.volume === snapshot.volume && last.entries > snapshot.entries));
        // Replay can replace focuses without appending. Protect the current inputs' checkpoint and retry
        // budget at this exact boundary. An ordinary focus append still spares only the agent who moved on.
        const activeKey = keyFor(s.focus);
        const replaced = activeKey !== key && (s.lastReviewKey === activeKey || s.malformedReview?.key === activeKey);
        if (newerBoundary || replaced) {
          result.superseded = true;
          if (result.malformed) result.malformed.retryable = false;
          return;
        }
        const through = current.at(-1)?.n ?? 0;
        if (result.malformed) {
          // A slow failed request must not overwrite progress or reopen a spent retry.
          const failure = s.malformedReview;
          if (s.lastReviewKey === key || (failure && failure.through > through)) {
            result.malformed.retryable = false;
            return;
          }
          const exhausted = retry || failure?.key === key;
          s.malformedReview = { key, exhausted, through };
          result.malformed.retryable = !exhausted;
          return;
        }
        s.lastReview = snapshot;
        s.lastReviewKey = key;
        if (s.malformedReview && s.malformedReview.through <= through) delete s.malformedReview;
        for (const finding of result.findings) {
          const { kind, claim, observation, probability } = finding;
          const pair = `${claim.label}/${observation.label}`;
          const sent = ((s.reviewed ??= {})[pair] ??= []);
          for (const agent of finding.affectedAgents) {
            if (sent.includes(agent) || s.focus[agent]?.n !== focus[agent]?.n || s.focus[agent]?.text !== focus[agent]?.text) continue;
            (s.inbox[agent] ??= []).push({
              n: observation.entry.n, why: "review", probability,
              review: { kind, claim: claim.entry.n, through: snapshot.through! },
            });
            sent.push(agent);
            finding.deliveredTo.push(agent);
          }
        }
      });
      return result;
    } finally {
      if (onAbort) signal?.removeEventListener("abort", onAbort);
      // An immediate retry can take over before the cancelled call reaches this finally block.
      if (this.reviewing.get(key) === signal) this.reviewing.delete(key);
    }
  }

  /** Ask a question that may be answered later. Looks in the record first. */
  async watch(agent: string, question: string): Promise<Watch> {
    const before = this.record.size; // the look below takes seconds: what is written meanwhile it does not see
    const found = await this.ledger.recall(question, { requireValidSource: true });
    if (found.found) return { answered: true, entries: found.entries };
    const e = this.update((s) => {
      const e = this.record.appendHeld({ writer: agent, kind: "question", text: question }, this.ledger.volumePolicy);
      // Entries up to `done` are routed, or in a batch that was claimed without this question: routing will not ask them.
      const done = Math.max(s.routedTo, s.claim?.to ?? 0), since = Math.max(before, Math.min(done, e.n));
      s.questions.push({ n: e.n, agent, text: question, sent: 0, since, ...(since > before ? { behind: before } : {}) });
      return e;
    });
    // Those are checked here. If Snap fails, the question keeps its `behind` and the next routing checks them.
    await this.lookBehind().catch(() => undefined);
    return { answered: false, entries: [], question: label(e.n) };
  }

  /** Check a new question against the entries that were written while watch looked for an answer and were routed before the question was known. */
  private async lookBehind(): Promise<number> {
    const todo = this.update((s) => s.questions.filter((q) => q.behind !== undefined && !q.closed).map((q) => { const t = { n: q.n, agent: q.agent, text: q.text, from: q.behind!, to: q.since ?? q.n }; delete q.behind; return t; }));
    const answersAt = this.options.answersAt ?? 0.5;
    let decisions = 0;
    for (const t of todo) {
      try {
        const found: Delivery[] = [];
        for (let n = t.from + 1; n <= t.to; n++) {
          const e = this.record.get(n);
          if (!e || e.writer === t.agent || e.kind === "question" || e.kind === "focus" || GOAL_NEWS.has(e.kind)) continue;
          decisions++;
          if ((await route(e, [], [{ question: t.text }], this.snap)).standing[0]! < answersAt) continue;
          decisions++;
          const second = (await gate(t.text, [e], this.snap))[0]!;
          if (second >= answersAt) found.push({ n: e.n, why: "answer", question: t.n, probability: second });
        }
        this.update((s) => { for (const d of found) this.put(s, t.agent, d); });
      } catch (err) {
        this.update((s) => { for (const x of todo) { const q = x.n >= t.n ? s.questions.find((y) => y.n === x.n) : undefined; if (q && q.behind === undefined) q.behind = x.from; } });
        throw err;
      }
    }
    return decisions;
  }

  /** Treat everything written so far as already routed: use it when the board is put on a record that has a history. */
  catchUp(): number {
    return this.update((s) => { s.routedTo = Math.max(s.routedTo, this.record.size); delete s.claim; return s.routedTo; });
  }

  /** Stop sending entries for a question you asked. Give the label watch returned ("#00041"; "[#00041]" and "41" are read too). */
  close(agent: string, questionLabel: string): boolean {
    const n = parseLabel(questionLabel);
    return this.update((s) => { const q = s.questions.find((x) => x.n === n && x.agent === agent); if (!q || q.closed) return false; q.closed = true; return true; });
  }

  /**
   * Send every entry that has not been routed yet through Snap, a batch at a time. Progress is saved after each
   * batch. If another process is routing, this waits for it (up to `waitMs`, default 20 s) instead of doing the
   * same work, and returns with `busy: true` if that process is still at it then: entries are left unrouted. If that
   * process died, its batch is routed again after 90 seconds. If Snap fails, the batch is given back and the error
   * is thrown. `routed` counts the entries this call wrote results for.
   */
  async route(options: { waitMs?: number } = {}): Promise<{ routed: number; decisions: number; busy?: true }> {
    let routed = 0, decisions = await this.lookBehind();
    const giveUp = Date.now() + (options.waitMs ?? 20_000);
    for (;;) {
      const by = randomUUID();
      const claim = this.update((s): Claim | "done" | "busy" => {
        const size = this.record.size;
        if (s.routedTo >= size) return "done";
        if (s.claim && Date.now() - s.claim.at < LEASE_MS) return "busy";
        const from = s.routedTo + 1, to = Math.min(size, s.routedTo + BATCH);
        s.claim = { to, at: Date.now(), by };
        return { from, to, by, readers: Object.entries(s.focus).map(([name, f]) => ({ name, workingOn: f.text })), questions: s.questions.filter((q) => !q.closed && q.sent < this.maxAnswers).map((q) => ({ ...q })), criteria: openCriteria(this.record) };
      });
      if (claim === "done") break;
      if (claim === "busy") { if (Date.now() >= giveUp) return { routed, decisions, busy: true }; await new Promise((r) => setTimeout(r, 200)); continue; }
      let batch;
      try { batch = await this.routeBatch(claim); }
      catch (err) { this.update((s) => { if (s.claim?.by === by) delete s.claim; }); throw err; } // or everyone would wait 90 seconds for a batch nobody is routing
      decisions += batch.decisions;
      routed += this.update((s) => {
        if (s.claim?.by === by) delete s.claim; // not another's: this batch may have outlived its lease and been taken over
        const done = s.routedTo;
        if (done >= claim.to) return 0; // another process took the batch over and finished it
        // Results for entries up to `done` were written by that process, and may have been read from the inbox since.
        for (const { agent, d } of batch.deliveries.sort((a, b) => a.d.n - b.d.n)) if (d.n > done) this.put(s, agent, d);
        addEvidence(this.record, batch.evidence.filter((x) => x.n > done), this.options.maxEvidence);
        s.routedTo = claim.to;
        return claim.to - done;
      });
    }
    return { routed, decisions };
  }

  private async routeBatch(claim: Claim): Promise<{ deliveries: { agent: string; d: Delivery }[]; evidence: Evidence[]; decisions: number }> {
    const pending: Entry[] = [];
    for (let n = claim.from; n <= claim.to; n++) { const e = this.record.get(n); if (e) pending.push(e); }
    const deliveries: { agent: string; d: Delivery }[] = [];
    const evidence: Evidence[] = [];
    let decisions = 0, next = 0;
    const concernsAt = this.options.concernsAt ?? 0.5, answersAt = this.options.answersAt ?? 0.5;
    await Promise.all(Array.from({ length: Math.min(this.parallel, pending.length) }, async () => {
      for (let i; (i = next++) < pending.length; ) {
        const e = pending[i]!;
        // A reply always reaches the writer of the entry it replies to. No model decides that.
        const repliedTo = e.re ? this.record.get(e.re) : undefined;
        if (repliedTo && repliedTo.writer !== e.writer) deliveries.push({ agent: repliedTo.writer, d: { n: e.n, why: "reply", probability: 1 } });
        // Nobody is told about their own entry, or twice about a reply to theirs.
        const readers = claim.readers.filter((r) => r.name !== e.writer && r.name !== repliedTo?.writer);
        // A goal, and word that one of its criteria is met or open again, reaches everyone who has stated a focus. No model decides that either. Only the goal can write entries of these kinds (ledger.append refuses them).
        if (GOAL_NEWS.has(e.kind)) {
          for (const r of readers) deliveries.push({ agent: r.name, d: { n: e.n, why: "goal", probability: 1 } });
          continue;
        }
        // A focus or a question is not an answer to a question, and shows nothing about the goal.
        const plain = e.kind !== "question" && e.kind !== "focus";
        // Open criteria of the goal are asked like standing questions. Unlike those, the writer's own entry counts.
        const standing: { text: string; question?: State["questions"][number]; criterion?: OpenCriterion }[] = !plain ? [] : [
          ...claim.questions.filter((q) => q.agent !== e.writer && (q.since ?? q.n) < e.n).map((q) => ({ text: q.text, question: q })),
          ...claim.criteria.filter((c) => c.since < e.n).map((c) => ({ text: c.text, criterion: c })),
        ];
        // Snap takes 128 decisions in a request. All decisions about this entry are put in one row, readers first, and the row is cut every 120: each decision is in exactly one request.
        const row: { reader?: Reader; standing?: (typeof standing)[number] }[] = [...readers.map((reader) => ({ reader })), ...standing.map((s) => ({ standing: s }))];
        for (let k = 0; k < row.length; k += PER_REQUEST) {
          const part = row.slice(k, k + PER_REQUEST);
          const ask = { readers: part.flatMap((x) => (x.reader ? [x.reader] : [])), standing: part.flatMap((x) => (x.standing ? [x.standing] : [])) };
          const p = await route(e, ask.readers, ask.standing.map((q) => ({ question: q.text, ...(q.criterion ? { criterion: true } : {}) })), this.snap);
          decisions += part.length;
          ask.readers.forEach((r, j) => { if (p.readers[j]! >= concernsAt) deliveries.push({ agent: r.name, d: { n: e.n, why: "focus", probability: p.readers[j]! } }); });
          // A second, stricter look at each entry the first pass says answers a question.
          const flagged = ask.standing.filter((_, j) => p.standing[j]! >= answersAt);
          const second = await Promise.all(flagged.map((q) => gate(q.criterion ? `Which entry shows that this holds: ${q.text}` : q.text, [e], this.snap).then((x) => x[0]!)));
          decisions += flagged.length;
          flagged.forEach((q, j) => {
            if (second[j]! < answersAt) return;
            if (q.question) deliveries.push({ agent: q.question.agent, d: { n: e.n, why: "answer", question: q.question.n, probability: second[j]! } });
            else if (q.criterion) evidence.push({ ...q.criterion, n: e.n, probability: second[j]! });
          });
        }
      }
    }));
    return { deliveries, evidence, decisions };
  }

  /** What is new for this agent. Routes anything not yet routed, then hands over and empties the agent's inbox. */
  async inbox(agent: string, options: { signal?: AbortSignal } = {}): Promise<InboxItem[]> {
    return (await this.inboxWithStatus(agent, options)).items;
  }

  /** Read the inbox and report any routing still outstanding at the instant of handoff. */
  async inboxWithStatus(agent: string, { signal }: { signal?: AbortSignal } = {}): Promise<{ items: InboxItem[]; routingPending: boolean }> {
    signal?.throwIfAborted();
    await this.route();
    signal?.throwIfAborted();
    await this.lookBack(agent);
    // Routing and the first look back may finish after a client times out. Keep their results for its next read.
    // New entries can arrive while Savant reads, so check the cursor here instead of routing again after the drain.
    const { deliveries, questions, routingPending } = this.update((s) => {
      signal?.throwIfAborted();
      const deliveries = s.inbox[agent] ?? [];
      if (deliveries.length) s.inbox[agent] = [];
      return { deliveries, questions: s.questions, routingPending: s.routedTo < this.record.size };
    });
    const items = deliveries.flatMap((d): InboxItem[] => {
      const entry = this.record.get(d.n);
      if (!entry) return [];
      if (d.review) {
        const claim = this.record.get(d.review.claim);
        if (!claim) return [];
        return [{ label: label(d.n), entry, why: "shared review", probability: d.probability,
          review: { kind: d.review.kind, through: d.review.through, claim: { label: label(claim.n), entry: claim } } }];
      }
      const q = d.question === undefined ? undefined : questions.find((x) => x.n === d.question)?.text;
      return [{ label: label(d.n), entry, why: d.why === "answer" ? ("may answer your question" as const) : d.why === "reply" ? ("replies to your entry" as const) : d.why === "goal" ? ("the group's goal" as const) : ("concerns your work" as const), ...(q ? { question: q, questionLabel: label(d.question!) } : {}), probability: d.probability }];
    });
    return { items, routingPending };
  }

  /** Once per focus: ask Savant which entries already in the record concern this agent's work, and put them in its inbox. */
  private async lookBack(agent: string): Promise<void> {
    const mine = this.update((s) => { const f = s.focus[agent]; return !f || f.lookedBack ? null : { ...f }; });
    if (!mine) return;
    // The focus is marked as looked back only once Savant has answered: if the request fails, the next inbox asks again.
    // If the agent has stated another focus meanwhile, what was found for the old one is dropped; the new one gets its own look.
    const done = (fresh: Recalled[]) => this.update((s) => {
      const f = s.focus[agent];
      if (!f || f.n !== mine.n || f.text !== mine.text || f.lookedBack) return;
      f.lookedBack = true;
      const box = (s.inbox[agent] ??= []);
      for (const e of fresh) if (!box.some((d) => d.n === e.entry.n)) box.push({ n: e.entry.n, why: "focus", probability: e.probability ?? 1 });
    });
    if (mine.n <= 1) return done([]); // Nothing predates this focus, even if replies have arrived since.
    const found = await this.ledger.recall(`Someone has just started on this work: ${mine.text}\nWhich earlier entry by someone else reports a finding, a cause or a fix they should know about before they begin?`, { requireValidSource: true });
    done(found.entries.filter((e) => e.entry.writer !== agent && e.entry.n < mine.n && e.entry.kind !== "focus" && e.entry.kind !== "question"));
  }

  /** Who is working on what, and which questions are open. A question is `paused` when as many possible answers were sent as this board sends (`maxAnswers`): it is open, and nothing more is sent for it. */
  status(): { focus: Record<string, string>; open: { label: string; agent: string; question: string; sent: number; paused?: true }[]; waiting: Record<string, number>; lastReview?: Review["snapshot"] } {
    const s = this.record.locked(() => this.read());
    return {
      focus: Object.fromEntries(Object.entries(s.focus).map(([a, f]) => [a, f.text])),
      open: s.questions.filter(q => !q.closed).map(q => ({ label: label(q.n), agent: q.agent, question: q.text, sent: q.sent, ...(q.sent >= this.maxAnswers ? { paused: true as const } : {}) })),
      waiting: Object.fromEntries(Object.entries(s.inbox).map(([a, d]) => [a, d.length])),
      ...(s.lastReview ? { lastReview: s.lastReview } : {}),
    };
  }
}
