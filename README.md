# Savant Ledger

A shared memory for agents that keeps everything and can be asked for places.

Agents append every action, result and note to one record. Any of them can ask it where something is, such as "has anyone already tried this, and what came back?", or ask about the record as a whole, such as "which agents have handed in their work?". [SubQ Savant](https://subq.ai/subq-savant) holds the whole record in a cached request and answers with entry labels. Code returns those entries word for word, with who wrote them. No index, no embeddings, no summaries, and no model writes any part of an answer.

```
 agents (any model)                    the ledger                        SubQ
 ─────────────────          ───────────────────────────────           ──────────
 append(entry)      ──►  1. Record: the entry gets a label (#00971)
                            and is never changed

 recall(question)   ──►  2. Savant reads the record (from cache)   ──►  Savant
                            ◄── labels only: #00971, #01204        ◄──

                         3. Gate: does this entry answer it?       ──►  Snap
                            ◄── a probability per entry            ◄──

 entries, word      ◄──  4. Code drops entries under the bar and
 for word                   returns the rest as they were written
```

## Two questions

| | `recall` | `ask` |
|---|---|---|
| For | Where is this? | Which ones, how many, what happened overall? |
| Savant returns | Labels of up to three entries | An answer in its own words, and the labels it relied on |
| You get | The entries, word for word, checked by Snap | Savant's reading, marked as such, with those entries |
| Time from cache at 400K tokens | About 12 s | About 15 to 80 s |
| Time from cache at 1M tokens | About 26 s | About 80 s |
| In our tests at 400K tokens | 20 of 20 | 12 of 14 exactly right, twice |
| In our tests at 1M tokens | 19 of 20 | 13 of 14 |

`recall` never lets a model write the answer. `ask` does: use it for questions that three entries cannot answer, and check its answer against the entries it names when it matters. In our test its two wrong answers (a count of 6 for 8, one agent too many in a list) looked as sure as the right ones.

## The board: keeping each other up to date without reading everything

`recall` and `ask` are for when an agent goes looking. The board is for what an agent should hear without asking.

| Call | What it does |
|---|---|
| `board.focus(agent, text)` | Say what you are working on. It is written to the record, so it is also a claim others can find. |
| `board.inbox(agent)` | The new entries by others that concern your work, and entries that may answer a question you are waiting on. |
| `board.watch(agent, question)` | A standing question. If the record already answers it you get the entries now; if not, it stays open. |
| `board.close(agent, label)` | You have your answer. |
| `ledger.append({ ..., replyTo })` | A reply. The writer of the entry replied to always finds it in their inbox; no model decides that. |
| `ledger.get(label)`, `ledger.thread(label)` | One entry as it was written, or the whole exchange it belongs to. |

Behind it, two models look in two directions.

- **Forward, Snap.** Each new entry goes to Snap once, with one yes/no per agent ("would they want to know?") and one per open question ("does this answer it?"). A request takes 128 decisions; a larger group is asked in several. The shared server does this in the background a second after an entry is written. Progress is saved batch by batch, and a batch that a dead process left unfinished is routed again by another.
- **Back, Savant.** When an agent states its focus, Savant is asked once which entries already in the record concern that work. An agent that joins late still hears what was found before it came.

The cheap model reads everything so that the working agents read only what is theirs.

On 1,333 entries from 48 agents working on 8 tasks, with Snap not told which task an entry belongs to:

| | |
|---|---|
| Entries put in an inbox that concern the agent | 99.5% |
| Entries that concern an agent and reached its inbox | 90.8% |
| What an agent reads | 46,500 tokens, against 377,300 to read everything: 12% |
| Cost and time for all 94,643 decisions | $0.42, 140 seconds |
| Questions with no answer in the record that got any entry sent | 0 of 4 |

Standing questions are noisier, and the board is built around that. The first entry Snap flagged was the right one for only 7 of 20 questions, so a flagged entry is checked a second time and sent as a possible answer, and the question stays open until the asker closes it. With both checks, a right entry was among the first five sent for 18 of 20 questions, and 112 of 113 right entries were kept.

```ts
import { Board, SavantLedger } from "savant-ledger";

const board = new Board(new SavantLedger({ dir: "./ledgers/team" }));
board.focus("ana", "Fixing the date parser: tests for leap years fail");
await board.watch("ben", "Has anyone found out why refunds are counted twice?");
// ... agents append entries ...
for (const item of await board.inbox("ana")) console.log(item.label, item.why, item.entry.text);
```

## The goal: what the group is working towards

A long task needs one thing that every agent can read at any time and that does not sink into the record: the goal, and how to tell that it is reached.

| Call | What it does |
|---|---|
| `board.goal.set(writer, { statement, criteria, constraints })` | State the goal, or change it. It is an entry of the record; a change replies to the goal before, so the record shows what the goal was at any time. |
| `board.goal.get()` | The goal, each criterion open or met, and the entries that may show an open criterion holds. |
| `board.goal.met(writer, criterion, evidence)` | Say a criterion is met, naming the entry that shows it. It is written as a reply to that entry. |
| `board.goal.reopen(writer, criterion, reason)` | Take that back. |

- **Code knows which goal is current.** That, and the state of each criterion, is kept in `goal.json` beside the volumes. No model decides what the goal is or that it is reached.
- **`ask` is told the goal with the question.** It goes in the last message of the request, which is never read from the cache: a changed goal costs nothing, and the goal is still seen after the volume holding its entry has closed. It is not put in the first message, where a change would make Savant read the whole record anew. `recall` is not told the goal.
- **Each open criterion is a standing question.** Snap checks every new entry against it in the same request that routes the entry, and an entry that passes both checks is kept as possible evidence. Snap also flags entries that are close (see the board's test above), so evidence only proposes. A criterion is not paused after five entries as a watched question is; it keeps the 50 most probable.
- **A criterion is met when someone writes so.** The statement names one entry, has a writer and a label, and reaches every agent's inbox, as does a new goal.

```ts
board.goal.set("lead", { statement: "Ship the date parser fix", criteria: ["The date tests pass on main", "The fix is deployed"], constraints: ["No change to the public API"] });
// ... agents work and append entries ...
for (const c of board.goal.get()!.criteria) console.log(c.number, c.text, c.met ? `met, ${c.met.label}` : c.evidence.map((e) => e.label));
board.goal.met("ana", 1, "#00412");
```

The goal is covered by tests with stand-ins for both models. It has not been run against Savant and Snap: how well Snap tells an entry that shows a criterion holds from one that only comes close, and whether the goal text changes what `ask` gets right, are not measured.

## Why

Agents working together repeat each other's work and contradict each other, because each sees only its own history. The usual fixes lose information: an orchestrator passes on short messages, and a memory system extracts facts and so decides at write time what later questions will not need. The ledger keeps the raw record and makes it askable. A question nobody anticipated can still be answered, and every answer has an address: a label, a writer, the exact text.

## How Savant is used

Savant's 4M-token window and its cheap cached input ($0.01 per million tokens) are what make this pattern possible: the whole record is sent with every question, and only the newest entries are read anew.

- **The record is the prompt.** It is cut into segments that never change once full, each a message of its own. Savant serves the start of a request from its cache only when that start is made of whole messages it has seen, so an append changes only the last record message.
- **Savant only points.** It returns labels as text in a fixed structure. Code checks that each label exists and returns the entry.
- **Snap, SubQ's decision model, checks and scans.** It gives each named entry the probability that it answers the question. It also searches closed volumes: one request per 200 entries, up to 128 questions at once, no cache needed.

## Quick start

```bash
npm install
cp .env.example .env        # put your SUBQ_API_KEY in it
npm test                    # no key needed
```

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

As an MCP server, so any agent can use the same record (after `npm run build`):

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

The shared server listens on this machine only and has no sign-in; do not expose it to a network. Agents that each start their own copy over stdio can also write to one folder safely: an append locks the record, reads what others wrote, and only then numbers the entry (five processes writing 300 entries at once got the numbers 1 to 300; before this, 126 different numbers).

It gives the agent thirteen tools: `ledger_append` (with `reply_to`), `ledger_get`, `ledger_recall`, `ledger_ask`, `ledger_stats`, for the board `board_focus`, `board_inbox`, `board_watch` and `board_close`, and for the goal `goal_set`, `goal_get`, `goal_met` and `goal_reopen`. `board_focus` answers with the current goal, so an agent that joins late starts from it.

A group of agents replayed from public traces, with questions asked while the record grows:

```bash
node --import tsx examples/replay-swarm.ts --agents 16 --ask
```

## What we measured

Every rule in this package comes from a test. The full account, including the ideas that failed, is in [docs/findings.md](docs/findings.md).

| Rule in the code | What the test showed |
|---|---|
| The record is sent as separate messages, question last | With record and question in one message, a changed question got 0 cached tokens. Split, 2,690,176 of 2,690,288 were cached. |
| The model is shown when each entry was written, and is told the time with the question | Asked for "the latest word" on something said twice, a day apart, it named the later entry; asked what was written in the last hour, it named those two entries and no other. (One live check on a small record.) |
| Appends only add messages | The cache held through every append: over 99% of input tokens from cache on a record growing from 290K to 300K tokens. |
| Labels are returned as text | Asked for entry numbers as integers, Savant returned "9, 71" for 971 and "10191" for 1091. Asked to copy "#00971", it did. Right answers rose from 16 to 20 of 20. |
| A scheduler queues requests | Tokens read from cache count against the per-minute limit. Eight requests of 350K tokens at once were refused; four were not. |
| A volume closes at 1M tokens | `ask` was exactly right on 12 of 14 questions at 394K tokens, 13 at 1M and 9 at 2M. Recall from cache took about 12 s at 394K tokens, 26 s at 1M and 36 s at 2M, and was slightly less accurate at the larger sizes. |
| Snap checks every named entry | It gave every garbled or unrelated entry a probability near 0. |
| `recall` never asks Savant to connect entries | Asked to find pairs of related passages across 3.18M tokens, it found 1 of 10. Single look-ups at 2.69M tokens: 146 of 150. |
| `ask` reads the whole volume | On a 394K-token record Savant answered 12 of 14 questions that need many entries combined. From three recalled entries: 1 of 14. From pages written in a background pass: 9 of 14. |
| `warm()` reads the record once for recall and once for ask | Savant keeps one cache per reasoning effort: an ask right after a recall on the same record read 0 tokens from cache. |

Recall on a 394K-token record of 48 public agent traces, 24 questions worded differently from the entries:

| | Right, of 20 with an answer | Named an entry where none exists, of 4 | Time |
|---|---|---|---|
| Savant Ledger | 20 | 0 | 12.6 s a question (median) |
| A Sonnet sub-agent searching the record as a file | 20 | 0 | 149 s for all 24 |

`measure` on a 300K-token record: 11 of 12 planted notes found, none invented on 3 questions without an answer, 11 s a question, $0.045 of input for all 15 questions. Word search (BM25) on the same questions: 1 of 12.

## What it is not

We would rather you know this before you build on it.

- **It does not recall better than a capable agent that searches.** In our test a Sonnet sub-agent with file search matched it at 394K, 1M and 2M tokens. Choose the ledger for what it does not need (an index, a memory pipeline, a search loop per question) and for what it returns (exact entries with their writer), not for accuracy that search lacks.
- **`ask` is a model's reading.** It was exactly right on 12 or 13 of 14 questions up to 1M tokens and on 9 of 14 at 2M, and a Sonnet sub-agent that wrote a script over the same record was right on all 14. It reads only the current volume.
- **It does not discover connections.** Neither call answers "what contradicts what?" across a large record.
- **It is not instant.** A recall takes about 10 to 30 seconds.
- **The board's routing was tested on agents with clearly separate tasks.** Whether it routes as well when work overlaps, and whether agents with an inbox finish more or repeat less, is not measured yet.
- **The goal is not measured.** Its rules are tested in code; its use by live models is not (see the section on the goal). The group is not stopped or steered by it: it is told, and it is asked.
- **The gate is a filter, not a proof.** It lets through entries that are close but wrong.
- **The cache expires** after some minutes without a request. The next recall then reads the whole record at the full input price and takes about half a minute at 300K tokens. `ledger.warm()` reads it once.
- **Many agents asking a large record at once will queue.** At 400K tokens, about four requests fit at once and eleven in a minute; at 1M, two at once and four in a minute. Set `volumeTokens` lower for a busy group.

## Layout

| File | What it holds |
|---|---|
| `src/record.ts` | The append-only record, its labels and volumes |
| `src/context.ts` | The request: sealed segments, the newest entries, the question |
| `src/savant.ts` | Savant, asked to point |
| `src/snap.ts` | Snap as gate and as scan of closed volumes |
| `src/scheduler.ts` | Savant's limits, as measured |
| `src/ledger.ts` | `append`, `recall`, `ask`, `warm`, `stats` |
| `src/board.ts` | `focus`, `inbox`, `watch`, `close`: routing new entries to the agents they concern |
| `src/goal.ts` | `set`, `get`, `met`, `reopen`: the goal, its criteria and the evidence for them |
| `src/measure.ts` | Plant known notes and report recall, time and cost |
| `src/mcp.ts`, `src/cli.ts` | The MCP server (stdio, or one shared server over HTTP) and the command line |
| `examples/replay-swarm.ts` | A group of agents replayed from public traces |
| `experiments/board` | The test of routing and standing questions |
| `experiments/ask-size` | `ask` at 394K, 1M and 2M tokens |
| `experiments/dream` | The test of pages written in a background pass, which `ask` came out of |

MIT licence.
