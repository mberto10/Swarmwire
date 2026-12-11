// Savant, asked to point. It gets the record and a question and returns labels as text, never the answer itself.
// Labels are asked for as text because whole numbers came back split or garbled ("9, 71" for entry 971).
import { parseLabel } from "./record.ts";
import type { Message } from "./context.ts";

export interface Pointed {
  found: boolean;
  /** Entry numbers, in the order Savant named them. */
  named: number[];
  /** What Savant returned that is not a label. */
  unreadable: string[];
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  seconds: number;
}
export interface SavantOptions { apiKey?: string; baseUrl?: string; model?: string; effort?: "low" | "high" | "max"; timeoutMs?: number; fetch?: typeof fetch }

const SCHEMA = { type: "object", additionalProperties: false, required: ["found", "entries"], properties: { found: { type: "boolean" }, entries: { type: "array", items: { type: "string" } } } };

export class SavantError extends Error { constructor(message: string, readonly status = 0) { super(message); this.name = "SavantError"; } }

interface Raw { out: any; inputTokens: number; cachedTokens: number; outputTokens: number; seconds: number }

/** One request in a fixed structure. An empty answer, a refusal for load (429) or a server error is tried again, up to three times. */
async function structured(msgs: readonly Message[], name: string, schema: unknown, effort: "low" | "high" | "max", options: SavantOptions): Promise<Raw> {
  for (let attempt = 0; ; attempt++) {
    try { return await once(msgs, name, schema, effort, options); }
    catch (thrown) {
      // A request that timed out or lost its connection is tried again like an empty answer.
      const e = thrown instanceof SavantError ? thrown : new SavantError(`Savant could not be reached: ${thrown instanceof Error ? thrown.message : String(thrown)}`, -1);
      const again = e.status === 429 || e.status >= 500 || e.status === -1;
      if (!again || attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, e.status === 429 ? 20_000 : 3000));
    }
  }
}

async function once(msgs: readonly Message[], name: string, schema: unknown, effort: "low" | "high" | "max", options: SavantOptions): Promise<Raw> {
  const key = options.apiKey ?? process.env.SUBQ_API_KEY;
  if (!key) throw new SavantError("SUBQ_API_KEY is not set.");
  const t0 = Date.now();
  // Streamed: Savant sends nothing until it has finished reasoning, which can take minutes on a large record.
  const res = await (options.fetch ?? fetch)(`${options.baseUrl ?? "https://api.subq.ai/v1"}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: options.model ?? "subq-savant-1.4", reasoning_effort: effort, stream: true, stream_options: { include_usage: true }, messages: msgs, response_format: { type: "json_schema", json_schema: { name, strict: true, schema } } }),
    signal: AbortSignal.timeout(options.timeoutMs ?? 20 * 60_000),
  });
  if (!res.ok || !res.body) throw new SavantError(`Savant answered ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status);
  let content = "", usage: any = null, buffer = "", finish: unknown = null;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith("data:") || line.slice(5).trim() === "[DONE]") continue;
      let event: any;
      try { event = JSON.parse(line.slice(5)); } catch { continue; }
      if (event.error) throw new SavantError(`Savant failed: ${JSON.stringify(event.error).slice(0, 300)}`);
      if (event.usage) usage = event.usage;
      if (event.choices?.[0]?.finish_reason) finish = event.choices[0].finish_reason;
      const delta = event.choices?.[0]?.delta?.content;
      if (typeof delta === "string") content += delta;
    }
  }
  if (!content.trim()) throw new SavantError(`Savant returned no answer (finish: ${String(finish)}, ${usage?.completion_tokens ?? "?"} tokens generated).`, -1);
  let out: unknown;
  try { out = JSON.parse(content); } catch { throw new SavantError(`Savant's answer is not in the structure: ${content.slice(0, 200)}`); }
  return { out, inputTokens: usage?.prompt_tokens ?? 0, cachedTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0, outputTokens: usage?.completion_tokens ?? 0, seconds: (Date.now() - t0) / 1000 };
}

function labels(list: unknown, most: number): { named: number[]; unreadable: string[] } {
  const named: number[] = [], unreadable: string[] = [];
  for (const x of (Array.isArray(list) ? list : []).slice(0, most)) {
    const n = parseLabel(x);
    if (n === null) unreadable.push(String(x)); else if (!named.includes(n)) named.push(n);
  }
  return { named, unreadable };
}

/** Ask Savant where something is: labels only. */
export async function point(msgs: readonly Message[], options: SavantOptions = {}): Promise<Pointed> {
  const r = await structured(msgs, "recall", SCHEMA, options.effort ?? "low", options);
  // When Savant says nothing was found, whatever it put in the list (often the words "not found") names nothing.
  const { named, unreadable } = labels(r.out.found === false ? [] : r.out.entries, 3);
  return { found: r.out.found === true && named.length > 0, named, unreadable, inputTokens: r.inputTokens, cachedTokens: r.cachedTokens, outputTokens: r.outputTokens, seconds: r.seconds };
}

export interface Read {
  /** Savant's own words. Not a quote from the record. */
  answer: string;
  /** Whether Savant says the record holds enough to answer. */
  enough: boolean;
  /** The entries Savant says its answer rests on. */
  named: number[];
  unreadable: string[];
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  seconds: number;
}
const READ_SCHEMA = { type: "object", additionalProperties: false, required: ["enough", "answer", "entries"], properties: { enough: { type: "boolean" }, answer: { type: "string" }, entries: { type: "array", items: { type: "string" } } } };

/** Ask Savant a question that needs many entries read together. It answers in its own words and names what it relied on. */
export async function read(msgs: readonly Message[], options: SavantOptions = {}): Promise<Read> {
  const r = await structured(msgs, "reading", READ_SCHEMA, options.effort ?? "high", options);
  const { named, unreadable } = labels(r.out.entries, 12);
  return { answer: String(r.out.answer ?? "").trim(), enough: r.out.enough === true, named, unreadable, inputTokens: r.inputTokens, cachedTokens: r.cachedTokens, outputTokens: r.outputTokens, seconds: r.seconds };
}
