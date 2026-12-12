<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/hero-dark.svg">
  <img src="docs/img/hero-light.svg" alt="Savant Ledger: agents append to one record. Savant reads the open volume from cache and points to entries, Snap checks each entry and routes news. The agents get the entries back word for word." width="100%">
</picture>

**A shared memory for swarms of agents that keeps everything, tells each agent what concerns it, and holds the goal in view from the first entry to the last.**

Agents append every action, result and note to one record. Any of them can ask it a question nobody planned for and get the exact entry back, with who wrote it and when. [SubQ Savant](https://subq.ai/subq-savant) holds the open volume, up to 1M tokens by default, in one cached request and answers with entry labels. Closed volumes are searched by Snap for a `recall` and read one by one for an `ask`. Code returns those entries word for word.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/numbers-dark.svg">
  <img src="docs/img/numbers-light.svg" alt="20 of 20 recall questions answered with the right entry at 394K tokens. 99.5% of entries in an inbox concern the agent that receives them. An agent reads 12% of the record to stay up to date. Routing 1,333 entries to 48 agents cost $0.42." width="100%">
</picture>

## The problem it solves

A swarm working on a long task (an investigation, a build that takes days, a business with a stated goal) produces more than any one agent can read. Each agent sees its own history, so the group repeats work and contradicts itself. Memory systems that extract facts decide at write time what later questions will need.

Savant Ledger keeps the raw record and makes it askable. Three things follow from that:

| | What the swarm gets | The call |
|---|---|---|
| **Memory** | Any question, answered with the exact entry | `recall`, `ask` |
| **Attention** | Each agent hears what concerns its work, including conflicts nobody asked about | `board.focus`, `board.inbox`, `board.watch`, `board.review` |
| **Direction** | One goal with criteria, checked against every new entry | `board.goal` |

## Memory: ask the record anything

```mermaid
sequenceDiagram
    autonumber
    participant A as Agent
    participant L as Ledger (code)
    participant S as Savant
    participant N as Snap
    A->>L: recall("Has anyone checked the clock on db-2?")
    L->>S: the open volume, from cache, and the question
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

A question over a million-token open volume costs about one cent of input once the volume is in the cache, because Savant reads it from there at $0.01 per million tokens; the first read costs $0.10 per million. Writing an entry costs nothing at write time: no model is called, nothing is extracted, nothing is indexed.

In a `recall`, no model writes any part of the answer. Savant returns labels, code checks that each label exists, and the entry comes back as it was written.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/bars-dark.svg">
  <img src="docs/img/bars-light.svg" alt="One agent reads 46,500 tokens from its inbox, against 377,300 tokens to read everything. Asked for in words the notes do not use, Savant Ledger found 11 of 12 planted notes on a 300K-token record; word search found 1 of 12." width="100%">
</picture>

## Attention: the board

`recall` and `ask` are for when an agent goes looking. The board is for what an agent should hear without asking.

```mermaid
flowchart LR
    E["New entry<br/>#01204"] --> SN{{"Snap<br/>one yes/no per agent<br/>and per open question"}}
    SN -->|concerns ana's work| IA["ana's inbox"]
    SN -->|may answer ben's question| IB["ben's inbox"]
    SN -->|shows a criterion holds| G["Goal evidence"]
    F["eli states a focus<br/>and joins late"] --> SV{{"Savant<br/>looks back over<br/>the record"}}
    SV -->|what was found before eli came| IE["eli's inbox"]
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
- **Back, Savant.** Once per stated focus, when the agent first opens its inbox, Savant is asked with a `recall` which entries already in the record concern that work. An agent that joins late hears what was found before it came.

Routing uses the ledger's `snap` settings by default. Pass `snap` to `new Board(ledger, { snap })` to replace those settings for routing and shared reviews. Ledger recalls, including the first look back, still use the ledger's settings.

The cheap model reads everything so that the working agents read only what is theirs. On 1,333 entries from 48 agents working on 8 tasks, with Snap not told which task an entry belongs to:

| | |
|---|---|
| Entries put in an inbox that concern the agent | 99.5% |
| Entries that concern an agent and reached its inbox | 90.8% |
| What an agent reads | 46,500 tokens, against 377,300 to read everything: 12% |
| Cost and time for all 94,643 decisions | $0.42, 140 seconds |
| Standing questions: right entries kept | 112 of 113 |
| Standing questions: a right entry among the first five sent | 18 of 20 |
| Questions with no answer in the record that got any entry sent | 0 of 4 |

```ts
import { Board, SavantLedger } from "savant-ledger";

const board = new Board(new SavantLedger({ dir: "./ledgers/team" }));
board.focus("ana", "Fixing the date parser: tests for leap years fail");
await board.watch("ben", "Has anyone found out why refunds are counted twice?");
// ... agents append entries ...
for (const item of await board.inbox("ana")) console.log(item.label, item.why, item.entry.text);
```

### When nobody knows what to ask

An agent might decide to store sessions locally because the disk survives a restart. Another agent might later discover that a restart replaced the disk. Neither agent needs to have set a watch. Run a shared review at a handoff or before signing off a release.

```ts
const report = await board.review();
console.log(report.snapshot); // volume, first and last labels, counts of excluded volumes and entries
for (const f of report.findings) {
  console.log(f.kind, f.claim.label, f.claim.entry.text);
  console.log(f.observation.label, f.observation.entry.text, f.deliveredTo);
}
```

The board captures the open volume, current goal and active focuses under one lock, then releases it. Savant reads the entire open volume in one request using the same cached prefix and default reasoning effort as `recall`. Only the last message contains the review instructions and current state. The same per-entry rendering limit applies (6,000 characters by default). Fewer than two entries need no model call.

The last message asks Savant to exclude up to 96 recently delivered pairs in this volume. Code checks both labels against the snapshot and retrieves the original entries. It filters same-writer pairs, repeated proposals and pairs already delivered to all proposed recipients before checking the first twelve eligible proposals. The full delivery history applies even to pairs outside the prompt list. Snap reads each pair in isolation and must give it at least 0.8 support. If a third entry supplies essential context, this check can reject a real conflict. A model can still miss a conflict or flag compatible claims. Inspect `report.dropped` for rejected candidates and overflow.

If a nonempty response has no well-formed, chronological evidence pair, the boundary stays at the last successful review. When `report.malformed?.retryable` is true, call `board.review()` once more. This sends another request with a citation correction instruction. Two malformed reads of the same snapshot cause later calls to return `skipped: "retry-exhausted"` until the inputs change. The retry budget persists across restarts. An empty proposal list or valid citations rejected on policy or support still count as a completed review.

- A conflict goes to the author of the earlier claim. A repeated investigation goes to the agent about to repeat it. Up to eight other active agents can be proposed per pair, each checked separately by Snap.
- `affectedAgents` describes the snapshot. `deliveredTo` lists new deliveries. The board saves each pair and recipient together with the inbox item to prevent duplicates across retries, concurrent calls and restarts. A changed focus suppresses that recipient's delivery. A changed goal or criterion status suppresses the entire batch, even unrelated pairs. Savant chose all proposals using that goal. **Retry `board.review()` on `stale: true`** to re-evaluate them under the new state. A stale response never advances the review boundary.
- In the inbox, `item.review.claim` holds the earlier source and `item.entry` the later one. Reviews run on demand. They never append entries, mark criteria met, or reopen them. Closed volumes are excluded. Claims and observations on opposite sides of a rollover cannot be paired. The [cross-volume follow-up](https://linear.app/ecosystem901209/issue/MB90-4137/review-conflicting-evidence-across-volume-boundaries) tracks this gap.
- `board.status().lastReview` records the furthest snapshot successfully reviewed, including clean, empty and singleton reads. Matching boundaries, goal state and active focuses return `skipped: "unchanged"` across restarts without a model call. A concurrent request on the same board returns `skipped: "in-progress"` while the first call runs. Separate processes can still read concurrently. A failed check leaves the previous boundary and all inboxes intact.
- If a review of a later snapshot finishes first, the earlier one returns `superseded: true`. Its findings remain available for inspection and it makes no deliveries. Reviews of the same snapshot still deduplicate each pair per recipient.

The [blind replay protocol](experiments/replay/README.md) provides fixed development and held-out cases at two record sizes, separate answer keys and an offline scorer. The [v3 development results](experiments/replay/results/README.md) include all four checkpoints at each size and instructions for scoring the saved alerts. Earlier benchmarks disclosed cases through report format (v1) and focus timing (v2). These development runs cannot establish a need for long context. The routing measurements above predate shared reviews.

## Direction: the goal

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
- **`ask` is told the goal with every question.** It goes in the last message of the request, which is never read from the cache: a changed goal costs nothing, and the goal is still seen after the volume holding its entry has closed.
- **Every new entry is checked against every open criterion**, other than a focus, a question or the goal's own entries. Snap does the first check in the request that routes the entry; an entry it flags gets a second, separate check. An entry that passes both is kept as evidence, the 50 most probable per criterion.
- **A criterion is met when someone writes so.** The statement names one entry, has a writer and a label, and reaches the inbox of every agent that has stated a focus, as does a new goal. Entries of the kinds `goal`, `goal-met` and `goal-reopened` can only be written through the goal calls, so no agent can forge goal news with a plain append. Progress is never a model's opinion: it is a list of criteria, each with the entry that shows it.
- **An agent that joins late starts from the goal.** Over MCP, `board_focus` returns the current goal and the state of its criteria; in code, call `board.goal.get()`.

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

Two groups of six Claude Sonnet agents got the same fictional outage: six symptoms, three root causes, and diagnostics that are slow and counted. One group shared a Savant Ledger that already held 1M tokens of other teams' history, 4,030 entries.

| | No sharing | Ledger |
|---|---|---|
| Root causes right | 6 of 6 | 6 of 6 |
| Diagnostics run | 7 | 3 |
| Diagnostics run by the agents that started later | 4 | 0 |

Each agent that started later stated its focus and opened its inbox. The inbox held exactly one entry each time: the finding of the earlier agent with the same root cause, picked by Savant from among 4,037 entries. The agents needed the commands and three sentences of guidance. The case, the agents' answers and the record of the run are in [demo/](demo/).

## How Savant and Snap are used

Savant's 4M-token window and its cached input at $0.01 per million tokens make this pattern possible: the whole open volume, up to 1M tokens by default, is sent with every question, and only the newest entries are read anew. Closed volumes are searched by Snap for a `recall`; for an `ask` each is read from the cache and the answers are combined.

- **The record is the prompt.** It is cut into segments that never change once full, each a message of its own. An append changes only the last record message, so over 99% of input tokens came from the cache on a record growing from 290K to 300K tokens.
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

[docs/findings.md](docs/findings.md) describes the tests. Scripts and raw results for the board, ask-size and background-pages tests are in `experiments/`; the test of several processes writing at once is in `test/`.

## Quick start

```bash
npm install
cp .env.example .env        # put your SUBQ_API_KEY in it
npm test                    # no key needed
npm run build               # needed before a script in this clone can import "savant-ledger"
```

The command line and the MCP server read `.env` themselves. A script of your own needs `SUBQ_API_KEY` in its environment, for example `node --env-file=.env --import tsx my-script.ts`.

```ts
import { SavantLedger } from "savant-ledger";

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

Every command (after `npm run build` also as `savant-ledger <command>`):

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

After `npm run build`, any agent that speaks MCP can use the same record:

```json
{ "mcpServers": { "ledger": { "command": "node", "args": ["/path/to/savant-ledger/dist/mcp.js"], "env": { "SUBQ_API_KEY": "...", "SAVANT_LEDGER_DIR": "/path/to/ledgers/team" } } } }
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

- **Keep the cache warm.** Savant drops its cache after some minutes without a request. `ledger.warm()` reads the open volume once for `recall` and once for `ask`, so the next question of either kind is answered from cache.
- **Size the volume to the group.** A volume closes at 1M tokens by default. At 400K, a recall takes about 13 s and eleven requests fit in a minute; set `volumeTokens` lower for a busy group.
- **Closed volumes stay searchable.** Snap scans them on every recall, and the goal travels with every `ask`.
- **Give every process the same view of the record.** `describe` (`SAVANT_LEDGER_DESCRIBE`), `sealChars` and `maxEntryChars` are part of the cached start of the request. Every process that uses one record must be given the same values; with different values each process reads the record at the full input price.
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

MIT licence.
