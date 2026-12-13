# A live group, with and without the ledger

A demonstration with real agents, run once on 10 December 2026. It shows the ledger working end to end. It is one run of a small made-up case, not a measurement; the measurements are in `docs/findings.md`.

## The case

`incident/` is a fictional outage at a parcel-tracking service: six symptoms, each given to one agent, with three root causes behind them. Logs show error codes but not causes. Causes are shown by diagnostics, which are slow and counted (`./diag <name> <check>`). A root cause counts when the agent ran the diagnostic that shows it, or when someone else's recorded finding shows it and the agent's own log holds the error code that finding names.

Two groups of six Claude Sonnet agents got the same case and the same instructions, in two waves of three (the second wave started after the first had finished):

- **No sharing:** each agent works alone.
- **Ledger:** the agents share a Swarmwire log that already holds 1M tokens of other teams' history (4,030 entries of public agent traces). They were told the commands and asked to state their focus, look at their inbox before running a diagnostic, and record what they confirm.

## What happened

| | No sharing | Ledger |
|---|---|---|
| Root causes right | 6 of 6 | 6 of 6 |
| Diagnostics run | 7 | 3 |
| Diagnostics run by the second wave | 4 | 0 |

In the ledger group, each agent of the second wave stated its focus and opened its inbox. The inbox held exactly one entry each time, the finding of the first-wave agent with the same root cause:

| Agent | Symptom | Got from the inbox | Then |
|---|---|---|---|
| dee | S4, replication alarm flapping | #04036, ana's finding on S1: db-2's clock is 39.6 s ahead | found the code the finding names in its own log; no diagnostic |
| eli | S5, report queue growing | #04035, ben's finding on S2: the shared pool.conf sets 5 connections | the same |
| fay | S6, API answers 503 | #04035, ben's finding on S2 | the same |

Those entries were found by Savant looking back over the whole 1M-token record when each second-wave agent first opened its inbox after stating its focus: the findings had been written before the second wave existed, so the forward routing by Snap could not have reached them. The three findings were among the 4,037 entries written before the second wave began.

## What this does and does not show

- The pieces work together with real agents: focus, look-back, inbox, finding, and the rule that an answer names the entry it rests on.
- The agents needed no more than the commands and three sentences of guidance.
- It is one run. The case is small and the right diagnostic for each symptom is easy to guess, so the group without sharing also did well; the difference is four diagnostics.
- The agents with the ledger were slower in the first wave (80 to 100 seconds against about 30), because a recall or inbox on a 1M-token record takes half a minute. In the second wave both groups took 30 to 50 seconds.
- A plain shared notes file would have done the same for six agents and a dozen entries. The ledger's case is the same behaviour when the record is a million tokens and the agent does not know what to search for.

## Run it again

```bash
node --import tsx experiments/build-record.ts 48 1m     # the 1M-token history
node --import tsx demo/setup.ts                          # two copies of the case under demo/run, ledger loaded and warmed
```

Then give each agent the case folder (`demo/run/none` or `demo/run/ledger`), its name and its symptom. `results/` holds the answers, the diagnostic logs, and the entries and board state of this run.
