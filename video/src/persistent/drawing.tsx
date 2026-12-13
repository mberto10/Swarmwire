import type { ReactNode } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { clamp01, lerp, smooth } from "../anim";
import { C, MONO, SERIF } from "../theme";

export const blue = C.savant,
  gold = C.snap,
  green = C.goal;
export const ink = "#F2F1ED",
  secondary = "#C5C6CC",
  muted = "#92979F",
  line = "#35383F",
  base = C.bg;
export const mix = lerp;
export const step = (s: number, a: number, b: number) =>
  clamp01((s - a) / (b - a));
export const ease = (s: number, a: number, b: number) => smooth(step(s, a, b));
export const hold = (s: number, a: number, b: number, r = 0.35) =>
  Math.min(ease(s, a, a + r), 1 - ease(s, b - r, b));
export const range = (n: number) => Array.from({ length: n }, (_, i) => i);
export const useSeconds = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return f / fps;
};
export const ref = (n: number) => "#" + String(n).padStart(2, "0");
export const move = (x: number, y: number, scale = 1) =>
  "translate(" + x + " " + y + ") scale(" + scale + ")";

export function Canvas({
  children,
  opacity = 1,
}: {
  children: ReactNode;
  opacity?: number;
}) {
  return (
    <svg
      style={{ position: "absolute", inset: 0, opacity, overflow: "hidden" }}
      viewBox="0 0 1920 1080"
      width={1920}
      height={1080}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

// The overview keeps the type and role colors of the original architecture film.
type TProps = {
  x?: number;
  y?: number;
  size: number;
  children: ReactNode;
  color?: string;
  mono?: boolean;
  anchor?: "middle" | "start" | "end";
  spacing?: number;
  opacity?: number;
  italic?: boolean;
};
export function T({
  x = 0,
  y = 0,
  size,
  children,
  color = ink,
  mono = false,
  anchor = "start",
  spacing,
  opacity = 1,
  italic,
}: TProps) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontSize={size}
      fontFamily={mono ? MONO : SERIF}
      fontStyle={italic ? "italic" : "normal"}
      fill={color}
      opacity={opacity}
      letterSpacing={spacing ?? (mono ? 0 : size * -0.025)}
    >
      {children}
    </text>
  );
}

export function Wire({
  d,
  color = line,
  p = 1,
  w = 2,
  dash = false,
}: {
  d: string;
  color?: string;
  p?: number;
  w?: number;
  dash?: boolean;
}) {
  if (p <= 0) return null;
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={w}
      strokeLinecap="round"
      strokeLinejoin="round"
      pathLength={1}
      strokeDasharray={dash ? ".015 .018" : "1 1"}
      strokeDashoffset={dash ? 0 : 1 - p}
    />
  );
}
export function Tick({
  x = 0,
  y = 0,
  r = 20,
  p,
  glow = 0,
}: {
  x?: number;
  y?: number;
  r?: number;
  p: number;
  glow?: number;
}) {
  return (
    <g transform={move(x, y, r / 20)}>
      {glow > 0 ? (
        <circle
          r={22 + 16 * glow}
          stroke={green}
          strokeWidth={2.2}
          opacity={1 - glow}
          fill="none"
        />
      ) : null}
      <circle
        r={20}
        stroke={p > 0.05 ? green : "#737982"}
        strokeWidth={2.7}
        fill="#121619"
      />
      <circle r={20} fill={green} opacity={p} />
      <Wire d="M-10 0 l7 7 14 -15" color="#0b1c13" w={4} p={p} />
    </g>
  );
}
export function Flag({
  x = 0,
  y = 0,
  k = 1,
}: {
  x?: number;
  y?: number;
  k?: number;
}) {
  return (
    <g transform={move(x, y, k)}>
      <path
        d="M-16 21V-22"
        fill="none"
        stroke={green}
        strokeLinecap="round"
        strokeWidth="4"
      />
      <path
        d="M-14 -20 C-1 -29 6 -11 22 -21 V4 C7 14 0 -3 -14 6 Z"
        fill={green}
      />
    </g>
  );
}
export function Person({
  name,
  accent = ink,
  lit = 0,
  r = 49,
}: {
  name: string;
  accent?: string;
  lit?: number;
  r?: number;
}) {
  return (
    <g>
      <circle r={r + 6} opacity={0.13 * lit} fill={accent} />
      <circle
        r={r}
        fill="#15171c"
        stroke={lit > 0.1 ? accent : "#7E8189"}
        strokeWidth={2.2 + lit}
      />
      <T size={r * 0.76} anchor="middle" mono color={accent} y={r * 0.255}>
        {name}
      </T>
    </g>
  );
}
export function Packet({
  n,
  x,
  y,
  k = 1,
  color = gold,
}: {
  n: number;
  x: number;
  y: number;
  k?: number;
  color?: string;
}) {
  return (
    <g transform={move(x, y, k)}>
      <rect
        x={-53}
        y={-28}
        width={106}
        height={56}
        rx={8}
        fill={color}
        stroke={color}
        strokeWidth={2}
      />
      <T anchor="middle" mono size={38} y={13} color={base}>
        {ref(n)}
      </T>
    </g>
  );
}
export function Tray({
  x,
  y,
  k = 1,
  color = gold,
}: {
  x: number;
  y: number;
  k?: number;
  color?: string;
}) {
  return (
    <path
      transform={move(x, y, k)}
      d="M-69 -8 V31 Q-69 37 -63 37 H63 Q69 37 69 31 V-8"
      stroke={color}
      strokeWidth="3"
      strokeLinejoin="round"
      strokeLinecap="round"
      fill="none"
    />
  );
}

// The three strands end in independent dots, as on the original diagram.
export function BrandMark({ p = 1 }: { p?: number }) {
  return (
    <g strokeLinecap="round">
      {[0, 1, 2].map((i) => {
        const h = (i - 1) * 21,
          end = [0, 21, -21][i];
        return (
          <g key={i}>
            <Wire
              d={"M-48 " + h + " C-5 " + h + ", 1 " + end + ", 48 " + end}
              p={p}
              w={5}
              color={blue}
            />
            <circle cx={-50} cy={h} r={5} fill={blue} />
            <circle cx={50} cy={end} r={5 * p} fill={blue} />
          </g>
        );
      })}
    </g>
  );
}
