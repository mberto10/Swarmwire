# swarmwire: architecture explainer

A Remotion scene (2½ minutes, 1920×1080, 30 fps): *Shared memory, attention and goals for agent swarms, powered by SubQ*. It shows how the logbook, the goal and the inboxes work, and which part of the stack does what. The whole logbook is one cached SubQ Savant request, appended top to bottom. Snap routes each new entry to the inboxes and the goal. Agents pull their inboxes with `board_inbox`. The orchestrator sets the goal, asks how far the group is, and confirms criteria. Code keeps the logbook and the goal state.

The whole story is data in `src/script.ts` (entries, routing decisions, deliveries, captions, timings); `src/Architecture.tsx` draws it.

```bash
cd video
npm i
npm run dev                                              # Remotion Studio
npx remotion render Architecture out/architecture.mp4   # about 30 s
```

No voice-over yet: the captions carry the narration and are the draft script for it.
