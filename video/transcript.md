# Swarmwire · Transcript

[Watch the 60-second overview](swarmwire-persistent-v2.mp4?raw=true) · [Timed captions](swarmwire-persistent-v2.srt) · [Scene notes](swarmwire-persistent-v2.md) · [Run the replay](../README.md#run-it-without-an-api-key)

The spoken words appear below. Italics describe visual information.

## 00:00 · A handoff

When an agent’s session ends, which decisions still hold? At handoff, SubQ Savant checks the entire open log for conflicts in one request.

*Development replay. A passing check is followed by a failure. The last review covers 5,454 entries from 48 agents in one request. It took 153.2 seconds and used 1,032,437 input tokens.*

## 00:11 · One goal across two sessions

The team sets a goal. Each agent adds its findings to a shared log. SubQ Snap routes the test result to the rollout agent’s inbox.

*Illustration. The team is migrating an API. A2 records “36 of 36 tests passed” in #07. A3 is waiting for that result. The lead signs off the first check.*

The session ends. The goal and its evidence stay. When work resumes, Savant finds earlier reports. Snap checks them. The agent gets the originals, word for word.

*When A3 resumes, its focus changes to moving traffic to v2. The inbox receives #06, “v2 ready on staging”, and #07, the test result.*

The lead links each completed step to its evidence.

*The three checks cite the tests in #07, the traffic switch in #10 and an hour without errors in #12.*

## 00:36 · A decision comes into question

Here’s a recorded review. One agent signed off on macOS. Another reported a failure.

*Development replay. A29’s passing report in #03903 and A31’s failure in #05389 are 1,486 entries apart.*

Savant linked the reports without a search query. Both originals went to the agent who signed off.

*Both reports arrive in A29’s inbox. The alert leaves the sign-off in place. [Read the original reports](../docs/replay.txt).*

## 00:48 · Four reviews of one development run

Across four reviews, twenty of twenty-four planted issues reached the right agents.

*Swarmwire delivered 20 of 24 correctly with zero false alarms. The keyword rule delivered 13 of 24 correctly with 29 false alarms. [How the runs were scored](../README.md#what-we-measured).*

## 00:54 · Swarmwire

Swarmwire. Persistent collective intelligence for long-running agent swarms.

*The closing card links to [the source repository](https://github.com/mberto10/Swarmwire).*
