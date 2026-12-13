import React from "react";
import { AbsoluteFill, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Audio } from "@remotion/media";
import { Panel } from "../Architecture";
import { prog, lerp, qbez, arcCtrl, window01, type Pt } from "../anim";
import { C, SERIF, MONO, S } from "../theme";
import { FRAME, SNAP, GOAL, GOAL_TEXT, SLOT } from "../script";
import {
  at,
  cast,
  lead,
  assignments,
  entries,
  ref,
  visible,
  firstHidden,
  collapsed,
  rowNumber,
  record,
  checks,
  approvals,
  cues,
  id,
  stops,
  duration,
} from "./sequence";

// One camera and four visible inboxes. Only deliveries move across the diagram.
const origin = (i: number) => ({ x: 1552, y: 408 + 151 * (i - 1) });
const tray = (i: number) => ({ x: 1415, y: origin(i).y });
const stepY = (i: number) => 151 + 34.5 * (rowNumber(i) - 1);
const dim = 0.46;
const band = (f: number, a: number, b: number) => window01(f, a, b, 13);
const focus = (p: number) => lerp(dim, 1, p);
const mx = Math.max;
const trans = (x: number, y: number) => "translate(" + x + "," + y + ")";
const black = C.bg;

function Label({
  x = 0,
  y = 0,
  size = 24,
  color = C.text,
  mono = false,
  anchor = "start",
  children,
  opacity = 1,
  italic = false,
}: {
  x?: number;
  y?: number;
  size?: number;
  color?: string;
  mono?: boolean;
  anchor?: "middle" | "end" | "start";
  children: React.ReactNode;
  opacity?: number;
  italic?: boolean;
}) {
  return (
    <text
      x={x}
      y={y}
      fontFamily={mono ? MONO : SERIF}
      fontSize={size}
      fontStyle={italic ? "italic" : "normal"}
      fill={color}
      opacity={opacity}
      textAnchor={anchor}
    >
      {children}
    </text>
  );
}

function Token({
  p,
  n,
  color = C.snap,
  dotted = false,
  opacity = 1,
}: {
  p: Pt;
  n: number;
  color?: string;
  dotted?: boolean;
  opacity?: number;
}) {
  return (
    <g transform={trans(p.x, p.y)} opacity={opacity}>
      <rect
        x={-34}
        y={-17}
        width={68}
        height={34}
        rx={S.rRow}
        fill={C.panel}
        stroke={color}
        strokeWidth={S.panel}
        strokeDasharray={dotted ? "5 4" : undefined}
      />
      <Label mono size={21} color={color} y={7} anchor="middle">
        {id(n)}
      </Label>
    </g>
  );
}

// There is only one book. A read changes the final message in its existing slot.
function Request({ f }: { f: number }) {
  const ordinary = band(f, at.ask, stops.confirm + 15);
  const review = band(f, at.review, at.send + 7);
  const box = mx(ordinary, review);
  if (!box) return null;
  const asking = ordinary > 0;
  const result = asking ? at.answer : stops.pair;
  return (
    <g transform={trans(SLOT.x, SLOT.y - 6)} opacity={box}>
      <rect
        width={SLOT.w}
        height={100}
        rx={S.rRow}
        stroke={C.savant}
        fill="none"
        strokeDasharray="6 5"
        strokeWidth={1.6}
      />
      <Label x={20} y={36} size={26} color={C.white}>
        {asking
          ? "What’s left to do?"
          : "Check for conflicts and repeated work"}
      </Label>
      <Label
        x={20}
        y={76}
        size={24}
        color={C.savant}
        opacity={prog(f, result, 14)}
      >
        {asking
          ? id(ref.clock) +
            ", " +
            id(ref.rollout) +
            "   ·   One hour of monitoring remains."
          : id(ref.rollout) +
            " and " +
            id(ref.exception) +
            "   ·   Possible conflict"}
      </Label>
    </g>
  );
}

function LogRow({ f, n }: { f: number; n: number }) {
  const row = record(n),
    t = row.time;
  if (f < t) return null;
  // Every write appears in place. Only deliveries cross the diagram.
  const p = prog(f, t, 14);
  const ask = band(f, at.answer, stops.confirm + 75);
  const pair = band(f, stops.pair, stops.read + 50);
  const recall = n === ref.rollout || n === ref.exception ? pair : 0;
  const cited = mx(recall, n === ref.clock || n === ref.rollout ? ask : 0);
  const route =
    n === ref.finding
      ? band(f, at.find + 54, at.act + 12)
      : n === ref.question
        ? band(f, at.match + 66, at.act)
        : 0;
  const approved = approvals.find((a) => a.source === n);
  const marked = approved
    ? band(
        f,
        record(approved.signoff).time - 10,
        record(approved.signoff).time + 45,
      )
    : 0;
  const goal = row.kind === "goal" || row.kind === "goal-met";
  const selected = mx(cited, route, marked);
  // Let a result stay readable until the narration has finished explaining it.
  const holdUntil: Record<number, number> = {
    [ref.goal]: at.focus - 8,
    [ref.question]: at.find - 5,
    [ref.rollout]: at.ask - 9,
    [ref.exception]: at.review - 8,
    [ref.correction]: at.result + 5,
  };
  const fresh = 1 - prog(f, holdUntil[n] ?? t + 48, 24);
  const shade = mx(
    selected,
    fresh,
    band(f, at.focus, at.question) * 0.65,
    band(f, at.book, at.tools) * 0.95,
    band(f, at.cache, at.answer) * 0.84,
    band(f, at.review + 60, stops.pair + 6) * 0.76,
    band(f, at.result + 98, at.end + 36) * 0.62,
  );
  const accent =
    marked > 0.1
      ? C.goal
      : cited > 0.1
        ? C.savant
        : route > 0.1
          ? C.snap
          : C.muted;
  return (
    <g transform={trans(111, stepY(n))} opacity={p * focus(shade)}>
      <rect
        x={0}
        y={-15}
        width={752}
        height={31.5}
        rx={S.rRow}
        fill={C.row}
        stroke={accent}
        strokeWidth={selected > 0.1 ? S.hi : S.row}
        strokeOpacity={mx(0.19, fresh * 0.75, selected)}
      />
      <Label
        mono
        size={20}
        x={12}
        y={7}
        color={selected > 0.1 ? accent : C.white}
      >
        {id(n)}
      </Label>
      <Label mono size={18} x={76} y={7} color={goal ? C.goal : C.muted}>
        {row.writer}
      </Label>
      <Label x={157} y={8} size={24} color={C.white}>
        {row.text}
      </Label>
    </g>
  );
}

function Logbook({ f }: { f: number }) {
  if (f < stops.logbook) return null;
  const b = FRAME;
  const read = mx(
    band(f, at.ask, stops.confirm + 90),
    band(f, at.review, at.send + 36),
  );
  const live = mx(
    read,
    band(f, stops.logbook, at.goal + 5),
    band(f, at.focus - 12, at.route + 5),
    band(f, at.end - 12, at.end + 50),
  );
  const sealed = prog(f, at.cache + 26, 19);
  const last = entries.filter((e) => e.time + 14 < f).length;
  return (
    <>
      <g opacity={focus(mx(0.17, live))}>
        <Panel
          f={f}
          start={stops.logbook}
          x={b.x}
          y={b.y}
          w={b.w}
          h={b.h}
          stroke={C.savant}
          fill="#0e1115"
        />
        <Label
          x={b.x + 32}
          y={b.y + 49}
          size={38}
          color={C.white}
          opacity={prog(f, stops.logbook + 17, 15)}
        >
          Logbook
        </Label>
        <Label
          x={b.x + b.w - 25}
          y={b.y + 45}
          anchor="end"
          mono
          size={24}
          color={C.savant}
          opacity={prog(f, stops.logbook + 17, 15)}
        >
          SubQ Savant
        </Label>
      </g>
      <g
        transform={trans(111, stepY(firstHidden))}
        opacity={prog(f, record(firstHidden).time, 15)}
      >
        <Label x={13} y={5} size={22} mono color={C.muted}>
          ···
        </Label>
        <Label x={157} y={7} size={22} italic color={C.muted}>
          {collapsed} other agents record their focus
        </Label>
      </g>
      {visible.map(({ n }) => (
        <LogRow key={n} f={f} n={n} />
      ))}
      <g opacity={sealed * mx(0.25, read)}>
        <line
          x1={91}
          x2={91}
          y1={stepY(1) - 13}
          y2={stepY(ref.sealed) + 14}
          stroke={C.savant}
          strokeWidth={3}
        />
        <line
          x1={91}
          x2={91}
          y1={stepY(ref.sealed + 1) - 13}
          y2={stepY(mx(ref.rollout, last)) + 14}
          stroke={C.muted}
          strokeWidth={2}
          strokeDasharray="5 6"
        />
        <Label
          x={b.x + b.w - 26}
          anchor="end"
          y={b.y - 16}
          size={19}
          mono
          opacity={band(f, at.cache + 40, at.proof + 8)}
          color={C.savant}
        >
          {id(ref.goal)} – {id(ref.sealed)} · reusable prefix
        </Label>
      </g>
      <Request f={f} />
    </>
  );
}

function GoalState({ f }: { f: number }) {
  if (f < stops.goalState) return null;
  const g = GOAL;
  const active = mx(
    band(f, stops.goalState, at.focus),
    band(f, at.act + 71, at.ask),
    band(f, at.answer, at.miss + 30),
    band(f, at.send + 56, at.end + 32),
  );
  return (
    <g opacity={focus(0.3 + 0.7 * active)}>
      <Panel
        f={f}
        start={stops.goalState}
        x={g.x}
        y={g.y + 20}
        w={g.w}
        h={g.h + 18}
        stroke={f >= record(ref.finish).time + 13 ? C.goal : C.muted}
      />
      <g
        transform={trans(g.x + 26, g.y + 20)}
        opacity={prog(f, stops.goalState + 17, 15)}
      >
        <Label y={46} size={35} color={C.white}>
          Goal state
        </Label>
        <Label
          y={90}
          size={32}
          color={C.goal}
          opacity={prog(f, at.goal + 41, 17)}
        >
          {GOAL_TEXT}
        </Label>
        {checks.map((label, i) => {
          const { source, signoff } = approvals[i];
          const confirmed = prog(f, record(signoff).time + 5, 12);
          const proposal = prog(f, record(source).time + 29, 13);
          const y = 137 + 51 * i;
          return (
            <g
              key={label}
              transform={trans(0, y)}
              opacity={prog(f, at.state + 6 + 7 * i, 14)}
            >
              <rect
                y={-20}
                width={24}
                height={24}
                rx={4}
                fill={C.goal}
                fillOpacity={confirmed}
                stroke={confirmed > 0.5 ? C.goal : C.muted}
                strokeWidth={2}
              />
              <path
                d="M5 -8 l5 5 l10 -12"
                stroke={black}
                fill="none"
                strokeWidth={3}
                opacity={confirmed}
              />
              <Label
                x={42}
                size={26}
                color={confirmed > 0.5 ? C.goal : C.white}
              >
                {label}
              </Label>
              {proposal > 0 ? (
                <Token
                  p={{ x: 455, y: -9 }}
                  color={C.goal}
                  opacity={proposal}
                  n={source}
                  dotted={confirmed < 0.5}
                />
              ) : null}
            </g>
          );
        })}
      </g>
    </g>
  );
}

// In the original decision panel, replace the fast-moving score readouts
// with the outcomes that actually explain this particular delivery.
function Snap({ f }: { f: number }) {
  if (f < stops.router) return null;
  const first = band(f, at.route - 14, at.act + 10);
  const verify = band(f, stops.check, at.resume + 14);
  const evidence = band(f, at.act + 67, at.ask);
  const last = band(f, at.result + 20, at.end);
  const highlighting = mx(
    first,
    verify,
    evidence,
    last,
    band(f, stops.router, at.goal),
  );
  const x = SNAP.x,
    y = SNAP.y + 20,
    w = SNAP.w;
  return (
    <g opacity={focus(highlighting)}>
      <Panel
        f={f}
        start={stops.router}
        x={x}
        y={y}
        w={w}
        h={SNAP.h - 20}
        stroke={C.snap}
      />
      <g transform={trans(x + 25, y)} opacity={prog(f, stops.router + 17, 15)}>
        <Label y={53} size={36} color={C.white}>
          Router
        </Label>
        <Label x={296} y={50} size={22} color={C.snap} anchor="end" mono>
          SubQ Snap
        </Label>
        <g opacity={first}>
          <Label y={119} size={25} mono color={C.white}>
            {id(ref.finding)}
          </Label>
          <g opacity={prog(f, at.match + 29, 16)}>
            <Label y={189} size={26} color={C.white}>
              Agent 4
            </Label>
            <Label x={296} y={189} anchor="end" mono size={22} color={C.snap}>
              yes
            </Label>
            <Label y={234} size={25} color={C.muted}>
              {assignments.length - 2} others
            </Label>
            <Label x={296} y={234} anchor="end" mono size={21} color={C.muted}>
              no
            </Label>
          </g>
          <g opacity={prog(f, at.match + 81, 16)}>
            <Label y={313} size={25}>
              Question {id(ref.question)}
            </Label>
            <Label x={296} y={313} anchor="end" size={21} color={C.snap} mono>
              match
            </Label>
            <Label
              y={359}
              size={21}
              color={C.snap}
              mono
              opacity={prog(f, stops.confirmedAnswer, 15)}
            >
              Second check ✓
            </Label>
          </g>
          <g opacity={prog(f, at.match + 118, 14)}>
            <Label y={447} size={25}>
              Goal evidence
            </Label>
            <Label x={296} y={447} anchor="end" size={21} mono color={C.muted}>
              none
            </Label>
          </g>
        </g>
        {evidence || last ? (
          <g opacity={mx(evidence, last)}>
            <Label y={136} size={26} color={C.white}>
              Possible evidence
            </Label>
            {(last ? [ref.errors] : [ref.clock, ref.rollout]).map((n, i) => (
              <g key={n} opacity={prog(f, record(n).time + 14, 11)}>
                <Label y={201 + i * 62} mono size={23} color={C.snap}>
                  {id(n)}
                </Label>
                <Label y={201 + i * 62} size={24} x={82}>
                  {n === ref.clock
                    ? "Clock"
                    : n === ref.rollout
                      ? "Pool limit"
                      : "Error rate"}
                </Label>
              </g>
            ))}
          </g>
        ) : null}
        <g opacity={verify}>
          <Label y={119} size={25} color={C.white}>
            {id(ref.rollout)} · 32 on every server
          </Label>
          <Label y={163} size={25} color={C.white}>
            {id(ref.exception)} · 5 on api-3
          </Label>
          <Label
            y={275}
            size={27}
            color={C.snap}
            opacity={prog(f, stops.verified, 13)}
          >
            Conflict verified
          </Label>
          <Label y={341} size={25} opacity={prog(f, at.send, 15)}>
            Agent 2 wrote {id(ref.rollout)}
          </Label>
        </g>
      </g>
    </g>
  );
}

function Orchestrator({ f }: { f: number }) {
  const detail =
    f >= at.goal && f < at.focus
      ? "goal_set()"
      : f >= at.ask && f < stops.confirm
        ? "ledger_ask()"
        : (f >= stops.confirm && f < at.pause) || f >= at.result + 51
          ? "goal_met()"
          : f >= at.review && f < at.send
            ? "board_review()"
            : lead.model;
  const lit = mx(
    band(f, at.scale + 5, at.focus + 10),
    band(f, at.ask - 20, at.pause + 4),
    band(f, at.review - 20, at.pair + 10),
    band(f, at.result + 45, at.end + 20),
  );
  return (
    <g
      opacity={prog(f, at.scale + 5, 20) * focus(lit)}
      transform={trans(lead.x, lead.y + 22)}
    >
      <circle r={37} fill={C.panel} stroke={C.muted} strokeWidth={2} />
      <Label y={6} size={18} anchor="middle" mono>
        Lead
      </Label>
      <Label x={57} y={-3} size={32} color={C.white}>
        Orchestrator
      </Label>
      <Label x={57} y={34} size={21} color={C.muted} mono>
        {detail}
      </Label>
    </g>
  );
}

function Worker({ f, i }: { f: number; i: number }) {
  const p = origin(i),
    box = tray(i),
    person = cast[i - 1];
  const gone = i === 2 ? band(f, stops.offline - 10, stops.back + 7) : 0;
  const agent4 = mx(
    band(f, at.question - 10, at.find + 8),
    band(f, at.match - 16, at.pool + 14),
    band(f, at.result - 7, at.end + 8),
  );
  const agent2 = mx(
    band(f, at.pool - 23, at.ask + 3),
    band(f, at.pause - 11, at.miss),
    band(f, at.send - 10, at.result + 16),
  );
  const lit = mx(
    band(f, 0, at.goal + 5),
    band(f, at.focus - 12, at.book + 5),
    i === 4
      ? agent4
      : i === 2
        ? agent2
        : i === 1
          ? band(f, at.find - 12, at.route)
          : band(f, at.miss - 12, at.review),
    band(f, at.end - 12, at.end + 55),
  );
  const active =
    (i === 4 && f >= stops.route && f < stops.firstRead + 16) ||
    (i === 2 && f >= stops.delivery && f < stops.read + 16);
  const status = (() => {
    if (i === 2 && f >= stops.offline && f < stops.back) return "Session ended";
    if (i === 2 && f >= stops.back && f < record(ref.correction).time)
      return f < stops.read ? "goal_get()" : "board_inbox()";
    if (i === 2 && f >= record(ref.correction).time) return "api-3 fixed";
    if (i === 4 && f >= stops.route + 9 && f < stops.firstRead + 18)
      return "board_inbox()";
    if (i === 4 && f >= at.act && f < at.pool)
      return f < record(ref.clock).time ? "Syncing clock" : "Alarm cleared";
    if (i === 4 && f >= at.question && f < at.find) return "board_watch()";
    if (i === 1 && f >= at.find && f < at.route) return "ledger_append()";
    return f < record(i + 1).time ? person.model : assignments[i - 1];
  })();
  return (
    <g opacity={prog(f, 12 + 6 * i, 17)}>
      <g
        transform={trans(p.x, p.y)}
        opacity={mx(0.32, focus(lit) * (1 - 0.54 * gone))}
      >
        <circle r={35} stroke={C.muted} strokeWidth={S.panel} fill={C.panel} />
        <Label y={8} mono size={23} anchor="middle" color={C.white}>
          {"A" + i}
        </Label>
        <Label x={52} y={-5} size={30} color={C.white}>
          {person.name}
        </Label>
      </g>
      <Label
        x={p.x + 52}
        y={p.y + 31}
        size={status.endsWith("()") ? 19 : 24}
        color={gone > 0 || f < at.goal ? C.text : C.muted}
        opacity={focus(mx(lit, gone))}
        mono={status.endsWith("()")}
      >
        {status}
      </Label>
      <g
        transform={trans(box.x, box.y)}
        opacity={prog(f, stops.trays, 18) * (active ? 1 : focus(lit))}
      >
        <path
          d="M -81 -17 V 27 H 81 V -17"
          stroke={active ? C.snap : C.muted}
          strokeWidth={2}
          fill="none"
        />
      </g>
    </g>
  );
}

// Keep the original numbered delivery. The two labels travel together during
// shared review, even while the recipient's local session is closed.
function Delivery({
  f,
  i,
  labels,
  sent,
  opened,
}: {
  f: number;
  i: number;
  labels: number[];
  sent: number;
  opened: number;
}) {
  if (f < sent - 27 || f > opened + 17) return null;
  const box = tray(i);
  const p = prog(f, sent - 27, 27),
    pull = prog(f, opened, 17);
  const source = { x: SNAP.x + SNAP.w - 38, y: box.y };
  const current = qbez(source, arcCtrl(source, box, 7), box, p);
  return (
    <g opacity={prog(f, sent - 27, 8) * (1 - pull)}>
      {labels.map((n, j) => (
        <Token
          key={n}
          n={n}
          p={{
            x:
              current.x +
              (j - (labels.length - 1) / 2) * 74 +
              (labels.length > 1 ? 32 : 75) * pull,
            y: current.y + 1,
          }}
        />
      ))}
    </g>
  );
}

function BottomLine({ f }: { f: number }) {
  const cue = cues.find(([from, to]) => f >= from && f < to);
  if (!cue) return null;
  const tools = cue[0] === at.tools;
  return (
    <Label
      x={960}
      y={1035}
      anchor="middle"
      size={tools ? 31 : 40}
      mono={tools}
      color={C.white}
      opacity={window01(f, cue[0], cue[1], 8)}
    >
      {cue[2]}
    </Label>
  );
}

const Diagram = () => {
  const f = useCurrentFrame();
  const closing = prog(f, at.end, 13);
  const intro = 1 - prog(f, at.parts - 5, 18);
  return (
    <svg viewBox="0 0 1920 1080" width={1920} height={1080} fontFamily={SERIF}>
      {intro > 0 ? (
        <g opacity={intro}>
          <Label x={620} y={538} size={120} anchor="middle" color={C.white}>
            swarmwire
          </Label>
        </g>
      ) : null}
      <g opacity={1 - prog(f, at.end - 12, 12)}>
        <Logbook f={f} />
        <GoalState f={f} />
        <Orchestrator f={f} />
        <Snap f={f} />
        {cast.map((p, i) => (
          <Worker key={p.id} f={f} i={i + 1} />
        ))}
        <Label
          x={1415}
          y={370}
          color={C.white}
          anchor="middle"
          size={30}
          opacity={
            prog(f, stops.trays, 18) *
            focus(
              mx(
                band(f, stops.trays, at.goal),
                band(f, at.route, at.act + 20),
                band(f, at.send, at.result),
              ),
            )
          }
        >
          Inboxes
        </Label>
        <Delivery
          f={f}
          i={4}
          labels={[ref.finding]}
          sent={stops.route}
          opened={stops.firstRead}
        />
        <Delivery
          f={f}
          i={2}
          labels={[ref.rollout, ref.exception]}
          sent={stops.delivery}
          opened={stops.read}
        />
        <BottomLine f={f} />
      </g>
      {closing > 0 ? (
        <g opacity={closing}>
          <Label x={960} y={502} size={120} anchor="middle" color={C.white}>
            swarmwire
          </Label>
          <Label x={960} y={594} size={43} anchor="middle" italic>
            Persistent collective intelligence for long-running agent swarms.
          </Label>
        </g>
      ) : null}
    </svg>
  );
};

export function Overview() {
  return (
    <AbsoluteFill style={{ backgroundColor: black }}>
      <Sequence name="Swarmwire · four components" durationInFrames={duration}>
        <Diagram />
      </Sequence>
      <Audio name="English narration" src={staticFile("overview/voice.wav")} />
    </AbsoluteFill>
  );
}
