import type { Caption } from "@remotion/captions";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Sequence, staticFile, Track } from "remotion";
import { SERIF } from "../theme";
import { ink, useSeconds } from "./drawing";
import { MemoryLoop } from "./Team";
import { Identity, Signoff } from "./Goal";
import { Intro, Handoff, Results } from "./Review";
import cues from "./captions.json";

export const backdrop =
  "radial-gradient(ellipse at 68% 32%,#12191f 0%,#0d1014 49%,#080a0d 98%)";

function Subtitles() {
  const ms = useSeconds() * 1000;
  // The closing wordmark and proposition carry the final two cues.
  const cue: Caption | undefined = cues.find(
    (c) => c.startMs <= ms && ms < c.endMs,
  );
  if (!cue || ms >= 54000) return null;
  return (
    <div
      style={{
        position: "absolute",
        bottom: 40,
        left: 58,
        right: 58,
        height: 177,
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        color: ink,
        fontFamily: SERIF,
        fontSize: 68,
        lineHeight: 1.13,
        letterSpacing: "-0.023em",
        whiteSpace: "pre-line",
        textAlign: "center",
      }}
    >
      {cue.text}
    </div>
  );
}

export const PersistentFilm = () => (
  <AbsoluteFill style={{ background: backdrop }}>
    <Track name="Shared log and review">
      <Sequence name="Final request · 5,454 entries" durationInFrames={330}>
        <Intro />
      </Sequence>
      <Sequence
        name="One goal, four agents, two sessions"
        from={330}
        durationInFrames={627}
      >
        <MemoryLoop />
      </Sequence>
      <Sequence name="Explicit sign-offs" from={957} durationInFrames={120}>
        <Signoff />
      </Sequence>
      <Sequence
        name="Recorded handoff · two original sources"
        from={1077}
        durationInFrames={360}
      >
        <Handoff />
      </Sequence>
      <Sequence
        name="Four checkpoints · keyword comparison"
        from={1437}
        durationInFrames={180}
      >
        <Results />
      </Sequence>
    </Track>
    <Sequence
      name="Identity, illustration labels and persistent goal"
      durationInFrames={1800}
    >
      <Identity />
    </Sequence>
    <Sequence name="Visible captions" durationInFrames={1800}>
      <Subtitles />
    </Sequence>
    <Audio name="English narration" src={staticFile("persistent/voice.wav")} />

    <Audio
      name="Entry, delivery and confirmation cues"
      src={staticFile("persistent/accents.wav")}
    />
    <Audio
      name="Original Swarmwire score"
      src={staticFile("persistent/score.mp3")}
      volume={0.97}
    />
  </AbsoluteFill>
);
