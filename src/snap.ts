// Snap, SubQ's decision model: it answers yes/no and choice questions with probabilities, reads 384K tokens, and
// takes up to 128 questions in one request. The ledger uses it for two things.
//   gate: does this entry answer the question? One yes/no per entry Savant named. Garbled or unrelated entries
//         get a probability near 0. Entries that are close but wrong often pass, so it is a filter, not a proof.
//   scan: recall from a volume Savant no longer holds. The volume is cut into parts of 200 entries; each part is
//         one request asking every question as a choice among its entries and "none". No cache is involved.
import { render, type Entry } from "./record.ts";

export interface SnapOptions { apiKey?: string; baseUrl?: string; model?: string; timeoutMs?: number; fetch?: typeof fetch; parallel?: number }
export class SnapError extends Error { constructor(message: string, readonly status = 0) { super(message); this.name = "SnapError"; } }

async function decide(state: string, questions: Record<string, unknown>, options: SnapOptions): Promise<Record<string, any>> {
  const key = options.apiKey ?? process.env.SUBQ_API_KEY;
  if (!key) throw new SnapError("SUBQ_API_KEY is not set.");
  for (let attempt = 0; ; attempt++) {
    const res = await (options.fetch ?? fetch)(`${options.baseUrl ?? "https://api.subq.ai/v1"}/systemone`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: options.model ?? "subq-snap-1.3", state, questions }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 5 * 60_000),
    });
    if (res.ok) return ((await res.json()) as { answers: Record<string, any> }).answers;
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await new Promise((r) => setTimeout(r, 5000 * (attempt + 1))); continue; }
    throw new SnapError(`Snap answered ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status);
  }
}

async function pool<T, R>(items: readonly T[], width: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => { for (let i; (i = next++) < items.length; ) out[i] = await fn(items[i]!); }));
  return out;
}

/** The probability, per entry, that it answers the question. */
export async function gate(question: string, entries: readonly Entry[], options: SnapOptions = {}): Promise<number[]> {
  return pool(entries, options.parallel ?? 8, async (e) => {
    const answers = await decide(`Someone asks a record this question: ${question}\n\nThis entry of the record was named as the answer:\n\n${render(e)}`, {
      fits: { type: "noul", instructions: "Does this entry answer the question?", criteria: { true: "The entry shows what the question asks about, and is the kind of entry asked for", false: "The entry is about something else, or is not the kind of entry asked for" } },
    }, options);
    return Number(answers.fits?.noul ?? 0);
  });
}

export interface Candidate { n: number; probability: number }
export const SCAN_PART = 200; // entries per request; a choice takes at most 255 options

/** For each question, the entries of this volume that Snap picks, most probable first. */
export async function scan(questions: readonly string[], entries: readonly Entry[], options: SnapOptions & { atLeast?: number } = {}): Promise<Candidate[][]> {
  if (questions.length > 128) throw new SnapError("Snap takes at most 128 questions in one request.");
  const parts = Array.from({ length: Math.ceil(entries.length / SCAN_PART) }, (_, i) => entries.slice(i * SCAN_PART, (i + 1) * SCAN_PART));
  const answers = await pool(parts, options.parallel ?? 6, (part) => decide(
    `This is part of a record: everything that was written to it, in order.\n\n${part.map((e) => render(e)).join("\n\n")}`,
    Object.fromEntries(questions.map((q, i) => [`q${i}`, { type: "choice", instructions: `Question: ${q} Which entry of this part of the record answers it? Entries are named by their number: e41 is the entry [#00041].`, criteria: Object.fromEntries([...part.map((e) => [`e${e.n}`, null] as const), ["none", "No entry in this part of the record answers the question"]]) }])),
    options,
  ));
  return questions.map((_, i) => answers
    .map((a) => a[`q${i}`])
    .filter((a) => a && a.choice !== "none")
    .map((a) => ({ n: Number(String(a.choice).slice(1)), probability: Number(a.probabilities?.[a.choice] ?? 0) }))
    .filter((c) => c.probability >= (options.atLeast ?? 0.5))
    .sort((x, y) => y.probability - x.probability));
}
