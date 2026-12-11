// The story, as data. Frames at 30 fps. Every timing in the scene comes from here.
import { C } from "./theme";
import type { Pt } from "./anim";

export const FPS = 30;
export const DURATION = 3600;

// ---------- layout ----------
export const ORCH = { name: "lead", model: "Claude Opus · orchestrator", color: C.white, x: 130, y: 150, appear: 300 };

export interface AgentDef { name: string; model: string; color: string; x: number; y: number; appear: number; late?: boolean }
export const AGENTS: AgentDef[] = [
  { name: "ana", model: "Claude Opus", color: C.red, x: 130, y: 340, appear: 140 },
  { name: "ben", model: "GPT-5", color: C.purple, x: 130, y: 480, appear: 155 },
  { name: "cy", model: "Gemini", color: C.teal, x: 130, y: 620, appear: 170 },
  { name: "dee", model: "Claude Sonnet", color: C.pink, x: 130, y: 760, appear: 185 },
  { name: "eli", model: "Llama", color: C.brown, x: 130, y: 900, appear: 1875, late: true },
];
export const color = (name: string) => (name === "lead" ? ORCH.color : AGENTS.find((a) => a.name === name)!.color);
export const agentPos = (name: string): Pt => (name === "lead" ? { x: ORCH.x, y: ORCH.y } : (({ x, y }) => ({ x, y }))(AGENTS.find((a) => a.name === name)!));
export const trayPos = (name: string): Pt => ({ x: 262, y: agentPos(name).y });

export const TAPE = { x: 480, y: 440, w: 1360, h: 90, appear: 440 };
export const slot = (n: number): Pt => ({ x: 490 + (n - 1) * 67 + 30, y: 485 });
export const GOAL = { x: 560, y: 36, w: 800, h: 236, appear: 320 };
export const critY = (c: number) => 160 + (c - 1) * 40;
export const SAVANT = { x: 480, y: 640, w: 640, h: 290 };
export const SNAP = { x: 1200, y: 640, w: 640, h: 290 };
export const SNAP_IN: Pt = { x: 1260, y: 640 };
export const SAVANT_IN: Pt = { x: 800, y: 640 };

// ---------- the goal ----------
export const GOAL_TEXT = "Restore parcel tracking";
export const CRITERIA = ["Every root cause found and recorded", "The fix is deployed", "Errors below 0.1% for one hour"];

// ---------- the logbook ----------
export type Kind = "goal" | "focus" | "question" | "action" | "result" | "goal-met";
export interface EntryDef { n: number; writer: string; kind: Kind; text: string; t: number; fly?: number }
export const ENTRIES: EntryDef[] = [
  { n: 1, writer: "lead", kind: "goal", text: "Restore parcel tracking (3 criteria)", t: 470, fly: 40 },
  { n: 2, writer: "ana", kind: "focus", text: "Replication lag on db-2", t: 600 },
  { n: 3, writer: "ben", kind: "focus", text: "API connection pool exhausted", t: 625 },
  { n: 4, writer: "cy", kind: "focus", text: "Report queue keeps growing", t: 650 },
  { n: 5, writer: "dee", kind: "focus", text: "Replication alarm flapping", t: 675 },
  { n: 6, writer: "dee", kind: "question", text: "Why does the replication alarm flap?", t: 800 },
  { n: 7, writer: "ana", kind: "action", text: "diag replication db-2", t: 850 },
  { n: 8, writer: "ben", kind: "result", text: "pool.conf sets max 5 connections", t: 895 },
  { n: 9, writer: "cy", kind: "action", text: "tail report-worker log", t: 940 },
  { n: 10, writer: "ana", kind: "result", text: "db-2 clock is 39.6 s ahead", t: 1100, fly: 45 },
  { n: 11, writer: "cy", kind: "result", text: "Queue stalls on DB timeouts", t: 1650, fly: 28 },
  { n: 12, writer: "ben", kind: "action", text: "Pool raised to 50 on staging", t: 1690, fly: 28 },
  { n: 13, writer: "ana", kind: "result", text: "NTP sync on db-2: alarm stops", t: 1730, fly: 28 },
  { n: 14, writer: "ben", kind: "result", text: "Deployed: pool 50 + NTP sync", t: 1770, fly: 28 },
  { n: 15, writer: "eli", kind: "focus", text: "API answers 503", t: 1930 },
  { n: 16, writer: "ana", kind: "result", text: "Error rate 0.04% for the last hour", t: 2740 },
  { n: 17, writer: "ana", kind: "goal-met", text: "goal.met(3, #16)", t: 2935 },
  { n: 18, writer: "ben", kind: "goal-met", text: "goal.met(2, #14)", t: 2990 },
  { n: 19, writer: "lead", kind: "goal-met", text: "goal.met(1, #13)", t: 3035 },
];
export const landed = (e: EntryDef) => e.t + (e.fly ?? 30);
export const entry = (n: number) => ENTRIES.find((e) => e.n === n)!;
export const lbl = (n: number) => `#${String(n).padStart(2, "0")}`;

// ---------- Snap: forward routing ----------
// One yes/no per agent with a focus, per open question, per open criterion. Flagged answers and evidence get a second check.
export interface Route { n: number; start: number; end: number; stagger: number; gateAt: number; p: Record<string, number>; gate: Record<string, number> }
export const ROUTES: Route[] = [
  { n: 10, start: 1150, end: 1665, stagger: 12, gateAt: 1340, p: { ben: 0.06, cy: 0.12, dee: 0.91, q: 0.88, g1: 0.74, g2: 0.03, g3: 0.02 }, gate: { q: 0.95, g1: 0.83 } },
  { n: 11, start: 1680, end: 1719, stagger: 0, gateAt: 1696, p: { ana: 0.22, ben: 0.84, dee: 0.1, q: 0.05, g1: 0.31, g2: 0.02, g3: 0.01 }, gate: {} },
  { n: 12, start: 1720, end: 1759, stagger: 0, gateAt: 1736, p: { ana: 0.08, cy: 0.79, dee: 0.04, q: 0.02, g1: 0.12, g2: 0.41, g3: 0.03 }, gate: {} },
  { n: 13, start: 1760, end: 1799, stagger: 0, gateAt: 1776, p: { ben: 0.09, cy: 0.07, dee: 0.94, q: 0.92, g1: 0.81, g2: 0.06, g3: 0.02 }, gate: { q: 0.96, g1: 0.88 } },
  { n: 14, start: 1800, end: 1862, stagger: 0, gateAt: 1816, p: { ana: 0.71, cy: 0.83, dee: 0.66, q: 0.1, g1: 0.2, g2: 0.9, g3: 0.15 }, gate: { g2: 0.93 } },
  { n: 16, start: 2775, end: 2925, stagger: 6, gateAt: 2835, p: { ben: 0.14, cy: 0.1, dee: 0.12, eli: 0.67, q: 0.03, g1: 0.05, g2: 0.21, g3: 0.89 }, gate: { g3: 0.92 } },
];

export interface Delivery { n: number; to: string; t: number; from: "snap" | "savant" | "tape" }
export const DELIVERIES: Delivery[] = [
  { n: 10, to: "dee", t: 1450, from: "snap" },
  { n: 11, to: "ben", t: 1712, from: "snap" },
  { n: 12, to: "cy", t: 1752, from: "snap" },
  { n: 13, to: "dee", t: 1792, from: "snap" },
  { n: 14, to: "ana", t: 1832, from: "snap" },
  { n: 14, to: "cy", t: 1835, from: "snap" },
  { n: 14, to: "dee", t: 1838, from: "snap" },
  { n: 8, to: "eli", t: 2262, from: "savant" },
  { n: 14, to: "eli", t: 2270, from: "savant" },
  { n: 16, to: "eli", t: 2862, from: "snap" },
  ...["ben", "cy", "dee", "eli"].map((to, i) => ({ n: 17, to, t: 2985 + i * 3, from: "tape" as const })),
  ...["ana", "cy", "dee", "eli"].map((to, i) => ({ n: 18, to, t: 3030 + i * 3, from: "tape" as const })),
  ...["ana", "ben", "cy", "dee", "eli"].map((to, i) => ({ n: 19, to, t: 3075 + i * 3, from: "tape" as const })),
];

export const EVIDENCE = [
  { crit: 1, n: 10, t: 1480 },
  { crit: 1, n: 13, t: 1798 },
  { crit: 2, n: 14, t: 1845 },
  { crit: 3, n: 16, t: 2870 },
];
export const MET = [
  { crit: 3, n: 16, t: 2968 },
  { crit: 2, n: 14, t: 3022 },
  { crit: 1, n: 13, t: 3067 },
];

// ---------- SubQ Savant: looking back ----------
export interface SavantJob { start: number; end: number; who: string; header: string; sweep: [number, number]; outAt: number; labels: number[]; checkAt: number }
export const SAVANT_JOBS: SavantJob[] = [
  { start: 1990, end: 2272, who: "eli", header: "look back for eli: “API answers 503”", sweep: [2010, 2095], outAt: 2100, labels: [8, 14], checkAt: 2150 },
  { start: 2392, end: 2568, who: "eli", header: "recall: “Did anyone check the clock on db-2?”", sweep: [2425, 2475], outAt: 2480, labels: [10], checkAt: 2510 },
];

// Snap's checks of what Savant named (and its scan of closed volumes).
export const SNAP_CHECKS = [
  { start: 2165, end: 2375, header: "2nd check: does it concern eli's work?", rows: [{ label: "#08 · pool.conf sets max 5 conn.", p: 0.93 }, { label: "#14 · Deployed: pool 50 + NTP", p: 0.78 }] },
  { start: 2482, end: 2728, header: "recall: scan closed volumes, check #10", rows: [{ label: "closed volume 1 · scanned", p: null, note: "nothing" }, { label: "#10 · does it answer it?", p: 0.97 }] },
];

// ---------- words on screen ----------
export const CAPTIONS: [number, number, string][] = [
  [135, 292, "A swarm of agents, each on a different model, about to work on one task."],
  [300, 456, "The orchestrator writes the goal into the goal state. Code keeps it there: no model decides what the goal is."],
  [460, 592, "The goal is also the first entry of the logbook: #01."],
  [597, 792, "Each agent says what it works on. A focus is an entry too: a claim the others can find."],
  [797, 986, "Every action, result and question is appended as written. Writing calls no model: nothing extracted, nothing indexed."],
  [990, 1092, "Two SubQ models read the logbook, each in one direction. Neither writes to it."],
  [1097, 1196, "A new entry: ana finds db-2's clock 39.6 s ahead. It goes to Snap, once."],
  [1200, 1332, "Snap asks one yes/no per agent, per open question and per goal criterion, up to 120 in one request."],
  [1336, 1422, "Anything it flags as an answer or as evidence gets a second, separate check."],
  [1426, 1556, "It lands in dee's inbox, and becomes proposed evidence for criterion 1."],
  [1560, 1666, "Nobody else is interrupted. On a real record, an agent read 12% of it to stay up to date."],
  [1670, 1862, "Snap routes every entry this way, about a second after it is written."],
  [1868, 1986, "eli joins late. Routing forward cannot reach what was written before eli came."],
  [1990, 2096, "So once per focus, SubQ Savant looks back: it reads the whole open volume, from its cache."],
  [2100, 2162, "Savant only points: it returns labels as text, never an answer of its own."],
  [2165, 2262, "Code checks that each label exists. Snap checks that each entry fits eli's work."],
  [2266, 2386, "eli gets the entries word for word: found before eli joined."],
  [2392, 2476, "Any agent can also ask the logbook a question nobody planned for."],
  [2480, 2556, "Savant points to #10 in the open volume. Closed volumes, past 1M tokens, are scanned by Snap."],
  [2560, 2728, "Snap checks it, and code returns the entry exactly as ana wrote it. No model writes the answer."],
  [2736, 2926, "A new result. Snap proposes it as evidence for criterion 3, but never marks a criterion met."],
  [2930, 3070, "An agent marks it met, naming the entry that shows it. The news reaches every inbox."],
  [3074, 3150, "Every criterion met, each with the entry that shows it."],
  [3162, 3256, "SubQ Savant looks back: the whole open volume in one cached request. It points to entries by label."],
  [3260, 3346, "Snap looks forward: it routes every new entry, checks every label, and scans closed volumes."],
  [3350, 3436, "Code keeps the logbook and the goal state, and returns every entry word for word."],
  [3440, 3520, "The agents write, ask, and decide when the goal is reached."],
];

// Which part of the stack is lit in the closing summary.
export const SUMMARY = { start: 3150, savant: [3162, 3256], snap: [3260, 3346], code: [3350, 3436], agents: [3440, 3520], outro: 3525 } as const;
