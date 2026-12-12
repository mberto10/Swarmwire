import { z } from "zod";
import { interval95 } from "./interval.ts";

// One alert is one delivery to the entire set of recipients. The assertion being
// scored is the relation between the two original entries, never free-form prose.
const alert = z.strictObject({
  at: z.int().positive(),
  kind: z.enum(["conflict", "duplicate-work"]),
  claim: z.string(),
  observation: z.string(),
  recipients: z.array(z.string()).refine(list => new Set(list).size === list.length, "Recipients must be unique"),
});
export type Alert = z.infer<typeof alert>;
export interface Key {
  checkpoints: number[];
  cases: {
    scenario: string;
    kind: Alert["kind"] | "control";
    claim: string;
    observation: string;
    recipients: string[];
    earliest: number;
    context?: string;
    resolution?: string;
  }[];
}

export function score(key: Key, predictions: unknown) {
  const submitted = z.array(alert).parse(predictions);
  const hits = new Map<Key["cases"][number], number>();
  let duplicates = 0, falseAlarms = 0;
  // Match in time order even if concurrent workers finished in another order.
  for (const a of submitted.sort((a, b) => a.at - b.at)) {
    const expected = key.cases.find(c => c.claim === a.claim && c.observation === a.observation);
    if (!expected || expected.kind !== a.kind || a.at < expected.earliest || !key.checkpoints.includes(a.at)
      || a.recipients.length !== expected.recipients.length || !expected.recipients.every(r => a.recipients.includes(r))) {
      falseAlarms++;
    } else if (hits.has(expected)) {
      duplicates++;
    } else {
      hits.set(expected, a.at);
    }
  }
  const events = key.cases.filter(c => c.kind !== "control");
  const outcomes = events.map(c => {
    const at = hits.get(c);
    return { scenario: c.scenario, claim: c.claim, at: at ?? null, delayEntries: at === undefined ? null : at - c.earliest };
  });
  return { discoveries: hits.size, misses: events.length - hits.size, falseAlarms, duplicates, recall95: interval95(hits.size, events.length), outcomes };
}
