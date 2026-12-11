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

export const SNAP = { x: 940, y: 330, w: 350, h: 630 };
export const SNAP_IN: Pt = { x: SNAP.x, y: SNAP.y + 90 };
export const GOAL = { x: 1330, y: 30, w: 550, h: 260 };
export const critY = (c: number) => GOAL.y + 128 + (c - 1) * 42;

export interface Who { id: string; name: string; model: string; color: string; x: number; y: number; appear: number; late?: boolean }
export const ORCH: Who = { id: "orch", name: "Orchestrator", model: "Claude Opus", color: C.text, x: 990, y: 120, appear: 175 };
export const AGENTS: Who[] = [
  { id: "a1", name: "Agent 1", model: "Claude Sonnet", color: C.text, x: 1580, y: 380, appear: 185 },
  { id: "a2", name: "Agent 2", model: "GPT-5", color: C.text, x: 1580, y: 510, appear: 197 },
  { id: "a3", name: "Agent 3", model: "Gemini", color: C.text, x: 1580, y: 640, appear: 209 },
  { id: "a4", name: "Agent 4", model: "Claude Haiku", color: C.text, x: 1580, y: 770, appear: 221 },
  { id: "a5", name: "Agent 5", model: "Llama", color: C.text, x: 1580, y: 900, appear: 2910, late: true },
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
  { a: 1850, b: 1996, x: 910, y: 640, w: 440, c: C.snap, title: "Agent 4 · board_inbox → 1 new", lines: [{ text: "#10 · Agent 1 · result" }, { text: "db-2 clock is 39.6 s ahead" }, { text: "why: may answer your question #06", italic: true, c: C.muted }] },
  { a: 2542, b: 2702, x: 910, y: 300, w: 440, c: C.savant, title: "ledger_ask → Savant's reading", lines: [{ text: "Root causes found: #10, #13." }, { text: "Fix deployed: #14." }, { text: "Open: errors for one hour." }, { text: "a reading, resting on 3 entries", italic: true, c: C.muted }] },
  { a: 3300, b: 3428, x: 910, y: 770, w: 440, c: C.savant, title: "Agent 5 · board_inbox → 2 new", lines: [{ text: "#08 · Agent 2 · pool max 5" }, { text: "#14 · Agent 2 · fix deployed" }, { text: "found by looking back, before you joined", italic: true, c: C.muted }] },
  { a: 3612, b: 3738, x: 910, y: 770, w: 440, c: C.savant, title: "Agent 5 · ledger_recall → 1 entry", lines: [{ text: "#10 · Agent 1 · result" }, { text: "db-2 clock is 39.6 s ahead" }, { text: "word for word: no model wrote this", italic: true, c: C.muted }] },
];

// ---------- the beats: what is said, which step it belongs to, and which parts are lit ----------
// Regions: log (the logbook rows), slot (the question to Savant), snap, goal, orch, agents, inbox,
// and one agent or inbox by id ("a4", "inbox:a4"). Everything else is dimmed while a beat plays.
export interface Beat { from: number; to: number; step: string; text: string; focus: string[] }
export const BEATS: Beat[] = [
  { from: 160, to: 335, step: "", text: "A swarm: an orchestrator and four agents, each on a different model.", focus: ["orch", "agents"] },
  { from: 335, to: 540, step: "1 · The logbook", text: "Everything the swarm does goes into one logbook, held as a single cached SubQ Savant request.", focus: ["log", "slot"] },
  { from: 540, to: 717, step: "2 · The goal", text: "The orchestrator sets the goal. Code keeps it in the goal state, and it is also entry #01.", focus: ["orch", "goal", "log"] },
  { from: 717, to: 962, step: "3 · Focus", text: "Each agent states its focus: an entry the others can find.", focus: ["agents", "log"] },
  { from: 962, to: 1150, step: "4 · Work", text: "Agents append every action and result as written. Writing calls no model.", focus: ["agents", "log"] },
  { from: 1150, to: 1355, step: "4 · Work", text: "Full segments never change, so they stay in Savant's cache. Only the question is new.", focus: ["log", "slot"] },
  { from: 1355, to: 1446, step: "5 · Routing", text: "A new entry goes to Snap, once.", focus: ["log", "snap"] },
  { from: 1446, to: 1591, step: "5 · Routing", text: "In one request, Snap decides: who needs it, does it answer a question, does it show a criterion?", focus: ["snap"] },
  { from: 1591, to: 1695, step: "5 · Routing", text: "Anything flagged as an answer or as evidence is checked a second time.", focus: ["snap"] },
  { from: 1695, to: 1810, step: "5 · Routing", text: "#10 waits in Agent 4's inbox, and is proposed as evidence for criterion 1.", focus: ["snap", "inbox:a4", "goal"] },
  { from: 1810, to: 2000, step: "6 · The inbox", text: "Before its next step, an agent pulls its inbox. Each item says why it was sent.", focus: ["a4", "inbox:a4"] },
  { from: 2000, to: 2090, step: "6 · The inbox", text: "Agent 4 skips a diagnostic someone already ran.", focus: ["a4"] },
  { from: 2090, to: 2330, step: "5 · Routing", text: "Every new entry is routed this way. No agent has to read everything.", focus: ["log", "snap", "inbox", "agents"] },
  { from: 2330, to: 2424, step: "7 · Steering", text: "The orchestrator checks the goal state and the evidence Snap proposed.", focus: ["orch", "goal"] },
  { from: 2424, to: 2540, step: "7 · Steering", text: "It asks how far the group is. Savant reads the whole cached logbook.", focus: ["orch", "log", "slot"] },
  { from: 2540, to: 2708, step: "7 · Steering", text: "Savant answers in its own words, and names the entries it rests on.", focus: ["orch", "log", "slot"] },
  { from: 2708, to: 2906, step: "7 · Steering", text: "The orchestrator confirms criteria, naming the entry that shows each. Every agent is told.", focus: ["orch", "goal", "log", "inbox"] },
  { from: 2906, to: 3024, step: "8 · Joining late", text: "Agent 5 joins late. Routing only sends what is new.", focus: ["a5", "log"] },
  { from: 3024, to: 3140, step: "8 · Joining late", text: "So on its first inbox, Savant looks back over the whole logbook.", focus: ["a5", "log", "slot"] },
  { from: 3140, to: 3194, step: "8 · Joining late", text: "Savant only points to entries, by label.", focus: ["log", "slot"] },
  { from: 3194, to: 3300, step: "8 · Joining late", text: "Code checks the labels exist. Snap checks each entry fits.", focus: ["slot", "snap"] },
  { from: 3300, to: 3432, step: "8 · Joining late", text: "Agent 5 starts with what was found before it joined.", focus: ["a5", "inbox:a5"] },
  { from: 3432, to: 3520, step: "9 · Recall", text: "Any agent can ask the logbook a question nobody planned for.", focus: ["a5", "log", "slot"] },
  { from: 3520, to: 3744, step: "9 · Recall", text: "Savant points, Snap checks, code returns the entry word for word. No model writes the answer.", focus: ["a5", "log", "slot", "snap"] },
  { from: 3744, to: 3894, step: "10 · Done", text: "A new result. Snap proposes it as evidence for the last criterion.", focus: ["log", "snap", "goal"] },
  { from: 3894, to: 4004, step: "10 · Done", text: "The orchestrator confirms it. Every criterion is met, each with its entry.", focus: ["orch", "goal"] },
  { from: 4004, to: 4104, step: "Who does what", text: "SubQ Savant holds the whole logbook as one cached request, and points to entries.", focus: ["log", "slot"] },
  { from: 4104, to: 4194, step: "Who does what", text: "Snap routes every new entry to inboxes and the goal, and checks what Savant names.", focus: ["snap", "inbox"] },
  { from: 4194, to: 4284, step: "Who does what", text: "Code keeps the logbook and the goal state, and returns every entry word for word.", focus: ["log", "goal"] },
  { from: 4284, to: 4380, step: "Who does what", text: "Agents write and pull their inboxes. The orchestrator steers the goal.", focus: ["orch", "agents", "inbox"] },
];
export const OUTRO = 4385;
