# Swarmwire · Persistent collective intelligence for long-running agent swarms

[Watch version 2](swarmwire-persistent-v2.mp4?raw=true) · [Cover](../docs/img/swarmwire-v2.png) · [Subtitles](swarmwire-persistent-v2.srt) · [Transcript](transcript.md) · [Editable project and build guide](one-minute.md)

**Version 2** · 60.000 seconds · 1,800 frames · 1920 × 1080 at 30 fps · H.264 BT.709 · stereo AAC 48 kHz · English narration with visible captions

**What survives a session?** Watch the rollout agent at 00:21. Its local work disappears. The shared goal, a sign-off and its source entry stay on screen. At 00:36 the film returns to the development replay to show how a later finding can challenge a sign-off.

## Scene notes

Times below are editorial boundaries in the finished MP4. V1 IDs follow the same ideas even when the order changes. The view stays at 1×. The camera never pans or zooms. The motion comes from the diagram itself. Use a scene or caption ID and a timestamp in the [change log](#change-log).

| ID | Time | Action and result | Focus, hold and limits |
| --- | --- | --- | --- |
| S01 | 00:00.0–00:04.6 | The Swarmwire header and SubQ Savant sit above “48 agents”, “5,454 entries” and “One shared log”. As the grid fills, “Passed” gains a second marker, “Failed later”. | The change poses the question. Both markers are visible together for about two seconds. Each mark represents one entry in the final development volume. |
| S10 | 00:04.6–00:11.0 | The count switches to “1,032,437 input tokens”. A blue sweep crosses the grid and an arc connects the two markers. | “One request · 153.2 s” holds for about four seconds. The animation condenses the final Savant request. It does not show wall-clock playback. |
| S02 | 00:11.0–00:13.0 | The heading changes to “Illustration”. A team of four appears under “Migrate the API”. The checks are “Tests pass”, “Traffic moved” and “Stable for 1h”. | The three checks remain in the same position throughout the illustration. The goal and work roles replace the measured grid. |
| S03 | 00:13.0–00:16.4 | Separate streams of work converge in “Logbook”. A2’s #07, “36 of 36 tests passed”, comes forward. | Follow the source text on the left. The other strokes represent activity schematically. They carry no measured count. |
| S04 | 00:16.4–00:20.7 | #07 travels through Snap to A3’s inbox. The rollout agent changes from “Awaiting tests” to “Tests passed”. | The other agents dim. The received entry holds for about one second before the session view opens. Routing is illustrated. |
| S06 | 00:20.7–00:24.9 | The lead confirms #07. “Tests pass” turns green. A3’s session closes, its local history clears and “Progress saved” appears before Session 2. | Keep an eye on #07 and the check mark during the two-second pause. The illustrated sign-off points to a stored report. |
| S07 | 00:24.9–00:27.9 | A3 resumes with the new focus “Move traffic to v2”. Opening the inbox brings up Savant and highlights earlier reports. | The focus holds for about two seconds. The blue scan stands for the first look back after a focus change. A restart alone need not trigger a new read. |
| S08 | 00:27.9–00:31.9 | Snap verifies #06 “v2 ready on staging” and #07 “36 of 36 tests passed”. Both texts appear in A3’s inbox. | Compare left and right for about two seconds. Code fetches the originals by ID. The example uses scripted inputs and no live inference. |
| S11 | 00:31.9–00:35.9 | The lead links “Traffic moved” to #10 and “Stable for 1h” to #12. The first check still cites #07. | All three checks hold together for about one second. The hour is illustrative. The migration header clears before the replay. |
| S09 | 00:35.9–00:42.0 | “Development replay” and “Simulated release” return. A29’s #03903 says the macOS tests passed. A31’s #05389 says they failed. | Both report summaries hold from 00:40.2. The earlier sign-off was #03904. The [full text](../docs/replay.txt) is longer than the labels. |
| S13 | 00:42.0–00:47.9 | The blue arc connects the reports under “1,486 entries apart”. The grid gives way to A29’s inbox with both report IDs and writers. | Hold on both reports for over one second. This is the end of the recorded delivery. The goal remains signed off. |
| S14 | 00:47.9–00:53.9 | “4 reviews · 24 planted issues” replaces the inbox. Under “Correct deliveries” and “False alarms”, Swarmwire shows 20/24 and 0. The keyword rule shows 13/24 and 29. | Both rows are readable together for about 4½ seconds. This is one development replay across four checkpoints. |
| S12 | 00:53.9–01:00.0 | The logo moves from the header to the center. The wordmark, positioning line and repository address settle in sequence. | The address holds from 00:56.52 through the end. Edit it in [Goal.tsx](src/persistent/Goal.tsx) if the repository moves. |

**Cuts and timing.** The [timeline](src/persistent/Film.tsx) changes sequences at frames 330, 957, 1077 and 1437. The identity layer carries the close as the results fade. These are drawn scenes with short fades. No captured interface was cut or resampled. The same 153.2-second request appears at the start and again in the recorded handoff. S05, the earlier inbox-share interlude, was removed. Its [routing data](../experiments/board/results/scores.json) remains available.

## Narration and caption IDs

The [18 timed cues](src/persistent/captions.json) appear below in playback order. C14 and C15 appear as the closing title instead of a second subtitle underneath it. The [SRT](swarmwire-persistent-v2.srt) includes them. C05 retired with S05. C12’s spoken token count is now a figure in S10.

| ID | Time | Wording and line breaks |
| --- | --- | --- |
| C01 | 00:00.230–00:04.250 | When an agent’s session ends,<br>which decisions still hold? |
| C08 | 00:04.640–00:10.460 | At handoff, SubQ Savant checks the entire<br>open log for conflicts in one request. |
| C02 | 00:11.080–00:12.870 | The team sets a goal. |
| C03 | 00:13.020–00:16.380 | Each agent adds its findings<br>to a shared log. |
| C04 | 00:16.440–00:20.710 | SubQ Snap routes the test result<br>to the rollout agent’s inbox. |
| C06 | 00:21.050–00:22.590 | The session ends. |
| C07 | 00:22.870–00:24.910 | The goal and its evidence stay. |
| C09 | 00:24.910–00:27.900 | When work resumes, Savant finds<br>earlier reports. |
| C10 | 00:27.900–00:29.200 | Snap checks them. |
| C16 | 00:29.200–00:32.000 | The agent gets the originals,<br>word for word. |
| C13 | 00:32.040–00:35.490 | The lead links each completed step<br>to its evidence. |
| C11 | 00:35.970–00:37.760 | Here’s a recorded review. |
| C17 | 00:37.850–00:41.980 | One agent signed off on macOS.<br>Another reported a failure. |
| C18 | 00:42.010–00:45.060 | Savant linked the reports<br>without a search query. |
| C19 | 00:45.060–00:47.980 | Both originals went to the agent<br>who signed off. |
| C20 | 00:48.100–00:53.530 | Across four reviews, twenty of twenty-four<br>planted issues reached the right agents. |
| C14 | 00:54.080–00:55.360 | Swarmwire. |
| C15 | 00:55.360–00:59.900 | Persistent collective intelligence<br>for long-running agent swarms. |

## Where the evidence comes from

- **S02–S04, S06–S08 and S11.** The [two-process example](scripts/persistent-demo.mjs) verifies persistence, retrieves #06 and #07, and links sign-offs #08, #11 and #13 to [their source entries](src/persistent/evidence.json). The routing and recall animations illustrate how the product works.
- **S01, S10, S09 and S13.** The [final development checkpoint](../experiments/replay/results/dev-1m.jsonl#L4) includes 874,752 cached input tokens and seven deliveries. The [saved conflict](../experiments/replay/results/dev-1m.json#L119-L127) reached A29. The separate [local demo](../experiments/replay/release.ts) adds an explicit reopen after delivery.
- **S14.** The [release data](src/release.json) combines the saved deliveries and a fresh run of the same keyword rule on all four frozen volumes. A shorter input also proposed all 24 target pairs. Only the full run measured verification and delivery. [Results and limits](../experiments/replay/results/README.md#short-reports)

## Change log

| ID | Version | Scene or cue and final time | Requested change | Status |
| --- | --- | --- | --- | --- |
| F01 | 1 → 2 | S01–S14 · 00:00–01:00 | Explain the architecture across the film. | Retained the shared log, routing, goal, recall and handoff. |
| F02 | 1 → 2 | S06–S08 · 00:20.7–00:31.9 | Show how a persistent goal helps in practice. | A3 resumes with a new focus and sees the original evidence. |
| F03 | 1 → 2 | S12, C15 · 00:53.9–01:00 | Keep the agreed positioning. | Preserved in the narration, closing card and cover. |
| F04 | 2 | S01, S10, C08 · 00:00–00:11 | Show SubQ Savant and the scale of its task early. | Moved the grid, request size, duration and conflict to the opening. |
| F05 | 2 | S02–S11 · 00:11–00:42 | Make it easy to tell the example apart from a measurement on a phone. | Added persistent source labels and removed the API goal before the recorded pair. |
| F06 | 2 | S09, S13, S14 · 00:35.9–00:53.9 | Show a useful decision and a fair comparison. | Replaced the duplicate investigation with the macOS reports. Separated the last delivery from the four-review score. |
| F07 | 2 | C04, C19 · 00:16.44 and 00:45.06 | Identify Snap and the person or agent receiving the alert. | Named SubQ Snap in the narration and showed both originals in the signer’s inbox. |
| F08 |  |  |  |  |

**For the next edit.** Reorder or retime shots in [Film.tsx](src/persistent/Film.tsx). Adjust positions and motion in [Team](src/persistent/Team.tsx), [Logbook](src/persistent/Logbook.tsx), [Goal](src/persistent/Goal.tsx), [Review](src/persistent/Review.tsx) and [drawing helpers](src/persistent/drawing.tsx). Wording changes need matching speech and [captions](src/persistent/captions.json). A new measured claim needs a corresponding saved record and test. The existing storyboard can be redrawn without a screen recording. [Build instructions](one-minute.md)
