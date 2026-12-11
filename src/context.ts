// The request Savant reads. Savant serves the beginning of a request from its cache only when that beginning is
// made of whole messages it has seen before. So the record is cut into segments that never change once they are
// full, each a message of its own, followed by one short message with the newest entries, and the question last.
// An append then changes only the last record message; everything before it is read from the cache.
import { render, type Entry } from "./record.ts";

export const CHARS_PER_TOKEN = 3.8; // measured on agent traces and filings: 3.8 to 4.2

export interface Segments { sealed: string[]; tail: string }

/**
 * Cut entries into segments of at least `sealChars` characters. Where a segment ends depends only on the entries
 * before that point, so appending never moves an earlier boundary.
 */
export function segments(entries: readonly Entry[], sealChars = 60_000, maxEntryChars?: number): Segments {
  const sealed: string[] = [];
  let open: string[] = [];
  let chars = 0;
  for (const e of entries) {
    const text = render(e, maxEntryChars);
    open.push(text);
    chars += text.length + 2;
    if (chars >= sealChars) { sealed.push(open.join("\n\n")); open = []; chars = 0; }
  }
  return { sealed, tail: open.join("\n\n") };
}

export interface Message { role: "system" | "user"; content: string }

export const SYSTEM = "You are the memory of a group. You point to entries of its record by label. You answer only in the given structure.";

export type ContextOptions = { describe?: string; sealChars?: number; maxEntryChars?: number; /** The current time, told to the model with the question (default: now). */ now?: Date; /** The group's goal and its state, told to the model with the question of an ask. It goes in the last message, which is never read from the cache, so changing it costs nothing. */ goal?: string };
const clock = (options: ContextOptions) => `It is now ${(options.now ?? new Date()).toISOString().slice(0, 16).replace("T", " ")} UTC.`;

/** The record as messages, the same for recall and for ask. (Savant still keeps a cache per reasoning effort, and the two use different efforts.) */
function recordMessages(entries: readonly Entry[], options: ContextOptions): Message[] {
  const { sealed, tail } = segments(entries, options.sealChars, options.maxEntryChars);
  const intro = `${options.describe ?? "This is a record: everything that was written to it, in order."} Each entry starts with its label in square brackets, such as [#00041], then who wrote it, what kind of entry it is, when it was written (UTC), and the entry it replies to if it is a reply.`;
  const parts = [...sealed, ...(tail ? [tail] : [])];
  return [
    { role: "system", content: SYSTEM },
    ...parts.map((text, i) => ({ role: "user" as const, content: i === 0 ? `${intro}\n\n${text}` : `More of the record, added later:\n\n${text}` })),
  ];
}

/** Where is this? Savant names entries and writes nothing else. */
export function messages(entries: readonly Entry[], question: string, options: ContextOptions = {}): Message[] {
  return [
    ...recordMessages(entries, options),
    { role: "user", content: `${clock(options)}\nQuestion: ${question}\n\nName the entry that answers this, the best one first, at most three. Copy each entry's label exactly as it is written in the record, such as #00041. If no entry in the record answers it, say it was not found and name none.` },
  ];
}

/** A question that needs many entries read together: how many, which ones, what happened overall. Savant answers in its own words. */
export function askMessages(entries: readonly Entry[], question: string, options: ContextOptions = {}): Message[] {
  return [
    ...recordMessages(entries, options),
    { role: "user", content: `${clock(options)}\n${options.goal ? `${options.goal}\n(The goal and the state of its criteria are kept beside the record and are current.)\n\n` : ""}Question: ${question}\n\nAnswer from the record only, as shortly as the question allows. When the answer is a list, give every item that applies and no other; when it is a count, count the entries, do not estimate. Name things as the record names them. Then give the labels of the entries your answer rests on, at most twelve, copied exactly, such as #00041. If the record does not hold enough to answer, say so in the answer and set \`enough\` to false.` },
  ];
}

export const estimateTokens = (msgs: readonly Message[]) => Math.ceil(msgs.reduce((n, m) => n + m.content.length, 0) / CHARS_PER_TOKEN);
