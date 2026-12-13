# Swarmwire in one minute

[Watch the film](swarmwire-persistent-v2.mp4?raw=true) · [Read the transcript](transcript.md) · [Download captions](swarmwire-persistent-v2.srt?raw=true) · [Cover](../docs/img/swarmwire-v2.png) · [Scene notes and edit history](swarmwire-persistent-v2.md)

[![Swarmwire connects the pass and failure reports in a log of 5,454 entries.](../docs/img/swarmwire-v2.png)](swarmwire-persistent-v2.mp4?raw=true)

At **00:21** the rollout agent’s session closes. The check mark and report #07 stay on the board. At **00:36** the film returns to a separate, recorded review. The macOS sign-off is still in effect when the agent who signed it receives a later failure.

## Check the evidence

Use Node.js 22.13 or later in the 22.x series, or Node.js 24. From the repository root, install the library dependencies and run the offline check.

```sh
npm ci
node --import tsx video/scripts/persistent-demo.mjs --check
```

- **Illustration, 00:11–00:36.** [Two processes](scripts/persistent-demo.mjs) open the same temporary board. The second verifies that the goal, sign-off and source text survived. The script compares the result with [the data used in the diagram](src/persistent/evidence.json). The model calls and the hour of monitoring are illustrated.
- **Development replay, 00:00–00:11 and 00:36–00:54.** The same check verifies the [recorded pair and final request](../experiments/replay/results/dev-1m.jsonl#L4). The diagram condenses the run. The two labels on the left summarize the reports. [Read both originals](../docs/replay.txt).

To reconstruct the comparison, continue from the repository root. The first run downloads public traces from Hugging Face. Subsequent runs reuse the local file. No model or API key is required.

```sh
npm run demo:release
node --import tsx --test test/release.test.ts
```

The tests compare [the film data](src/release.json) with the output of `npm run --silent demo:release -- --json`. The [demo](../experiments/replay/release.ts) checks the frozen volumes, scores the saved alerts, runs the keyword rule and sends the final alerts through a temporary board. **The film ends the handoff at delivery.** The demo then shows how an agent can explicitly reopen a check. That extra action is scripted and excluded from the score. [Read the comparison and its limits](../README.md#what-we-measured).

## Rebuild the video

Use Node.js 24 and FFmpeg on the command line. In the repository root, run the following. Remotion may download a headless browser on first use. Check [Remotion license eligibility](https://www.remotion.dev/docs/license/faq) for your use.

```sh
cd video
npm ci
npm run lint
mkdir -p out
npx remotion render SwarmwirePersistentV2 out/master.mp4 --concurrency=6 --crf=15 --image-format=png --audio-bitrate=192k --pixel-format=yuv420p --color-space=bt709
node scripts/persistent-export.mjs out/master.mp4 out/swarmwire-next
npx remotion still SwarmwireCoverV2 out/cover.png --image-format=png
```

The [exporter](scripts/persistent-export.mjs) trims the last AAC packet to match the 60-second picture, moves the MP4 index to the front and writes an SRT from the same captions. Choose a fresh output name for each export. The finished film is 1,800 frames at 30 fps, 1920 × 1080, H.264 BT.709 with 48 kHz stereo AAC. The supplied render uses Georgia and Menlo on macOS. Check line lengths if your system substitutes fonts.

## Make an edit

Run `npm run dev` in this directory to open Remotion Studio. In [the timeline](src/persistent/Film.tsx), blue identifies Savant’s reads, gold follows Snap’s checks and deliveries, and green follows confirmed progress. Edit [the team](src/persistent/Team.tsx), [log](src/persistent/Logbook.tsx), [goal and end card](src/persistent/Goal.tsx), [replay and scores](src/persistent/Review.tsx) or [cover](src/persistent/Cover.tsx). The [edit guide](swarmwire-persistent-v2.md) ties each scene to the words on screen.

The [narration](public/persistent/voice.wav) uses Kokoro’s `af_heart` voice. It is mixed with the [original Swarmwire score](public/persistent/score.mp3) and [stereo accents](public/persistent/accents.wav). All three tracks are included. Run `python3 scripts/persistent-accents.py` from this directory to regenerate the accents. Keep [caption cues](src/persistent/captions.json), speech, transcript and scene notes in sync when changing a line. See [credits](../THIRD_PARTY.md).

The earlier 2½-minute [architecture walkthrough](src/script.ts) remains available as a separate composition. Render it with `npx remotion render Architecture out/architecture.mp4` from this directory.
