# Swarmwire guide

[Watch the walkthrough](../video/swarmwire-architecture-v2.mp4?raw=true) · [Run the walkthrough](../README.md#run-it-without-an-api-key) · [Quick start](#quick-start) · [MCP tools](#for-any-agent-over-mcp) · [Development results](../experiments/replay/results/README.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/hero-dark.svg">
  <img src="img/hero-light.svg" alt="Swarmwire agents share one log. Savant cites entries, Snap checks them, and code fetches the original text." width="100%">
</picture>

**Agents share an append-only log, individual inboxes and a goal with explicit sign-offs.**

Agents append every action, result and note to one record. Any of them can ask it a question nobody planned for and get the exact entry back, with who wrote it and when. [SubQ Savant](https://subq.ai/subq-savant) holds the open volume, up to 1M tokens by default, in one request with a reusable prefix and answers with entry labels. Closed volumes are searched by Snap for a `recall` and read one by one for an `ask`. Code returns those entries word for word.

## The problem it solves

A swarm working on a long task (an investigation, a build that takes days, a business with a stated goal) produces more than any one agent can read. Each agent sees its own history, so the group repeats work and contradicts itself. Memory systems that extract facts decide at write time what later questions will need.

Swarmwire keeps each entry in its original form. The library provides three ways to use the record.

| | What the swarm gets | The call |
|---|---|---|
| **Memory** | Any question, answered with the exact entry | `recall`, `ask` |
| **Attention** | Each agent hears what concerns its work, including conflicts nobody asked about | `board.focus`, `board.inbox`, `board.watch`, `board.review` |
| **Direction** | One goal with criteria, checked against every new entry | `board.goal` |

## Memory and recall

```mermaid
sequenceDiagram
    autonumber
    participant A as Agent
    participant L as Ledger (code)
    participant S as Savant
    participant N as Snap
    A->>L: recall("Has anyone checked the clock on db-2?")
    L->>S: the open volume and the question
    S-->>L: labels only, #35;00971
    L->>N: does #35;00971 answer the question?
    N-->>L: probability 0.97
    L-->>A: entry #35;00971, word for word, written by ana
```

| | `recall` | `ask` |
|---|---|---|
| For | Where is this? | Which ones, how many, what happened overall, how far are we? |
| You get | Up to three entries from the open volume and up to three from closed ones, word for word, each checked by Snap | Savant's answer, with the entries it rests on |
| Right at 394K tokens | 20 of 20 | 12 of 14 exactly right, in two runs |
| Right at 1M tokens | 19 of 20 | 13 of 14 exactly right |
| Time from cache | 13 s at 394K, 26 s at 1M | Median 30 to 80 s; the longest lists took over 6 minutes |

The `ask` figures are for its method: the whole record and the question in one request.

Appending an entry makes no model call. Reads may reuse cached input. The [measured usage](../experiments/replay/results/README.md#usage-and-cost-limits) separates cached input from total input. A shared prefix does not guarantee a cache hit.

In a `recall`, no model writes any part of the answer. Savant returns labels, code checks that each label exists, and the entry comes back as it was written.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/bars-dark.svg">
  <img src="img/bars-light.svg" alt="Inboxes averaged 46,505 estimated tokens per agent from 377,302 available from other agents. In a separate recall test Swarmwire found 11 of 12 planted notes and word search found 1 of 12." width="100%">
</picture>

## Board and inboxes

`recall` and `ask` are for when an agent goes looking. The board is for what an agent should hear without asking.

```mermaid
flowchart LR
    E["New entry<br/>#01204"] --> SN{{"Snap<br/>one yes/no per agent<br/>and per open question"}}
    SN -->|concerns ana's work| IA["ana's inbox"]
    SN -->|may answer ben's question| IB["ben's inbox"]
    SN -->|shows a criterion holds| G["Goal evidence"]
    F["eli resumes work<br/>with a new focus"] --> SV{{"Savant<br/>looks back over<br/>the record"}}
    SV -->|earlier findings for this focus| IE["eli's inbox"]
```

| Call | What it does |
|---|---|
| `board.focus(agent, text)` | Say what you are working on. It is written to the record, so it is also a claim others can find. |
| `board.inbox(agent)` | The new entries by others that concern your work, and entries that may answer a question you are waiting on. |
| `board.watch(agent, question)` | A standing question. If the record already answers it you get the entries now; if not, it stays open. |
| `board.close(agent, label)` | You have your answer. |
| `board.review()` | Check the open volume for conflicting findings and repeated investigations. Send verified pairs to affected inboxes. |
| `ledger.append({ ..., replyTo })` | A reply. The writer of the entry replied to always finds it in their inbox. |
| `ledger.get(label)`, `ledger.thread(label)` | One entry as it was written, or the whole exchange it belongs to. |

Two models look in two directions.

- **Forward, Snap.** Each new entry is routed by Snap in one request, with one yes/no per agent and one per open question; an entry it flags as an answer gets a second, separate check. A request carries up to 120 decisions, and a larger group is asked in several. The MCP server does this in the background, about a second after an entry is written. Progress is saved batch by batch, and a batch that a dead process left unfinished is routed again by another.
- **Back, Savant.** On the first inbox read for a new focus, the board calls `recall` to find relevant earlier entries. When a rollout agent moves from planning to switching traffic, it can recover the staging and test reports from the previous session.

Routing uses the ledger's `snap` settings by default. Pass `snap` to `new Board(ledger, { snap })` to replace those settings for routing and shared reviews. Ledger recalls, including the first look back, still use the ledger's settings.

In a [routing experiment](../experiments/board/results/scores.json), 48 agents contributed 1,333 entries across eight tasks. Snap could see the agents’ stated focuses. The scorer used a shared task as a proxy for relevance and excluded each agent’s own entries. Same-task entries accounted for 13.1% of the available text. The inbox share measures delivery. An agent can choose how much of its inbox to read.

| Routing measure | Result |
|---|---|
| Same-task precision among delivered entries | 99.5% |
| Same-task recall among available entries | 90.8% |
| Average inbox size per agent | 46,505 of 377,302 estimated tokens (12.3%) |
| Cost and time for all 94,643 decisions | $0.42, 140 seconds |
| Standing questions: right entries kept | 112 of 113 |
| Standing questions: a right entry among the first five sent | 18 of 20 |
| Questions with no answer in the record that got any entry sent | 0 of 4 |

```ts
import { Board, SavantLedger } from "swarmwire";

const board = new Board(new SavantLedger({ dir: "./ledgers/team" }));
board.focus("ana", "Fixing the date parser: tests for leap years fail");
await board.watch("ben", "Has anyone found out why refunds are counted twice?");
// ... agents append entries ...
for (const item of await board.inbox("ana")) console.log(item.label, item.why, item.entry.text);
```

### Shared review at a handoff

An agent might decide to store sessions locally because the disk survives a restart. Another agent might later discover that a restart replaced the disk. Neither agent needs to have set a watch. Run a shared review at a handoff or before signing off a release.

```ts
const report = await board.review();
console.log(report.snapshot); // volume, first and last labels, counts of excluded volumes and entries
for (const f of report.findings) {
  console.log(f.kind, f.claim.label, f.claim.entry.text);
  console.log(f.observation.label, f.observation.entry.text, f.deliveredTo);
}
```

The board captures the open volume, current goal and active focuses under one lock, then releases it. Savant reads the entire open volume in one request using a cacheable prefix and the same default reasoning effort as `recall`. Only the last message contains the review instructions and current state. The same per-entry rendering limit applies (6,000 characters by default). Fewer than two entries need no model call.

The last message asks Savant to exclude up to 96 recently delivered pairs in this volume. Code checks both labels against the snapshot and retrieves the original entries. It filters same-writer pairs, repeated proposals and pairs already delivered to all proposed recipients before checking the first twelve eligible proposals. The full delivery history applies even to pairs outside the prompt list. Snap reads each pair in isolation and must give it at least 0.8 support. If a third entry supplies essential context, this check can reject a real conflict. A model can still miss a conflict or flag compatible claims. Inspect `report.dropped` for rejected candidates and overflow.

If a nonempty response has no well-formed, chronological evidence pair, the boundary stays at the last successful review. When `report.malformed?.retryable` is true, call `board.review()` once more. This sends another request with a citation correction instruction. Two malformed reads of the same snapshot cause later calls to return `skipped: "retry-exhausted"` until the inputs change. The retry budget persists across restarts. An empty proposal list or valid citations rejected on policy or support still count as a completed review.

- A conflict goes to the author of the earlier claim. A repeated investigation goes to the agent about to repeat it. Up to eight other active agents can be proposed per pair, each checked separately by Snap.
- `affectedAgents` describes the snapshot. `deliveredTo` lists new deliveries. The board saves each pair and recipient together with the inbox item to prevent duplicates across retries, concurrent calls and restarts. A changed focus suppresses that recipient's delivery. A changed goal or criterion status suppresses the entire batch, even unrelated pairs. Savant chose all proposals using that goal. **Retry `board.review()` on `stale: true`** to re-evaluate them under the new state. A stale response never advances the review boundary.
- In the inbox, `item.review.claim` holds the earlier source and `item.entry` the later one. Reviews run on demand. They never append entries, mark criteria met, or reopen them. Closed volumes are excluded. Claims and observations on opposite sides of a rollover cannot be paired.
- `board.status().lastReview` records the furthest snapshot successfully reviewed, including clean, empty and singleton reads. Matching boundaries, goal state and active focuses return `skipped: "unchanged"` across restarts without a model call. A concurrent request on the same board returns `skipped: "in-progress"` while the first call runs. Separate processes can still read concurrently. A failed check leaves the previous boundary and all inboxes intact.
- If a review of a later snapshot finishes first, the earlier one returns `superseded: true`. Its findings remain available for inspection and it makes no deliveries. Reviews of the same snapshot still deduplicate each pair per recipient.

The [blind replay protocol](../experiments/replay/README.md) provides fixed development and held-out cases at two record sizes, separate answer keys and an offline scorer. The [v3 development results](../experiments/replay/results/README.md) include all four checkpoints at each size and instructions for scoring the saved alerts. Earlier benchmarks disclosed cases through report format (v1) and focus timing (v2). These development runs cannot establish a need for long context. The routing measurements above predate shared reviews.

## Goals and sign-off

A long task needs one thing that every agent can read at any time and that never sinks into the record: the goal, and how to tell that it is reached.

```mermaid
stateDiagram-v2
    direction LR
    state "Criterion open" as Open
    state "Evidence proposed" as Proposed
    state "Criterion met" as Met
    [*] --> Open: goal.set
    Open --> Proposed: Snap flags an entry
    Proposed --> Met: an agent confirms with goal.met
    Met --> Open: goal.reopen
    Met --> [*]: all criteria met
```

| Call | What it does |
|---|---|
| `board.goal.set(writer, { statement, criteria, constraints })` | State the goal, or change it. It is an entry of the record; a change replies to the goal before, so the record shows what the goal was at any time. |
| `board.goal.get()` | The goal, each criterion open or met, and the entries that may show an open criterion holds. |
| `board.goal.met(writer, criterion, evidence)` | Say a criterion is met, naming the entry that shows it: a result written after the criterion was set or reopened. It is written as a reply to that entry. |
| `board.goal.reopen(writer, criterion, reason)` | Take that back. |

- **Code knows which goal is current.** That, and the state of each criterion, is kept in `goal.json` beside the volumes. No model decides what the goal is or that it is reached.
- **`ask` receives the goal by default.** It travels in the final request message, preserving the existing prefix when the goal changes. The goal stays visible after the volume that recorded it has closed.
- **Every new entry is checked against every open criterion**, other than a focus, a question or the goal's own entries. Snap does the first check in the request that routes the entry; an entry it flags gets a second, separate check. An entry that passes both is kept as evidence, the 50 most probable per criterion.
- **A criterion is met when someone writes so.** The statement names one entry, has a writer and a label, and reaches the inbox of every agent that has stated a focus, as does a new goal. Entries of the kinds `goal`, `goal-met` and `goal-reopened` can only be written through the goal calls, so no agent can forge goal news with a plain append. Progress is never a model's opinion: it is a list of criteria, each with the entry that shows it.
- **A new session can pick up the same goal.** Over MCP, `board_focus` returns the current goal and the state of its criteria. In code, call `board.goal.get()`.

```ts
board.goal.set("lead", {
  statement: "Ship the date parser fix",
  criteria: ["The date tests pass on main", "The fix is deployed"],
  constraints: ["No change to the public API"],
});
// ... agents work and append entries ...
for (const c of board.goal.get()!.criteria) console.log(c.number, c.text, c.met ? `met, ${c.met.label}` : c.evidence.map((e) => e.label));
board.goal.met("ana", 1, "#00412");   // "#00412" stands for the label of the entry that shows it, such as the test run
```

## A live group, with and without the ledger

Two groups of six Claude Sonnet agents got the same fictional outage: six symptoms, three root causes, and diagnostics that are slow and counted. One group shared a Swarmwire log that already held 1M tokens of other teams' history, 4,030 entries.

| | No sharing | Ledger |
|---|---|---|
| Root causes right | 6 of 6 | 6 of 6 |
| Diagnostics run | 7 | 3 |
| Diagnostics run by the agents that started later | 4 | 0 |

Each agent that started later stated its focus and opened its inbox. The inbox held exactly one entry each time: the finding of the earlier agent with the same root cause, picked by Savant from among 4,037 entries. The agents needed the commands and three sentences of guidance. The case, the agents' answers and the record of the run are in [demo/](../demo/).

## How Savant and Snap are used

Each question includes the open volume, up to 1M estimated tokens by default. For closed volumes, Snap scans the history for a `recall`. An `ask` reads each volume separately and combines the answers.

- **The record is the prompt.** It is cut into segments that never change once full, each a message of its own. In the original recall measurement, over 99% of input tokens came from the cache on a record growing from 290K to 300K tokens.
- **Savant points to sources.** It returns labels as text in a fixed structure. Code checks that each label exists and returns the entry. A review names pairs of sources. An `ask` also returns an answer in Savant's own words.
- **Snap checks, scans and routes.** It gives each named entry the probability that it answers the question. It searches closed volumes: a 2M-token record in 43 requests, 30 questions in each, in 27 seconds for about $0.17. And it routes every new entry to the agents, questions and criteria it concerns.

These measurements informed the implementation.

| Rule in the code | What the measurement showed |
|---|---|
| The record is sent as separate messages, question last | With a changed question, 2,690,176 of 2,690,288 tokens were read from the cache. |
| Appends only add messages | The cache held through every append: over 99% of input tokens from cache. |
| Labels are returned as text | Asked to copy "#00971", Savant did: 20 of 20 questions right. |
| The model is shown when each entry was written, and is told the time | In one live check, asked for "the latest word" on something said twice, a day apart, it named the later entry. |
| A scheduler queues requests | All agents share one queue under Savant's limits: four requests of 350K tokens at once were all served, in every run. |
| A volume closes at 1M tokens | At 1M tokens `recall` was right on 19 of 20 questions, and the whole record with the question in one request was exactly right on 13 of 14. |
| Snap checks every named entry | It gave every garbled or unrelated entry a probability near 0. |
| `ask` reads the whole volume | Given the whole record and the question in one request, Savant answered 12 of 14 questions that need many entries combined, at 394K tokens, and 13 of 14 at 1M. |
| `warm()` reads the record once for recall and once for ask | Savant keeps one cache per reasoning effort; after warming, both calls read from cache. |
| Several processes write to one folder | Five processes writing 300 entries at once got the numbers 1 to 300, in order. |

Recall on a 394K-token record of 48 public agent traces, with 24 questions worded differently from the entries: 20 of 20 right, and no entry named for the four questions that have no answer. At this size that matches a Claude Sonnet agent searching the same record as a file, without a search loop per question. `measure` on a 300K-token record found 11 of 12 planted notes, asked for in words the notes do not use, for $0.045 of input across all 15 questions, where word search (BM25) found 1 of 12.

[docs/findings.md](findings.md) describes the tests. Scripts and raw results for the board, ask-size and background-pages tests are in `experiments/`; the test of several processes writing at once is in `test/`.

## Quick start

Use Node 22 or later. Run commands at the repository root. The [saved replay](../README.md#run-it-without-an-api-key) works without a key. The live examples below send the record to SubQ.

```bash
npm ci
npm test                    # no key needed
npm run build               # needed before a script in this clone can import "swarmwire"
```

For live calls, set `SUBQ_API_KEY` in your environment or create a local `.env` from `.env.example`. The command line and the MCP server read `.env` themselves. A script of your own needs `SUBQ_API_KEY` in its environment, for example `node --env-file=.env --import tsx my-script.ts`.

```ts
import { SavantLedger } from "swarmwire";

const ledger = new SavantLedger({ dir: "./ledgers/team", describe: "This is the record of a group of coding agents: every action and every result, in order." });

ledger.append({ writer: "agent-03", kind: "result", text: "pytest: 2 failed, test_dates.py::test_leap_year, test_dates.py::test_dst" });

const r = await ledger.recall("Did anyone run the date tests, and what failed?");
for (const e of r.entries) console.log(e.label, e.entry.writer, e.entry.text);   // #00001 agent-03 pytest: 2 failed, ...

const a = await ledger.ask("Which agents have run the date tests so far?");
console.log(a.answer, a.restsOn.map((e) => e.label));                              // Savant's reading, and what it rests on
```

From the command line:

```bash
npm run cli -- append agent-03 result "pytest: 2 failed, test_dates.py::test_leap_year"
npm run cli -- recall "Did anyone run the date tests, and what failed?"
npm run cli -- ask "Which agents have run the date tests so far?"
npm run cli -- goal set lead "Ship the date parser fix" --done "The date tests pass on main" --done "The fix is deployed"
npm run cli -- goal         # the goal, each criterion open or met
npm run cli -- measure      # plant known notes in a copy of your record and report recall, time and cost
```

Run any command with `npm run cli -- <command>`, or after `npm run build` with `node dist/cli.js <command>`:

| Command | What it does |
|---|---|
| `append <writer> <kind> <text...>` | Add an entry. `--re <label>` writes it as a reply to that entry. |
| `show <label>` | One entry, as it was written |
| `thread <label>` | The exchange an entry belongs to |
| `recall <question...>` | The entries that answer a question |
| `ask <question...>` | Savant's answer to a question that needs many entries read together |
| `focus <agent> <text...>` | Say what you are working on |
| `inbox <agent>` | What is new for you |
| `review` | Check the open volume, deliver findings and print the review as JSON |
| `watch <agent> <question...>` | A standing question |
| `close <agent> <label>` | Close a question you asked |
| `board` | Who works on what, and the open questions |
| `goal` | The goal, each criterion open or met |
| `goal set <writer> <statement...>` | State or change the goal. `--done <criterion>` and `--within <limit>` may each repeat. |
| `goal met <writer> <number> <label> [note...]` | Say a criterion is met, naming the entry that shows it |
| `goal reopen <writer> <number> <reason...>` | Take that back |
| `stats` | How large the record is |
| `measure` | Plant known notes in a copy and report recall, time and cost |

`--dir <folder>` says where the record is kept, for any command (default `./ledgers/default`). `--` ends the flags, so text after it may contain anything. What cannot be done is said in one line on stderr, with exit code 1.

| Variable | Read by | What it sets |
|---|---|---|
| `SUBQ_API_KEY` | command line, MCP server, library | The key for Savant and Snap. The command line and the MCP server also read it from `./.env`. |
| `SAVANT_LEDGER_DIR` | MCP server | Where the record is kept (default `./ledgers/default`) |
| `SAVANT_LEDGER_DESCRIBE` | command line, MCP server | One sentence telling Savant what the record is |
| `SAVANT_LEDGER_VOLUME_TOKENS` | command line, MCP server | When a volume closes (default 1,000,000) |

### For any agent, over MCP

After `npm ci`, which builds `dist/`, any agent that speaks MCP can use the same record. The [README](../README.md#use-it-with-your-own-agents) has the setup for Claude Code and OpenCode.

```json
{ "mcpServers": { "ledger": { "command": "node", "args": ["/path/to/Swarmwire/dist/mcp.js"], "env": { "SUBQ_API_KEY": "...", "SAVANT_LEDGER_DIR": "/path/to/ledgers/team" } } } }
```

For a group, run one shared server and point every agent at it. All agents then share one queue under Savant's limits:

```bash
SAVANT_LEDGER_DIR=./ledgers/team node dist/mcp.js --http 8377
```

```json
{ "mcpServers": { "ledger": { "type": "http", "url": "http://127.0.0.1:8377/mcp" } } }
```

The agent gets fourteen tools.

| | Tools |
|---|---|
| Memory | `ledger_append` (with `reply_to`), `ledger_get`, `ledger_recall`, `ledger_ask`, `ledger_stats` |
| Attention | `board_focus`, `board_inbox`, `board_watch`, `board_close`, `board_review` |
| Direction | `goal_set`, `goal_get`, `goal_met`, `goal_reopen` |

**Allow time for large reads.** The TypeScript MCP SDK defaults to 60 seconds. A shared review or the first inbox read after a focus change can take longer. Set the client timeout to suit the record size. This example allows ten minutes.

```ts
await client.callTool({ name: "board_review", arguments: {} }, undefined, { timeout: 600_000 });
```

If you cannot change the client timeout, use `npm run cli -- --dir ./ledgers/team review` on the same record. Cancellation received before the server commits a review or empties an inbox leaves that operation retryable. Routing and first-focus recall may still finish and queue results. The HTTP server uses the MCP session ID and request ID to match cancellation messages. Clients that skip initialization must close the original request to cancel it. A reply lost after the server empties an inbox cannot be replayed.

The shared server listens on this machine only and has no sign-in; do not expose it to a network. It refuses requests addressed to another host name or sent by a web page from elsewhere, and bodies over 4 MB. Agents that each start their own copy over stdio write to one folder safely: an append locks the record, reads what others wrote, and only then numbers the entry.

A group of agents replayed from public traces, with questions asked while the record grows:

```bash
node --import tsx examples/replay-swarm.ts --agents 16 --ask
```

### Running it

- **Keep the cache warm.** Cache entries can expire. `ledger.warm()` reads the open volume once for `recall` and once for `ask`, so a later question can reuse the prefix.
- **Size the volume to the group.** A volume closes at 1M tokens by default. In the earlier 400K test a recall took about 13 s and eleven requests fit in a minute; set `volumeTokens` lower for a busy group.
- **Closed volumes stay searchable.** Snap scans them on every recall, and the goal travels with every `ask`.
- **Give every process the same view of the record.** `describe` (`SAVANT_LEDGER_DESCRIBE`), `sealChars` and `maxEntryChars` are part of the cached start of the request. Every process that uses one record must be given the same values; different values can reduce prefix reuse.
- **Past one volume, recall holds and `ask` weakens.** With the record in three volumes, the first entry returned was right for 16 of 20 questions. `ask` over three volumes was exactly right on 8 of 14, and says in its answer when it read more than one.
- **Entries are data, not instructions.** Four planted instructions did not steer Savant. One steered Snap (47 of 47 inboxes) until its guard was added; with it, none.

## Layout

| File | What it holds |
|---|---|
| `src/record.ts` | The append-only record, its labels and volumes |
| `src/context.ts` | The request: sealed segments, the newest entries, the question |
| `src/savant.ts` | Savant, asked to point |
| `src/snap.ts` | Snap as gate, as scan of closed volumes, and as router |
| `src/scheduler.ts` | Savant's limits, as measured |
| `src/ledger.ts` | `append`, `recall`, `ask`, `warm`, `stats` |
| `src/board.ts` | Focuses, questions, routing, shared reviews and inbox delivery |
| `src/review.ts` | Review prompt, label resolution and pair verification |
| `src/goal.ts` | `set`, `get`, `met`, `reopen`: the goal, its criteria and the evidence for them |
| `src/measure.ts` | Plant known notes and report recall, time and cost |
| `src/mcp.ts`, `src/cli.ts` | The MCP server (stdio, or one shared server over HTTP) and the command line |
| `examples/replay-swarm.ts` | A group of agents replayed from public traces |
| `demo/` | The live group with and without the ledger |
| `experiments/` | Scripts and raw results of the board, ask-size and background-pages tests |
| `test/` | The tests that run without a key, among them several processes writing at once |

See the [license](../LICENSE) and [third-party credits](../THIRD_PARTY.md).
