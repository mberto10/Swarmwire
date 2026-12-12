// The record: entries that are appended and never changed. Each has a number that is never reused, and a label
// made from it ("#00971"). Entries are kept as JSON lines in volumes: when a volume is full a new one is started,
// and the numbering goes on.
import { randomBytes } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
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

interface AppendOptions { newVolumeIf?: (current: readonly Entry[]) => boolean }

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
  sizeOption("maxEntryChars", maxChars);
  const meta = e.meta ? Object.entries(e.meta).map(([k, v]) => ` | ${k} ${v}`).join("") : "";
  const when = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(e.at) ? ` | ${e.at.slice(0, 10)} ${e.at.slice(11, 16)}` : "";
  const re = e.re ? ` | reply to ${label(e.re)}` : "";
  const text = e.text.trim();
  // A character outside the basic plane is two code units: the cut never falls between them.
  const cut = text.length > maxChars ? Math.max(0, Math.floor(maxChars) - (/[\uD800-\uDBFF]/.test(text[Math.floor(maxChars) - 1] ?? "") ? 1 : 0)) : -1;
  return `[${label(e.n)}] ${e.writer} | ${e.kind}${when}${re}${meta}\n${cut >= 0 ? `${text.slice(0, cut)} [cut]` : text}`;
}

/** A size given as an option has to be a number above zero. NaN would switch the limit off without a word. */
export function sizeOption(name: string, value: number | undefined): void {
  if (value !== undefined && !(typeof value === "number" && Number.isFinite(value) && value > 0)) throw new RangeError(`${name} must be a number above zero, not ${String(value)}.`);
}

const oneLine = (x: unknown) => typeof x === "string" && x.trim() !== "" && !/[\r\n\u2028\u2029]/.test(x);
/** The number of the entry a reply names: a whole number from 1, or a label. Anything else names no entry. */
const replyNumber = (x: unknown): number | null => { const n = typeof x === "number" ? x : typeof x === "string" ? parseLabel(x) : null; return n !== null && Number.isInteger(n) && n >= 1 ? n : null; };
/** What an entry must be before it gets a number. The writer and the kind stand in the entry's first line as the model reads it, so neither may hold a line break. */
function check(input: NewEntry): void {
  if (typeof input?.text !== "string" || !input.text.trim()) throw new Error("An entry needs text.");
  if (!oneLine(input.writer)) throw new Error("An entry needs a writer: a name, on one line.");
  if (!oneLine(input.kind)) throw new Error("An entry needs a kind: a word such as note or result, on one line.");
  if (input.replyTo !== undefined && replyNumber(input.replyTo) === null) throw new Error(`There is no entry ${String(input.replyTo)} to reply to.`);
}
/** A line of a volume as an entry, or null when it is not one (a line a writer did not finish, or a file someone edited). */
function parseEntry(line: string): Entry | null {
  let e: any;
  try { e = JSON.parse(line); } catch { return null; }
  if (!e || typeof e !== "object" || !Number.isInteger(e.n) || e.n < 1 || typeof e.writer !== "string" || typeof e.kind !== "string" || typeof e.text !== "string" || typeof e.at !== "string") return null;
  if (e.meta && typeof e.meta === "object") Object.freeze(e.meta);
  return Object.freeze(e) as Entry;
}

/** The lock was taken over while this process held it. Thrown before anything is written, so the step can be done again. */
export class LockLost extends Error { constructor(message: string) { super(message); this.name = "LockLost"; } }
const STALE_MS = 10_000;



const volumeFile = (v: number) => `volume-${String(v).padStart(4, "0")}.jsonl`;
const pause = (ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
const code = (e: unknown) => (e as NodeJS.ErrnoException).code;

/**
 * The record. Several processes may write to the same folder at once (each agent's own server, for example):
 * an append takes a lock on the folder, reads what others have written since, and only then gives the entry its
 * number. Every read first picks up what others have appended. Entries are frozen: what is read from the record
 * cannot be changed through it.
 */
export class LedgerRecord {
  private volumes: Entry[][] = [[]];
  /** Bytes read from each volume, including a complete final entry whose newline is still missing. */
  private offsets: { bytes: number; needsNewline: boolean }[] = [{ bytes: 0, needsNewline: false }];
  /** The number of the last entry. */
  private last = 0;
  /** Lines that are not entries, and how many of them came since the last entry (each may have been one, so the next number may be that much higher). */
  private damagedLines = 0;
  private slack = 0;
  /** This process's token in the lock file while it holds the lock. */
  private held: string | null = null;

  /** `dir`: where the volumes are kept. Without it the record lives in memory only. */
  constructor(private readonly dir?: string) {
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    this.locked(() => { if (!existsSync(join(dir, volumeFile(1)))) writeFileSync(join(dir, volumeFile(1)), "", { flag: "wx" }); });
    this.refresh();
  }

  /**
   * Run `fn` while holding the folder's lock. The lock is a file that holds its owner's token. One older than 10
   * seconds was left by a process that died (or one that stalled) and is taken over; a process that was taken over
   * finds out before it writes (`LockLost`) and writes nothing. Not re-entrant.
   */
  locked<T>(fn: () => T): T {
    if (!this.dir) return fn();
    if (this.held) throw new Error("The record's lock is held here already: `locked` cannot be called inside `locked`.");
    const lock = join(this.dir, ".lock"), token = `${process.pid}.${randomBytes(8).toString("hex")}`, since = Date.now();
    for (;;) {
      try { writeFileSync(lock, token, { flag: "wx" }); break; }
      catch (e) { if (code(e) !== "EEXIST" && code(e) !== "EISDIR") throw e; }
      if (this.takeOver(lock)) continue;
      if (Date.now() - since > 30_000) throw new Error(`The record in ${this.dir} is locked by another process.`);
      pause(5);
    }
    this.held = token;
    try { return fn(); }
    finally {
      this.held = null;
      // Only its owner releases a lock: after a takeover the file is someone else's, or gone.
      try { if (readFileSync(lock, "utf8") === token) rmSync(lock); } catch { /* nothing to release */ }
    }
  }

  /**
   * Remove the lock if it is stale; true when it was. Several processes may find it stale at the same moment, and
   * the second must not remove the lock the first has made since. So removing is a turn only one process has at a
   * time (a file of its own, made and removed within the step), and the lock's age is looked at again inside it.
   * A lock that cannot be removed is an error, not a wait.
   */
  private takeOver(lock: string): boolean {
    const age = (path: string) => { try { return Date.now() - statSync(path).mtimeMs; } catch { return -1; } };
    if (age(lock) <= STALE_MS) return false;
    const turn = `${lock}.takeover`;
    try {
      try { writeFileSync(turn, "", { flag: "wx" }); }
      catch (e) {
        if (code(e) !== "EEXIST") throw e;
        // Another process has the turn. It lasts no longer than a few file operations: one this old was left by a process that died in it.
        if (age(turn) > STALE_MS) rmSync(turn, { force: true });
        return false;
      }
      try {
        if (age(lock) <= STALE_MS) return false;
        rmSync(lock, { recursive: true, force: true }); // an earlier version's lock was a folder
        return true;
      } finally { rmSync(turn, { force: true }); }
    } catch (e) { throw new Error(`The record in ${this.dir} is locked by another process: the lock is older than 10 seconds and cannot be removed (${(e as Error).message}).`); }
  }

  /** Before anything is written under the lock: is the lock still this process's? It is not after a stall of more than 10 seconds. */
  private stillHeld(): void {
    if (!this.dir || !this.held) return;
    let owner: string | null = null;
    try { owner = readFileSync(join(this.dir, ".lock"), "utf8"); } catch { /* gone */ }
    if (owner !== this.held) throw new LockLost(`The lock on the record in ${this.dir} was taken over while this process held it (a lock held for more than 10 seconds counts as left behind). Nothing was written.`);
  }

  /** A small JSON file kept beside the volumes (the board's state, the goal's). Read and write it inside `locked`. What is given and what is returned are copies. */
  readSide<T>(name: string, empty: T): T {
    if (!this.dir) return this.side.has(name) ? (structuredClone(this.side.get(name)) as T) : empty;
    const path = join(this.dir, name);
    return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : empty;
  }
  /** Written to a file of its own and then renamed, so a reader never finds half of it. */
  writeSide(name: string, value: unknown): void {
    if (!this.dir) { this.side.set(name, structuredClone(value)); return; }
    const text = JSON.stringify(value), temporary = join(this.dir, `${name}.${process.pid}.tmp`);
    this.stillHeld();
    writeFileSync(temporary, text);
    renameSync(temporary, join(this.dir, name));
  }
  private side = new Map<string, unknown>();

  /** Read what other processes have written since the last look: new lines of known volumes, and new volumes. */
  private refresh(): void {
    if (!this.dir) return;
    // A read without the lock can see a new volume's first entry and not the last entry of the volume before it,
    // which was written between the two looks. The second look sees both.
    let wrong: Error | null = null;
    for (let look = 0; look < 3; look++) { wrong = this.readNew(); if (!wrong) return; }
    throw wrong!;
  }

  /** One look. Everything is read and checked before any of it is kept, so a look that fails leaves no entry behind twice. */
  private readNew(): Error | null {
    const dir = this.dir!;
    const found = new Set(readdirSync(dir).flatMap((f) => { const m = /^volume-(\d{4,})\.jsonl$/.exec(f); return m && volumeFile(Number(m[1])) === f ? [Number(m[1])] : []; }));
    // A volume is the one its file name says, not the one its place in the folder's listing suggests.
    const highest = Math.max(this.volumes.length, ...found);
    for (let v = 1; v <= highest; v++) if (!found.has(v)) throw new Error(`The record in ${dir} is missing ${volumeFile(v)}. Its volumes are numbered without a gap: put the file back.`);
    const read: { v: number; entries: Entry[]; bytes: number; needsNewline: boolean }[] = [];
    let last = this.last, slack = this.slack, damaged = 0;
    for (let v = 0; v < highest; v++) {
      const path = join(dir, volumeFile(v + 1)), from = this.offsets[v]?.bytes ?? 0, size = statSync(path).size;
      if (size <= from) continue;
      const fd = openSync(path, "r");
      let buffer = Buffer.alloc(size - from);
      try { buffer = buffer.subarray(0, readSync(fd, buffer, 0, buffer.length, from)); } finally { closeSync(fd); }
      const lines = buffer.toString("utf8").split("\n");
      const entries: Entry[] = [];
      let needsNewline = false;
      for (const [i, line] of lines.entries()) {
        if (!line.trim()) continue;
        const e = parseEntry(line);
        // A writer may still be finishing the last line. Count a complete entry now, but leave an
        // incomplete one for the next look. A newline that arrives later reads as an empty line.
        if (i === lines.length - 1) {
          if (!e) break;
          needsNewline = true;
        }
        // A line that is not an entry is passed over and counted. It never stops the record from being read.
        if (!e) { damaged++; slack++; continue; }
        if (e.n < last + 1 || e.n > last + 1 + slack) return new Error(`The record in ${dir} does not continue: ${volumeFile(v + 1)} holds ${label(e.n)} ${last ? `after ${label(last)}` : "as its first entry"}.`);
        last = e.n; slack = 0;
        entries.push(e);
      }
      const consumed = needsNewline ? buffer.length : buffer.lastIndexOf(10) + 1;
      if (consumed) read.push({ v, entries, bytes: from + consumed, needsNewline });
    }
    for (let v = this.volumes.length; v < highest; v++) { this.volumes[v] = []; this.offsets[v] = { bytes: 0, needsNewline: false }; }
    for (const { v, entries, bytes, needsNewline } of read) {
      for (const e of entries) this.volumes[v]!.push(e);
      this.offsets[v] = { bytes, needsNewline };
    }
    this.last = last; this.slack = slack; this.damagedLines += damaged;
    return null;
  }

  /** The number of the last entry, which is how many entries were written. (Fewer can be read when lines are damaged.) */
  get size(): number { this.refresh(); return this.last; }
  /** Lines in the volumes that are not entries: a line a writer died in the middle of, or a file that was edited. They are passed over. */
  get damaged(): number { this.refresh(); return this.damagedLines; }
  /** The volume entries are appended to, as it is now: a copy, which later appends do not change. */
  get current(): readonly Entry[] { this.refresh(); return this.volumes.at(-1)!.slice(); }
  /** The volumes that are full, oldest first. */
  get older(): readonly (readonly Entry[])[] { this.refresh(); return this.volumes.slice(0, -1).map((v) => v.slice()); }
  /** The current volume and the full ones as they are at one moment. (`current` and then `older` are two looks: a volume closed between them would be in both.) */
  snapshot(): { current: readonly Entry[]; older: readonly (readonly Entry[])[] } {
    this.refresh();
    return { current: this.volumes.at(-1)!.slice(), older: this.volumes.slice(0, -1).map((v) => v.slice()) };
  }

  /** One look for an open-volume review. Count closed entries without copying them under the lock. */
  openSnapshot(): { current: readonly Entry[]; excludedVolumes: number; excludedEntries: number } {
    this.refresh();
    const excludedVolumes = this.volumes.length - 1;
    let excludedEntries = 0;
    for (let i = 0; i < excludedVolumes; i++) excludedEntries += this.volumes[i]!.length;
    return { current: this.volumes[excludedVolumes]!.slice(), excludedVolumes, excludedEntries };
  }

  /**
   * Append an entry. `newVolumeIf` is asked, while the lock is held, whether the current volume is full; if it says
   * so the volume is closed first. Asked there, two processes cannot both close a volume for the same reason.
   */
  append(input: NewEntry, options: AppendOptions = {}): Entry {
    check(input);
    for (let attempt = 1; ; attempt++) {
      try {
        return this.locked(() => this.appendHeld(input, options));
      } catch (e) { if (!(e instanceof LockLost) || attempt >= 3) throw e; /* nothing was written: take the lock again */ }
    }
  }

  /**
   * Append while already holding the lock (inside `locked`), so that a check, the entry and a side file can be
   * written as one step. The lock is not re-entrant: `append` cannot be called there.
   */
  appendHeld(input: NewEntry, options: AppendOptions = {}): Entry {
    check(input);
    if (this.dir && !this.held) throw new Error("appendHeld is for use inside `locked`; outside it, use append.");
    this.refresh();
    const re = input.replyTo === undefined ? null : replyNumber(input.replyTo);
    if (re !== null && !this.find(re)) throw new Error(`There is no entry ${String(input.replyTo)} to reply to.`);
    const { writer, kind, text, at, meta } = input;
    // Only a valid entry can close the volume. Assign its number after the callback, which may itself append in memory.
    const current = this.volumes.at(-1)!;
    const rotate = current.length > 0 && options.newVolumeIf?.(current.slice());
    const n = this.last + 1;
    // The entry is made of copies and frozen: the caller keeps no way to change what the record holds.
    const e: Entry = Object.freeze({ n, writer, kind, text, at: at ?? new Date().toISOString(), ...(meta ? { meta: Object.freeze({ ...meta }) } : {}), ...(re ? { re } : {}) });
    if (this.dir) {
      const path = join(this.dir, volumeFile(this.volumes.length + (rotate ? 1 : 0)));
      // Separate a complete or partial tail only as part of a successful append to that volume.
      const offset = this.offsets.at(-1)!;
      const separate = !rotate && (offset.needsNewline || statSync(path).size !== offset.bytes);
      const line = `${separate ? "\n" : ""}${JSON.stringify(e)}\n`;
      // The number above is only right while the lock is ours. After a stall another process may have taken it over and used the number.
      this.stillHeld();
      if (rotate) writeFileSync(path, line, { flag: "wx" });
      else appendFileSync(path, line);
      this.refresh();
    } else {
      if (rotate) this.startVolumeHeld();
      this.volumes.at(-1)!.push(e);
      this.last = n;
    }
    return e;
  }

  /** The entry with this number, from any volume. */
  get(n: number): Entry | undefined {
    this.refresh();
    return this.find(n);
  }
  private find(n: number): Entry | undefined {
    for (const v of this.volumes) {
      const first = v[0]?.n;
      if (first === undefined || n < first || n > v.at(-1)!.n) continue;
      // An entry sits at its number's place unless a damaged line before it was an entry once.
      const e = v[n - first];
      return e?.n === n ? e : v.find((x) => x.n === n);
    }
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
    this.locked(() => this.startVolumeHeld());
  }
  private startVolumeHeld(): void {
    this.refresh();
    if (!this.volumes.at(-1)!.length) return;
    if (!this.dir) { this.volumes.push([]); this.offsets.push({ bytes: 0, needsNewline: false }); return; }
    this.stillHeld();
    writeFileSync(join(this.dir, volumeFile(this.volumes.length + 1)), "", { flag: "wx" });
    this.refresh();
  }
}
