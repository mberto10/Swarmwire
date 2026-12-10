# Findings

What we tested on SubQ Savant 1.4 and Snap 1.3 on 10 December 2026, including what failed. Every number is from our own runs. each setting ran one to three times, on one day, while Savant was in a free preview; treat them as measurements of that week, not as constants.

## 1. One request of 2.7M tokens works, and takes minutes

Thirty annual reports (Form 10-K) with numbered paragraphs, one look-up per filing ("the sentence that states how many employees the company had").

| Size | Total time | Wrong place |
|---|---|---|
| 121K tokens | 14 to 71 s | 0 |
| 1.01M tokens | 70 to 99 s | 0 of 30 |
| 2.69M tokens | 145 to 536 s | 4 of 150 |

- The fixed structure was valid in every request.
- Quotes were not reliably word for word; some contained words that were not in the input. This is why the ledger asks for labels and lets code return the text.
- Nothing is streamed until Savant has finished reasoning.

## 2. The cache follows message boundaries

- Record and question in one message, question changed: 0 cached tokens.
- Record as its own message, question changed: 120,576 of 120,676 cached at 121K, and 2,690,176 of 2,690,288 at 2.69M.
- The cache also depends on the reasoning effort: a request at default effort right after one at low effort on the same record read 0 tokens from cache, and each was served from cache when repeated at its own effort.
- The cache is dropped after some minutes without a request. We saw it gone after gaps of about 8 minutes or more and present after gaps of a few minutes.

## 3. Savant finds single things, and does not connect them

Ten pairs of invented sentences were planted in 29 annual reports (3.18M tokens), 1 to 20 years apart, with three single sentences as traps. Three kinds of question asked for pairs: a definition that changed, a plan and its different outcome, two companies describing one agreement differently.

| | Pairs found, of 10 | Time per question |
|---|---|---|
| Savant, one request, three runs | 1, 1 and 1 | 8 to 16 minutes |
| A Sonnet sub-agent with file search, one run | 6 | 3 to 6 minutes |

Neither used a trap. The pairs Savant found were 1 or 2 years apart. An idea built on Savant discovering connections across the window was dropped on this result.

## 4. Recall from a shared record works as a service

A record of 48 public agent traces (SWE-agent trajectories), 1,333 entries, grown from 344K to 394K tokens in two appends. 24 recall questions in three rounds, asked in parallel, one per request.

| Run | Setting | Refused | From cache | Median time | Right, of 20 |
|---|---|---|---|---|---|
| 1 | 8 at once, entry numbers as integers | 7 of 24 | 16 of 23 | 13.9 s | 10 |
| 2 | 4 at once, integers | 0 | 23 of 23 | 11.6 s | 16 |
| 3 | 4 at once, integers, default effort | 0 | 23 of 23 | 14.4 s | 12 |
| 4 | 4 at once, labels as text | 0 | 23 of 23 | 12.6 s | 20 |
| Control | Sonnet sub-agent searching the file | | | 149 s for all 24 | 20 |

No system named an entry for the four questions without an answer. Three of the pattern tests that judge answers were widened after run 4, when reading showed that three "wrong" answers were right; by the first tests run 4 scores 17 and the control 19.

## 5. A longer record does not help

The same questions on records of 1M and 2M tokens, plus six questions with no term to search for, judged by hand.

| Record | Savant | Snap scan | Sonnet with search |
|---|---|---|---|
| 394K | 20 of 20 | 18 of 20, 3 of 6 | 20 of 20 |
| 1M | 19 of 20, 4 of 6 | 19 of 20, 4 of 6 | 20 of 20, 6 of 6 |
| 2M | 18 of 20, 5 of 6 | 17 of 20, 4 of 6 | 20 of 20, 6 of 6 |

- Savant from cache: 12.6 s a question at 394K, 26 s at 1M, 36 s at 2M.
- Tokens read from cache count against the per-minute limit: at 1M tokens a request, the fourth request inside a minute was refused.
- A volume first closed at 400K tokens for this reason; section 9 moved the default to 1M.

## 6. What Snap adds

- **As a scan:** the 2M-token record in 43 requests, all 30 questions in each, 27 seconds, about $0.17. No cache is involved. Recall is slightly below Savant's, and at 2M it named an entry for one question that has no answer.
- **As a gate:** 182 entries that Savant named across all runs, 0.2 s each. Every garbled or unrelated entry got a probability near 0. Entries that are close but wrong were mostly accepted, and 7 of 121 right entries fell below 0.5 (none below 0.3, the ledger's default bar).

## 7. Pages written in a background pass do not beat asking the record directly

Following Anthropic's ["The components of agent memory"](https://www.anthropic.com/research/components-of-agent-memory), we tested whether an upper layer of memory pays off: pages written offline from the record ("dreaming"). Code and results are in `experiments/dream`.

The pass, on the 394K-token record: Savant read the record and proposed 14 pages, then wrote each as a list of statements with the labels of the entries behind them. Snap checked every statement against its cited entries.

| | |
|---|---|
| Statements written | 646 |
| Citing an entry that does not exist | 0 |
| Dropped by the check | 112 (7% on the eight task pages, 27% on the six general pages) |
| Kept | 534, about 17K tokens |
| Time and Savant cost | 23 minutes, about $0.22 |

Then 14 questions that each need many entries combined (counts, sets of agents, sets of tasks), with answers computed from the record by code. The same answering model, Savant at default effort, in the first four rows.

| How the question was answered | Exactly right, of 14 | Median time |
|---|---|---|
| Recall (up to three entries), then answer from them | 1 | 35 s |
| From the pages | 9 | 7 s |
| From the pages and the recalled entries | 8 | 43 s |
| The whole record and the question in one request | 12 | 31 s |
| A Sonnet sub-agent searching the record as a file | 14 | about 10 minutes for all 14 |

The rule fixed beforehand asked that pages with recall beat recall by 3 and do no worse than the direct request. It failed on the second part.

- Recall alone cannot answer these questions: three entries are not enough.
- At this size Savant can combine entries at question time. This differs from the 3M-token result in section 3; other tests of Savant put the break above 1M tokens.
- Pages answer faster and are right less often. What they lost was detail: an agent left out of a list, a count one short.
- A Sonnet sub-agent that writes a script over the record got all 14.

So the ledger does not get a page layer. What it does get from this test is a second call, `ask`: a question that needs the whole record, answered by Savant directly and marked as its reading. Run live on a 300K-token record of 16 agents, it named the 8 agents of one task and the 7 agents that had submitted, both exactly, in 15 and 43 seconds.

## 8. Routing new entries works; closing questions automatically does not

The board (`src/board.ts`) sends each new entry to Snap once, with one yes/no per agent ("would they want to be told?") and one per open question ("does this entry answer it?"). Code and results are in `experiments/board`.

The test: the 1,333 entries of 48 agents on 8 tasks, in order. Each agent's focus was the first 220 characters of its issue. Snap was not shown which task an entry belongs to. 24 standing questions were open from the start, 4 of them with no answer in the record. An entry counts as concerning an agent when its writer works on the same task, which is a floor: an entry from another task can be of use and counts as wrong here.

| Routing, at a probability of 0.5 | |
|---|---|
| Decisions | 94,643 (71 per entry) |
| Precision | 99.5% |
| Recall | 90.8% (96.6% at 0.3, 74.7% at 0.7) |
| Tokens an agent reads from its inbox | 46,505, against 377,302 for everything: 12.3% |
| Snap input, cost, time | 10.4M tokens, $0.42, 140 s |

The rules fixed beforehand asked for 80% precision and recall and an inbox of at most a quarter of everything. Both passed.

| Standing questions, at 0.5 | |
|---|---|
| Closed by a right entry when the first flagged entry closes the question | 7 of 20 by the pattern tests (about 10 by reading) |
| Questions without an answer that got any entry | 0 of 4 |
| Right entries flagged | 113 of 113 |
| Entries flagged per question | 16.6 on average, about a third of them right |

The rule asked for 16 of 20 and failed. Snap never missed a right entry and never fired on a question without an answer, but it also flags entries that are close, and one of those usually comes first. The board was changed for this: a flagged entry gets a second check (the ledger's gate), is sent as a possible answer, and the question stays open until the asker closes it; after five the question is paused. With the second check, 204 of 332 flagged entries remain, 112 of 113 right ones among them, and a right entry is among the first five sent for 18 of 20 questions (the first sent for 10).

Not measured: routing when agents' work overlaps, and whether agents with an inbox do better work.

## 9. Asking the whole record holds at 1M tokens and falls at 2M

The 14 questions of section 7, asked directly (the whole record and the question in one request, Savant at default effort) on three sizes of the same group's record. Code and results are in `experiments/ask-size`. The questions grow with the record: at 2M tokens "which agents have handed in their work" has 56 right names against 8 at 394K, and an answer counts only when every name is right.

| Record | Exactly right, of 14 | Share of names and counts right | Median time | Longest |
|---|---|---|---|---|
| 394K tokens, 48 agents (second run) | 12 | 0.89 | 78 s | 259 s |
| 1M tokens, 48 agents | 13 | 0.98 | 77 s | 383 s |
| 2M tokens, 112 agents | 9 | 0.89 | 111 s | 355 s |

The rule fixed beforehand: asking holds at a size with at least 11 of 14. It holds at 394K and 1M and fails at 2M.

- The second run at 394K gave 12 again, with one different miss from the first run.
- At 2M the misses were near: 49 of 56 agents, 8 of 10, 15 of 17 tasks, a count of 43 for 41.
- One question was wrong at every size in the same way: Savant names an agent whose task is about pip as having run pip.
- Times were about twice those of the first 394K run (31 s median), taken at another time of day. The longest answers are the ones with long lists.
- The cache held at 2M: 2,011,904 of 2,011,956 tokens.

This moved the default volume from 400K to 1M tokens. The price is speed and room: about 26 s a recall against 12 s, and about four requests a minute against eleven.

## What we take from it

- On finding and recalling, a capable agent that searches matches or beats a long-context request at every size we tried. A long window that can find but not connect competes with search.
- What the long window with a cheap cache does give is simplicity and completeness: nothing to index, nothing summarised away, and a question nobody planned for can still be answered from the raw record, with the exact entry returned.
