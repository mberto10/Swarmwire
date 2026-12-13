import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { arcCtrl, lerp, lin, prog, qbez, window01, type Pt } from "./anim";
import { C, DIM, MONO, S, SERIF, T } from "./theme";
import {
  AGENTS, BEATS, CRITERIA, DELIVERIES, ENTRIES, EVIDENCE, EXTRA_STATUS, FRAME, GOAL, GOAL_TEXT, MET, ORCH, OUTRO, POPUPS, READS, ROUTES, ROWS,
  SAVANT_JOBS, SEGMENT, SLOT, SNAP, SNAP_CHECKS, SNAP_IN, critY, entry, landed, lbl, rowMid, rowTop, trayPos, who, type Delivery, type EntryDef, type Who,
} from "./script";

// ---------- focus: only the subject of the current beat is lit ----------

const lit = (f: number, regions: string[]) => {
  let sum = 0, w = 0;
  for (const b of BEATS) {
    const k = window01(f, b.from - 10, b.to + 10, 20);
    if (k <= 0) continue;
    sum += k * (b.focus.some((r) => regions.includes(r)) ? 1 : DIM);
    w += k;
  }
  return w > 0 ? sum / w : 1;
};

// ---------- primitives ----------

/** Text that fades in left to right. */
const Write: React.FC<{ f: number; text: string; start: number; dur?: number } & React.SVGProps<SVGTextElement>> = ({ f, text, start, dur = 24, ...props }) => {
  const n = Math.max(1, text.length);
  return (
    <text {...props} style={{ whiteSpace: "pre", ...(props.style ?? {}) }}>
      {[...text].map((ch, i) => (
        <tspan key={i} opacity={prog(f, start + (i / n) * dur * 0.7, dur * 0.3 + 1)}>{ch}</tspan>
      ))}
    </text>
  );
};

/** A panel whose outline is drawn on, then filled. */
export const Panel: React.FC<{ f: number; start: number; x: number; y: number; w: number; h: number; stroke: string; fill?: string }> = ({ f, start, x, y, w, h, stroke, fill = C.panel }) => {
  const p = prog(f, start, 30);
  if (p <= 0) return null;
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={S.r} fill={fill} opacity={prog(f, start + 15, 20)} />
      <rect x={x} y={y} width={w} height={h} rx={S.r} fill="none" stroke={stroke} strokeWidth={S.panel} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} />
    </>
  );
};

/** A dot travelling along an arc: something being sent. */
const Pulse: React.FC<{ f: number; a: Pt; b: Pt; t: number; dur?: number; fill: string; lift?: number }> = ({ f, a, b, t, dur = 22, fill, lift = 40 }) => {
  const p = lin(f, t, dur);
  if (p <= 0 || p >= 1) return null;
  const q = qbez(a, arcCtrl(a, b, lift), b, prog(f, t, dur));
  return <circle cx={q.x} cy={q.y} r={6} fill={fill} />;
};

/** A small card with an entry label, the unit that moves between parts. */
const Chip: React.FC<{ pos: Pt; n: number; stroke: string; dashed?: boolean; opacity?: number; suffix?: string }> = ({ pos, n, stroke, dashed, opacity = 1, suffix = "" }) => (
  <g transform={`translate(${pos.x},${pos.y})`} opacity={opacity}>
    <rect x={-32} y={-13} width={64} height={26} rx={S.rRow} fill={C.panel} stroke={stroke} strokeWidth={1.5} strokeDasharray={dashed ? "5 4" : undefined} />
    <text y={5} textAnchor="middle" fill={dashed ? stroke : C.text} fontFamily={MONO} fontSize={T.small}>{lbl(n)}{suffix}</text>
  </g>
);

const Popup: React.FC<(typeof POPUPS)[number] & { f: number }> = ({ f, a, b, x, y, w, title, c, lines }) => {
  const o = window01(f, a, b, 10);
  if (o <= 0) return null;
  const h = 46 + lines.length * 28;
  return (
    <g opacity={o}>
      <rect x={x} y={y} width={w} height={h} rx={S.r} fill="#17181d" stroke={c} strokeWidth={S.panel} />
      <text x={x + 20} y={y + 30} fill={c} fontFamily={MONO} fontSize={T.small}>{title}</text>
      {lines.map((l, i) => (
        <text key={i} x={x + 20} y={y + 62 + i * 28} fill={l.italic ? C.muted : C.text} fontFamily={SERIF} fontStyle={l.italic ? "italic" : undefined} fontSize={T.body}>{l.text}</text>
      ))}
    </g>
  );
};

const Caption: React.FC<{ f: number }> = ({ f }) => {
  const b = BEATS.find((x) => f >= x.from && f < x.to);
  if (!b) return null;
  const o = window01(f, b.from, b.to, 10);
  const prev = BEATS[BEATS.indexOf(b) - 1];
  const stepO = prev && prev.step === b.step ? 1 : o;
  return (
    <g>
      {b.step ? <text x={960} y={1012} textAnchor="middle" fill={C.muted} opacity={stepO} fontFamily={MONO} fontSize={T.small} letterSpacing={2}>{b.step.toUpperCase()}</text> : null}
      <text x={960} y={1052} textAnchor="middle" fill={C.white} opacity={o} fontFamily={SERIF} fontSize={T.caption}>{b.text}</text>
    </g>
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

/** What an agent is doing at this frame: a tool call (active) or a resting state. */
const statusOf = (id: string, f: number): string => {
  const ev: { t: number; text: string }[] = [];
  const rest = id === "orch" ? "watching the goal" : "working";
  for (const e of ENTRIES.filter((x) => x.by === id)) ev.push({ t: e.t - 45, text: call(e) }, { t: landed(e) + 15, text: rest });
  for (const r of READS.filter((x) => x.who === id)) ev.push({ t: r.t - 14, text: "board_inbox()" }, { t: r.t + 30, text: rest });
  for (const s of EXTRA_STATUS.filter((x) => x.who === id)) ev.push({ ...s, text: s.text.replace(/…$/, "") });
  ev.sort((a, b) => a.t - b.t);
  let now = "";
  for (const e of ev) if (e.t <= f) now = e.text;
  return now;
};

const readOf = (d: Delivery) => READS.filter((r) => r.who === d.to && r.t >= d.t).sort((a, b) => a.t - b.t)[0];
const roleOf = (d: Delivery) => (d.from === "snap" ? C.snap : d.from === "savant" ? C.savant : C.goal);

// ---------- the parts ----------

const Person: React.FC<{ f: number; p: Who; lead?: boolean }> = ({ f, p, lead }) => {
  const o = prog(f, p.appear, 20);
  if (o <= 0) return null;
  const focus = ENTRIES.find((e) => e.by === p.id && e.kind === "focus");
  const status = statusOf(p.id, f);
  const calling = status.includes("(");
  const r = lead ? 36 : 30;
  return (
    <g opacity={o * lit(f, lead ? ["orch"] : ["agents", p.id])}>
      <circle cx={p.x} cy={p.y} r={r} fill={C.panel} stroke={calling ? C.white : C.muted} strokeWidth={S.panel} />
      {/* a quiet activity mark: lit only while a tool call is in flight */}
      {calling ? <circle cx={p.x} cy={p.y} r={r + 7} fill="none" stroke={C.white} strokeWidth={1} opacity={0.35} /> : null}
      <text x={p.x} y={p.y + 5} textAnchor="middle" fill={C.text} fontFamily={MONO} fontSize={T.label}>{lead ? "Or" : p.name.replace("Agent ", "A")}</text>
      <text x={p.x + 52} y={p.y - 10} fill={C.white} fontFamily={MONO} fontSize={T.label}>{p.name}<tspan fill={C.muted}>{`  ${p.model}`}</tspan></text>
      {focus && !lead ? <text x={p.x + 52} y={p.y + 14} fill={C.muted} opacity={prog(f, focus.t, 15)} fontFamily={SERIF} fontStyle="italic" fontSize={T.label}>“{focus.text}”</text> : null}
      {lead ? <text x={p.x + 52} y={p.y + 14} fill={C.muted} fontFamily={SERIF} fontStyle="italic" fontSize={T.label}>sets and steers the goal</text> : null}
      {status ? <text x={p.x + 52} y={p.y + 38} fill={calling ? C.white : C.faint} fontFamily={MONO} fontSize={T.small}>{calling ? "▸ " : ""}{status}</text> : null}
      {p.late ? <text x={p.x} y={p.y + 52} textAnchor="middle" fill={C.muted} fontFamily={MONO} fontSize={T.small} opacity={window01(f, p.appear, 3200)}>new</text> : null}
    </g>
  );
};

const Tray: React.FC<{ f: number; p: Who }> = ({ f, p }) => {
  const o = prog(f, Math.max(p.appear + 10, 700), 20);
  if (o <= 0) return null;
  const { x, y } = trayPos(p.id);
  const waiting = DELIVERIES.filter((d) => d.to === p.id && f >= d.t && !(readOf(d) && f >= readOf(d)!.t));
  return (
    <g opacity={o * lit(f, ["inbox", `inbox:${p.id}`])}>
      <path d={`M ${x - 42} ${y - 16} L ${x - 42} ${y + 20} L ${x + 42} ${y + 20} L ${x + 42} ${y - 16}`} fill="none" stroke={waiting.length ? C.snap : C.muted} strokeWidth={S.panel} />
      {waiting.slice(-3).map((d, i) => <Chip key={`${d.n}-${i}`} pos={{ x, y: y + 6 - i * 8 }} n={d.n} stroke={roleOf(d)} />)}
      <text x={x} y={y + 42} textAnchor="middle" fill={C.faint} fontFamily={MONO} fontSize={T.small}>inbox</text>
    </g>
  );
};

/** A delivery on its way to an inbox, and later, when pulled, from the inbox to its agent. */
const DeliveryFlight: React.FC<{ f: number; d: Delivery }> = ({ f, d }) => {
  const dur = 24;
  const raw = lin(f, d.t - dur, dur);
  if (raw > 0 && raw < 1) {
    const a = d.from === "snap" ? { x: SNAP.x + SNAP.w, y: Math.min(SNAP.y + SNAP.h - 40, Math.max(SNAP.y + 40, trayPos(d.to).y)) } : d.from === "savant" ? { x: SLOT.x + SLOT.w, y: SLOT.y + 44 } : { x: ROWS.x + ROWS.w, y: rowMid(d.n).y };
    const b = trayPos(d.to);
    return <Chip pos={qbez(a, arcCtrl(a, b, d.from === "snap" ? 10 : 60), b, prog(f, d.t - dur, dur))} n={d.n} stroke={roleOf(d)} />;
  }
  const r = readOf(d);
  if (r) {
    const rp = lin(f, r.t, 16);
    if (rp > 0 && rp < 1) {
      const a = trayPos(d.to);
      return <Chip pos={{ x: lerp(a.x, who(d.to).x - 30, prog(f, r.t, 16)), y: a.y }} n={d.n} stroke={roleOf(d)} opacity={1 - lin(rp, 0.6, 0.4)} />;
    }
  }
  return null;
};

/** One entry of the logbook. Its outline shows which role is looking at it. */
const Row: React.FC<{ f: number; e: EntryDef; hi: string | null }> = ({ f, e, hi }) => {
  const at = landed(e);
  const fly = e.fly ?? 30;
  const p = prog(f, e.t, fly);
  if (p <= 0) return null;
  const dest = { x: ROWS.x, y: rowTop(e.n) };
  const from = { x: who(e.by).x - 70 - ROWS.w * 0.5, y: who(e.by).y - 16 };
  const pos = f >= at ? dest : qbez(from, { x: (from.x + dest.x) / 2, y: Math.min(from.y, dest.y) - 60 }, dest, p);
  const s = f >= at ? 1 : lerp(0.5, 1, p);
  const fresh = 1 - prog(f, at, 40); // a just-written row is briefly brighter
  const goalKind = e.kind === "goal" || e.kind === "goal-met";
  return (
    <g transform={`translate(${pos.x},${pos.y}) scale(${s})`}>
      <rect width={ROWS.w} height={ROWS.h} rx={S.rRow} fill={C.row} stroke={hi ?? (fresh > 0 ? C.white : C.line)} strokeWidth={hi ? S.hi : S.row} strokeOpacity={hi ? 1 : 0.4 + 0.6 * fresh} />
      <text x={12} y={21} fill={C.white} fontFamily={MONO} fontSize={T.small}>{lbl(e.n)}</text>
      <text x={58} y={21} fill={C.muted} fontFamily={MONO} fontSize={T.small}>{e.by === "orch" ? "Orchestrator" : who(e.by).name}</text>
      <text x={170} y={21} fill={goalKind ? C.goal : C.faint} fontFamily={MONO} fontSize={T.small}>{e.kind}</text>
      <text x={252} y={22} fill={C.text} fontFamily={SERIF} fontSize={T.body - 1}>{e.text}</text>
    </g>
  );
};

/** The logbook, held as one cached SubQ Savant request: segments that never change, then the question last. */
const Logbook: React.FC<{ f: number; pointed: number[]; routing: number | null; sweepY: number | null; job: (typeof SAVANT_JOBS)[number] | undefined }> = ({ f, pointed, routing, sweepY, job }) => {
  const { x, y, w, h } = FRAME;
  if (f < 335) return null;
  const nLanded = ENTRIES.filter((e) => landed(e) <= f).length;
  const segs = Math.ceil(Math.max(1, nLanded) / SEGMENT);
  const jobO = job ? window01(f, job.start, job.end, 10) : 0;
  const logLit = lit(f, ["log"]);
  const slotLit = lit(f, ["slot"]);
  const evidenceRows = EVIDENCE.filter((e) => f >= e.t - 30 && f < e.t + 20).map((e) => e.n);
  return (
    <g>
      <g opacity={Math.max(logLit, slotLit)}>
        <Panel f={f} start={340} x={x} y={y} w={w} h={h} stroke={C.savant} fill="#0e1115" />
        <Write f={f} text="SubQ Savant" start={370} x={x} y={y - 18} fill={C.savant} fontFamily={MONO} fontSize={T.label} />
        <Write f={f} text="· the whole logbook is one cached request" start={385} x={x + 112} y={y - 18} fill={C.muted} fontFamily={MONO} fontSize={T.label} />
        <Write f={f} text="Logbook" start={360} x={x + 28} y={y + 50} fill={C.white} fontFamily={SERIF} fontSize={T.h} />
        <Write f={f} text="append-only · kept by code" start={380} x={x + w - 28} y={y + 48} textAnchor="end" fill={C.muted} fontFamily={MONO} fontSize={T.small} />
      </g>
      <g opacity={logLit}>
        {/* cached segments, in the gutter */}
        {Array.from({ length: f >= 600 ? segs : 0 }, (_, i) => {
          const first = i * SEGMENT + 1;
          const last = Math.min((i + 1) * SEGMENT, Math.max(nLanded, first));
          const full = nLanded >= (i + 1) * SEGMENT;
          const cp = full ? prog(f, landed(entry((i + 1) * SEGMENT)), 20) : 0;
          const y0 = rowTop(first), y1 = rowTop(last) + ROWS.h;
          const col = full ? C.savant : C.faint;
          return (
            <g key={i} opacity={prog(f, landed(entry(first)), 15)}>
              <line x1={100} y1={y0 + 2} x2={100} y2={y1 - 2} stroke={col} strokeWidth={2} strokeDasharray={full ? undefined : "3 4"} />
              <text x={110} y={(y0 + y1) / 2 + 4} fill={col} fontFamily={MONO} fontSize={T.small - 2} opacity={full ? cp : 1}>{full ? "cached" : "new"}</text>
            </g>
          );
        })}
        {sweepY !== null ? <rect x={ROWS.x - 4} y={sweepY - 24} width={ROWS.w + 8} height={48} rx={S.rRow} fill={C.savant} opacity={0.16} /> : null}
        {ENTRIES.map((e) => (
          <Row key={e.n} f={f} e={e} hi={pointed.includes(e.n) ? C.savant : routing === e.n ? C.snap : evidenceRows.includes(e.n) ? C.goal : null} />
        ))}
      </g>
      {/* the question: the last message of the request, never cached */}
      <g opacity={prog(f, 1160, 20) * slotLit}>
        <rect x={SLOT.x} y={SLOT.y} width={SLOT.w} height={SLOT.h} rx={S.r - 4} fill="none" stroke={C.savant} strokeWidth={S.row} strokeDasharray="5 5" opacity={0.5 + 0.5 * jobO} />
        <text x={SLOT.x + 16} y={SLOT.y + 24} fill={C.muted} fontFamily={MONO} fontSize={T.small}>last message · the question · never cached</text>
        {job ? (
          <g opacity={jobO}>
            <text x={SLOT.x + 16} y={SLOT.y + 52} fill={C.white} fontFamily={MONO} fontSize={T.small}>{job.q}</text>
            <text x={SLOT.x + 16} y={SLOT.y + 76} fontFamily={MONO} fontSize={T.small}>
              {f < job.outAt ? <tspan fill={C.muted}>Savant reads every entry, from cache</tspan> : <tspan fill={C.savant}>{job.out}</tspan>}
              {job.checkAt && f >= job.checkAt ? <tspan fill={C.text} opacity={prog(f, job.checkAt, 12)}>{`   · code: label${job.labels.length > 1 ? "s" : ""} exist ✓`}</tspan> : null}
            </text>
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
  return (
    <g opacity={lit(f, ["goal"])}>
      <Panel f={f} start={appear} x={x} y={y} w={w} h={h} stroke={reached > 0 ? C.goal : C.muted} />
      <g opacity={prog(f, appear + 20, 20)}>
        <text x={x + 24} y={y + 30} fill={C.goal} fontFamily={MONO} fontSize={T.small}>Goal state</text>
        <text x={x + w - 24} y={y + 30} textAnchor="end" fill={C.muted} fontFamily={MONO} fontSize={T.small}>goal.json · kept by code</text>
      </g>
      <Write f={f} text={GOAL_TEXT} start={560} x={x + 24} y={y + 74} fill={C.white} fontFamily={SERIF} fontSize={T.h} />
      {reached > 0 ? <text x={x + w - 24} y={y + 72} textAnchor="end" fill={C.goal} opacity={reached} fontFamily={MONO} fontSize={T.small}>reached</text> : null}
      {CRITERIA.map((text, i) => {
        const c = i + 1;
        const cy = critY(c);
        const met = MET.find((m) => m.crit === c);
        const mp = met ? prog(f, met.t, 14) : 0;
        const ev = EVIDENCE.filter((e) => e.crit === c && f >= e.t);
        const start = 590 + i * 14;
        return (
          <g key={c}>
            <g opacity={prog(f, start, 15)}>
              <rect x={x + 24} y={cy - 17} width={20} height={20} rx={4} fill={C.goal} fillOpacity={mp} stroke={mp > 0 ? C.goal : C.muted} strokeWidth={1.5} />
              {mp > 0 ? <path d={`M ${x + 29} ${cy - 7} L ${x + 33} ${cy - 3} L ${x + 40} ${cy - 12}`} fill="none" stroke={C.bg} strokeWidth={2.5} /> : null}
            </g>
            <Write f={f} text={text} start={start} x={x + 58} y={cy} fill={mp > 0 ? C.goal : C.text} fontFamily={SERIF} fontSize={T.body} />
            {met && mp > 0 ? (
              <g opacity={mp}>
                <rect x={x + w - 154} y={cy - 19} width={130} height={26} rx={S.rRow} fill={C.goal} fillOpacity={0.15} stroke={C.goal} strokeWidth={1.5} />
                <text x={x + w - 89} y={cy} textAnchor="middle" fill={C.goal} fontFamily={MONO} fontSize={T.small}>met · {lbl(met.n)}</text>
              </g>
            ) : (
              ev.map((e, k) => <Chip key={e.n} pos={{ x: x + w - 150 + k * 72, y: cy - 6 }} n={e.n} stroke={C.goal} dashed suffix="?" opacity={prog(f, e.t, 10)} />)
            )}
          </g>
        );
      })}
    </g>
  );
};

/** Proposed evidence on its way from Snap to the goal state. */
const EvidenceFlight: React.FC<{ f: number; crit: number; n: number; t: number }> = ({ f, crit, n, t }) => {
  const dur = 30;
  const raw = lin(f, t - dur, dur);
  if (raw <= 0 || raw >= 1) return null;
  const a = { x: SNAP.x + SNAP.w - 40, y: SNAP.y };
  const k = EVIDENCE.filter((e) => e.crit === crit && e.t < t).length;
  const b = { x: GOAL.x + GOAL.w - 150 + k * 72, y: critY(crit) - 6 };
  return <Chip pos={qbez(a, { x: a.x + 30, y: b.y + 40 }, b, prog(f, t - dur, dur))} n={n} stroke={C.goal} dashed suffix="?" />;
};

const Decision: React.FC<{ f: number; y: number; at: number; label: string; p: number | string | null; gate?: number; gateAt?: number; fast?: boolean }> = ({ f, y, at, label, p, gate, gateAt, fast }) => {
  const o = prog(f, at, fast ? 6 : 10);
  if (o <= 0) return null;
  const grow = prog(f, at + 2, fast ? 8 : 14);
  const num = typeof p === "number";
  const yes = num && p >= 0.5;
  const gp = gate !== undefined && gateAt !== undefined ? prog(f, gateAt, 12) : 0;
  const bx = SNAP.x + 190;
  return (
    <g opacity={o}>
      <text x={SNAP.x + 24} y={y} fill={yes ? C.white : C.muted} fontFamily={MONO} fontSize={T.small}>{label}</text>
      {num ? (
        <>
          <rect x={bx} y={y - 9} width={70} height={6} rx={3} fill={C.line} />
          <rect x={bx} y={y - 9} width={70 * p * grow} height={6} rx={3} fill={yes ? C.snap : C.faint} />
          <text x={bx + 80} y={y} fill={yes ? C.snap : C.faint} fontFamily={MONO} fontSize={T.small}>{(p * grow).toFixed(2).slice(1)}</text>
          {yes ? <text x={bx + 124} y={y} fill={C.snap} fontFamily={MONO} fontSize={T.small} opacity={grow}>yes</text> : null}
        </>
      ) : (
        <text x={bx} y={y} fill={C.faint} fontFamily={MONO} fontSize={T.small}>{p === null ? "writer" : `${p}`}</text>
      )}
      {gp > 0 ? <text x={bx} y={y + 18} fill={C.snap} opacity={gp} fontFamily={MONO} fontSize={T.small - 2}>2nd check {gate!.toFixed(2).slice(1)} ✓</text> : null}
    </g>
  );
};

const SnapBox: React.FC<{ f: number }> = ({ f }) => {
  const appear = 1170;
  if (f < appear) return null;
  const route = ROUTES.find((r) => f >= r.start && f < r.end);
  const check = SNAP_CHECKS.find((r) => f >= r.start && f < r.end);
  const idle = 1 - Math.max(0, ...[...ROUTES, ...SNAP_CHECKS].map((r) => window01(f, r.start - 12, r.end + 12, 12)));
  let body: React.ReactNode = null;
  if (route) {
    const e = entry(route.n);
    const readers = AGENTS.filter((a) => ENTRIES.some((x) => x.by === a.id && x.kind === "focus" && landed(x) <= route.start));
    const rows: { key: string; label: string; p: number | string | null; gate?: number }[] = [
      ...readers.map((a) => ({ key: a.id, label: `${a.name} needs it?`, p: a.id === e.by ? null : ((route.p[a.id] as number | undefined) ?? 0.05) })),
      { key: "q", label: "answers Q#06?", p: route.p.q, gate: route.gate.q },
      ...[1, 2, 3].map((c) => ({ key: `g${c}`, label: `shows goal ${c}?`, p: route.p[`g${c}`], gate: route.gate[`g${c}`] })),
    ];
    const gap = route.stagger ? 44 : 34;
    body = (
      <g opacity={1 - prog(f, route.end - 8, 8)}>
        <text x={SNAP.x + 24} y={SNAP.y + 88} fill={C.white} fontFamily={MONO} fontSize={T.small} opacity={prog(f, route.start, 10)}>
          {lbl(e.n)} · {rows.length} decisions · one request
        </text>
        {rows.map((r, i) => <Decision key={r.key} f={f} y={SNAP.y + 134 + i * gap} at={route.start + 12 + i * route.stagger} label={r.label} p={r.p} gate={r.gate} gateAt={route.gateAt} fast={route.stagger === 0} />)}
      </g>
    );
  } else if (check) {
    body = (
      <g opacity={window01(f, check.start, check.end, 8)}>
        <text x={SNAP.x + 24} y={SNAP.y + 88} fill={C.white} fontFamily={MONO} fontSize={T.small}>{check.header}</text>
        {check.rows.map((r, i) => <Decision key={i} f={f} y={SNAP.y + 134 + i * 40} at={check.start + 8 + i * 20} label={r.label} p={r.p} />)}
      </g>
    );
  }
  return (
    <g opacity={lit(f, ["snap"])}>
      <Panel f={f} start={appear} x={SNAP.x} y={SNAP.y} w={SNAP.w} h={SNAP.h} stroke={C.snap} />
      <Write f={f} text="Snap" start={appear + 10} x={SNAP.x + 24} y={SNAP.y + 48} fill={C.snap} fontFamily={SERIF} fontSize={T.h} />
      <Write f={f} text="SubQ decision model" start={appear + 20} x={SNAP.x + SNAP.w - 24} y={SNAP.y + 46} textAnchor="end" fill={C.muted} fontFamily={MONO} fontSize={T.small} />
      <g opacity={idle}>
        <Write f={f} text="Routes each new entry," start={appear + 25} x={SNAP.x + 24} y={SNAP.y + 100} fill={C.text} fontFamily={SERIF} fontSize={T.body} />
        <Write f={f} text="once, to the inboxes" start={appear + 31} x={SNAP.x + 24} y={SNAP.y + 128} fill={C.text} fontFamily={SERIF} fontSize={T.body} />
        <Write f={f} text="and the goal." start={appear + 37} x={SNAP.x + 24} y={SNAP.y + 156} fill={C.text} fontFamily={SERIF} fontSize={T.body} />
        <Write f={f} text="Checks what Savant names." start={appear + 43} x={SNAP.x + 24} y={SNAP.y + 196} fill={C.muted} fontFamily={SERIF} fontSize={T.body} />
      </g>
      {body}
    </g>
  );
};

// ---------- the scene ----------

export const Architecture: React.FC = () => {
  const f = useCurrentFrame();
  const outro = prog(f, OUTRO, 25);

  const job = SAVANT_JOBS.find((j) => f >= j.start && f < j.end);
  const sweepP = job ? lin(f, job.sweep[0], job.sweep[1] - job.sweep[0]) : 0;
  const lastLanded = Math.max(1, ...ENTRIES.filter((e) => landed(e) <= f).map((e) => e.n));
  const sweepY = job && sweepP > 0 && sweepP < 1 ? lerp(rowMid(1).y, rowMid(lastLanded).y, sweepP) : null;
  const pointed = job && f >= job.outAt ? job.labels : [];
  const route = ROUTES.find((r) => f >= r.start - 6 && f < r.end);
  const titleO = window01(f, 0, 158, 18);

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <svg viewBox="0 0 1920 1080" width={1920} height={1080}>
        {titleO > 0 ? (
          <g opacity={titleO}>
            <Write f={f} text="swarmwire" start={6} dur={30} x={960} y={480} textAnchor="middle" fill={C.white} fontFamily={SERIF} fontSize={T.title} />
            <Write f={f} text="Shared memory, attention and goals for agent swarms" start={36} dur={36} x={960} y={552} textAnchor="middle" fill={C.text} fontFamily={SERIF} fontStyle="italic" fontSize={T.subtitle} />
            <text x={960} y={612} textAnchor="middle" fill={C.muted} fontFamily={MONO} fontSize={T.label} opacity={prog(f, 76, 20)}>Powered by SubQ</text>
          </g>
        ) : null}

        <g opacity={1 - 0.94 * outro}>
          <Logbook f={f} pointed={pointed} routing={route ? route.n : null} sweepY={sweepY} job={job} />
          <GoalPanel f={f} />
          <SnapBox f={f} />
          <Person f={f} p={ORCH} lead />
          {AGENTS.map((a) => (
            <React.Fragment key={a.id}>
              <Tray f={f} p={a} />
              <Person f={f} p={a} />
            </React.Fragment>
          ))}

          {/* goal_set: from the orchestrator into the goal state */}
          {(() => {
            const p = lin(f, 500, 40);
            if (p <= 0 || p >= 1) return null;
            const pos = qbez({ x: ORCH.x + 60, y: ORCH.y }, { x: 1250, y: 30 }, { x: GOAL.x + 120, y: GOAL.y + 60 }, prog(f, 500, 40));
            return (
              <g transform={`translate(${pos.x},${pos.y})`} opacity={1 - lin(p, 0.75, 0.25)}>
                <rect x={-12} y={-19} width={150} height={28} rx={S.rRow} fill={C.panel} stroke={C.goal} strokeWidth={1.5} />
                <text x={2} y={0} fill={C.goal} fontFamily={MONO} fontSize={T.small}>goal_set(…)</text>
              </g>
            );
          })()}
          {ROUTES.map((r) => <Pulse key={r.n} f={f} a={{ x: ROWS.x + ROWS.w, y: rowMid(r.n).y }} b={SNAP_IN} t={r.start - 4} dur={r.stagger ? 24 : 12} fill={C.snap} lift={10} />)}
          <Pulse f={f} a={{ x: ORCH.x + 40, y: ORCH.y }} b={{ x: GOAL.x, y: GOAL.y + 120 }} t={2330} dur={16} fill={C.white} lift={20} />
          {MET.map((m) => <Pulse key={m.crit} f={f} a={{ x: ROWS.x + ROWS.w, y: rowMid(m.by).y }} b={{ x: GOAL.x + 34, y: critY(m.crit) - 7 }} t={m.t - 18} dur={18} fill={C.goal} lift={40} />)}
          <Pulse f={f} a={{ x: ORCH.x - 40, y: ORCH.y + 20 }} b={{ x: SLOT.x + SLOT.w, y: SLOT.y + 44 }} t={2400} dur={24} fill={C.white} lift={-80} />
          <Pulse f={f} a={{ x: who("a5").x - 34, y: who("a5").y }} b={{ x: SLOT.x + SLOT.w, y: SLOT.y + 44 }} t={3022} dur={22} fill={C.white} lift={10} />
          <Pulse f={f} a={{ x: who("a5").x - 34, y: who("a5").y }} b={{ x: SLOT.x + SLOT.w, y: SLOT.y + 44 }} t={3438} dur={22} fill={C.white} lift={10} />
          <Pulse f={f} a={{ x: SLOT.x + SLOT.w, y: SLOT.y + 60 }} b={{ x: SNAP.x, y: SNAP.y + 120 }} t={3175} dur={16} fill={C.savant} lift={30} />
          <Pulse f={f} a={{ x: SLOT.x + SLOT.w, y: SLOT.y + 60 }} b={{ x: SNAP.x, y: SNAP.y + 120 }} t={3540} dur={16} fill={C.savant} lift={30} />
          {EVIDENCE.map((e) => <EvidenceFlight key={`${e.crit}-${e.n}`} f={f} crit={e.crit} n={e.n} t={e.t} />)}
          {DELIVERIES.map((d, i) => <DeliveryFlight key={i} f={f} d={d} />)}
          {POPUPS.map((p, i) => <Popup key={i} f={f} {...p} />)}
        </g>

        {outro > 0 ? (
          <g opacity={outro}>
            <Write f={f} text="swarmwire" start={OUTRO + 5} dur={30} x={960} y={470} textAnchor="middle" fill={C.white} fontFamily={SERIF} fontSize={T.title} />
            <text x={960} y={542} textAnchor="middle" fill={C.text} fontFamily={SERIF} fontStyle="italic" fontSize={T.subtitle} opacity={prog(f, OUTRO + 30, 20)}>Shared memory, attention and goals for agent swarms</text>
            <text x={960} y={602} textAnchor="middle" fontFamily={MONO} fontSize={T.label} opacity={prog(f, OUTRO + 45, 20)}>
              <tspan fill={C.savant}>memory</tspan><tspan fill={C.muted}>{"  ·  "}</tspan><tspan fill={C.snap}>attention</tspan><tspan fill={C.muted}>{"  ·  "}</tspan><tspan fill={C.goal}>goals</tspan><tspan fill={C.muted}>{"      Powered by SubQ"}</tspan>
            </text>
          </g>
        ) : null}

        <Caption f={f} />
      </svg>
    </AbsoluteFill>
  );
};
