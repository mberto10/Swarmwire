// The diagram follows four members of the same 50-agent board. Only the
// 46 background focus entries share a row. Entry IDs are the engine IDs.
import { AGENTS, ORCH, GOAL_TEXT, FPS } from "../script";
import at from "./timing.json";

export { at };
export const duration = at.finish;
export const frame = (seconds: number) => Math.round(seconds * FPS);
export const id = (n: number) => "#" + String(n).padStart(2, "0");

const models = [
  "Claude Sonnet 5.5",
  "GPT-6.3 Astra",
  "Gemini 4 Neon",
  "Claude Fable 5.2",
];
export const cast = AGENTS.slice(0, 4).map((agent, i) => ({
  ...agent,
  model: models[i],
}));
export const lead = { ...ORCH, model: "Claude Opus 5.5" };
export const checks = [
  "Clock in sync",
  "32 connections per server",
  "Errors < 0.1% for 1 hour",
];

export const assignments = [
  "Database replication",
  "Connection pool",
  "Report queue",
  "Replication alarm",
  "Carrier webhooks",
  "Barcode scans",
  "Label printing",
  "Tracking links",
  "Address validation",
  "Batch imports",
  "Status history",
  "Time zone conversion",
  "Customer notifications",
  "Delivery estimates",
  "Mobile app",
  "Tracking page",
  "Support dashboard",
  "Parcel search",
  "API client",
  "Shipment exports",
  "Load balancer",
  "Job scheduler",
  "Trace sampling",
  "Error reporting",
  "Regional failover",
  "Event ordering",
  "Cache invalidation",
  "Retry policy",
  "Dispatcher",
  "Sorting events",
  "Warehouse ingestion",
  "Returns portal",
  "Tracking numbers",
  "Locker pickup",
  "Delivery exceptions",
  "Inventory sync",
  "Customer preferences",
  "Event retention",
  "Deduplication",
  "Nightly transfers",
  "Client timeouts",
  "Data migrations",
  "Service health",
  "Dashboard latency",
  "Deploy history",
  "Canary metrics",
  "Incident timeline",
  "Load testing",
  "End-to-end tests",
  "Release verification",
];

export const stops = {
  // Introduce each component in its permanent position as it is named.
  logbook: at.parts + 22,
  router: at.parts + 54,
  trays: at.parts + 91,
  goalState: at.parts + 132,
  confirmedAnswer: at.inbox + 29,
  route: at.inbox + 106,
  firstRead: at.act + 3,
  confirm: at.answer + 56,
  offline: at.pause + 35,
  pair: at.pair + 18,
  check: at.pair + 105,
  verified: at.send - 30,
  delivery: at.send + 44,
  back: at.resume + 5,
  read: at.resume + 79,
};

type Kind = "goal" | "focus" | "question" | "action" | "result" | "goal-met";
type Draft = [time: number, author: number, kind: Kind, text: string];
const story: Draft[] = [
  [at.goal + frame(2.07), 0, "goal", GOAL_TEXT],
  ...assignments.map(
    (task, i): Draft => [
      at.focus + 3 + Math.min(i, cast.length) * 9,
      i + 1,
      "focus",
      task,
    ],
  ),
  [at.focus + 54, 1, "action", "Check replication on db-2"],
  [at.focus + 74, 2, "result", "Pool limit is 5 connections"],
  [at.focus + 94, 3, "action", "Inspect the queue logs"],
  [
    at.question + 1,
    4,
    "question",
    "Why does the replication alarm keep going off?",
  ],
  [at.find + 13, 1, "result", "db-2 clock is 39.6 s ahead"],
  [at.act + 9, 2, "action", "Test a pool limit of 32"],
  [at.act + 73, 4, "result", "Clock synced. Alarm cleared."],
  [at.pool + 22, 2, "result", "All API servers now allow 32 connections"],
  [stops.confirm, 0, "goal-met", "Clock confirmed by #58"],
  [stops.confirm + 32, 0, "goal-met", "Rollout confirmed by #59"],
  [at.miss + 25, 3, "result", "api-3 still allows only 5 connections"],
  [at.resume + 113, 2, "result", "api-3 fixed. All servers verified at 32."],
  [at.result + 8, 4, "result", "Error rate 0.04% over the past hour"],
  [at.result + 72, 0, "goal-met", "Error rate confirmed by #64"],
];

export const entries = story.map(([time, author, kind, text], i) => ({
  n: i + 1,
  time,
  author,
  kind,
  text,
  writer: author ? "A" + author : "Lead",
}));
export const record = (n: number) => entries[n - 1];
export const ref = {
  goal: 1,
  question: 55,
  finding: 56,
  sealed: 57,
  clock: 58,
  rollout: 59,
  exception: 62,
  correction: 63,
  errors: 64,
  finish: 65,
} as const;
export const approvals = [
  { criterion: 1, source: ref.clock, signoff: 60 },
  { criterion: 2, source: ref.rollout, signoff: 61 },
  { criterion: 3, source: ref.errors, signoff: ref.finish },
];
export const visible = entries.filter(
  (e) => e.kind !== "focus" || e.author <= cast.length,
);
export const collapsed = assignments.length - cast.length;
export const firstHidden = cast.length + 2;
export const rowNumber = (n: number) =>
  n < firstHidden
    ? n
    : n <= assignments.length + 1
      ? firstHidden
      : n - collapsed + 1;

// Keep a single bottom line. Leave it empty while the viewer reads a result.
export const cues: [number, number, string][] = [
  [
    at.open + 10,
    at.parts,
    "Memory and coordination for long-running agent swarms.",
  ],
  [at.scale, at.goal, "50 agents on one codebase. Four shown here."],
  [at.goal, at.focus, "The goal persists across sessions."],
  [at.focus, at.book, "Writing needs no model call."],
  [at.book, at.long, "The logbook is Savant’s prompt."],
  [at.long, at.tools, "Savant reads the whole open log in one request."],
  [
    at.tools,
    at.question,
    "MCP  ·  ledger_recall()  ·  ledger_ask()  ·  board_review()",
  ],
  [
    at.route,
    at.inbox,
    "Snap matches each result to tasks, questions and the goal.",
  ],
  [at.inbox, at.act, "Agent 4 gets the original report."],
  [at.act, at.pool, "No need to run the test twice."],
  [at.cache, at.proof, "Unchanged entries can stay cached."],
  [
    at.proof,
    at.answer,
    "In one test, only 112 of 2.7M input tokens missed the cache.",
  ],
  [at.answer, at.pause, "Each sign-off cites its evidence."],
  [at.pause, at.miss, "The session ends. The evidence stays."],
  [at.review, at.pair, "A handoff review needs no search query."],
  [at.pair, at.send, "Savant links the reports. Snap checks the conflict."],
  [at.send, at.resume, "Both originals go to Agent 2."],
  [at.resume, at.result, "Agent 2 checks its inbox in a new session."],
  [at.result + 13, at.end, "An hour below 0.1% completes the goal."],
];
