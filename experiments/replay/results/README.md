# Shared review on the v3 development replay

We ran each development size once on 2026-12-12 with `subq-savant-1.4` at low reasoning effort and `subq-snap-1.3` at 0.8 support. The reviewer freeze at `6f78a4e6e638e7e28b21c004c3dc5838faa3efb0` preceded the [v3 manifest](../manifest.json). The museum cases were written before this reviewer freeze. The [current reviewer](../../../src/review.ts) and [saved development runs](dev-1m.jsonl) are included here. Historical commit IDs identify versions in the original repository. Both splits share an author and background. No model was run on the held-out split.

| Record | Found | Exact recall 95% interval | Misses | False alarms | Duplicates | Median delay in entries |
|---|---:|---:|---:|---:|---:|---:|
| [394K](dev-394k.jsonl) | 19/24 | 57.8%–92.9% | 5 | 1 | 0 | 92 |
| [1M](dev-1m.jsonl) | 20/24 | 62.6%–95.3% | 4 | 0 | 0 | 231.5 |

Delays cover discoveries only and include the wait until the next checkpoint. At 394K, 18 discoveries arrived at the first opportunity and one reversal arrived later. At 1M, 17 arrived at the first opportunity. One regression and two repeat investigations arrived one checkpoint later. Neither run required a retry.

| Scenario | 394K | 1M |
|---|---:|---:|
| Reversed assumption | 5/5 | 5/5 |
| Regression after completion | 5/6 | 6/6 |
| Repeated investigation | 8/8 | 8/8 |
| Conflict requiring a third source | 1/5 | 1/5 |

The unchanged [no-model baseline](../README.md#no-model-baseline) found 14/24 events with 13 false alarms at 394K and 13/24 with 29 false alarms at 1M. The same 24 events occur at both sizes. The exact intervals assume independent events, which may be optimistic for related scenarios. These runs cannot establish a need for long context or a total cost advantage.

## Short reports

We tried a smaller input on the same four development checkpoints with Savant 1.4 at low effort. The filter keeps short, single-line action and result reports, removes commands and shell footers, and retains the first copy of each text. It preserves source labels, active focuses and the goal. The final request kept 1,297 of 5,454 entries and used 58,164 input tokens. The full request used 1,032,437.

**Both runs proposed all 24 actionable ordered source pairs at some point.** The short run excluded its own earlier proposals. The full run excluded earlier deliveries. Only the full run used Snap and measured recipients. These results concern source identification. They do not compare end-to-end accuracy, total cost or retrieval performance.

The [four saved responses](dev-short-reports.jsonl) include request hashes and provider usage. After `npm run demo:release`, run `node --import tsx --test test/release.test.ts` at the repository root to [rebuild the short prompts and check the pairs](../../../test/release.test.ts) without a model call.

## A question summaries lost

A separate 394K test asked [which agents had DNS edits rejected for syntax errors](../../dream/questions.ts#L21). Savant identified A02, A04 and A07 from the full record. Checked summaries omitted A04. Across 14 questions, the direct read was exact on 12, the summaries on nine, and the Sonnet file-search control on all 14. See the [complete scores](../../dream/results/scores.json).

## What happened to missed events

Savant proposed every actionable ordered pair at least once in each run. Each verified pair led to a new delivery. On the final reads, all six verified pairs at 394K and all seven at 1M were new.

- **Verification.** Snap rejected the same four context-dependent conflicts at each size. The missing links identified an archive, certificate, compaction job and quota bucket. Snap saw the cited pairs without the connecting entries. The analytics export was the only context case that passed. These observations identify the stage of rejection. Measuring the effect of supplying the third entry requires a separate test.
- **Recipients.** At 394K, the backup regression (`#00341` → `#00534`) reached its owner A08 and also A12, whose focus concerned export compression. The key specifies A08 alone. That delivery accounts for one miss and one false alarm.
- **Repeat work.** Both runs found all eight repeated investigations. At 1M, the checkout fixture and test shard alerts arrived one checkpoint late. A delayed alert may reach an agent after work has already started.

## Reproduce the scores and audit

Run from the root after `npm ci`. Fetch the public long corpus once with `node --import tsx experiments/build-record.ts 48 1m` if needed. No model key is needed for scoring or diagnosis.

```sh
for size in 394k 1m; do
  npm run replay -- build dev "$size"
  npm run replay -- score dev "$size" "experiments/replay/results/dev-$size.json"
  node --import tsx experiments/replay/audit-review.ts "$size"
done
```

The [audit](../audit-review.ts) checks the manifest, checkpoint numbers and alert files. It reports the furthest stage reached by each missed ordered pair across all four checkpoints. A near match on one label is insufficient. A delivery to an incorrect recipient set counts as a false alarm and leaves the event missed unless a correct delivery follows.

The JSON files contain delivered alerts. The JSONL files also contain Savant usage, verified pairs with Snap scores and dropped proposals. A nonempty response with no valid evidence pair leaves the last successful boundary intact. The adapter retries once at that checkpoint and records the first request under `firstAttempt`, including usage and rejections. An exhausted retry is marked `malformed` and remains in the score. Empty findings and valid citations rejected on policy or support count as complete reads.

## Why v2 was superseded

V1 leaked cases by report format. V2 marked all 24 events through the position of mid-record focus changes. In v3, those same adjacency rules select zero planted sources. The reviewer now excludes recent deliveries in the last message and filters already notified recipients before allocating the twelve verification slots. These changes and the new development cases mean a change in score cannot be attributed to a single cause.

We checked the historical v2 traces (commit `898adbc6a59ccc53a315fbbfe885e31f65244a74`) against the original v2 keys. The current snapshot includes the v3 traces only. **None of the ten missed repeat investigations was rejected by Snap.**

| V2 record | Missed repeats | Trace diagnosis |
|---|---:|---|
| 394K | 4/8 | No matching proposal for snapshot 57, capture 81, bundle 43 or checkout fixture 17. |
| 1M | 6/8 | No matching proposal for image r7, fixture 17, shard 19, snapshot 57 or heap 552. For bundle 43 Savant paired `#01976` with focus `#05391` instead of action `#05392`. The citation validator rejected it before Snap. |

## Usage and cost limits

| Record | Total Savant input | Cached input | Output | Cached input by checkpoint |
|---|---:|---:|---:|---|
| 394K | 991,583 | 347,392 (35.0%) | 29,134 | 0 · 0 · 51,328 · 296,064 |
| 1M | 2,748,239 | 1,711,104 (62.3%) | 25,957 | 0 · 262,656 · 573,696 · 874,752 |

The v3 394K run again shared seven and twelve leading messages at the second and third checkpoints. The service reported 0/187,779 and 51,328/297,638 cached tokens. The final 1M request used 1,032,437 provider input tokens against a record estimate of 995,262. The two replays ran concurrently in separate processes.

The v2 394K second and third requests reused seven and twelve leading messages respectively in an offline reconstruction. The provider reported only 0/186,857 and 52,096/295,571 cached tokens. An identical prefix is eligible for reuse, with no guarantee of a cache hit. The traces cannot determine the provider-side cause. Use the reported cached tokens in cost estimates.

The [adapter](../review.ts) refreshes goals and focuses at each checkpoint, carrying forward inboxes, review boundaries and delivery history. It measures Savant usage only. Snap, routing, inbox reads and worker responses are outside these numbers. The adapter copies the complete volume file, bypassing automatic rollover on append. The largest requests in v1 and v2 contained 1,016,481 and 1,032,194 provider input tokens respectively. The ledger rolls over at 1,000,000 estimated tokens. Rendering, prompt overhead and tokenization affect provider counts. Shared review cannot pair sources across a volume boundary.

## Run a fresh development review

The following command makes paid API requests using the key in `.env`. Build the input first. Use a fresh directory to preserve previous runs. Responses can vary.

```sh
run=$(mktemp -d)
size=394k
node --env-file=.env --import tsx experiments/replay/review.ts \
  "experiments/data/replay/inputs/dev-$size" "$run/alerts.json" > "$run/checkpoints.jsonl"
npm run replay -- score dev "$size" "$run/alerts.json"
```
