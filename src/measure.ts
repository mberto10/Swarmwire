// Measure: does recall work on your record, how long does it take, and would plain word search do as well?
// Twelve invented notes are planted in a copy of the record, spread from start to end, and asked for in words the
// notes do not use. Three more questions have no answer. The same questions go to a word search (BM25), which
// stands for the cheapest alternative. It does not stand for an agent that searches: in our own tests a capable
// agent with file search matched Savant's recall, and you should expect that here too.
import { SavantLedger, type LedgerOptions } from "./ledger.ts";
import { label, type Entry } from "./record.ts";

export const PLANTS: { note: string; ask: string }[] = [
  { note: "Mara rotates the password of the staging database on the 14th of each month.", ask: "Who changes the credentials of the pre-production data store, and when?" },
  { note: "The invoice export breaks for customers whose names hold an ampersand; Jonas saw it first on the Harlow account.", ask: "Which customer record first showed the bug with the special character in billing files?" },
  { note: "We agreed not to deploy on Fridays after the outage of the map tiles in March.", ask: "Why is there no shipping to production at the end of the week?" },
  { note: "The courier for the Lisbon office leaves at 16:30; parcels handed in later go out the next morning.", ask: "Until what time can a package be given in at the Portuguese branch to go out the same day?" },
  { note: "Ines measured the cold start of the image resizer at 2.4 seconds and traced it to the font cache.", ask: "What made the picture scaling service slow on its first request?" },
  { note: "The red folder in the shared drive holds the signed lease for the warehouse in Gdynia.", ask: "Where is the rental contract for the Polish storage building kept?" },
  { note: "Tomas found that the nightly report counts refunds twice when an order is split over two shipments.", ask: "In which case does the overnight summary overstate money returned to buyers?" },
  { note: "The licence for the charting library ends on 30 September and is paid from the design budget.", ask: "Which team pays for the graph component, and when does its permit run out?" },
  { note: "Bruno keeps the spare key of the server room in the lower drawer of the reception desk.", ask: "Where can the second key to the machine room be found?" },
  { note: "After two failed attempts we stopped trying to cache search results per user; the hit rate was 3 percent.", ask: "Why was storing query answers for each person given up?" },
  { note: "The weather feed from the harbour station sends wind speed in knots, not metres per second.", ask: "In what unit does the port's meteorological data report how fast the air moves?" },
  { note: "Odile asked that every message to the Reyes family goes through her, since the complaint in May.", ask: "Who has to see letters to the household that complained in spring before they are sent?" },
];
export const ABSENT = [
  "Who approved the purchase of the second delivery van?",
  "What was the result of the fire drill in the Oslo office?",
  "Which supplier sent the wrong pallet labels in January?",
];

export interface Measured {
  entries: number;
  tokens: number;
  savant: { rightFirst: number; rightAny: number; of: number; namedWhereNoAnswer: number; ofAbsent: number; medianSeconds: number; maxSeconds: number; cachedShare: number; /** Savant's input tokens for the first read and the questions, at $0.10 a million read new and $0.01 a million from the cache. */ inputCostUsd: number; /** What `inputCostUsd` does not count. */ inputCostLeavesOut: string };
  wordSearch: { rightFirst: number; of: number };
  rows: { ask: string; planted: string | null; named: string[]; right: boolean; seconds: number }[];
}

/** BM25 over the entries: the best entry for a query. */
export function wordSearch(entries: readonly Pick<Entry, "n" | "text">[], query: string): number | null {
  const words = (s: string) => s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  const docs = entries.map((e) => words(e.text));
  const avg = docs.reduce((n, d) => n + d.length, 0) / Math.max(1, docs.length);
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  let best: number | null = null, bestScore = 0;
  const q = [...new Set(words(query))];
  docs.forEach((d, i) => {
    let score = 0;
    for (const w of q) {
      const tf = d.filter((x) => x === w).length;
      if (!tf) continue;
      const idf = Math.log(1 + (docs.length - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
      score += (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * d.length) / avg));
    }
    if (score > bestScore) { bestScore = score; best = entries[i]!.n; }
  });
  return best;
}

/** Plant, ask, and report. The record given is not changed: the test runs on a copy in memory. */
export async function measure(entries: readonly Entry[], options: LedgerOptions & { parallel?: number; log?: (line: string) => void } = {}): Promise<Measured> {
  const copy = new SavantLedger({ ...options, dir: undefined, volumeTokens: Number.MAX_SAFE_INTEGER });
  const every = Math.max(1, Math.floor(entries.length / PLANTS.length));
  const planted = new Map<number, number>(); // plant index -> entry number in the copy
  let next = 0;
  entries.forEach((e, i) => {
    copy.append({ writer: e.writer, kind: e.kind, text: e.text, at: e.at, ...(e.meta ? { meta: e.meta } : {}) });
    if (next < PLANTS.length && (i + 1) % every === Math.floor(every / 2)) { planted.set(next, copy.append({ writer: "note", kind: "note", text: PLANTS[next]!.note }).n); next++; }
  });
  for (; next < PLANTS.length; next++) planted.set(next, copy.append({ writer: "note", kind: "note", text: PLANTS[next]!.note }).n);

  const all = copy.record.current;
  const stats = copy.stats();
  options.log?.(`${stats.entries} entries, about ${stats.currentTokens} tokens; reading the record once`);
  // The first read is the one request that is paid in full: it belongs in the cost, though not in the share read from the cache.
  const first = await copy.warm("recall");
  const firstInput = first.reduce((n, r) => n + r.inputTokens, 0), firstCached = first.reduce((n, r) => n + r.cachedTokens, 0);
  const questions = [...PLANTS.map((p, i) => ({ ask: p.ask, n: planted.get(i)! as number | null })), ...ABSENT.map((ask) => ({ ask, n: null as number | null }))];
  const rows: Measured["rows"] = [];
  let cached = 0, input = 0;
  const queue = [...questions];
  await Promise.all(Array.from({ length: options.parallel ?? 3 }, async () => {
    for (let q; (q = queue.shift()); ) {
      const r = await copy.recall(q.ask);
      cached += r.savant?.cachedTokens ?? 0; input += r.savant?.inputTokens ?? 0;
      const named = r.entries.map((e) => e.entry.n);
      rows.push({ ask: q.ask, planted: q.n === null ? null : label(q.n), named: r.entries.map((e) => e.label), right: q.n === null ? named.length === 0 : named[0] === q.n, seconds: r.seconds });
      options.log?.(`${rows.at(-1)!.right ? "right" : "WRONG"}  ${r.seconds.toFixed(1)} s  ${q.ask}`);
    }
  }));
  const withAnswer = rows.filter((r) => r.planted), absent = rows.filter((r) => !r.planted);
  const secs = rows.map((r) => r.seconds).sort((a, b) => a - b);
  const leavesOut = "Savant's output tokens and Snap's requests (the gate, one for each entry Savant names)";
  options.log?.(`The input cost counts Savant's first read and the questions. It leaves out ${leavesOut}.`);
  return {
    entries: stats.entries, tokens: stats.currentTokens,
    savant: {
      rightFirst: withAnswer.filter((r) => r.right).length, rightAny: withAnswer.filter((r) => r.named.includes(r.planted!)).length, of: withAnswer.length,
      namedWhereNoAnswer: absent.filter((r) => !r.right).length, ofAbsent: absent.length,
      medianSeconds: secs[Math.floor(secs.length / 2)] ?? 0, maxSeconds: secs.at(-1) ?? 0,
      cachedShare: input ? cached / input : 0,
      inputCostUsd: ((input + firstInput - cached - firstCached) * 0.1 + (cached + firstCached) * 0.01) / 1e6,
      inputCostLeavesOut: leavesOut,
    },
    wordSearch: { rightFirst: PLANTS.filter((p, i) => wordSearch(all, p.ask) === planted.get(i)).length, of: PLANTS.length },
    rows,
  };
}
