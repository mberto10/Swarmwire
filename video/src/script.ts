// The story, as data. Frames at 30 fps. Every timing in the scene comes from here.
import { C } from "./theme";
import type { Pt } from "./anim";

export const FPS = 30;
export const DURATION = 4500;

// ---------- layout ----------
// Left: the logbook, held as one cached SubQ Savant request. Middle: the orchestrator above Snap.
// Right: the goal state above the agents, each with its inbox.
export const FRAME = { x: 60, y: 60, w: 830, h: 900 }; // SubQ Savant: the whole logbook as one cached request
export const ROWS = { x: 160, w: 710, h: 32, gap: 36, top: 150 };
export const rowTop = (n: number) => ROWS.top + (n - 1) * ROWS.gap;
export const rowMid = (n: number): Pt => ({ x: ROWS.x + ROWS.w / 2, y: rowTop(n) + ROWS.h / 2 });
export const SLOT = { x: 90, y: 856, w: 780, h: 88 }; // the question: last message, never cached
export const SEGMENT = 6; // entries per cached segment (illustrative)

export const SNAP = { x: 940, y: 330, w: 350, h: 670 };
export const SNAP_IN: Pt = { x: SNAP.x, y: SNAP.y + 90 };
export const GOAL = { x: 1330, y: 30, w: 550, h: 260 };
export const critY = (c: number) => GOAL.y + 128 + (c - 1) * 42;

export interface Who { id: string; name: string; model: string; color: string; x: number; y: number; appear: number; late?: boolean }
export const ORCH: Who = { id: "orch", name: "Orchestrator", model: "Claude Opus", color: C.white, x: 990, y: 120, appear: 175 };
export const AGENTS: Who[] = [
  { id: "a1", name: "Agent 1", model: "Claude Sonnet", color: C.red, x: 1580, y: 380, appear: 185 },
  { id: "a2", name: "Agent 2", model: "GPT-5", color: C.purple, x: 1580, y: 510, appear: 197 },
  { id: "a3", name: "Agent 3", model: "Gemini", color: C.teal, x: 1580, y: 640, appear: 209 },
  { id: "a4", name: "Agent 4", model: "Claude Haiku", color: C.pink, x: 1580, y: 770, appear: 221 },
  { id: "a5", name: "Agent 5", model: "Llama", color: C.brown, x: 1580, y: 900, appear: 2910, late: true },
];
export const who = (id: string) => (id === "orch" ? ORCH : AGENTS.find((a) => a.id === id)!);
export const trayPos = (id: string): Pt => ({ x: 1410, y: who(id).y });

// ---------- the goal ----------
export const GOAL_TEXT = "Restore parcel tracking";
export const CRITERIA = ["Root causes found", "Fix deployed", "Errors < 0.1% for 1 h"];

// ---------- the logbook ----------
export type Kind = "goal" | "focus" | "question" | "action" | "result" | "goal-met";
export interface EntryDef { n: number; by: string; kind: Kind; text: string; t: number; fly?: number }
export const ENTRIES: EntryDef[] = [
  { n: 1, by: "orch", kind: "goal", text: "Restore parcel tracking · 3 criteria", t: 540, fly: 40 },
  { n: 2, by: "a1", kind: "focus", text: "Replication lag on db-2", t: 740 },
  { n: 3, by: "a2", kind: "focus", text: "API connection pool exhausted", t: 770 },
  { n: 4, by: "a3", kind: "focus", text: "Report queue keeps growing", t: 800 },
  { n: 5, by: "a4", kind: "focus", text: "Replication alarm flapping", t: 830 },
  { n: 6, by: "a4", kind: "question", text: "Why does the replication alarm flap?", t: 965 },
  { n: 7, by: "a1", kind: "action", text: "ran diag replication db-2", t: 1015 },
  { n: 8, by: "a2", kind: "result", text: "pool.conf sets max 5 connections", t: 1065 },
  { n: 9, by: "a3", kind: "action", text: "tailed report-worker log", t: 1115 },
  { n: 10, by: "a1", kind: "result", text: "db-2 clock is 39.6 s ahead", t: 1355, fly: 40 },
  { n: 11, by: "a3", kind: "result", text: "Queue stalls on DB timeouts", t: 2060, fly: 26 },
  { n: 12, by: "a2", kind: "action", text: "Pool raised to 50 on staging", t: 2110, fly: 26 },
  { n: 13, by: "a4", kind: "result", text: "NTP sync on db-2: alarm stops", t: 2160, fly: 26 },
  { n: 14, by: "a2", kind: "result", text: "Deployed: pool 50 + NTP sync", t: 2210, fly: 26 },
  { n: 15, by: "orch", kind: "goal-met", text: "Criterion 1 met, shown by #13", t: 2715 },
  { n: 16, by: "orch", kind: "goal-met", text: "Criterion 2 met, shown by #14", t: 2785 },
  { n: 17, by: "a5", kind: "focus", text: "API answers 503", t: 2960 },
  { n: 18, by: "a5", kind: "result", text: "Error rate 0.04% for the last hour", t: 3745 },
  { n: 19, by: "orch", kind: "goal-met", text: "Criterion 3 met, shown by #18", t: 3895 },
];
export const landed = (e: EntryDef) => e.t + (e.fly ?? 30);
export const entry = (n: number) => ENTRIES.find((e) => e.n === n)!;
export const lbl = (n: number) => `#${String(n).padStart(2, "0")}`;

// ---------- Snap: forward routing ----------
// One yes/no per agent with a focus, per open question, per open criterion. Flagged answers and evidence get a second check.
export interface Route { n: number; start: number; end: number; stagger: number; gateAt: number; p: Record<string, number | string>; gate: Record<string, number> }
export const ROUTES: Route[] = [
  { n: 10, start: 1400, end: 1810, stagger: 12, gateAt: 1592, p: { a2: 0.06, a3: 0.12, a4: 0.91, q: 0.88, g1: 0.74, g2: 0.03, g3: 0.02 }, gate: { q: 0.95, g1: 0.83 } },
  { n: 11, start: 2090, end: 2136, stagger: 0, gateAt: 2106, p: { a1: 0.22, a2: 0.84, a4: 0.1, q: "closed", g1: 0.31, g2: 0.02, g3: 0.01 }, gate: {} },
  { n: 12, start: 2140, end: 2186, stagger: 0, gateAt: 2156, p: { a1: 0.08, a3: 0.79, a4: 0.04, q: "closed", g1: 0.12, g2: 0.41, g3: 0.03 }, gate: {} },
  { n: 13, start: 2190, end: 2236, stagger: 0, gateAt: 2204, p: { a1: 0.94, a2: 0.09, a3: 0.07, q: "closed", g1: 0.81, g2: 0.06, g3: 0.02 }, gate: { g1: 0.88 } },
  { n: 14, start: 2240, end: 2310, stagger: 0, gateAt: 2256, p: { a1: 0.71, a3: 0.83, a4: 0.66, q: "closed", g1: 0.2, g2: 0.9, g3: 0.15 }, gate: { g2: 0.93 } },
  { n: 18, start: 3780, end: 3895, stagger: 6, gateAt: 3830, p: { a1: 0.14, a2: 0.1, a3: 0.12, a4: 0.08, q: "closed", g1: "met", g2: "met", g3: 0.89 }, gate: { g3: 0.92 } },
];

export interface Delivery { n: number; to: string; t: number; from: "snap" | "savant" | "row" }
const all4 = ["a1", "a2", "a3", "a4"];
export const DELIVERIES: Delivery[] = [
  { n: 10, to: "a4", t: 1700, from: "snap" },
  { n: 11, to: "a2", t: 2126, from: "snap" },
  { n: 12, to: "a3", t: 2176, from: "snap" },
  { n: 13, to: "a1", t: 2226, from: "snap" },
  { n: 14, to: "a1", t: 2283, from: "snap" },
  { n: 14, to: "a3", t: 2286, from: "snap" },
  { n: 14, to: "a4", t: 2289, from: "snap" },
  ...all4.map((to, i) => ({ n: 15, to, t: 2762 + i * 3, from: "row" as const })),
  ...all4.map((to, i) => ({ n: 16, to, t: 2832 + i * 3, from: "row" as const })),
  { n: 8, to: "a5", t: 3284, from: "savant" },
  { n: 14, to: "a5", t: 3290, from: "savant" },
  ...[...all4, "a5"].map((to, i) => ({ n: 19, to, t: 3942 + i * 3, from: "row" as const })),
];
/** When an agent pulls its inbox (board_inbox). Reading empties it. */
export const READS: { who: string; t: number }[] = [
  { who: "a4", t: 1828 },
  { who: "a2", t: 2150 },
  { who: "a3", t: 2200 },
  { who: "a1", t: 2250 },
  { who: "a1", t: 2335 },
  { who: "a3", t: 2340 },
  { who: "a4", t: 2345 },
  ...all4.map((w, i) => ({ who: w, t: 2880 + i * 6 })),
  { who: "a5", t: 3296 },
];

export const EVIDENCE = [
  { crit: 1, n: 10, t: 1730 },
  { crit: 1, n: 13, t: 2240 },
  { crit: 2, n: 14, t: 2300 },
  { crit: 3, n: 18, t: 3866 },
];
export const MET = [
  { crit: 1, n: 13, by: 15 },
  { crit: 2, n: 14, by: 16 },
  { crit: 3, n: 18, by: 19 },
].map((m) => ({ ...m, t: landed(entry(m.by)) + 18 }));

// ---------- SubQ Savant: reading the cached logbook ----------
export interface SavantJob { start: number; end: number; q: string; sweep: [number, number]; outAt: number; out: string; labels: number[]; checkAt?: number }
export const SAVANT_JOBS: SavantJob[] = [
  { start: 2400, end: 2705, q: "ledger_ask: “How far are we from the goal?”", sweep: [2425, 2525], outAt: 2532, out: "→ a reading in its own words, resting on #10 #13 #14", labels: [10, 13, 14] },
  { start: 3022, end: 3300, q: "look back for Agent 5: “API answers 503”", sweep: [3045, 3132], outAt: 3140, out: "→ #08  #14", labels: [8, 14], checkAt: 3172 },
  { start: 3440, end: 3612, q: "ledger_recall: “Did anyone check the clock on db-2?”", sweep: [3462, 3512], outAt: 3520, out: "→ #10", labels: [10], checkAt: 3545 },
];
export const SNAP_CHECKS: { start: number; end: number; header: string; rows: { label: string; p: number }[] }[] = [
  { start: 3192, end: 3300, header: "2nd check: fits Agent 5's work?", rows: [{ label: "#08 · pool.conf max 5", p: 0.93 }, { label: "#14 · deployed fix", p: 0.78 }] },
  { start: 3555, end: 3700, header: "2nd check: answers the question?", rows: [{ label: "#10 · db-2 clock", p: 0.97 }] },
];

// ---------- what each one is doing (the status line under each agent) ----------
export const EXTRA_STATUS: { who: string; t: number; text: string }[] = [
  { who: "a4", t: 1770, text: "next: diag db-2…" },
  { who: "a4", t: 1995, text: "skips diag → NTP sync" },
  { who: "a4", t: 2035, text: "board_close(#06)" },
  { who: "orch", t: 600, text: "watching the goal…" },
  { who: "orch", t: 2330, text: "goal_get()" },
  { who: "orch", t: 2395, text: "ledger_ask(…)" },
  { who: "orch", t: 2540, text: "reading the answer" },
  { who: "orch", t: 2665, text: "ledger_get(#13)" },
  { who: "orch", t: 2860, text: "watching the goal…" },
  { who: "orch", t: 3866, text: "ledger_get(#18)" },
  { who: "a5", t: 3430, text: "ledger_recall(…)" },
  { who: "a5", t: 3612, text: "reading #10" },
];

// ---------- close-ups ----------
export const POPUPS: { a: number; b: number; x: number; y: number; w: number; c: string; title: string; lines: { text: string; c?: string; italic?: boolean }[] }[] = [
  { a: 1850, b: 1996, x: 910, y: 640, w: 440, c: C.pink, title: "Agent 4 · board_inbox → 1 new", lines: [{ text: "#10 · Agent 1 · result", c: C.red }, { text: "db-2 clock is 39.6 s ahead" }, { text: "why: may answer your question #06", italic: true, c: C.greyA }] },
  { a: 2542, b: 2702, x: 910, y: 300, w: 440, c: C.savant, title: "ledger_ask → Savant's reading", lines: [{ text: "Root causes found: #10, #13." }, { text: "Fix deployed: #14." }, { text: "Open: errors for one hour." }, { text: "a reading, resting on 3 entries", italic: true, c: C.greyA }] },
  { a: 3300, b: 3428, x: 910, y: 770, w: 440, c: C.brown, title: "Agent 5 · board_inbox → 2 new", lines: [{ text: "#08 · Agent 2 · pool max 5", c: C.purple }, { text: "#14 · Agent 2 · fix deployed", c: C.purple }, { text: "found by looking back, before you joined", italic: true, c: C.greyA }] },
  { a: 3612, b: 3738, x: 910, y: 770, w: 440, c: C.brown, title: "Agent 5 · ledger_recall → 1 entry", lines: [{ text: "#10 · Agent 1 · result", c: C.red }, { text: "db-2 clock is 39.6 s ahead" }, { text: "word for word: no model wrote this", italic: true, c: C.greyA }] },
];

// ---------- words on screen ----------
export const CAPTIONS: [number, number, string][] = [
  [160, 330, "A swarm: an orchestrator and four agents, each on a different model."],
  [335, 535, "Everything they do goes into one logbook. The whole logbook is a single cached SubQ Savant request."],
  [540, 712, "The orchestrator states the goal. Code keeps it in the goal state, and it becomes entry #01."],
  [717, 958, "Each agent states its focus and is told the goal. A focus is an entry too: a claim the others can find."],
  [962, 1146, "Agents work, and append every action, result and question as written. Writing calls no model."],
  [1150, 1350, "The logbook is cut into segments that never change. An append only adds to the last one, so it stays in cache."],
  [1355, 1442, "A new entry: Agent 1 finds db-2's clock 39.6 s ahead. It goes to Snap, once."],
  [1446, 1587, "Snap asks one yes/no per agent, per open question and per goal criterion, all in one request."],
  [1591, 1690, "What it flags as an answer or as evidence gets a second, separate check."],
  [1695, 1806, "#10 waits in Agent 4's inbox, and is proposed as evidence for criterion 1."],
  [1810, 1996, "Before starting something new, an agent pulls its inbox. Each item says why it was sent."],
  [2000, 2086, "Agent 4 skips a diagnostic someone already ran, and closes its question."],
  [2090, 2326, "Every entry is routed this way, about a second after it is written. Nobody has to read everything."],
  [2330, 2420, "Meanwhile the orchestrator steers. It reads the goal state, with the evidence Snap proposed."],
  [2424, 2536, "And it asks the logbook how far the group is. For ask, Savant reads the whole cached request."],
  [2540, 2704, "Savant answers in its own words, and names the entries the answer rests on."],
  [2708, 2902, "The orchestrator reads the evidence and marks criteria met, naming the entry. Every agent is told."],
  [2906, 3020, "Agent 5 joins late. Routing forward cannot reach what was written before it came."],
  [3024, 3136, "So on its first inbox, Savant looks back once over the whole cached logbook."],
  [3140, 3190, "Savant only points: labels, never an answer of its own."],
  [3194, 3296, "Code checks each label exists. Snap checks each entry fits Agent 5's work."],
  [3300, 3428, "Agent 5 starts with what was found before it joined, word for word."],
  [3432, 3516, "Any agent can ask the logbook a question nobody planned for."],
  [3520, 3740, "Savant points to #10, Snap checks it, and code returns it exactly as written. No model writes the answer."],
  [3744, 3890, "A new result. Snap proposes it as evidence for the last criterion."],
  [3894, 3996, "The orchestrator confirms it. Every criterion met, each with the entry that shows it."],
  [4010, 4100, "SubQ Savant holds the whole logbook as one cached request. It points to entries, and reads it all for ask."],
  [4104, 4190, "Snap routes every new entry to the inboxes and the goal, and checks every label Savant names."],
  [4194, 4280, "Code keeps the logbook and the goal state, and returns every entry word for word."],
  [4284, 4374, "Agents write and pull their inboxes. The orchestrator steers the goal and confirms what is met."],
];

// Which part of the stack is lit in the closing summary.
export const SUMMARY = { start: 3998, savant: [4010, 4100], snap: [4104, 4190], code: [4194, 4280], agents: [4284, 4374], outro: 4385 } as const;
