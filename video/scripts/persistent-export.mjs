// Finalize a rendered SwarmwirePersistentV2 MP4. No video or audio re-encoding.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const input = process.argv[2],
  stem = process.argv[3] ?? "out/swarmwire-persistent-v2";
if (!input) throw Error("Provide the rendered MP4 and an optional output stem");
const mp4 = resolve(stem + ".mp4"),
  subtitles = resolve(stem + ".srt");
assert(
  !existsSync(mp4) && !existsSync(subtitles),
  "Choose a fresh output stem",
);
const root = fileURLToPath(new URL("../", import.meta.url));
const cues = JSON.parse(
  readFileSync(resolve(root, "src/persistent/captions.json"), "utf8"),
);
const fmt = (ms) => new Date(ms).toISOString().slice(11, 23).replace(".", ",");
const srt = cues
  .map((c, i) => {
    assert(
      c.startMs >= (cues[i - 1]?.endMs ?? 0) &&
        c.startMs < c.endMs &&
        c.endMs <= 60000,
    );
    return [i + 1, fmt(c.startMs) + " --> " + fmt(c.endMs), c.text, ""].join(
      "\n",
    );
  })
  .join("\n");
mkdirSync(dirname(mp4), { recursive: true });
// Set the duration of the last AAC packet to its remaining samples in a
// 60-second 48 kHz master. Leading encoder priming is preserved.
execFileSync("ffmpeg", [
  "-v",
  "error",
  "-n",
  "-i",
  input,
  "-map",
  "0:v:0",
  "-map",
  "0:a:0",
  "-c",
  "copy",
  "-bsf:a",
  "setts=duration='min(DURATION,2880000-PTS)'",
  "-t",
  "60",
  "-metadata",
  "title=Swarmwire — Persistent collective intelligence for long-running agent swarms",
  "-movflags",
  "+faststart",
  mp4,
]);
writeFileSync(subtitles, srt, { flag: "wx" });
console.log(mp4, subtitles);
