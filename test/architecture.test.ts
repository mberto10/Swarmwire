import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file: string) => readFileSync("video/" + file, "utf8");

test("the walkthrough routes the finding and recovers the evidence pair across three processes", () => {
  // The demo checks the requests, recipients, stored entries and goal state in each process.
  const output = execFileSync(process.execPath, ["--import", "tsx", "video/scripts/architecture-demo.mjs"], { encoding: "utf8" });
  assert.match(output, /#56  A1  db-2 clock is 39\.6 s ahead/);
  assert.match(output, /A2 reads #59 and #62 from its inbox/);
  assert.match(output, /Goal reached\. The sign-offs cite #58, #59, #64; #63 confirms the rollout after the fix\./);
});

test("architecture subtitles follow the narration and fit the film", () => {
  const { finish } = JSON.parse(read("src/overview/timing.json"));
  const durationMs = finish * 1000 / 30;
  const blocks = read("swarmwire-architecture-v2.srt").trim().split(/\r?\n\r?\n/);
  const transcript = read("architecture.md").split(/^## /m).slice(1)
    .flatMap(chapter => chapter.split(/\r?\n/).slice(1)).join(" ");
  const ms = (stamp: string) => Date.parse("1970-01-01T" + stamp.replace(",", ".") + "Z");
  const normalize = (s: string) => s.trim().replace(/\s+/g, " ");
  let previous = 0;
  const spoken = blocks.map((block, i) => {
    const [number, range, ...text] = block.split(/\r?\n/);
    assert.ok(range && text.length > 0);
    const [start, end] = range.split(" --> ").map(ms);
    assert.equal(Number(number), i + 1);
    assert.ok(start !== undefined && end !== undefined && start >= previous && start < end && end <= durationMs);
    previous = end;
    return text.join(" ");
  });
  assert.equal(normalize(spoken.join(" ")), normalize(transcript));
});
