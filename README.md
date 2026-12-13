# Swarmwire

A **memory and coordination layer for long-running agent swarms**, built on [SubQ](https://docs.subq.ai/using-the-api/models/).

**Snap** routes new findings to the agents who need them. **Savant** can review the whole open log in one request. The team’s goal, evidence and inboxes stay on disk across sessions.

**Coordinating 48 agents over a 1M-token log costs cents.** One cached Savant request reads the whole log at each handoff, about **$0.03 per review** once the cache is warm. No vector database, no index, no summaries, and nobody has to know what to ask.

<a href="video/swarmwire-architecture-v2.mp4?raw=true">
  <picture>
    <source media="(max-width: 600px)" srcset="docs/img/architecture-mobile.svg">
    <img src="docs/img/architecture.svg" width="100%" alt="Play the architecture walkthrough. Snap routes the clock report from the shared logbook to Agent 4, who asked about the replication alarm.">
  </picture>
</a>

[**Watch the walkthrough (2:19)**](video/swarmwire-architecture-v2.mp4?raw=true) · [Transcript](video/architecture.md) · [Run it locally](#run-the-walkthrough) · [Connect an agent](docs/guide.md#for-any-agent-over-mcp)

## How it works

Imagine 50 agents working on one codebase, each with its own context window. The orchestrator records the goal **“Restore parcel tracking”** and three success criteria in entry `#01`. Each agent states its focus and logs what it tries.

| Component | What it does |
| :--- | :--- |
| [Logbook](src/record.ts) | Saves each numbered entry with its author and time. Writing needs no model call. |
| [Router](src/board.ts) | Snap matches new findings to tasks, open questions and goal criteria. |
| [Inboxes](docs/guide.md#board-and-inboxes) | Agents pull the original reports and see why each one arrived. |
| [Goal state](src/goal.ts) | Records which checks are complete and which entries support each sign-off. |

**Avoiding duplicate work.** Agent 4 asks why the replication alarm keeps going off. In `#56`, Agent 1 reports that the database clock is 39.6 seconds fast. Snap double-checks the match. Agent 4 gets the original report and fixes the clock without repeating the diagnostic.

**Catching a contradiction.** Agent 2 reports that every server allows 32 connections (`#59`), then goes offline. Agent 3 finds one still limited to five (`#62`). At handoff, the orchestrator calls `board_review`. Savant links the reports without a search query. Code checks the references, Snap verifies the conflict, and both originals wait in Agent 2’s inbox. Reopening the check takes an explicit decision.

## Why keep the full log?

**The logbook doubles as Savant’s prompt.** The team can ask questions nobody anticipated when writing the entries. A [review](docs/guide.md#shared-review-at-a-handoff) reads the open volume directly, without a vector database or a separate retrieval step. By default, a volume holds about a million tokens, with up to 6,000 characters per entry shown to the model.

Swarmwire puts the question last so Savant can reuse unchanged sections. In [one cache test](docs/findings.md#2-the-cache-follows-message-boundaries), changing the question left only **112 of 2,690,288 input tokens** uncached.

## How Swarmwire uses Savant

Every Savant request carries the whole open volume (up to 1M tokens) as fixed messages, with the question last. Savant answers with entry labels, code checks each label exists and returns the original text, and Snap 1.3 verifies what Savant named.

| Call | What Savant reads in one request | What comes back | Measured |
| :--- | :--- | :--- | :--- |
| [`review`](src/review.ts) at a handoff | The open log, the goal and every agent's focus | Pairs of entries that conflict or repeat work, sent to the agents concerned | [1,032,437 tokens in 153 s](experiments/replay/results/README.md); 20 of 24 planted issues delivered, no false alarms |
| [`focus`](src/board.ts) look-back | The open log and the agent's stated work | Earlier entries that agent should see first | In the [live demo](demo/README.md), the second wave got the first wave's findings and ran no diagnostics |
| [`recall`](src/ledger.ts) | The open log and a question in any wording | The entries that answer it, word for word | [19 of 20 right at 1M tokens](docs/findings.md#9-asking-the-whole-record-holds-at-1m-tokens-and-falls-at-2m) |
| [`ask`](src/ledger.ts) | The open log and a question that needs many entries combined | An answer with the labels it rests on | 13 of 14 exactly right at 1M tokens |

**Why it is cheap and simple.** The log is the prompt. It is sent as fixed messages with the question last, so each review pays full price only for what was added since the last one. A review needs no query: nobody knows in advance which two entries contradict each other, and Savant reads all of them. Snap does the per-entry routing between reviews, because a request on a 1M-token volume takes from about half a minute to a few minutes.

| What it cost in the [1M-token replay](experiments/replay/results/README.md#usage-and-cost-limits) (48 agents, list prices) | |
| :--- | ---: |
| All four handoff reviews, Savant tokens (2.75M input, 62% from cache) | about $0.13 |
| One review with a warm cache (1,032,437 input tokens, 874,752 cached) | about $0.03 |
| [Routing every entry to all 48 agents](docs/guide.md#board-and-inboxes) (94,643 Snap decisions) | $0.42 |
| Infrastructure | one folder on disk |

Swarmwire is entered in the Contextmaxxing Competition under **Best Agent Workflow**.

## Run the walkthrough

From the repository root with Node.js 22 or later, run the same incident without an API key.

```sh
npm ci
npm run demo:architecture
```

The [demo](video/scripts/architecture-demo.mjs) runs the Swarmwire engine with scripted model responses. Three processes share a temporary folder. The last one recovers both reports from Agent 2’s inbox and completes the goal.

For live use, set `SUBQ_API_KEY` and point your agents at the same folder via [MCP](docs/guide.md#for-any-agent-over-mcp), [TypeScript or the CLI](docs/guide.md#quick-start). Use `ledger_recall` for an original entry and `ledger_ask` for [an answer with citations](docs/guide.md#memory-and-recall).

## What we measured

**Routing.** In a [48-agent routing test](experiments/board/results/scores.json), 99.5% of delivered entries matched the recipient’s task, and 90.8% of matching entries arrived.

**Handoffs.** In a separate [development replay](experiments/replay/results/README.md), the [final Savant request](experiments/replay/results/dev-1m.jsonl#L4) covered **5,454 entries and 1,032,437 input tokens** in 153 seconds. Across four reviews, **20 of 24 planted issues reached the right inboxes with zero false alarms**. A [keyword rule](experiments/replay/baseline.ts) found 13 with 29 false alarms.

All four misses needed [evidence from a third entry](experiments/replay/results/README.md#what-happened-to-missed-events) outside the pair Snap checked. A [shorter input](experiments/replay/results/README.md#short-reports) also surfaced all 24 candidate pairs. Only the full run measured verification and delivery.

### Run the replay

```sh
npm run demo:release
npm test
```

The replay downloads public traces from Hugging Face once and [scores saved decisions](docs/replay.txt) without calling a model. All [**163 tests**](test/) passed with those traces. Without them, 158 passed and five were skipped.

The library's class (`SavantLedger`) and environment variables (`SAVANT_LEDGER_*`) keep the project's first name; the package and commands are `swarmwire`.

[Walkthrough test](test/architecture.test.ts) · [Replay tests](test/review-replay.test.ts) · [Full findings](docs/findings.md) · [Guide](docs/guide.md) · [Credits](THIRD_PARTY.md) · [MIT license](LICENSE)
