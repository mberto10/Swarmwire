import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { arcCtrl, bump, lerp, lin, prog, qbez, window01, type Pt } from "./anim";
import { C, MONO, SANS, SERIF } from "./theme";
import {
  AGENTS, CAPTIONS, CRITERIA, DELIVERIES, ENTRIES, EVIDENCE, GOAL, GOAL_TEXT, MET, ORCH, ROUTES, SAVANT, SAVANT_IN, SAVANT_JOBS,
  SNAP, SNAP_CHECKS, SNAP_IN, SUMMARY, TAPE, agentPos, color, critY, entry, landed, lbl, slot, trayPos, type EntryDef,
} from "./script";

// ---------- primitives ----------

/** Text that writes itself in, character by character (manim's Write, simplified). */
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

/** A rectangle whose outline is drawn on (manim's Create), then filled. */
const DrawRect: React.FC<{ f: number; start: number; dur?: number; x: number; y: number; w: number; h: number; stroke: string; fill?: string; rx?: number; sw?: number; dash?: string }> = ({ f, start, dur = 30, x, y, w, h, stroke, fill = "none", rx = 10, sw = 2.5, dash }) => {
  const p = prog(f, start, dur);
  if (p <= 0) return null;
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={rx} fill={fill} opacity={prog(f, start + dur * 0.6, dur * 0.6)} />
      {dash ? (
        <rect x={x} y={y} width={w} height={h} rx={rx} fill="none" stroke={stroke} strokeWidth={sw} strokeDasharray={dash} opacity={p} />
      ) : (
        <rect x={x} y={y} width={w} height={h} rx={rx} fill="none" stroke={stroke} strokeWidth={sw} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} />
      )}
    </>
  );
};

/** A wire between parts of the architecture, drawn on when first used. */
const Wire: React.FC<{ f: number; start: number; d: string; stroke: string; label?: string; lx?: number; ly?: number; dim?: number }> = ({ f, start, d, stroke, label, lx = 0, ly = 0, dim = 0.55 }) => {
  const p = prog(f, start, 25);
  if (p <= 0) return null;
  const settle = lerp(1, dim, prog(f, start + 60, 30));
  return (
    <g opacity={settle}>
      <path d={d} fill="none" stroke={stroke} strokeWidth={2.5} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} markerEnd={p > 0.95 ? `url(#arrow-${stroke.slice(1)})` : undefined} />
      {label ? <Write f={f} text={label} start={start + 10} dur={25} x={lx} y={ly} fill={stroke} fontFamily={MONO} fontSize={15} /> : null}
    </g>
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

// ---------- the parts ----------

const kindMark: Record<EntryDef["kind"], string> = { goal: "goal", focus: "focus", question: "?", action: "act", result: "result", "goal-met": "met" };

const Cell: React.FC<{ f: number; e: EntryDef; hi?: string }> = ({ f, e, hi }) => {
  const at = landed(e);
  const p = prog(f, at - 6, 10);
  if (p <= 0) return null;
  const s = slot(e.n);
  const c = color(e.writer);
  const ind = bump(f, at, 24) + (e.n === 10 ? bump(f, 1150, 36) : 0);
  return (
    <g opacity={p} transform={`translate(${s.x},${s.y}) scale(${1 + 0.15 * ind})`}>
      <rect x={-30} y={-35} width={60} height={70} rx={6} fill={c} fillOpacity={0.16} stroke={hi ?? c} strokeWidth={hi ? 4 : 2} />
      <text y={-14} textAnchor="middle" fill={C.white} fontFamily={MONO} fontSize={16}>{lbl(e.n)}</text>
      <text y={8} textAnchor="middle" fill={c} fontFamily={MONO} fontSize={12}>{kindMark[e.kind]}</text>
      <text y={27} textAnchor="middle" fill={C.grey} fontFamily={MONO} fontSize={12}>{e.writer}</text>
    </g>
  );
};

/** An entry on its way from its writer to the logbook: a card that shrinks into its cell. */
const Flight: React.FC<{ f: number; e: EntryDef }> = ({ f, e }) => {
  const fly = e.fly ?? 30;
  const raw = lin(f, e.t, fly);
  if (raw <= 0 || raw >= 1) return null;
  const p = prog(f, e.t, fly);
  const from = agentPos(e.writer);
  const a = { x: from.x + 60, y: from.y - 10 };
  const b = slot(e.n);
  const pos = qbez(a, { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 90 }, b, p);
  const text = `${e.writer} · ${e.kind}: ${e.text}`;
  const w0 = text.length * 9.6 + 28;
  const w = lerp(w0, 60, Math.pow(p, 1.4));
  const h = lerp(40, 70, p);
  const c = color(e.writer);
  const id = `clip-${e.n}`;
  return (
    <g>
      <clipPath id={id}><rect x={pos.x - w / 2} y={pos.y - h / 2} width={w} height={h} rx={6} /></clipPath>
      <rect x={pos.x - w / 2} y={pos.y - h / 2} width={w} height={h} rx={6} fill={C.panel} stroke={c} strokeWidth={2} />
      <text clipPath={`url(#${id})`} x={pos.x - w / 2 + 14} y={pos.y + 6} fill={C.white} opacity={1 - lin(p, 0.45, 0.3)} fontFamily={MONO} fontSize={16} style={{ whiteSpace: "pre" }}>{text}</text>
    </g>
  );
};

const Agent: React.FC<{ f: number; name: string; model: string; c: string; x: number; y: number; appear: number; late?: boolean; isLead?: boolean }> = ({ f, name, model, c, x, y, appear, late, isLead }) => {
  const p = prog(f, appear, 24);
  if (p <= 0) return null;
  const focus = ENTRIES.find((e) => e.writer === name && e.kind === "focus");
  const fp = focus ? prog(f, focus.t, 20) : 0;
  const ind = Math.max(...ENTRIES.filter((e) => e.writer === name).map((e) => bump(f, e.t - 8, 18)));
  return (
    <g opacity={p} transform={`translate(${x},${y}) scale(${(0.7 + 0.3 * p) * (1 + 0.08 * ind)})`}>
      <circle r={isLead ? 40 : 36} fill={c} fillOpacity={0.16} stroke={c} strokeWidth={3} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} />
      <text y={7} textAnchor="middle" fill={C.white} fontFamily={MONO} fontSize={20}>{name}</text>
      <text y={isLead ? 64 : 58} textAnchor="middle" fill={C.grey} fontFamily={SANS} fontSize={15}>{model}</text>
      {late ? <text x={48} y={-34} textAnchor="start" fill={c} fontFamily={SERIF} fontStyle="italic" fontSize={16} opacity={window01(f, appear, 2400)}>joins late</text> : null}
      {focus ? <text y={80} textAnchor="middle" fill={c} opacity={fp} fontFamily={SERIF} fontStyle="italic" fontSize={15}>“{focus.text}”</text> : null}
    </g>
  );
};

const Tray: React.FC<{ f: number; name: string; appear: number }> = ({ f, name, appear }) => {
  const p = prog(f, Math.max(appear + 10, 560), 20);
  if (p <= 0) return null;
  const { x, y } = trayPos(name);
  const mine = DELIVERIES.filter((d) => d.to === name);
  const count = mine.filter((d) => f >= d.t).length;
  const ind = Math.max(0, ...mine.map((d) => bump(f, d.t, 18)));
  const c = color(name);
  return (
    <g opacity={p} transform={`translate(${x},${y}) scale(${1 + 0.2 * ind})`}>
      <path d="M -32 -12 L -32 18 L 32 18 L 32 -12" fill="none" stroke={c} strokeWidth={2.5} />
      <path d="M -32 4 L -12 4 L -8 10 L 8 10 L 12 4 L 32 4" fill="none" stroke={c} strokeWidth={1.5} opacity={0.7} />
      <text y={38} textAnchor="middle" fill={C.grey} fontFamily={MONO} fontSize={12}>inbox</text>
      {count > 0 ? (
        <g transform="translate(32,-16)">
          <circle r={12} fill={c} />
          <text y={5} textAnchor="middle" fill={C.bg} fontFamily={MONO} fontSize={14} fontWeight={700}>{count}</text>
        </g>
      ) : null}
    </g>
  );
};

/** A delivery on its way to an inbox: a small card with the entry's label. */
const DeliveryFlight: React.FC<{ f: number; n: number; to: string; t: number; from: "snap" | "savant" | "tape" }> = ({ f, n, to, t, from }) => {
  const dur = from === "tape" ? 26 : 30;
  const raw = lin(f, t - dur, dur);
  if (raw <= 0 || raw >= 1) return null;
  const a = from === "snap" ? { x: SNAP.x + 10, y: SNAP.y + 40 } : from === "savant" ? { x: SAVANT.x + 10, y: SAVANT.y + 40 } : slot(n);
  const b = trayPos(to);
  const pos = qbez(a, arcCtrl(a, b, from === "tape" ? 60 : 30), b, prog(f, t - dur, dur));
  const c = color(entry(n).writer);
  return (
    <g transform={`translate(${pos.x},${pos.y})`}>
      <rect x={-28} y={-15} width={56} height={30} rx={5} fill={C.panel} stroke={c} strokeWidth={2} />
      <text y={6} textAnchor="middle" fill={C.white} fontFamily={MONO} fontSize={15}>{lbl(n)}</text>
    </g>
  );
};

const GoalPanel: React.FC<{ f: number }> = ({ f }) => {
  const { x, y, w, h, appear } = GOAL;
  if (f < appear) return null;
  const reached = prog(f, MET[MET.length - 1].t + 5, 20);
  const metInd = Math.max(...MET.map((m) => bump(f, m.t, 28)));
  return (
    <g>
      <DrawRect f={f} start={appear} x={x} y={y} w={w} h={h} stroke={reached > 0 ? C.met : C.code} fill={C.panel} />
      <g opacity={prog(f, appear + 20, 20)}>
        <text x={x + 20} y={y + 28} fill={C.grey} fontFamily={MONO} fontSize={15}>goal state</text>
        <text x={x + w - 20} y={y + 28} textAnchor="end" fill={C.grey} fontFamily={MONO} fontSize={15}>goal.json · kept by code</text>
      </g>
      <Write f={f} text={GOAL_TEXT} start={390} dur={30} x={x + 20} y={y + 76} fill={C.white} fontFamily={SERIF} fontSize={34} />
      {reached > 0 ? <text x={x + w - 20} y={y + 76} textAnchor="end" fill={C.met} opacity={reached} fontFamily={SERIF} fontStyle="italic" fontSize={24} style={{ scale: `${1 + 0.1 * metInd}` }}>goal reached</text> : null}
      {CRITERIA.map((text, i) => {
        const c = i + 1;
        const cy = critY(c);
        const met = MET.find((m) => m.crit === c);
        const mp = met ? prog(f, met.t, 14) : 0;
        const ev = EVIDENCE.filter((e) => e.crit === c && f >= e.t);
        const start = 420 + i * 16;
        return (
          <g key={c}>
            <g opacity={prog(f, start, 15)}>
              <rect x={x + 22} y={cy - 18} width={22} height={22} rx={4} fill={C.met} fillOpacity={mp} stroke={mp > 0 ? C.met : C.greyA} strokeWidth={2} />
              {mp > 0 ? <path d={`M ${x + 27} ${cy - 7} L ${x + 32} ${cy - 2} L ${x + 40} ${cy - 13}`} fill="none" stroke={C.bg} strokeWidth={3} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - mp} /> : null}
              <text x={x + 54} y={cy} fill={C.greyA} fontFamily={MONO} fontSize={16}>{c}</text>
            </g>
            <Write f={f} text={text} start={start} dur={25} x={x + 76} y={cy} fill={mp > 0 ? C.met : C.white} fontFamily={SERIF} fontSize={22} />
            {met && mp > 0 ? (
              <g opacity={mp}>
                <rect x={x + w - 170} y={cy - 20} width={150} height={28} rx={5} fill={C.met} fillOpacity={0.2} stroke={C.met} strokeWidth={2} />
                <text x={x + w - 95} y={cy} textAnchor="middle" fill={C.met} fontFamily={MONO} fontSize={15}>met · {lbl(met.n)}</text>
              </g>
            ) : (
              ev.map((e, k) => (
                <g key={e.n} opacity={(1 - mp) * prog(f, e.t, 10)} transform={`translate(${x + w - 184 + k * 84},${cy - 6}) scale(${1 + 0.25 * bump(f, e.t, 20)})`}>
                  <rect x={-36} y={-14} width={72} height={28} rx={5} fill="none" stroke={C.proposed} strokeWidth={2} strokeDasharray="5 4" />
                  <text y={6} textAnchor="middle" fill={C.proposed} fontFamily={MONO} fontSize={15}>{lbl(e.n)}?</text>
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
  const dur = 34;
  const raw = lin(f, t - dur, dur);
  if (raw <= 0 || raw >= 1) return null;
  const a = { x: SNAP.x + SNAP.w - 40, y: SNAP.y };
  const k = EVIDENCE.filter((e) => e.crit === crit && e.t < t).length;
  const b = { x: GOAL.x + GOAL.w - 184 + k * 84, y: critY(crit) - 6 };
  const pos = qbez(a, { x: 1900, y: 380 }, b, prog(f, t - dur, dur));
  return (
    <g transform={`translate(${pos.x},${pos.y})`}>
      <rect x={-36} y={-14} width={72} height={28} rx={5} fill={C.panel} stroke={C.proposed} strokeWidth={2} strokeDasharray="5 4" />
      <text y={6} textAnchor="middle" fill={C.proposed} fontFamily={MONO} fontSize={15}>{lbl(n)}?</text>
    </g>
  );
};

const Logbook: React.FC<{ f: number; pointed: number[]; sweepX: number | null }> = ({ f, pointed, sweepX }) => {
  const { x, y, w, h, appear } = TAPE;
  if (f < appear) return null;
  const closed = prog(f, 2480, 20);
  return (
    <g>
      <Write f={f} text="logbook" start={appear} dur={20} x={x} y={y - 18} fill={C.white} fontFamily={SERIF} fontSize={30} />
      <Write f={f} text="append-only · kept by code · every entry comes back word for word" start={appear + 15} dur={30} x={x + 125} y={y - 20} fill={C.grey} fontFamily={MONO} fontSize={15} />
      <DrawRect f={f} start={appear} x={x} y={y} w={w} h={h} stroke={C.code} fill="#101014" rx={8} />
      {closed > 0 ? (
        <g opacity={closed}>
          <rect x={360} y={y} width={100} height={h} rx={8} fill="#151518" stroke={C.greyD} strokeWidth={2} strokeDasharray="6 5" />
          <text x={410} y={y + 40} textAnchor="middle" fill={C.grey} fontFamily={MONO} fontSize={13}>closed</text>
          <text x={410} y={y + 58} textAnchor="middle" fill={C.grey} fontFamily={MONO} fontSize={13}>volumes</text>
        </g>
      ) : null}
      {sweepX !== null ? <rect x={sweepX - 40} y={y - 6} width={80} height={h + 12} rx={8} fill={C.savant} opacity={0.22} /> : null}
      {ENTRIES.map((e) => <Cell key={e.n} f={f} e={e} hi={pointed.includes(e.n) ? C.savant : undefined} />)}
    </g>
  );
};

const ModelBox: React.FC<React.PropsWithChildren<{ f: number; box: typeof SAVANT; c: string; title: string; sub: string; appear: number; active: number }>> = ({ f, box, c, title, sub, appear, active, children }: React.PropsWithChildren<{ f: number; box: typeof SAVANT; c: string; title: string; sub: string; appear: number; active: number }>) => {
  if (f < appear) return null;
  return (
    <g>
      <rect x={box.x - 6} y={box.y - 6} width={box.w + 12} height={box.h + 12} rx={14} fill="none" stroke={c} strokeWidth={8} opacity={0.18 * active} />
      <DrawRect f={f} start={appear} x={box.x} y={box.y} w={box.w} h={box.h} stroke={c} fill={C.panel} rx={12} sw={3} />
      <Write f={f} text={title} start={appear + 10} dur={20} x={box.x + 24} y={box.y + 44} fill={c} fontFamily={SERIF} fontSize={34} />
      <Write f={f} text={sub} start={appear + 22} dur={25} x={box.x + box.w - 22} y={box.y + 42} fill={C.grey} fontFamily={MONO} fontSize={14} textAnchor="end" />
      {children}
    </g>
  );
};

const Row: React.FC<{ f: number; y: number; at: number; label: string; p: number | null; note?: string; gate?: number; gateAt?: number; fast?: boolean }> = ({ f, y, at, label, p, note, gate, gateAt, fast }) => {
  const o = prog(f, at, fast ? 6 : 10);
  if (o <= 0) return null;
  const grow = prog(f, at + 2, fast ? 8 : 14);
  const yes = p !== null && p >= 0.5;
  const x0 = SNAP.x + 24;
  const gp = gate !== undefined && gateAt !== undefined ? prog(f, gateAt, 12) : 0;
  return (
    <g opacity={o}>
      <text x={x0} y={y} fill={p === null ? C.grey : C.greyA} fontFamily={MONO} fontSize={15} style={{ whiteSpace: "pre" }}>{label}</text>
      {p !== null ? (
        <>
          <rect x={SNAP.x + 340} y={y - 11} width={130} height={10} rx={3} fill={C.greyD} />
          <rect x={SNAP.x + 340} y={y - 11} width={130 * p * grow} height={10} rx={3} fill={yes ? C.snap : C.grey} />
          <text x={SNAP.x + 480} y={y} fill={yes ? C.snap : C.grey} fontFamily={MONO} fontSize={15}>{(p * grow).toFixed(2).slice(1)}</text>
          <text x={SNAP.x + 530} y={y} fill={yes ? C.met : C.grey} fontFamily={MONO} fontSize={16} opacity={grow}>{yes ? "yes" : "no"}</text>
        </>
      ) : (
        <text x={SNAP.x + 340} y={y} fill={C.grey} fontFamily={MONO} fontSize={15}>{note ?? "writer, not asked"}</text>
      )}
      {gp > 0 ? (
        <g opacity={gp} transform={`translate(${SNAP.x + 596},${y - 6}) scale(${1 + 0.25 * bump(f, gateAt!, 18)})`}>
          <rect x={-34} y={-12} width={68} height={22} rx={4} fill={C.panel} stroke={C.met} strokeWidth={1.5} />
          <text y={5} textAnchor="middle" fill={C.met} fontFamily={MONO} fontSize={13}>2nd {gate!.toFixed(2).slice(1)}</text>
        </g>
      ) : null}
    </g>
  );
};

const SnapBody: React.FC<{ f: number }> = ({ f }) => {
  const route = ROUTES.find((r) => f >= r.start && f < r.end);
  const check = SNAP_CHECKS.find((r) => f >= r.start && f < r.end);
  const top = SNAP.y + 86;
  if (route) {
    const e = entry(route.n);
    const agents = AGENTS.filter((a) => ENTRIES.some((x) => x.writer === a.name && x.kind === "focus" && landed(x) <= route.start));
    const rows: { key: string; label: string; p: number | null; gate?: number }[] = [
      ...agents.map((a) => ({ key: a.name, label: `${a.name.padEnd(4)}would want it?`, p: a.name === e.writer ? null : route.p[a.name] ?? 0.05 })),
      { key: "q", label: "Q#06 does it answer it?", p: route.p.q, gate: route.gate.q },
      ...[1, 2, 3].map((c) => ({ key: `g${c}`, label: `goal ${c} shows it holds?`, p: route.p[`g${c}`], gate: route.gate[`g${c}`] })),
    ];
    const fade = 1 - prog(f, route.end - 8, 8);
    return (
      <g opacity={fade}>
        <text x={SNAP.x + 24} y={SNAP.y + 70} fill={C.white} fontFamily={MONO} fontSize={15} opacity={prog(f, route.start, 10)}>
          reading <tspan fill={color(e.writer)}>{lbl(e.n)}</tspan> · {rows.length} decisions, one request
        </text>
        {rows.map((r, i) => (
          <Row key={r.key} f={f} y={top + 12 + i * 21} at={route.start + 12 + i * route.stagger} label={r.label} p={r.p} gate={r.gate} gateAt={route.gateAt} fast={route.stagger === 0} />
        ))}
      </g>
    );
  }
  if (check) {
    const fade = window01(f, check.start, check.end, 8);
    return (
      <g opacity={fade}>
        <text x={SNAP.x + 24} y={SNAP.y + 70} fill={C.white} fontFamily={MONO} fontSize={15}>{check.header}</text>
        {check.rows.map((r, i) => (
          <Row key={i} f={f} y={top + 24 + i * 30} at={check.start + 8 + i * 25} label={r.label} p={r.p} note={"note" in r ? r.note : undefined} />
        ))}
      </g>
    );
  }
  const busy = [...ROUTES, ...SNAP_CHECKS].map((r) => window01(f, r.start - 12, r.end + 12, 12));
  const idle = 1 - Math.max(0, ...busy);
  const lines = ["Looks forward. Reads each new entry once.", "Answers yes/no with probabilities:", "128 decisions in one request.", "Also: checks every label Savant names,", "and scans closed volumes for recall."];
  return (
    <g opacity={Math.min(1, Math.max(0, idle))}>
      {lines.map((l, i) => <Write key={i} f={f} text={l} start={1010 + i * 8} dur={25} x={SNAP.x + 24} y={SNAP.y + 100 + i * 32} fill={i === 0 ? C.white : C.greyA} fontFamily={SERIF} fontSize={22} />)}
    </g>
  );
};

const SavantBody: React.FC<{ f: number }> = ({ f }) => {
  const job = SAVANT_JOBS.find((j) => f >= j.start && f < j.end);
  const landedCount = ENTRIES.filter((e) => landed(e) <= f).length;
  const sw = (SAVANT.w - 48) / 20;
  const strip = (
    <g>
      {Array.from({ length: landedCount }, (_, i) => (
        <rect key={i} x={SAVANT.x + 24 + i * sw} y={SAVANT.y + 222} width={sw - 4} height={22} rx={3} fill={C.savant} opacity={0.35} />
      ))}
      <text x={SAVANT.x + 24} y={SAVANT.y + 270} fill={C.grey} fontFamily={MONO} fontSize={13}>the open volume (up to 1M tokens), read from cache</text>
    </g>
  );
  if (job) {
    const fade = window01(f, job.start, job.end, 10);
    const sweep = lin(f, job.sweep[0], job.sweep[1] - job.sweep[0]);
    const op = prog(f, job.outAt, 14);
    const cp = prog(f, job.checkAt, 12);
    return (
      <g opacity={fade}>
        <text x={SAVANT.x + 24} y={SAVANT.y + 80} fill={C.white} fontFamily={MONO} fontSize={15}>{job.header}</text>
        <text x={SAVANT.x + 24} y={SAVANT.y + 112} fill={C.greyA} fontFamily={SERIF} fontSize={20} opacity={1 - op}>reading every entry, in one request…</text>
        {op > 0 ? (
          <g opacity={op}>
            <text x={SAVANT.x + 24} y={SAVANT.y + 112} fill={C.greyA} fontFamily={SERIF} fontSize={20}>answers with labels only:</text>
            <text x={SAVANT.x + 24} y={SAVANT.y + 160} fill={C.savant} fontFamily={MONO} fontSize={34}>→ {job.labels.map(lbl).join("  ")}</text>
          </g>
        ) : null}
        {cp > 0 ? <text x={SAVANT.x + 330} y={SAVANT.y + 160} fill={C.code} fontFamily={MONO} fontSize={16} opacity={cp}>code: label{job.labels.length > 1 ? "s" : ""} exist ✓</text> : null}
        {strip}
        {sweep > 0 && sweep < 1 ? <rect x={SAVANT.x + 24 + sweep * landedCount * sw - 10} y={SAVANT.y + 216} width={20} height={34} fill={C.savant} opacity={0.7} rx={3} /> : null}
      </g>
    );
  }
  const idle = prog(f, 1000, 1);
  const lines = ["Looks back. Holds the whole open volume", "in one cached request (4M-token window).", "Points to entries by label: recall, ask,", "and the look-back for a new focus."];
  return (
    <g opacity={idle}>
      {lines.map((l, i) => <Write key={i} f={f} text={l} start={1010 + i * 8} dur={25} x={SAVANT.x + 24} y={SAVANT.y + 100 + i * 30} fill={i === 0 ? C.white : C.greyA} fontFamily={SERIF} fontSize={22} />)}
      {strip}
    </g>
  );
};

const Popup: React.FC<{ f: number; a: number; b: number; x: number; y: number; w: number; title: string; c: string; lines: { text: string; c?: string; mono?: boolean }[] }> = ({ f, a, b, x, y, w, title, c, lines }) => {
  const o = window01(f, a, b, 10);
  if (o <= 0) return null;
  const h = 44 + lines.length * 30;
  return (
    <g opacity={o} transform={`translate(${x},${y + (1 - o) * 12})`}>
      <rect width={w} height={h} rx={10} fill="#18181e" stroke={c} strokeWidth={2.5} />
      <text x={18} y={30} fill={c} fontFamily={MONO} fontSize={15}>{title}</text>
      {lines.map((l, i) => (
        <text key={i} x={18} y={62 + i * 30} fill={l.c ?? C.white} fontFamily={l.mono === false ? SERIF : MONO} fontStyle={l.mono === false ? "italic" : undefined} fontSize={l.mono === false ? 18 : 17}>{l.text}</text>
      ))}
    </g>
  );
};

const Caption: React.FC<{ f: number }> = ({ f }) => {
  const cap = CAPTIONS.find(([a, b]) => f >= a && f < b);
  if (!cap) return null;
  return (
    <text x={960} y={1042} textAnchor="middle" fill={C.white} opacity={window01(f, cap[0], cap[1], 10)} fontFamily={SERIF} fontSize={28}>
      {cap[2]}
    </text>
  );
};

// ---------- the scene ----------

export const Architecture: React.FC = () => {
  const f = useCurrentFrame();

  // Emphasis in the closing summary: everything dims, then each part of the stack is lit in turn.
  const dimAll = prog(f, SUMMARY.start, 20) * (1 - prog(f, SUMMARY.outro, 1));
  const lit = (w: readonly [number, number]) => window01(f, w[0], w[1], 12);
  const emph = (w: readonly [number, number]) => 1 - 0.78 * dimAll * (1 - lit(w));
  const outro = prog(f, SUMMARY.outro, 25);

  const job = SAVANT_JOBS.find((j) => f >= j.start && f < j.end);
  const sweepP = job ? lin(f, job.sweep[0], job.sweep[1] - job.sweep[0]) : 0;
  const lastLanded = Math.max(1, ...ENTRIES.filter((e) => landed(e) <= f).map((e) => e.n));
  const sweepX = job && sweepP > 0 && sweepP < 1 ? lerp(slot(1).x, slot(lastLanded).x, sweepP) : null;
  const pointed = job && f >= job.outAt ? job.labels : [];

  const titleO = window01(f, 0, 128, 18);
  const routeActive = Math.max(0, ...ROUTES.map((r) => window01(f, r.start, r.end, 10)), ...SNAP_CHECKS.map((r) => window01(f, r.start, r.end, 10)));
  const savantActive = Math.max(0, ...SAVANT_JOBS.map((j) => window01(f, j.start, j.end, 10)));

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <svg viewBox="0 0 1920 1080" width={1920} height={1080}>
        <defs>
          {[C.snap, C.savant, C.code, C.proposed].map((c) => (
            <marker key={c} id={`arrow-${c.slice(1)}`} viewBox="0 0 10 10" refX={8} refY={5} markerWidth={7} markerHeight={7} orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill={c} />
            </marker>
          ))}
        </defs>

        {/* title */}
        {titleO > 0 ? (
          <g opacity={titleO}>
            <Write f={f} text="swarmwire" start={6} dur={36} x={960} y={500} textAnchor="middle" fill={C.white} fontFamily={SERIF} fontSize={110} />
            <Write f={f} text="how the logbook, the goal and the inboxes work together" start={40} dur={40} x={960} y={570} textAnchor="middle" fill={C.greyA} fontFamily={SERIF} fontStyle="italic" fontSize={32} />
          </g>
        ) : null}

        <g opacity={1 - 0.93 * outro}>
          {/* wires: each drawn when first used */}
          <g opacity={Math.min(emph(SUMMARY.snap), emph(SUMMARY.code))}>
            <Wire f={f} start={1150} d={`M ${SNAP_IN.x} ${TAPE.y + TAPE.h + 4} L ${SNAP_IN.x} ${SNAP_IN.y - 4}`} stroke={C.snap} label="each new entry, once" lx={SNAP_IN.x + 14} ly={590} />
            <Wire f={f} start={1455} d={`M ${SNAP.x + SNAP.w - 40} ${SNAP.y - 4} Q 1900 380 ${GOAL.x + GOAL.w + 6} ${GOAL.y + 150}`} stroke={C.proposed} label="proposed evidence" lx={1430} ly={330} />
          </g>
          <g opacity={Math.min(emph(SUMMARY.savant), emph(SUMMARY.code))}>
            <Wire f={f} start={1995} d={`M ${SAVANT_IN.x} ${TAPE.y + TAPE.h + 4} L ${SAVANT_IN.x} ${SAVANT_IN.y - 4}`} stroke={C.savant} label="whole open volume, from cache" lx={SAVANT_IN.x + 14} ly={590} />
          </g>

          {/* the code layer: goal state and logbook */}
          <g opacity={emph(SUMMARY.code)}>
            <GoalPanel f={f} />
            <Logbook f={f} pointed={pointed} sweepX={sweepX} />
          </g>

          {/* the two models */}
          <g opacity={emph(SUMMARY.savant)}>
            <ModelBox f={f} box={SAVANT} c={C.savant} title="SubQ Savant" sub="looks back" appear={990} active={savantActive + lit(SUMMARY.savant)}>
              <SavantBody f={f} />
            </ModelBox>
          </g>
          <g opacity={emph(SUMMARY.snap)}>
            <ModelBox f={f} box={SNAP} c={C.snap} title="Snap" sub="SubQ decision model · looks forward" appear={990} active={routeActive + lit(SUMMARY.snap)}>
              <SnapBody f={f} />
            </ModelBox>
          </g>

          {/* the agents */}
          <g opacity={emph(SUMMARY.agents)}>
            <Agent f={f} name={ORCH.name} model={ORCH.model} c={ORCH.color} x={ORCH.x} y={ORCH.y} appear={ORCH.appear} isLead />
            {AGENTS.map((a) => (
              <React.Fragment key={a.name}>
                <Agent f={f} name={a.name} model={a.model} c={a.color} x={a.x} y={a.y} appear={a.appear} late={a.late} />
                <Tray f={f} name={a.name} appear={a.appear} />
              </React.Fragment>
            ))}
          </g>

          {/* things in motion */}
          {/* goal.set: from the orchestrator into the goal state */}
          {(() => {
            const p = lin(f, 330, 50);
            if (p <= 0 || p >= 1) return null;
            const pos = qbez({ x: ORCH.x + 60, y: ORCH.y }, { x: 380, y: 60 }, { x: GOAL.x + 30, y: GOAL.y + 70 }, prog(f, 330, 50));
            return (
              <g transform={`translate(${pos.x},${pos.y})`} opacity={1 - lin(p, 0.8, 0.2)}>
                <rect x={-10} y={-20} width={250} height={36} rx={6} fill={C.panel} stroke={C.white} strokeWidth={2} />
                <text x={4} y={4} fill={C.white} fontFamily={MONO} fontSize={16}>goal.set(statement, criteria)</text>
              </g>
            );
          })()}
          {ENTRIES.map((e) => <Flight key={e.n} f={f} e={e} />)}
          {/* each new entry to Snap */}
          {ROUTES.map((r) => <Pulse key={r.n} f={f} a={{ x: slot(r.n).x, y: TAPE.y + TAPE.h }} b={SNAP_IN} t={r.start - 2} dur={r.stagger ? 26 : 14} fill={C.snap} lift={-20} />)}
          {/* goal-met entries also go to the goal state */}
          {ENTRIES.filter((e) => e.kind === "goal-met").map((e) => (
            <Pulse key={e.n} f={f} a={slot(e.n)} b={{ x: GOAL.x + 33, y: critY(Number(/\((\d),/.exec(e.text)![1])) - 7 }} t={landed(e) + 2} dur={22} fill={C.met} lift={20} />
          ))}
          {/* agents asking: look-back and recall go to Savant; Savant's labels go to Snap for the second check */}
          <Pulse f={f} a={agentPos("eli")} b={{ x: SAVANT.x, y: SAVANT.y + 120 }} t={1994} dur={22} fill={C.brown} lift={10} />
          <Pulse f={f} a={agentPos("eli")} b={{ x: SAVANT.x, y: SAVANT.y + 120 }} t={2412} dur={22} fill={C.brown} lift={10} />
          <Pulse f={f} a={{ x: SAVANT.x + SAVANT.w, y: SAVANT.y + 150 }} b={{ x: SNAP.x, y: SNAP.y + 150 }} t={2140} dur={18} fill={C.savant} lift={20} />
          <Pulse f={f} a={{ x: SAVANT.x + SAVANT.w, y: SAVANT.y + 150 }} b={{ x: SNAP.x, y: SNAP.y + 150 }} t={2470} dur={18} fill={C.savant} lift={20} />
          <Pulse f={f} a={{ x: SNAP.x + 40, y: SNAP.y }} b={{ x: 410, y: TAPE.y + TAPE.h }} t={2484} dur={28} fill={C.snap} lift={-60} />
          {EVIDENCE.map((e) => <EvidenceFlight key={`${e.crit}-${e.n}`} f={f} crit={e.crit} n={e.n} t={e.t} />)}
          {DELIVERIES.map((d, i) => <DeliveryFlight key={i} f={f} n={d.n} to={d.to} t={d.t} from={d.from} />)}

          {/* close-ups */}
          <Popup f={f} a={1562} b={1668} x={320} y={640} w={600} c={C.pink} title="dee's inbox" lines={[
            { text: "#10 · ana · result", c: C.red },
            { text: "db-2 clock is 39.6 s ahead" },
            { text: "may answer your question #06 (2nd check .95)", mono: false, c: C.greyA },
          ]} />
          <Popup f={f} a={2268} b={2388} x={320} y={760} w={600} c={C.brown} title="eli's inbox" lines={[
            { text: "#08 · ben · pool.conf sets max 5 connections", c: C.white },
            { text: "#14 · ben · Deployed: pool 50 + NTP sync", c: C.white },
            { text: "found by looking back, before eli joined", mono: false, c: C.greyA },
          ]} />
          <Popup f={f} a={2392} b={2560} x={320} y={950} w={560} c={C.brown} title={'eli · recall("Did anyone check the clock on db-2?")'} lines={[]} />
          <Popup f={f} a={2562} b={2730} x={320} y={760} w={600} c={C.brown} title="recall → 1 entry, word for word" lines={[
            { text: "#10 · ana · result · 10:42", c: C.red },
            { text: "db-2 clock is 39.6 s ahead" },
            { text: "no model wrote any part of this", mono: false, c: C.greyA },
          ]} />
        </g>

        {/* outro */}
        {outro > 0 ? (
          <g opacity={outro}>
            <Write f={f} text="swarmwire" start={SUMMARY.outro + 5} dur={30} x={960} y={470} textAnchor="middle" fill={C.white} fontFamily={SERIF} fontSize={110} />
            <text x={960} y={545} textAnchor="middle" fontFamily={SERIF} fontSize={30} opacity={prog(f, SUMMARY.outro + 30, 20)}>
              <tspan fill={C.code}>logbook</tspan><tspan fill={C.grey}> · </tspan><tspan fill={C.proposed}>goal</tspan><tspan fill={C.grey}> · </tspan><tspan fill={C.snap}>inboxes</tspan>
            </text>
            <text x={960} y={600} textAnchor="middle" fontFamily={MONO} fontSize={20} opacity={prog(f, SUMMARY.outro + 40, 20)}>
              <tspan fill={C.savant}>SubQ Savant</tspan><tspan fill={C.grey}> looks back · </tspan><tspan fill={C.snap}>Snap</tspan><tspan fill={C.grey}> looks forward</tspan>
            </text>
          </g>
        ) : null}

        <Caption f={f} />
      </svg>
    </AbsoluteFill>
  );
};
