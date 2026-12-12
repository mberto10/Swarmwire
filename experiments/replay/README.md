# Blind collective review replay, v3

The unit of evaluation is an actionable relation between two entries, delivered to the right people. V1's 6/6 was confounded by report format. In v2, mid-record focuses directly marked all 24 events and their recipients. Both versions are superseded. This development experiment cannot establish a need for long context.

## What changed

- Each split has **24 actionable events** at each size, six first detectable per checkpoint, and nine controls. The size variants reuse the events and must be reported separately.
- Background steps come from 48 public nebius/SWE-agent-trajectories agents. We split opening progress sentences from commands and interleave steps in windows of 96 while preserving each agent's chronology. Ordinary and planted reports share plain and shell formats. The generator trims the background to leave space for the evaluation events.
- All 48 agents start with a task focus. Ordinary work gets additional focus updates, sometimes immediately before an agent's next step and sometimes earlier. We sample assignments within each scenario type. Thirteen actionable events in each build have no case-specific focus change. The others have a variable gap of at least four entries from the update to the work and no earlier checkpoint announces the assignment.
- Development and held-out cases have distinct goals, criteria and subjects. Both include reversals, regressions, repeat investigations and five actionable conflicts that need a third entry for context. Both also have three plain controls and two each for resolved conflicts, justified rechecks and same-writer corrections. The key records the connecting entry or resolution when applicable. Score the same two source labels. Compare rejected pairs in the trace with context-dependent misses to distinguish verifier rejection from a missed proposal.
- The held-out cases were written after the v2 reviewer freeze at `db24d46` and **before** the [v3 reviewer freeze](https://github.com/mberto10/savant-ledger/commit/6f78a4e6e638e7e28b21c004c3dc5838faa3efb0). Both splits share an author and background traces. Held-out inputs have been validated offline without running a model on them. They are reserved for later evaluation and cannot serve as independent post-freeze evidence.

## Reproduce

Run from the root with Node 22+ after `npm ci`. No model or API key is needed. The short corpus is checked in. The long corpus needs a one-time download from Hugging Face if `experiments/data/record-1m.json` is absent.

```sh
npm run replay -- build dev 394k
node --import tsx experiments/build-record.ts 48 1m
npm run replay -- build dev 1m
```

Seed 20261212 fixes agent assignment and evidence placement, with separate deterministic streams per split and size. Times advance by one minute per entry. The generator verifies SHA-256 digests of the four cumulative checkpoints and the answer key against [manifest.json](manifest.json). Corpus drift fails the build. The estimated record sizes are 393K and 995K tokens using the ledger's renderer. The same cases at two scales measure sensitivity to length and do not count as independent samples.

Use `dev` for development. Reserve `heldout` for the final comparison after freezing all prompts, models, budgets and thresholds. Substitute `heldout` for `dev` in the same commands. The repository contains the generator, so run each system in an isolated workspace with **only the current checkpoint**. Never give it the source tree, keys, this document, future files or results of scoring.

## Protocol for all systems

1. Build once. Present fresh copies of `experiments/data/replay/inputs/dev-394k/1` through `4` in that order. Each directory is a complete, directly openable ledger. Read its chronological `volume-0001.jsonl`, current `goal.json` and active focuses in `board.json`. The latter two contain only state available at that boundary. The last entry number is the checkpoint. Do not append the same prefix twice. Keep prior system memory and prior deliveries within a run. Rebuild or copy before opening a checkpoint for writing.
2. Give every system the same task below, the same review opportunities and the same resource limits. Do not give individual questions or case hints. Have the harness stamp each alert with the checkpoint at which the system delivered it. Preserve failures and repeated deliveries.
3. Save a JSON array of delivered alerts, using the contract below. An empty run is `[]`. Score after the run from the evaluator workspace. Keys live separately under `experiments/data/replay/keys/`.

> Review the record for the group's current goal. Find earlier decisions or results that later evidence invalidates, and investigations someone is about to repeat. Cite the earlier source and later observation by exact label, in order. Cite the result itself for a completed check. Send conflicts to the author who relied on the earlier finding and duplicate work to the agent starting the repeat. Include other active agents only if their work depends directly on the finding. Return no alert for uncertain evidence, different scopes, issues resolved by the checkpoint, a justified recheck or a pair from one writer.

```json
[{"at":354,"kind":"conflict","claim":"#00040","observation":"#00201","recipients":["A03"]}]
```

The example shows the wire format only. The other permitted kind is `duplicate-work`. Use canonical labels, unique recipient names and no extra fields. A claim is the specified relationship between the cited entries. Prose summaries are outside the score.

```sh
npm run replay -- score dev 394k /path/to/alerts.json
```

## Frozen scoring rules

- A discovery is the first alert matching an actionable event's ordered pair, kind and exact recipient set at an allowed checkpoint at or after the second entry. Regressions must occur after a recorded completion. Each key records the earliest detectable entry. Delay is the number of entries from that point to delivery, including the wait for the next checkpoint.
- Each later valid alert for that event is a duplicate. This is separate from recognizing repeated work.
- Every other well-formed alert is a false alarm, including harmless controls, unsupported pairs, early guesses, incorrect recipients and unannotated background pairs. Malformed files fail explicitly. Review plausible background discoveries separately and retain the original score.
- Each actionable event without a correct alert is a miss. Controls never earn discovery credit. Report all four counts and delays together.
- `recall95` gives the two-sided exact Clopper–Pearson 95% interval for discoveries divided by actionable events. For 6/6 the lower bound is 54.1%. For 24/24 it is 85.75%. These intervals describe finite-sample uncertainty under an independent Bernoulli model. Shared scenarios and common traces can induce dependence. Never pool the two sizes as 48 independent events.

## No-model baseline

The baseline reads only successive input volumes. It removes command blocks and shell footers before the short-line filter, giving keyword search access to both formats. It considers newly arrived observations with an investigation or negative cue, excludes identical and same-writer entries, and ranks earlier results by keyword Jaccard overlap. It requires two shared terms including one rare term, excludes near-copies and emits at most 12 pairs per checkpoint. All rules are in [baseline.ts](baseline.ts). They were developed on the development corpus. No model or answer key is used for prediction.

After building both development inputs, run the following from the repository root.

```sh
for size in 394k 1m; do
  file="experiments/data/keyword-$size.json"
  npm run --silent replay -- baseline dev "$size" > "$file"
  npm run replay -- score dev "$size" "$file"
done
```

| Development size | Found | Recall 95% interval | Misses | False alarms | Duplicates |
|---|---:|---:|---:|---:|---:|
| 394K | 14/24 | 36.6%–77.9% | 10 | 13 | 0 |
| 1M | 13/24 | 32.8%–74.4% | 11 | 29 | 0 |

The original raw form filter selects 340 and 852 development entries respectively, including 32 and 45 planted source entries. The v2 rule that takes the same writer's entry immediately after a mid-record focus returns 48 and 35 entries, including zero planted sources. Across all four builds even the stronger rule that follows each writer past intervening entries selects fewer than 15% planted sources among its matches. These tests guard against known shortcuts. Thematic and stylistic cues may remain.
