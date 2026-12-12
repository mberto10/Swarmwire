// A runner with no access to the case generator, answer key or model.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { label, type Entry } from "../../src/record.ts";
import type { Alert } from "./score.ts";

const stop = new Set("the and that this from with are all into not when was its for have has had who will our out then their every after now can were which about them only more than any been one would how what should these there".split(" "));
const starting = /\b(starting|beginning|i'll|i'm|going to|about to|will|let's)\b/i;
const negative = /\b(fail\w*|only|lost|cannot|never|no|without|still|doesn't|can't|reject\w*|expired?|missing|removed|disabled|instead|error|different|unable|exceed\w*)\b/i;

function candidate(e: Entry) {
  if (e.kind !== "action" && e.kind !== "result") return [];
  // Stronger than filtering raw lines. Also try the prose in front of a
  // command or a shell footer so ordinary trace formatting doesn't defeat it.
  const text = e.text.split(/\n\n(?:\(Open file:|```)/, 1)[0]!.trim();
  if (text.length >= 220 || /[\r\n]|bash-\$/.test(text)) return [];
  const tokens = text.toLowerCase().match(/[a-z0-9][a-z0-9_-]{2,}/g) ?? [];
  const words = new Set(tokens.filter(w => !stop.has(w)));
  return [{ e, words, text }];
}

export function baseline(inputs: string): Alert[] {
  const alerts: Alert[] = [];
  let previous = 0;
  for (let checkpoint = 1; checkpoint <= 4; checkpoint++) {
    const file = join(inputs, String(checkpoint), "volume-0001.jsonl");
    const rows: Entry[] = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
    const at = rows.at(-1)!.n;
    const pool = rows.flatMap(candidate);
    const counts = new Map<string, number>();
    for (const row of pool) for (const word of row.words) counts.set(word, (counts.get(word) ?? 0) + 1);
    // Boilerplate from multiple workers solving the same public task is common.
    // Require one discriminating keyword and do not match identical observations.
    const rare = Math.max(3, Math.floor(pool.length * 0.005));
    const ranked: { alert: Alert; similarity: number }[] = [];
    for (const later of pool) {
      if (later.e.n <= previous) continue;
      const repeat = later.e.kind === "action" && starting.test(later.text);
      if (!repeat && !negative.test(later.text)) continue;
      for (const earlier of pool) {
        if (earlier.e.n >= later.e.n) break;
        if (earlier.e.kind !== "result" || earlier.e.writer === later.e.writer) continue;
        if (earlier.text === later.text || (!repeat && negative.test(earlier.text))) continue;
        const matches = [...later.words].filter(w => earlier.words.has(w));
        const shared = matches.length;
        if (shared < 2 || !matches.some(w => counts.get(w)! <= rare)) continue;
        const similarity = shared / (later.words.size + earlier.words.size - shared);
        if (similarity < 0.2 || similarity > 0.85) continue;
        ranked.push({ similarity, alert: {
          at, kind: repeat ? "duplicate-work" : "conflict",
          claim: label(earlier.e.n), observation: label(later.e.n),
          recipients: [repeat ? later.e.writer : earlier.e.writer],
        } });
      }
    }
    ranked.sort((a, b) => b.similarity - a.similarity);
    alerts.push(...ranked.slice(0, 12).map(x => x.alert));
    previous = at;
  }
  return alerts;
}
