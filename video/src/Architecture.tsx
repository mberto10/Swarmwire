import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { arcCtrl, bump, lerp, lin, prog, qbez, window01, type Pt } from "./anim";
import { C, MONO, SANS, SERIF } from "./theme";
import {
  AGENTS, CAPTIONS, CRITERIA, DELIVERIES, ENTRIES, EVIDENCE, EXTRA_STATUS, FRAME, GOAL, GOAL_TEXT, MET, ORCH, POPUPS, READS, ROUTES, ROWS,
  SAVANT_JOBS, SEGMENT, SLOT, SNAP, SNAP_CHECKS, SNAP_IN, SUMMARY, critY, entry, landed, lbl, rowMid, rowTop, trayPos, who, type Delivery, type EntryDef, type Who,
} from "./script";

// ---------- primitives ----------

/** Text that writes itself in, character by character. */
const Write: React.FC<{ f: number; text: string; start: number; dur?: number } & React.SVGProps<SVGTextElement>> = ({ f, text, start, dur = 30, ...props }) => {
  const n = Math.max(1, text.length);
  return (
    <text {...props} style={{ whiteSpace: "pre", ...(props.style ?? {}) }}>
      {[...text].map((ch, i) => (
        <tspan key={i} opacity={prog(f, start + (i / n) * dur * 0.7, dur * 0.3 + 1)}>{ch}</tspan>
      ))}
    </text>
  );
};

/** A rectangle whose outline is drawn on, then filled. */
const DrawRect: React.FC<{ f: number; start: number; dur?: number; x: number; y: number; w: number; h: number; stroke: string; fill?: string; rx?: number; sw?: number }> = ({ f, start, dur = 30, x, y, w, h, stroke, fill = "none", rx = 10, sw = 2.5 }) => {
  const p = prog(f, start, dur);
  if (p <= 0) return null;
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={rx} fill={fill} opacity={prog(f, start + dur * 0.6, dur * 0.6)} />
      <rect x={x} y={y} width={w} height={h} rx={rx} fill="none" stroke={stroke} strokeWidth={sw} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} />
    </>
  );
};

/** A dot travelling along an arc: something being sent. */
const Pulse: React.FC<{ f: number; a: Pt; b: Pt; t: number; dur?: number; fill: string; lift?: number }> = ({ f, a, b, t, dur = 22, fill, lift = 40 }) => {
  const p = lin(f, t, dur);
  if (p <= 0 || p >= 1) return null;
  const q = qbez(a, arcCtrl(a, b, lift), b, prog(f, t, dur));
  return (
    <g>
      <circle cx={q.x} cy={q.y} r={14} fill={fill} opacity={0.18} />
      <circle cx={q.x} cy={q.y} r={7} fill={fill} />
    </g>
  );
};

const Popup: React.FC<(typeof POPUPS)[number] & { f: number }> = ({ f, a, b, x, y, w, title, c, lines }) => {
  const o = window01(f, a, b, 10);
  if (o <= 0) return null;
  const h = 44 + lines.length * 28;
  return (
    <g opacity={o} transform={`translate(${x},${y + (1 - o) * 12})`}>
      <rect width={w} height={h} rx={10} fill="#18181e" stroke={c} strokeWidth={2.5} />
      <text x={18} y={30} fill={c} fontFamily={MONO} fontSize={15}>{title}</text>
      {lines.map((l, i) => (
        <text key={i} x={18} y={62 + i * 28} fill={l.c ?? C.white} fontFamily={l.italic ? SERIF : MONO} fontStyle={l.italic ? "italic" : undefined} fontSize={l.italic ? 17 : 16}>{l.text}</text>
      ))}
    </g>
  );
};

const Caption: React.FC<{ f: number }> = ({ f }) => {
  const cap = CAPTIONS.find(([a, b]) => f >= a && f < b);
  if (!cap) return null;
  return (
    <text x={960} y={1048} textAnchor="middle" fill={C.white} opacity={window01(f, cap[0], cap[1], 10)} fontFamily={SERIF} fontSize={27}>
      {cap[2]}
    </text>
  );
};

// ---------- who is doing what ----------

const call = (e: EntryDef) => {
  switch (e.kind) {
    case "goal": return "goal_set(…)";
    case "focus": return "board_focus(…)";
    case "question": return "board_watch(…)";
    case "goal-met": { const m = /Criterion (\d) met, shown by (#\d+)/.exec(e.text)!; return `goal_met(${m[1]}, ${m[2]})`; }
    default: return "ledger_append(…)";
  }
};

/** The status line under an agent: what it is doing at this frame. */
const statusOf = (id: string, f: number): string => {
  const ev: { t: number; text: string }[] = [];
  const rest = id === "orch" ? "watching the goal…" : "thinking…";
  for (const e of ENTRIES.filter((x) => x.by === id)) {
    if (e.kind === "action" || e.kind === "result") ev.push({ t: e.t - 130, text: "running tools…" });
    ev.push({ t: e.t - 45, text: call(e) }, { t: landed(e) + 15, text: rest });
  }
  for (const r of READS.filter((x) => x.who === id)) ev.push({ t: r.t - 14, text: "board_inbox()" }, { t: r.t + 30, text: rest });
  for (const s of EXTRA_STATUS.filter((x) => x.who === id)) ev.push(s);
  ev.sort((a, b) => a.t - b.t);
  let now = "waiting";
  for (const e of ev) if (e.t <= f) now = e.text;
  return now;
};

const readOf = (d: Delivery) => READS.filter((r) => r.who === d.to && r.t >= d.t).sort((a, b) => a.t - b.t)[0];

// ---------- the parts ----------

const Person: React.FC<{ f: number; p: Who; isLead?: boolean }> = ({ f, p, isLead }) => {
  const o = prog(f, p.appear, 24);
  if (o <= 0) return null;
  const focus = ENTRIES.find((e) => e.by === p.id && e.kind === "focus");
  const fp = focus ? prog(f, focus.t, 20) : 0;
  const status = statusOf(p.id, f);
  const working = status !== "waiting";
  const ind = Math.max(0, ...ENTRIES.filter((e) => e.by === p.id).map((e) => bump(f, e.t - 8, 18)));
  const dots = status.endsWith("…") ? status.slice(0, -1) + ".".repeat(1 + (Math.floor(f / 8) % 3)) : status;
  const r = isLead ? 38 : 34;
  return (
    <g opacity={o}>
      <g transform={`translate(${p.x},${p.y}) scale(${(0.7 + 0.3 * o) * (1 + 0.08 * ind)})`}>
        <circle r={r} fill={p.color} fillOpacity={0.16} stroke={p.color} strokeWidth={3} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - o} />
        {/* the working signal: a spinner around the agent */}
        {working ? (
          <circle r={r + 8} fill="none" stroke={p.color} strokeWidth={3} strokeLinecap="round" pathLength={100} strokeDasharray="22 78" opacity={0.85} transform={`rotate(${(f * 9) % 360})`} />
        ) : null}
        <text y={6} textAnchor="middle" fill={C.white} fontFamily={MONO} fontSize={isLead ? 15 : 16}>{isLead ? "orch" : p.name.replace("Agent ", "A")}</text>
      </g>
      <text x={p.x + 56} y={p.y - 12} fill={C.white} fontFamily={MONO} fontSize={20}>{p.name}</text>
      <text x={p.x + 56} y={p.y + 10} fill={C.grey} fontFamily={SANS} fontSize={14}>{p.model}{p.late ? " · joins late" : ""}</text>
      {focus ? <text x={p.x + 56} y={p.y + 32} fill={p.color} opacity={fp} fontFamily={SERIF} fontStyle="italic" fontSize={15}>“{focus.text}”</text> : null}
      <text x={p.x + 56} y={isLead ? p.y + 36 : p.y + 54} fill={working ? p.color : C.grey} fontFamily={MONO} fontSize={14} opacity={0.95} style={{ whiteSpace: "pre" }}>
        {working ? <tspan fill={p.color}>▸ </tspan> : null}{dots}
      </text>
    </g>
  );
};

const Tray: React.FC<{ f: number; p: Who }> = ({ f, p }) => {
  const o = prog(f, Math.max(p.appear + 10, 700), 20);
  if (o <= 0) return null;
  const { x, y } = trayPos(p.id);
  const mine = DELIVERIES.filter((d) => d.to === p.id);
  const waiting = mine.filter((d) => f >= d.t && !(readOf(d) && f >= readOf(d)!.t));
  const ind = Math.max(0, ...mine.map((d) => bump(f, d.t, 18)));
  return (
    <g opacity={o}>
      <g transform={`translate(${x},${y}) scale(${1 + 0.15 * ind})`}>
        <path d="M -44 -18 L -44 22 L 44 22 L 44 -18" fill="none" stroke={p.color} strokeWidth={2.5} />
        {waiting.slice(-3).map((d, i) => (
          <g key={`${d.n}-${i}`} transform={`translate(0,${12 - i * 9})`}>
            <rect x={-30} y={-11} width={60} height={22} rx={4} fill={C.panel} stroke={who(entry(d.n).by).color} strokeWidth={1.5} />
            <text y={5} textAnchor="middle" fill={C.white} fontFamily={MONO} fontSize={13}>{lbl(d.n)}</text>
          </g>
        ))}
        {waiting.length > 0 ? (
          <g transform="translate(44,-22)">
            <circle r={12} fill={p.color} />
            <text y={5} textAnchor="middle" fill={C.bg} fontFamily={MONO} fontSize={14} fontWeight={700}>{waiting.length}</text>
          </g>
        ) : null}
      </g>
      <text x={x} y={y + 44} textAnchor="middle" fill={C.grey} fontFamily={MONO} fontSize={12}>inbox</text>
    </g>
  );
};

/** A delivery on its way to an inbox, and later, on being read, from the inbox to the agent. */
const DeliveryFlight: React.FC<{ f: number; d: Delivery }> = ({ f, d }) => {
  const card = (pos: Pt, op = 1) => (
    <g transform={`translate(${pos.x},${pos.y})`} opacity={op}>
      <rect x={-30} y={-13} width={60} height={26} rx={5} fill={C.panel} stroke={who(entry(d.n).by).color} strokeWidth={2} />
      <text y={5} textAnchor="middle" fill={C.white} fontFamily={MONO} fontSize={14}>{lbl(d.n)}</text>
    </g>
  );
  const dur = d.from === "row" ? 26 : 24;
  const raw = lin(f, d.t - dur, dur);
  if (raw > 0 && raw < 1) {
    const a = d.from === "snap" ? { x: SNAP.x + SNAP.w, y: Math.min(SNAP.y + SNAP.h - 40, Math.max(SNAP.y + 40, trayPos(d.to).y)) } : d.from === "savant" ? { x: SLOT.x + SLOT.w, y: SLOT.y + 40 } : { x: ROWS.x + ROWS.w, y: rowMid(d.n).y };
    const b = trayPos(d.to);
    return card(qbez(a, arcCtrl(a, b, d.from === "snap" ? 20 : 70), b, prog(f, d.t - dur, dur)));
  }
  const r = readOf(d);
  if (r) {
    const rp = lin(f, r.t, 18);
    if (rp > 0 && rp < 1) {
      const a = trayPos(d.to);
      const b = { x: who(d.to).x, y: who(d.to).y };
      return card(qbez(a, arcCtrl(a, b, 30), b, prog(f, r.t, 18)), 1 - lin(rp, 0.7, 0.3));
    }
  }
  return null;
};

const kindColor = (k: EntryDef["kind"]) => (k === "goal" || k === "goal-met" ? C.met : C.grey);

const Row: React.FC<{ f: number; e: EntryDef; hi: boolean }> = ({ f, e, hi }) => {
  const at = landed(e);
  const fly = e.fly ?? 30;
  const p = prog(f, e.t, fly);
  if (p <= 0) return null;
  const c = who(e.by).color;
  const dest = { x: ROWS.x, y: rowTop(e.n) };
  // In flight the row leaves its writer as a card, then settles into the next line of the logbook.
  const from = { x: who(e.by).x - 60 - ROWS.w * 0.6, y: who(e.by).y - 16 };
  const pos = f >= at ? dest : qbez(from, { x: 1000, y: Math.min(from.y, dest.y) - 140 }, dest, p);
  const s = f >= at ? 1 : lerp(0.6, 1, p);
  const ind = bump(f, at, 24) + (e.n === 10 ? bump(f, 1400, 36) : 0);
  return (
    <g transform={`translate(${pos.x},${pos.y}) scale(${s})`}>
      <g transform={`translate(${ROWS.w / 2},${ROWS.h / 2}) scale(${1 + 0.04 * ind}) translate(${-ROWS.w / 2},${-ROWS.h / 2})`}>
        <rect width={ROWS.w} height={ROWS.h} rx={5} fill={c} fillOpacity={0.12 + 0.1 * ind} stroke={hi ? C.savant : c} strokeWidth={hi ? 3.5 : 1.5} />
        <text x={12} y={22} fill={C.white} fontFamily={MONO} fontSize={16}>{lbl(e.n)}</text>
        <text x={62} y={22} fill={c} fontFamily={MONO} fontSize={14}>{e.by === "orch" ? "Orchestrator" : who(e.by).name}</text>
        <text x={182} y={22} fill={kindColor(e.kind)} fontFamily={MONO} fontSize={13}>{e.kind}</text>
        <text x={262} y={22} fill={C.white} fontFamily={SERIF} fontSize={17} style={{ whiteSpace: "pre" }}>{e.text}</text>
      </g>
    </g>
  );
};

/** The logbook, held as one cached SubQ Savant request: segments that never change, then the question last. */
const Logbook: React.FC<{ f: number; pointed: number[]; sweepY: number | null; job: (typeof SAVANT_JOBS)[number] | undefined; active: number }> = ({ f, pointed, sweepY, job, active }) => {
  const { x, y, w, h } = FRAME;
  if (f < 330) return null;
  const nLanded = ENTRIES.filter((e) => landed(e) <= f).length;
  const segs = Math.ceil(Math.max(1, nLanded) / SEGMENT);
  const jobO = job ? window01(f, job.start, job.end, 10) : 0;
  return (
    <g>
      <rect x={x - 6} y={y - 6} width={w + 12} height={h + 12} rx={16} fill="none" stroke={C.savant} strokeWidth={10} opacity={0.2 * active} />
      <DrawRect f={f} start={340} dur={40} x={x} y={y} w={w} h={h} stroke={C.savant} fill="#0f1216" rx={14} sw={3} />
      <Write f={f} text="SubQ Savant · the whole logbook is one cached request" start={380} dur={40} x={x + 4} y={y - 16} fill={C.savant} fontFamily={MONO} fontSize={17} />
      <Write f={f} text="logbook" start={360} dur={20} x={x + 30} y={y + 50} fill={C.white} fontFamily={SERIF} fontSize={30} />
      <Write f={f} text="append-only · kept by code · up to 1M tokens, then a new volume" start={380} dur={30} x={x + 150} y={y + 48} fill={C.grey} fontFamily={MONO} fontSize={14} />
      {/* the gutter: cached segments */}
      {Array.from({ length: f >= 600 ? segs : 0 }, (_, i) => {
        const first = i * SEGMENT + 1;
        const last = Math.min((i + 1) * SEGMENT, Math.max(nLanded, first));
        const full = nLanded >= (i + 1) * SEGMENT;
        const fullAt = full ? landed(entry((i + 1) * SEGMENT)) : Infinity;
        const cp = full ? prog(f, fullAt, 20) : 0;
        const y0 = rowTop(first), y1 = rowTop(last) + ROWS.h;
        return (
          <g key={i} opacity={prog(f, landed(entry(first)), 15)}>
            <line x1={98} y1={y0 + 2} x2={98} y2={y1 - 2} stroke={full ? C.savant : C.grey} strokeWidth={3} strokeDasharray={full ? undefined : "4 4"} />
            <text x={108} y={(y0 + y1) / 2 - 2} fill={full ? C.savant : C.grey} fontFamily={MONO} fontSize={11}>msg {i + 1}</text>
            <text x={108} y={(y0 + y1) / 2 + 12} fill={full ? C.savant : C.grey} fontFamily={MONO} fontSize={11} opacity={full ? cp : 1}>{full ? "cached" : "new"}</text>
            {full ? <circle cx={98} cy={(y0 + y1) / 2} r={5 + 6 * bump(f, fullAt, 24)} fill={C.savant} opacity={cp} /> : null}
          </g>
        );
      })}
      {sweepY !== null ? <rect x={ROWS.x - 6} y={sweepY - 30} width={ROWS.w + 12} height={60} rx={8} fill={C.savant} opacity={0.2} /> : null}
      {ENTRIES.map((e) => <Row key={e.n} f={f} e={e} hi={pointed.includes(e.n)} />)}
      {/* the question: the last message of the request, never cached */}
      <g opacity={prog(f, 1160, 20)}>
        <rect x={SLOT.x} y={SLOT.y} width={SLOT.w} height={SLOT.h} rx={8} fill="none" stroke={C.savant} strokeWidth={1.5} strokeDasharray="6 5" opacity={0.6 + 0.4 * jobO} />
        <text x={SLOT.x + 14} y={SLOT.y + 24} fill={C.grey} fontFamily={MONO} fontSize={13}>last message · the question, never cached</text>
        {job ? (
          <g opacity={jobO}>
            <text x={SLOT.x + 14} y={SLOT.y + 50} fill={C.white} fontFamily={MONO} fontSize={16}>{job.q}</text>
            <text x={SLOT.x + 14} y={SLOT.y + 76} fill={C.savant} fontFamily={MONO} fontSize={16} opacity={prog(f, job.outAt, 12)}>
              {job.out}
              {job.checkAt ? <tspan fill={C.code} opacity={prog(f, job.checkAt, 12)}>{"   code: label" + (job.labels.length > 1 ? "s" : "") + " exist ✓"}</tspan> : null}
            </text>
            {f < job.outAt ? <text x={SLOT.x + SLOT.w - 14} y={SLOT.y + 76} textAnchor="end" fill={C.savant} fontFamily={SERIF} fontStyle="italic" fontSize={16}>Savant reads every entry, from cache…</text> : null}
          </g>
        ) : null}
      </g>
    </g>
  );
};

const GoalPanel: React.FC<{ f: number }> = ({ f }) => {
  const { x, y, w, h } = GOAL;
  const appear = 520;
  if (f < appear) return null;
  const reached = prog(f, MET[MET.length - 1].t + 8, 20);
    const getInd = bump(f, 2345, 30);
  return (
    <g transform={`translate(${x + w / 2},${y + h / 2}) scale(${1 + 0.03 * getInd}) translate(${-(x + w / 2)},${-(y + h / 2)})`}>
      <DrawRect f={f} start={appear} x={x} y={y} w={w} h={h} stroke={reached > 0 ? C.met : C.code} fill={C.panel} />
      <g opacity={prog(f, appear + 20, 20)}>
        <text x={x + 20} y={y + 28} fill={C.grey} fontFamily={MONO} fontSize={14}>goal state</text>
        <text x={x + w - 20} y={y + 28} textAnchor="end" fill={C.grey} fontFamily={MONO} fontSize={14}>goal.json · kept by code</text>
      </g>
      <Write f={f} text={GOAL_TEXT} start={560} dur={30} x={x + 20} y={y + 72} fill={C.white} fontFamily={SERIF} fontSize={30} />
      {reached > 0 ? <text x={x + w - 20} y={y + 72} textAnchor="end" fill={C.met} opacity={reached} fontFamily={SERIF} fontStyle="italic" fontSize={22}>goal reached</text> : null}
      {CRITERIA.map((text, i) => {
        const c = i + 1;
        const cy = critY(c);
        const met = MET.find((m) => m.crit === c);
        const mp = met ? prog(f, met.t, 14) : 0;
        const ev = EVIDENCE.filter((e) => e.crit === c && f >= e.t);
        const start = 590 + i * 16;
        return (
          <g key={c}>
            <g opacity={prog(f, start, 15)}>
              <rect x={x + 22} y={cy - 18} width={22} height={22} rx={4} fill={C.met} fillOpacity={mp} stroke={mp > 0 ? C.met : C.greyA} strokeWidth={2} />
              {mp > 0 ? <path d={`M ${x + 27} ${cy - 7} L ${x + 32} ${cy - 2} L ${x + 40} ${cy - 13}`} fill="none" stroke={C.bg} strokeWidth={3} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - mp} /> : null}
              <text x={x + 54} y={cy} fill={C.greyA} fontFamily={MONO} fontSize={15}>{c}</text>
            </g>
            <Write f={f} text={text} start={start} dur={25} x={x + 74} y={cy} fill={mp > 0 ? C.met : C.white} fontFamily={SERIF} fontSize={20} />
            {met && mp > 0 ? (
              <g opacity={mp}>
                <rect x={x + w - 160} y={cy - 20} width={140} height={28} rx={5} fill={C.met} fillOpacity={0.2} stroke={C.met} strokeWidth={2} />
                <text x={x + w - 90} y={cy} textAnchor="middle" fill={C.met} fontFamily={MONO} fontSize={15}>met · {lbl(met.n)}</text>
              </g>
            ) : (
              ev.map((e, k) => (
                <g key={e.n} opacity={prog(f, e.t, 10)} transform={`translate(${x + w - 150 + k * 76},${cy - 6}) scale(${1 + 0.25 * bump(f, e.t, 20)})`}>
                  <rect x={-33} y={-14} width={66} height={28} rx={5} fill="none" stroke={C.proposed} strokeWidth={2} strokeDasharray="5 4" />
                  <text y={6} textAnchor="middle" fill={C.proposed} fontFamily={MONO} fontSize={14}>{lbl(e.n)}?</text>
                </g>
              ))
            )}
          </g>
        );
      })}
    </g>
  );
};

/** Proposed evidence on its way from Snap to the goal state. */
const EvidenceFlight: React.FC<{ f: number; crit: number; n: number; t: number }> = ({ f, crit, n, t }) => {
  const dur = 32;
  const raw = lin(f, t - dur, dur);
  if (raw <= 0 || raw >= 1) return null;
  const a = { x: SNAP.x + SNAP.w - 30, y: SNAP.y };
  const k = EVIDENCE.filter((e) => e.crit === crit && e.t < t).length;
  const b = { x: GOAL.x + GOAL.w - 150 + k * 76, y: critY(crit) - 6 };
  const pos = qbez(a, { x: a.x + 40, y: b.y + 40 }, b, prog(f, t - dur, dur));
  return (
    <g transform={`translate(${pos.x},${pos.y})`}>
      <rect x={-33} y={-14} width={66} height={28} rx={5} fill={C.panel} stroke={C.proposed} strokeWidth={2} strokeDasharray="5 4" />
      <text y={6} textAnchor="middle" fill={C.proposed} fontFamily={MONO} fontSize={14}>{lbl(n)}?</text>
    </g>
  );
};

const DecisionRow: React.FC<{ f: number; y: number; at: number; label: string; p: number | string | null; gate?: number; gateAt?: number; fast?: boolean }> = ({ f, y, at, label, p, gate, gateAt, fast }) => {
  const o = prog(f, at, fast ? 6 : 10);
  if (o <= 0) return null;
  const grow = prog(f, at + 2, fast ? 8 : 14);
  const num = typeof p === "number";
  const yes = num && p >= 0.5;
  const x0 = SNAP.x + 18;
  const gp = gate !== undefined && gateAt !== undefined ? prog(f, gateAt, 12) : 0;
  return (
    <g opacity={o}>
      <text x={x0} y={y} fill={num ? C.greyA : C.grey} fontFamily={MONO} fontSize={14} style={{ whiteSpace: "pre" }}>{label}</text>
      {num ? (
        <>
          <rect x={SNAP.x + 196} y={y - 10} width={70} height={9} rx={3} fill={C.greyD} />
          <rect x={SNAP.x + 196} y={y - 10} width={70 * p * grow} height={9} rx={3} fill={yes ? C.snap : C.grey} />
          <text x={SNAP.x + 272} y={y} fill={yes ? C.snap : C.grey} fontFamily={MONO} fontSize={14}>{(p * grow).toFixed(2).slice(1)}</text>
          <text x={SNAP.x + 312} y={y} fill={yes ? C.met : C.grey} fontFamily={MONO} fontSize={14} opacity={grow}>{yes ? "yes" : "no"}</text>
        </>
      ) : (
        <text x={SNAP.x + 196} y={y} fill={C.grey} fontFamily={MONO} fontSize={13}>{p === null ? "writer" : `${p}, not asked`}</text>
      )}
      {gp > 0 ? (
        <g opacity={gp} transform={`translate(${SNAP.x + 196},${y + 6}) scale(${1 + 0.2 * bump(f, gateAt!, 18)})`}>
          <rect x={0} y={0} width={136} height={18} rx={4} fill={C.panel} stroke={C.met} strokeWidth={1.5} />
          <text x={68} y={13} textAnchor="middle" fill={C.met} fontFamily={MONO} fontSize={12}>2nd check {gate!.toFixed(2).slice(1)}</text>
        </g>
      ) : null}
    </g>
  );
};

const SnapBox: React.FC<{ f: number; active: number }> = ({ f, active }) => {
  const appear = 1170;
  if (f < appear) return null;
  const route = ROUTES.find((r) => f >= r.start && f < r.end);
  const check = SNAP_CHECKS.find((r) => f >= r.start && f < r.end);
  const busy = [...ROUTES, ...SNAP_CHECKS].map((r) => window01(f, r.start - 12, r.end + 12, 12));
  const idle = 1 - Math.max(0, ...busy);
  const lines = ["Looks forward.", "Reads each new entry once:", "one yes/no per agent,", "per open question,", "per open goal criterion.", "", "Also checks every label", "Savant names, and scans", "closed volumes."];
  let body: React.ReactNode = null;
  if (route) {
    const e = entry(route.n);
    const readers = AGENTS.filter((a) => ENTRIES.some((x) => x.by === a.id && x.kind === "focus" && landed(x) <= route.start));
    const rows: { key: string; label: string; p: number | string | null; gate?: number }[] = [
      ...readers.map((a) => ({ key: a.id, label: `${a.name} wants it?`, p: a.id === e.by ? null : ((route.p[a.id] as number | undefined) ?? 0.05) })),
      { key: "q", label: "Q#06 answered?", p: route.p.q, gate: route.gate.q },
      ...[1, 2, 3].map((c) => ({ key: `g${c}`, label: `goal ${c} shown?`, p: route.p[`g${c}`], gate: route.gate[`g${c}`] })),
    ];
    const gap = route.stagger ? 46 : 34;
    body = (
      <g opacity={1 - prog(f, route.end - 8, 8)}>
        <text x={SNAP.x + 18} y={SNAP.y + 84} fill={C.white} fontFamily={MONO} fontSize={15} opacity={prog(f, route.start, 10)}>
          reading <tspan fill={who(e.by).color}>{lbl(e.n)}</tspan> · {rows.length} decisions
        </text>
        <text x={SNAP.x + 18} y={SNAP.y + 106} fill={C.grey} fontFamily={MONO} fontSize={13} opacity={prog(f, route.start, 10)}>all in one request</text>
        {rows.map((r, i) => (
          <DecisionRow key={r.key} f={f} y={SNAP.y + 146 + i * gap} at={route.start + 12 + i * route.stagger} label={r.label} p={r.p} gate={r.gate} gateAt={route.gateAt} fast={route.stagger === 0} />
        ))}
      </g>
    );
  } else if (check) {
    body = (
      <g opacity={window01(f, check.start, check.end, 8)}>
        <text x={SNAP.x + 18} y={SNAP.y + 84} fill={C.white} fontFamily={MONO} fontSize={14}>{check.header}</text>
        {check.rows.map((r, i) => <DecisionRow key={i} f={f} y={SNAP.y + 130 + i * 40} at={check.start + 8 + i * 20} label={r.label} p={r.p} />)}
      </g>
    );
  }
  return (
    <g>
      <rect x={SNAP.x - 6} y={SNAP.y - 6} width={SNAP.w + 12} height={SNAP.h + 12} rx={16} fill="none" stroke={C.snap} strokeWidth={10} opacity={0.2 * active} />
      <DrawRect f={f} start={appear} x={SNAP.x} y={SNAP.y} w={SNAP.w} h={SNAP.h} stroke={C.snap} fill={C.panel} rx={12} sw={3} />
      <Write f={f} text="Snap" start={appear + 10} dur={15} x={SNAP.x + 18} y={SNAP.y + 44} fill={C.snap} fontFamily={SERIF} fontSize={34} />
      <Write f={f} text="SubQ decision model" start={appear + 20} dur={20} x={SNAP.x + SNAP.w - 16} y={SNAP.y + 40} textAnchor="end" fill={C.grey} fontFamily={MONO} fontSize={13} />
      <g opacity={idle}>
        {lines.map((l, i) => <Write key={i} f={f} text={l} start={appear + 25 + i * 6} dur={20} x={SNAP.x + 18} y={SNAP.y + 96 + i * 30} fill={i === 0 ? C.white : C.greyA} fontFamily={SERIF} fontSize={20} />)}
      </g>
      {body}
    </g>
  );
};

// ---------- the scene ----------

export const Architecture: React.FC = () => {
  const f = useCurrentFrame();

  const dimAll = prog(f, SUMMARY.start, 20) * (1 - prog(f, SUMMARY.outro, 1));
  const lit = (w: readonly [number, number]) => window01(f, w[0], w[1], 12);
  const emph = (...ws: (readonly [number, number])[]) => 1 - 0.78 * dimAll * (1 - Math.max(...ws.map(lit)));
  const outro = prog(f, SUMMARY.outro, 25);

  const job = SAVANT_JOBS.find((j) => f >= j.start && f < j.end);
  const sweepP = job ? lin(f, job.sweep[0], job.sweep[1] - job.sweep[0]) : 0;
  const lastLanded = Math.max(1, ...ENTRIES.filter((e) => landed(e) <= f).map((e) => e.n));
  const sweepY = job && sweepP > 0 && sweepP < 1 ? lerp(rowMid(1).y, rowMid(lastLanded).y, sweepP) : null;
  const pointed = job && f >= job.outAt ? job.labels : [];

  const titleO = window01(f, 0, 158, 18);
  const snapActive = Math.max(0, ...ROUTES.map((r) => window01(f, r.start, r.end, 10)), ...SNAP_CHECKS.map((r) => window01(f, r.start, r.end, 10)), lit(SUMMARY.snap));
  const savantActive = Math.max(0, ...SAVANT_JOBS.map((j) => window01(f, j.start, j.end, 10)), window01(f, 335, 535, 15), window01(f, 1150, 1350, 15), lit(SUMMARY.savant));

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <svg viewBox="0 0 1920 1080" width={1920} height={1080}>
        {titleO > 0 ? (
          <g opacity={titleO}>
            <Write f={f} text="swarmwire" start={6} dur={36} x={960} y={480} textAnchor="middle" fill={C.white} fontFamily={SERIF} fontSize={120} />
            <Write f={f} text="Shared memory, attention and goals for agent swarms" start={40} dur={40} x={960} y={555} textAnchor="middle" fill={C.greyA} fontFamily={SERIF} fontStyle="italic" fontSize={34} />
            <text x={960} y={615} textAnchor="middle" fill={C.savant} fontFamily={MONO} fontSize={20} opacity={prog(f, 80, 20)}>Powered by SubQ</text>
          </g>
        ) : null}

        <g opacity={1 - 0.93 * outro}>
          <g opacity={emph(SUMMARY.savant, SUMMARY.code)}>
            <Logbook f={f} pointed={pointed} sweepY={sweepY} job={job} active={savantActive} />
          </g>
          <g opacity={emph(SUMMARY.code)}>
            <GoalPanel f={f} />
          </g>
          <g opacity={emph(SUMMARY.snap)}>
            <SnapBox f={f} active={snapActive} />
          </g>
          <g opacity={emph(SUMMARY.agents)}>
            <Person f={f} p={ORCH} isLead />
            {AGENTS.map((a) => (
              <React.Fragment key={a.id}>
                <Tray f={f} p={a} />
                <Person f={f} p={a} />
              </React.Fragment>
            ))}
          </g>

          {/* goal_set: from the orchestrator into the goal state */}
          {(() => {
            const p = lin(f, 500, 45);
            if (p <= 0 || p >= 1) return null;
            const pos = qbez({ x: ORCH.x + 60, y: ORCH.y }, { x: 1250, y: 20 }, { x: GOAL.x + 150, y: GOAL.y + 60 }, prog(f, 500, 45));
            return (
              <g transform={`translate(${pos.x},${pos.y})`} opacity={1 - lin(p, 0.8, 0.2)}>
                <rect x={-10} y={-20} width={250} height={34} rx={6} fill={C.panel} stroke={C.white} strokeWidth={2} />
                <text x={4} y={3} fill={C.white} fontFamily={MONO} fontSize={15}>goal_set(statement, criteria)</text>
              </g>
            );
          })()}
          {/* each new entry to Snap, once */}
          {ROUTES.map((r) => <Pulse key={r.n} f={f} a={{ x: ROWS.x + ROWS.w, y: rowMid(r.n).y }} b={SNAP_IN} t={r.start - 4} dur={r.stagger ? 26 : 12} fill={C.snap} lift={10} />)}
          {/* the orchestrator reads the goal state; goal_met entries update it */}
          <Pulse f={f} a={{ x: ORCH.x + 40, y: ORCH.y }} b={{ x: GOAL.x, y: GOAL.y + 120 }} t={2330} dur={16} fill={C.white} lift={20} />
          {MET.map((m) => <Pulse key={m.crit} f={f} a={{ x: ROWS.x + ROWS.w, y: rowMid(m.by).y }} b={{ x: GOAL.x + 33, y: critY(m.crit) - 7 }} t={m.t - 18} dur={18} fill={C.met} lift={40} />)}
          {/* questions to Savant: they become the last message of the cached request */}
          <Pulse f={f} a={{ x: ORCH.x - 40, y: ORCH.y + 20 }} b={{ x: SLOT.x + SLOT.w, y: SLOT.y + 40 }} t={2400} dur={24} fill={C.white} lift={-80} />
          <Pulse f={f} a={{ x: who("a5").x - 40, y: who("a5").y }} b={{ x: SLOT.x + SLOT.w, y: SLOT.y + 40 }} t={3022} dur={22} fill={C.brown} lift={10} />
          <Pulse f={f} a={{ x: who("a5").x - 40, y: who("a5").y }} b={{ x: SLOT.x + SLOT.w, y: SLOT.y + 40 }} t={3438} dur={22} fill={C.brown} lift={10} />
          {/* Savant's labels go to Snap for the second check */}
          <Pulse f={f} a={{ x: SLOT.x + SLOT.w, y: SLOT.y + 60 }} b={{ x: SNAP.x, y: SNAP.y + 120 }} t={3175} dur={16} fill={C.savant} lift={30} />
          <Pulse f={f} a={{ x: SLOT.x + SLOT.w, y: SLOT.y + 60 }} b={{ x: SNAP.x, y: SNAP.y + 120 }} t={3540} dur={16} fill={C.savant} lift={30} />
          {EVIDENCE.map((e) => <EvidenceFlight key={`${e.crit}-${e.n}`} f={f} crit={e.crit} n={e.n} t={e.t} />)}
          {DELIVERIES.map((d, i) => <DeliveryFlight key={i} f={f} d={d} />)}
          {POPUPS.map((p, i) => <Popup key={i} f={f} {...p} />)}
        </g>

        {outro > 0 ? (
          <g opacity={outro}>
            <Write f={f} text="swarmwire" start={SUMMARY.outro + 5} dur={30} x={960} y={470} textAnchor="middle" fill={C.white} fontFamily={SERIF} fontSize={120} />
            <text x={960} y={545} textAnchor="middle" fill={C.greyA} fontFamily={SERIF} fontStyle="italic" fontSize={34} opacity={prog(f, SUMMARY.outro + 30, 20)}>Shared memory, attention and goals for agent swarms</text>
            <text x={960} y={605} textAnchor="middle" fill={C.savant} fontFamily={MONO} fontSize={20} opacity={prog(f, SUMMARY.outro + 45, 20)}>Powered by SubQ</text>
          </g>
        ) : null}

        <Caption f={f} />
      </svg>
    </AbsoluteFill>
  );
};
