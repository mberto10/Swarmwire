# Swarmwire


https://github.com/user-attachments/assets/388b447b-59b6-4d8f-8c5d-ed162c5b786c


A **memory and coordination layer for long-running agent swarms**, built on [SubQ](https://docs.subq.ai/using-the-api/models/).

**Savant reads the team's entire shared log, up to a million tokens, in one cached request.** At each handoff it finds conflicting reports and repeated work without being asked a question, and when an agent asks, it returns the exact entries that answer. Between handoffs, Snap routes each new entry to the agents it concerns. The goal, evidence and inboxes stay on disk across sessions.

**Coordinating 48 agents over a 1M-token log costs cents:** about **$0.03 per review** once the cache is warm. No vector database, no index, no summaries, and nobody has to know what to ask.

<a href="video/swarmwire-architecture-v2.mp4?raw=true">
  <picture>
    <source media="(max-width: 600px)" srcset="docs/img/architecture-mobile.svg">
    <img src="docs/img/architecture.svg" width="100%" alt="Play the architecture walkthrough. Snap routes the clock report from the shared logbook to Agent 4, who asked about the replication alarm.">
  </picture>
</a>

[**Watch the walkthrough (2:19)**](video/swarmwire-architecture-v2.mp4?raw=true) · [Transcript](video/architecture.md) · [Run it locally](#run-it-without-an-api-key) · [Connect an agent](docs/guide.md#for-any-agent-over-mcp)

### What Savant caught in a million-token log

```text
#03903  A29  Required macOS arm64 release suite passed on main with the new signing profile. No skips.
   ⋮         1,486 entries later
#05389  A31  Main's required macOS arm64 release suite now fails on the notarization check.
```

Nobody asked about macOS. At the next handoff, one Savant request read all 5,454 entries (1,032,437 tokens, about 3¢ with a warm cache), paired the two reports, and both reached Agent 29’s inbox. A keyword rule missed the pair. [Replay it without an API key](#run-it-without-an-api-key).

## Architecture

```mermaid
flowchart LR
    A["Agents<br/>over MCP, CLI or TypeScript"] -->|append, no model call| L[("Logbook<br/>one folder on disk<br/>numbered entries")]
    L -->|each new entry| SN{{"Snap router<br/>one yes/no per agent,<br/>question and criterion"}}
    SN --> IN["Inboxes"]
    SN --> G["Goal state<br/>criteria and the entries<br/>behind each sign-off"]
    L ==>|whole open volume,<br/>one cached request| SV{{"Savant<br/>review · look-back<br/>recall · ask"}}
    SV -->|entry labels| C["Code checks the labels,<br/>Snap verifies each pair"]
    C --> IN
    IN -->|original entries, with why| A
```

Every agent writes to one append-only **logbook**: numbered entries with author and time, kept in a folder on disk. Writing never waits for a model. Two models then read it in two directions.

- **Forward, entry by entry: Snap.** About a second after an entry is written, Snap decides in one request which agents it concerns, which open questions it may answer and which goal criteria it supports. Each decision is a cheap yes/no, so routing keeps up with a busy swarm.
- **Back, over everything: Savant.** At a handoff, on an agent's first inbox read after it changes focus, or when someone asks a question, Savant reads the whole open volume at once. The log is sent as fixed messages with the question last, so repeated reads come from the cache. Savant answers with entry labels only. Code checks that each label exists and returns the original text, and Snap verifies what Savant paired, so nothing reaches an inbox in the model's own words.

| Part | What it does |
| :--- | :--- |
| [Logbook](src/record.ts) | Numbered entries with author and time. Several processes can write to one folder. A volume closes at 1M tokens and a new one opens. |
| [Router](src/board.ts) | Snap matches each new entry to agents' focuses, open questions and goal criteria. |
| [Review](src/review.ts) | Savant reads the open volume, the goal and every focus, and names pairs of entries that conflict or repeat work. |
| [Inboxes](docs/guide.md#board-and-inboxes) | Agents pull the original entries and see why each one arrived. Inboxes survive restarts. |
| [Goal state](src/goal.ts) | The goal and its criteria, which are met, and which entries support each sign-off. Reopening one takes an explicit decision. |
| [MCP server](src/mcp.ts) | 14 tools (`ledger_*`, `board_*`, `goal_*`) so any agent can join. Routing runs in the background. |

## A handoff, step by step

Imagine a swarm of agents working on one incident, each with its own context window. The orchestrator records the goal **“Restore parcel tracking”** and three success criteria in entry `#01`. Each agent states its focus and logs what it tries.

**Avoiding duplicate work.** Agent 4 asks why the replication alarm keeps going off. In `#56`, Agent 1 reports that the database clock is 39.6 seconds fast. Snap routes the report to Agent 4, who fixes the clock without repeating the diagnostic.

**Catching a contradiction.** Agent 2 reports that every server allows 32 connections (`#59`), then goes offline. Agent 3 finds one still limited to five (`#62`). At handoff, the orchestrator calls `board_review`. Savant links the two reports without a search query. Code checks the references, Snap verifies the conflict, and both originals wait in Agent 2’s inbox when it comes back.

## How Swarmwire uses Savant

| Call | What Savant reads in one request | What comes back | Measured |
| :--- | :--- | :--- | :--- |
| [`review`](src/review.ts) at a handoff | The open log, the goal and every agent's focus | Pairs of entries that conflict or repeat work, sent to the agents concerned | [1,032,437 tokens in 153 s](experiments/replay/results/README.md); 20 of 24 planted issues delivered, no false alarms |
| [`inbox`](src/board.ts) after a new focus: look-back | The open log and the agent's stated work | Earlier entries that agent should see first | In the [live demo](demo/README.md), the second wave got the first wave's findings and ran no diagnostics |
| [`recall`](src/ledger.ts) | The open log and a question in any wording | The entries that answer it, word for word | [19 of 20 right at 1M tokens](docs/findings.md#9-asking-the-whole-record-holds-at-1m-tokens-and-falls-at-2m) |
| [`ask`](src/ledger.ts) | The open log and a question that needs many entries combined | An answer with the labels it rests on | 13 of 14 exactly right at 1M tokens |

**Why it is cheap and simple.** The log is the prompt. Because it is sent as fixed messages with the question last, each review pays full price only for what was added since the last one. Each entry shows the model up to 6,000 characters. A review needs no query: nobody knows in advance which two entries contradict each other, and Savant reads all of them. Snap does the per-entry routing between reviews, because a request on a 1M-token volume takes from about half a minute to a few minutes.

| Measured cost in two 48-agent experiments, at list prices | |
| :--- | ---: |
| [1M-token replay](experiments/replay/results/README.md#usage-and-cost-limits): all four handoff reviews, Savant tokens (2.75M input, 62% from cache) | about $0.13 |
| One review with a warm cache (1,032,437 input tokens, 874,752 cached) | about $0.03 |
| [Routing test](docs/guide.md#board-and-inboxes): 1,333 entries to 47 agents and 24 open questions each (94,643 Snap decisions) | $0.42 |
| Infrastructure | one folder on disk |

Swarmwire is entered in the Contextmaxxing Competition under **Best Agent Workflow**.

## Run it without an API key

From the repository root with Node.js 22 or later:

```sh
npm ci
npm run demo:architecture   # the walkthrough incident: real engine, scripted model responses
npm run demo:release        # Savant's recorded decisions on the 1M-token log, scored again
```

The [walkthrough](video/scripts/architecture-demo.mjs) runs three processes on a shared folder. The last one recovers both reports from Agent 2’s inbox and completes the goal. The [replay](docs/replay.txt) downloads public agent traces from Hugging Face once, rebuilds the exact review inputs and scores the saved decisions without calling a model.

For live use, set `SUBQ_API_KEY` and point your agents at the same folder: [with Claude Code or OpenCode](#use-it-with-your-own-agents), or from [TypeScript or the CLI](docs/guide.md#quick-start). Use `ledger_recall` for an original entry and `ledger_ask` for [an answer with citations](docs/guide.md#memory-and-recall).

## Use it with your own agents

Clone and install. `npm ci` also builds the MCP server in `dist/`:

```sh
git clone https://github.com/mberto10/Swarmwire && cd Swarmwire
npm ci
```

**Claude Code.** Add the server once per project. Every session pointed at the same folder joins the same log:

```sh
claude mcp add swarmwire -e SUBQ_API_KEY=your-key -e SAVANT_LEDGER_DIR="$HOME/ledgers/team" -- node "$PWD/dist/mcp.js"
```

**OpenCode.** In `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "swarmwire": {
      "type": "local",
      "command": ["node", "/path/to/Swarmwire/dist/mcp.js"],
      "environment": { "SUBQ_API_KEY": "your-key", "SAVANT_LEDGER_DIR": "/path/to/ledgers/team" }
    }
  }
}
```

**A whole swarm.** Run one shared server so all agents share one queue to Savant, and point each agent at it. Give it ten minutes per call, because a review of a long log can take several:

```sh
SUBQ_API_KEY=your-key SAVANT_LEDGER_DIR="$HOME/ledgers/team" node dist/mcp.js --http 8377
```

```json
{ "mcpServers": { "swarmwire": { "type": "http", "url": "http://127.0.0.1:8377/mcp", "timeout": 600000 } } }
```

That is `.mcp.json` for Claude Code. In OpenCode use `{ "type": "remote", "url": "http://127.0.0.1:8377/mcp" }`.

**What the agents are told.** The server sends these instructions to every agent that connects. If your client does not pass them on, paste them into `CLAUDE.md` or `AGENTS.md`:

```text
You share this record with other agents. Work with it like this:
- When you start, and whenever your work changes, call board_focus with what you are working on.
- Before you start anything slow or costly, call board_inbox: someone may already have done it or found it.
- Record what you did and what came back with ledger_append, in full. Answer an entry with reply_to.
- To find out whether something was already tried, use ledger_recall. To get an answer later, use board_watch.
- At a handoff, call board_review once: it reads the whole record and sends conflicting reports and repeated work to the inboxes they concern.
- When an entry shows that a criterion of the goal holds, read it with ledger_get and call goal_met.
```

Without a key, the tools that need no model still work, such as writing an entry and reading one by its label. The [guide](docs/guide.md#for-any-agent-over-mcp) lists all fourteen tools.

## What we measured

**Real agents.** In a [live incident exercise](demo/README.md), two groups of six Claude Sonnet agents worked the same six symptoms, and both found all six root causes. The group sharing a million-token Swarmwire log ran **three diagnostics instead of seven**: the three agents who joined later found the earlier findings in their inboxes and skipped theirs. This was one run.

**Routing.** In a [48-agent routing test](experiments/board/results/scores.json), 99.5% of delivered entries matched the recipient’s task, and 90.8% of matching entries arrived.

**Handoffs.** In a separate [development replay](experiments/replay/results/README.md), the [final Savant request](experiments/replay/results/dev-1m.jsonl#L4) covered **5,454 entries and 1,032,437 input tokens** in 153 seconds. Across four reviews, **20 of 24 planted issues reached the right inboxes with zero false alarms**. A [keyword rule](experiments/replay/baseline.ts) found 13 with 29 false alarms.

All four misses needed [evidence from a third entry](experiments/replay/results/README.md#what-happened-to-missed-events) outside the pair Snap checked. A [shorter input](experiments/replay/results/README.md#short-reports) also surfaced all 24 candidate pairs. Only the full run measured verification and delivery.

`npm test` runs all [**163 tests**](test/) after `npm run demo:release` has downloaded the traces. Without them, 158 pass and five are skipped.

Swarmwire is not published to npm: the npm package `swarmwire` is an unrelated project. Install from this repository. The class `SavantLedger` and the `SAVANT_LEDGER_*` variables keep the project's first name.

[Walkthrough test](test/architecture.test.ts) · [Replay tests](test/review-replay.test.ts) · [Full findings](docs/findings.md) · [Guide](docs/guide.md) · [Credits](THIRD_PARTY.md) · [MIT license](LICENSE)
