// The record: entries that are appended and never changed. Each has a number that is never reused, and a label
// made from it ("#00971"). Entries are kept as JSON lines in volumes: when a volume is full a new one is started,
// and the numbering goes on.
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmdirSync, statSync, writeFileSync } from "node:fs";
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
  /** The number of the entry this one replies to. */
  re?: number;
}
export type NewEntry = Pick<Entry, "writer" | "kind" | "text"> & { meta?: Record<string, string>; at?: string; /** The entry this replies to: its number or its label. */ replyTo?: number | string };

export const label = (n: number) => `#${String(n).padStart(5, "0")}`;

/** "#00971", "[#00971]" or "971" as text -> 971. Anything else is not a label. */
export function parseLabel(x: unknown): number | null {
  const m = /^\[?#?0*(\d{1,9})\]?$/.exec(String(x).trim());
  return m ? Number(m[1]) : null;
}

/**
 * An entry as the model reads it: label, writer, kind, when it was written (UTC, to the minute), what it replies to.
 * Text longer than `maxChars` is cut for the model only; the record keeps all of it.
 */
export function render(e: Entry, maxChars = 6000): string {
  const meta = e.meta ? Object.entries(e.meta).map(([k, v]) => ` | ${k} ${v}`).join("") : "";
  const when = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(e.at) ? ` | ${e.at.slice(0, 10)} ${e.at.slice(11, 16)}` : "";
  const re = e.re ? ` | reply to ${label(e.re)}` : "";
  const text = e.text.trim();
  return `[${label(e.n)}] ${e.writer} | ${e.kind}${when}${re}${meta}\n${text.length > maxChars ? `${text.slice(0, maxChars)} [cut]` : text}`;
}

const volumeFile = (v: number) => `volume-${String(v).padStart(4, "0")}.jsonl`;
const pause = (ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/**
 * The record. Several processes may write to the same folder at once (each agent's own server, for example):
 * an append takes a lock on the folder, reads what others have written since, and only then gives the entry its
 * number. Every read first picks up what others have appended.
 */
export class LedgerRecord {
  private volumes: Entry[][] = [[]];
  /** How many bytes of each volume's file have been read. */
  private offsets: number[] = [0];

  /** `dir`: where the volumes are kept. Without it the record lives in memory only. */
  constructor(private readonly dir?: string) {
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    this.locked(() => { if (!existsSync(join(dir, volumeFile(1)))) writeFileSync(join(dir, volumeFile(1)), ""); });
    this.refresh();
  }

  /** Run `fn` while holding the folder's lock. A lock left by a process that died is taken over after 10 seconds. Not re-entrant. */
  locked<T>(fn: () => T): T {
    if (!this.dir) return fn();
    const lock = join(this.dir, ".lock");
    for (let waited = 0; ; waited += 5) {
      try { mkdirSync(lock); break; }
      catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
        try { if (Date.now() - statSync(lock).mtimeMs > 10_000) { rmdirSync(lock); continue; } } catch { continue; }
        if (waited > 30_000) throw new Error(`The record in ${this.dir} is locked by another process.`);
        pause(5);
      }
    }
    try { return fn(); } finally { try { rmdirSync(lock); } catch { /* taken over as stale: nothing to release */ } }
  }

  /** A small JSON file kept beside the volumes (the board's state). Read and write it inside `locked`. */
  readSide<T>(name: string, empty: T): T {
    if (!this.dir) return (this.side.get(name) as T | undefined) ?? empty;
    const path = join(this.dir, name);
    return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : empty;
  }
  writeSide(name: string, value: unknown): void {
    if (!this.dir) { this.side.set(name, value); return; }
    writeFileSync(join(this.dir, name), JSON.stringify(value));
  }
  private side = new Map<string, unknown>();

  /** Read what other processes have written since the last look: new lines of known volumes, and new volumes. */
  private refresh(): void {
    if (!this.dir) return;
    const files = readdirSync(this.dir).filter((f) => /^volume-\d{4}\.jsonl$/.test(f)).sort();
    files.forEach((f, v) => {
      const path = join(this.dir!, f);
      const from = this.offsets[v] ?? 0;
      const size = statSync(path).size;
      if (!this.volumes[v]) { this.volumes[v] = []; this.offsets[v] = 0; }
      if (size <= from) return;
      const fd = openSync(path, "r");
      try {
        const buffer = Buffer.alloc(size - from);
        readSync(fd, buffer, 0, buffer.length, from);
        // Only whole lines: a writer may be in the middle of one.
        const end = buffer.lastIndexOf(10);
        if (end < 0) return;
        for (const line of buffer.subarray(0, end).toString("utf8").split("\n")) if (line) this.volumes[v]!.push(JSON.parse(line) as Entry);
        this.offsets[v] = from + end + 1;
      } finally { closeSync(fd); }
    });
  }

  get size(): number { this.refresh(); return this.volumes.reduce((n, v) => n + v.length, 0); }
  /** The volume entries are appended to. */
  get current(): readonly Entry[] { this.refresh(); return this.volumes.at(-1)!; }
  /** The volumes that are full, oldest first. */
  get older(): readonly (readonly Entry[])[] { this.refresh(); return this.volumes.slice(0, -1); }

  append(input: NewEntry): Entry {
    if (!input.text?.trim()) throw new Error("An entry needs text.");
    return this.locked(() => {
      this.refresh();
      const n = this.volumes.reduce((count, v) => count + v.length, 0) + 1;
      const re = input.replyTo === undefined ? null : typeof input.replyTo === "number" ? input.replyTo : parseLabel(input.replyTo);
      if (input.replyTo !== undefined && (re === null || re < 1 || re >= n)) throw new Error(`There is no entry ${String(input.replyTo)} to reply to.`);
      const e: Entry = { n, writer: input.writer, kind: input.kind, text: input.text, at: input.at ?? new Date().toISOString(), ...(input.meta ? { meta: input.meta } : {}), ...(re ? { re } : {}) };
      if (this.dir) { appendFileSync(join(this.dir, volumeFile(this.volumes.length)), `${JSON.stringify(e)}\n`); this.refresh(); }
      else this.volumes.at(-1)!.push(e);
      return e;
    });
  }

  /** The entry with this number, from any volume. */
  get(n: number): Entry | undefined {
    this.refresh();
    for (const v of this.volumes) { const first = v[0]?.n; if (first !== undefined && n >= first && n < first + v.length) return v[n - first]; }
    return undefined;
  }

  /** The thread an entry belongs to: the entry it goes back to, and every reply to it or to one of its replies, in order. */
  thread(n: number): Entry[] {
    this.refresh();
    let root = this.get(n);
    if (!root) return [];
    while (root.re) { const up = this.get(root.re); if (!up) break; root = up; }
    const inThread = new Set([root.n]);
    const out = [root];
    for (const v of this.volumes) for (const e of v) if (e.re && inThread.has(e.re)) { inThread.add(e.n); out.push(e); }
    return out;
  }

  /** Close the current volume and start the next. Numbers go on. If another process has just done so, nothing happens. */
  startVolume(): void {
    this.locked(() => {
      this.refresh();
      if (!this.volumes.at(-1)!.length) return;
      this.volumes.push([]); this.offsets.push(0);
      if (this.dir) writeFileSync(join(this.dir, volumeFile(this.volumes.length)), "");
    });
  }
}
