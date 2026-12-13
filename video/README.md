# Swarmwire architecture walkthrough

<a href="swarmwire-architecture-v2.mp4?raw=true">
  <picture>
    <source media="(max-width: 600px)" srcset="../docs/img/architecture-mobile.svg">
    <img src="../docs/img/architecture.svg" width="100%" alt="Play the walkthrough. A finding moves from the shared logbook to Agent 4’s inbox.">
  </picture>
</a>

[**Watch the film (2:19)**](swarmwire-architecture-v2.mp4?raw=true) · [Transcript](architecture.md) · [English captions](swarmwire-architecture-v2.srt?raw=true) · [Back to Swarmwire](../README.md)

## Follow the reports

- **00:07** · The logbook, router, inboxes and goal state appear in their permanent positions. Four of the 50 workers are visible.
- **00:32** · The open logbook becomes Savant’s prompt. At 00:51, follow Agent 4’s question `#55` and Agent 1’s finding `#56` through Snap.
- **01:22** · Savant cites `#58` and `#59`. The lead confirms the first two criteria. The [cache measurement](../docs/findings.md#2-the-cache-follows-message-boundaries) comes from a separate request.
- **01:40** · Agent 2’s session ends. During the handoff, the review links `#59` and `#62`. A new session reads both reports and fixes the last server.

## Run the example

From the repository root with Node.js 22 or later, run the following commands.

```sh
npm ci
npm run demo:architecture
```

The [demo](scripts/architecture-demo.mjs) and [animation](src/overview/Overview.tsx) share a [sequence of 65 entries](src/overview/sequence.ts). The demo exercises the real engine with scripted Savant and Snap responses. The named models, incident and elapsed hour are illustrative. No API key, browser or video dependencies are required.

Three processes use one temporary directory. The [test](../test/architecture.test.ts) checks routing, recovery and the published transcript. A 3,400-character segment threshold makes the first 57 entries reusable across the two requests. The production default is 60,000. The demo compares the request prefixes and makes no live cache measurement.

## Render the film

The Remotion project uses Node.js 24 and FFmpeg. The first render may download a headless browser. The supplied version uses Georgia and Menlo on macOS. Check the [Remotion license](https://www.remotion.dev/docs/license/faq) for your use.

From the repository root, render to a fresh output directory.

```sh
cd video
npm ci
npm run lint
mkdir -p out
npx remotion render SwarmwireOverview out/architecture-master.mp4 --concurrency=6 --crf=15 --image-format=png --audio-bitrate=192k --pixel-format=yuv420p --color-space=bt709
```

This optional step puts the MP4 index first and trims the last AAC packet to match the picture. It copies both streams without re-encoding.

```sh
frames=$(node -p "require('./src/overview/timing.json').finish")
seconds=$(node -p "$frames/30")
samples=$(node -p "$frames*1600")
ffmpeg -n -i out/architecture-master.mp4 -map 0:v:0 -map 0:a:0 -c copy \
  -bsf:a "setts=duration='min(DURATION,$samples-PTS)'" -t "$seconds" \
  -metadata title="Swarmwire — Architecture walkthrough" -movflags +faststart out/swarmwire-architecture-v2.mp4
```

[Frame timings](src/overview/timing.json) follow the [synthetic narration](public/overview/voice.wav) at 30 fps. The MP4 has short on-screen captions. The [SRT](swarmwire-architecture-v2.srt) contains the full narration. See [production credits](../THIRD_PARTY.md#swarmwire-videos).

## Earlier films

The [one-minute overview](one-minute.md) uses a separate migration example and a recorded development replay. The original silent walkthrough remains available as the `Architecture` composition.
