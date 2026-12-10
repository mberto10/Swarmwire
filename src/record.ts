// The record: entries that are appended and never changed. Each has a number that is never reused, and a label
// made from it ("#00971"). Entries are kept as JSON lines in volumes: when a volume is full a new one is started,
// and the numbering goes on.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface Entry {
  /** The entry's number, from 1, across all volumes. */
  n: number;
  /** Who wrote it: an agent's name, a person, a system. */
  writer: string;
  /** What it is, in the writer's own terms: "action", "result", "note", "event". */
  kind: string;
  text: string;
  /** When it was appended (ISO 8601). */
  at: string;
  meta?: Record<string, string>;
}
export type NewEntry = Pick<Entry, "writer" | "kind" | "text"> & { meta?: Record<string, string>; at?: string };

export const label = (n: number) => `#${String(n).padStart(5, "0")}`;

/** "#00971", "[#00971]" or "971" as text -> 971. Anything else is not a label. */
export function parseLabel(x: unknown): number | null {
  const m = /^\[?#?0*(\d{1,9})\]?$/.exec(String(x).trim());
  return m ? Number(m[1]) : null;
}

/** An entry as the model reads it. Text longer than `maxChars` is cut for the model only; the record keeps all of it. */
export function render(e: Entry, maxChars = 6000): string {
  const meta = e.meta ? Object.entries(e.meta).map(([k, v]) => ` | ${k} ${v}`).join("") : "";
  const text = e.text.trim();
  return `[${label(e.n)}] ${e.writer} | ${e.kind}${meta}\n${text.length > maxChars ? `${text.slice(0, maxChars)} [cut]` : text}`;
}

const volumeFile = (v: number) => `volume-${String(v).padStart(4, "0")}.jsonl`;

export class LedgerRecord {
  private volumes: Entry[][] = [];

  /** `dir`: where the volumes are kept. Without it the record lives in memory only. */
  constructor(private readonly dir?: string) {
    if (!dir) { this.volumes = [[]]; return; }
    mkdirSync(dir, { recursive: true });
    const files = readdirSync(dir).filter((f) => /^volume-\d{4}\.jsonl$/.test(f)).sort();
    this.volumes = files.map((f) => readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Entry));
    if (!this.volumes.length) { this.volumes = [[]]; writeFileSync(join(dir, volumeFile(1)), ""); }
  }

  get size(): number { return this.volumes.reduce((n, v) => n + v.length, 0); }
  /** The volume entries are appended to. */
  get current(): readonly Entry[] { return this.volumes.at(-1)!; }
  /** The volumes that are full, oldest first. */
  get older(): readonly (readonly Entry[])[] { return this.volumes.slice(0, -1); }

  append(input: NewEntry): Entry {
    if (!input.text?.trim()) throw new Error("An entry needs text.");
    const e: Entry = { n: this.size + 1, writer: input.writer, kind: input.kind, text: input.text, at: input.at ?? new Date().toISOString(), ...(input.meta ? { meta: input.meta } : {}) };
    this.volumes.at(-1)!.push(e);
    if (this.dir) appendFileSync(join(this.dir, volumeFile(this.volumes.length)), `${JSON.stringify(e)}\n`);
    return e;
  }

  /** The entry with this number, from any volume. */
  get(n: number): Entry | undefined {
    for (const v of this.volumes) { const first = v[0]?.n; if (first !== undefined && n >= first && n < first + v.length) return v[n - first]; }
    return undefined;
  }

  /** Close the current volume and start the next. Numbers go on. */
  startVolume(): void {
    if (!this.current.length) return;
    this.volumes.push([]);
    if (this.dir && !existsSync(join(this.dir, volumeFile(this.volumes.length)))) writeFileSync(join(this.dir, volumeFile(this.volumes.length)), "");
  }
}
