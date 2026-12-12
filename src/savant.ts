// Savant, asked in a fixed structure. `point` gets the record and a question and returns labels as text, never the
// answer itself; `read` returns an answer in Savant's own words and the labels it rests on.
// Labels are asked for as text because whole numbers came back split or garbled ("9, 71" for entry 971).
import { z } from "zod";
import { setTimeout as delay } from "node:timers/promises";
import { parseLabel } from "./record.ts";
import type { Message } from "./context.ts";

export interface Pointed {
  found: boolean;
  /** Entry numbers, in the order Savant named them. */
  named: number[];
  /** What Savant returned that is not a label. */
  unreadable: string[];
  /** Of the attempt that was answered. */
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  /** From the first attempt to the answer: every attempt, and the waits between them. */
  seconds: number;
  /** How often the request was sent: 1 unless it was tried again. */
  attempts: number;
}
export interface SavantOptions {
  apiKey?: string; baseUrl?: string; model?: string; effort?: "low" | "high" | "max"; timeoutMs?: number; fetch?: typeof fetch;
  /** Every attempt is sent through this (the ledger passes its scheduler), so a request that is sent again is counted again. The wait before a new attempt is outside it. */
  schedule?: <T>(send: () => Promise<T>) => Promise<T>;
  /** The wait before a new attempt (default: a timer). */
  sleep?: (ms: number) => Promise<void>;
}

const recallResponse = z.strictObject({ found: z.boolean(), entries: z.array(z.string()) });
const { $schema: _recall, ...SCHEMA } = z.toJSONSchema(recallResponse);

/** `again`: the request may be sent again (Savant was busy, failed, could not be reached, or sent nothing). */
export class SavantError extends Error { constructor(message: string, readonly status = 0, readonly again = status === 429 || status >= 500 || status === -1) { super(message); this.name = "SavantError"; } }

interface Raw { out: Record<string, unknown>; inputTokens: number; cachedTokens: number; outputTokens: number; seconds: number; attempts: number }

/**
 * One request in a fixed structure. An empty answer, a refusal for load (429), a server error, a request that
 * timed out, or a connection that fails or breaks is tried again, up to three times in all. A refusal to answer and
 * an answer cut off at the output limit are not: the same request would end the same way, and each attempt sends
 * the whole record.
 */
export async function structured(msgs: readonly Message[], name: string, schema: unknown, effort: "low" | "high" | "max", options: SavantOptions, signal?: AbortSignal): Promise<Raw> {
  // Before anything is scheduled: a request that cannot be sent must not count against the limits.
  if (!(options.apiKey ?? process.env.SUBQ_API_KEY)) throw new SavantError("SUBQ_API_KEY is not set.");
  const t0 = Date.now();
  const schedule = options.schedule ?? (<T>(send: () => Promise<T>) => send());
  const sleep = options.sleep ?? ((ms: number) => delay(ms, undefined, { signal }));
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    try { return { ...(await schedule(() => once(msgs, name, schema, effort, options, signal))), seconds: (Date.now() - t0) / 1000, attempts: attempt }; }
    catch (e) {
      signal?.throwIfAborted();
      if (!(e instanceof SavantError) || !e.again || attempt >= 3) throw e;
      await sleep(e.status === 429 ? 20_000 : 3000);
    }
  }
}

/** What went wrong while talking to Savant, as a SavantError. A timeout and a connection that failed or broke are tried again. */
function failed(e: unknown, what: string, timeoutMs: number): SavantError {
  if (e instanceof SavantError) return e;
  const name = (e as Error)?.name;
  if (name === "TimeoutError" || name === "AbortError") return new SavantError(`Savant did not finish within ${Math.round(timeoutMs / 1000)} s (${what}).`, -1);
  return new SavantError(`${what}: ${(e as Error)?.message ?? String(e)}`, 0, true);
}

async function once(msgs: readonly Message[], name: string, schema: unknown, effort: "low" | "high" | "max", options: SavantOptions, signal?: AbortSignal): Promise<Omit<Raw, "seconds" | "attempts">> {
  signal?.throwIfAborted(); // The review may have been cancelled in the scheduler queue.
  const key = options.apiKey ?? process.env.SUBQ_API_KEY;
  const timeoutMs = options.timeoutMs ?? 20 * 60_000;
  // Streamed: Savant sends nothing until it has finished reasoning, which can take minutes on a large record.
  let res: Response;
  try {
    const timeout = AbortSignal.timeout(timeoutMs);
    res = await (options.fetch ?? fetch)(`${options.baseUrl ?? "https://api.subq.ai/v1"}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: options.model ?? "subq-savant-1.4", reasoning_effort: effort, stream: true, stream_options: { include_usage: true }, messages: msgs, response_format: { type: "json_schema", json_schema: { name, strict: true, schema } } }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (e) { throw failed(e, "Savant could not be reached", timeoutMs); }
  if (!res.ok || !res.body) throw new SavantError(`Savant answered ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`, res.status);
  let content = "", refusal = "", usage: any = null, buffer = "", finish: unknown = null;
  const take = (raw: string) => {
    const line = raw.trim();
    if (!line.startsWith("data:") || line.slice(5).trim() === "[DONE]") return;
    let event: any;
    try { event = JSON.parse(line.slice(5)); } catch { return; }
    if (!event || typeof event !== "object") return; // "data: null"
    if (event.error) throw new SavantError(`Savant failed: ${JSON.stringify(event.error).slice(0, 300)}`);
    if (event.usage) usage = event.usage;
    const choice = event.choices?.[0];
    if (choice?.finish_reason) finish = choice.finish_reason;
    if (typeof choice?.delta?.content === "string") content += choice.delta.content;
    if (typeof choice?.delta?.refusal === "string") refusal += choice.delta.refusal;
  };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) { take(buffer.slice(0, nl)); buffer = buffer.slice(nl + 1); }
    }
  } catch (e) { throw failed(e, "The connection to Savant broke in the middle of its answer", timeoutMs); }
  // The last line may come without a line break after it.
  take(buffer + decoder.decode());
  // A refusal would otherwise look like an empty answer, and the whole record would be sent three times to hear it again.
  if (refusal.trim()) throw new SavantError(`Savant refused to answer: ${refusal.trim().slice(0, 300)}`, 0, false);
  const cutOff = finish === "length" ? ` It was cut off at the output limit (finish: length, ${usage?.completion_tokens ?? "?"} tokens generated).` : "";
  if (!content.trim()) throw new SavantError(`Savant returned no answer (finish: ${String(finish)}, ${usage?.completion_tokens ?? "?"} tokens generated).${cutOff}`, cutOff ? 0 : -1, !cutOff);
  let out: unknown;
  try { out = JSON.parse(content); } catch { throw new SavantError(`Savant's answer is not in the structure: ${content.slice(0, 200)}${cutOff}`); }
  if (!out || typeof out !== "object" || Array.isArray(out)) throw new SavantError(`Savant's answer is not in the structure: ${content.slice(0, 200)}`);
  return { out: out as Record<string, unknown>, inputTokens: usage?.prompt_tokens ?? 0, cachedTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0, outputTokens: usage?.completion_tokens ?? 0 };
}

/** The first `most` different entries named, and what was given that is not a label. A label given twice counts once, so it does not take the place of another. */
function labels(list: string[], most: number): { named: number[]; unreadable: string[] } {
  const named: number[] = [], unreadable: string[] = [];
  for (const x of list) {
    const n = parseLabel(x);
    if (n === null) { if (unreadable.length < most) unreadable.push(x); }
    else if (!named.includes(n) && named.length < most) named.push(n);
  }
  return { named, unreadable };
}

/** Ask Savant where something is: labels only. */
export async function point(msgs: readonly Message[], options: SavantOptions = {}): Promise<Pointed> {
  const { out, ...usage } = await structured(msgs, "recall", SCHEMA, options.effort ?? "low", options);
  const parsed = recallResponse.safeParse(out);
  if (!parsed.success || (parsed.data.found && !parsed.data.entries.length)) throw new SavantError("Savant returned an invalid recall response.");
  // When Savant says nothing was found, whatever it put in the list (often the words "not found") names nothing.
  const { named, unreadable } = labels(parsed.data.found ? parsed.data.entries : [], 3);
  return { found: named.length > 0, named, unreadable, ...usage };
}

export interface Read {
  /** Savant's own words. Not a quote from the record. */
  answer: string;
  /** Whether Savant says the record holds enough to answer. */
  enough: boolean;
  /** The entries Savant says its answer rests on. */
  named: number[];
  unreadable: string[];
  /** Of the attempt that was answered. */
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  /** From the first attempt to the answer: every attempt, and the waits between them. */
  seconds: number;
  attempts: number;
}
const readingResponse = z.strictObject({ enough: z.boolean(), answer: z.string(), entries: z.array(z.string()) });
const { $schema: _reading, ...READ_SCHEMA } = z.toJSONSchema(readingResponse);

/** Ask Savant a question that needs many entries read together. It answers in its own words and names what it relied on. */
export async function read(msgs: readonly Message[], options: SavantOptions = {}): Promise<Read> {
  const { out, ...usage } = await structured(msgs, "reading", READ_SCHEMA, options.effort ?? "high", options);
  const parsed = readingResponse.safeParse(out);
  if (!parsed.success || !parsed.data.answer.trim()) throw new SavantError("Savant returned an invalid reading response.");
  const { enough, answer, entries } = parsed.data;
  return { answer: answer.trim(), enough, ...labels(entries, 12), ...usage };
}
