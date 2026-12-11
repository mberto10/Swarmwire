# swarmwire: architecture explainer

A Remotion scene (2 minutes, 1920×1080, 30 fps) that shows how the logbook, the goal and the inboxes work, and which part of the stack does what: SubQ Savant looks back, Snap looks forward, code keeps the logbook and the goal state.

The whole story is data in `src/script.ts` (entries, routing decisions, deliveries, captions, timings); `src/Architecture.tsx` draws it.

```bash
cd video
npm i
npm run dev                                              # Remotion Studio
npx remotion render Architecture out/architecture.mp4   # about 30 s
```

No voice-over yet: the captions carry the narration and are the draft script for it.
