import {
  T,
  Wire,
  blue,
  gold,
  green,
  ink,
  secondary,
  ease,
  hold,
  step,
  mix,
  move,
  ref,
  range,
} from "./drawing";
import demo from "./evidence.json";

export const rowY = [365, 497, 629, 761];
export const roles = ["API code", "Testing", "Rollout", "Monitoring"];
export const RECALL_Y = [519, 695];

function Entry({
  index,
  accent,
  x,
  y,
  width = 670,
}: {
  index: number;
  accent: string;
  x: number;
  y: number;
  width?: number;
}) {
  const entry = demo.saved[index];
  return (
    <g transform={move(x, y)}>
      <rect
        x={0}
        y={-58}
        width={width}
        height={116}
        rx={13}
        stroke={accent}
        fill="#10171c"
        strokeWidth={3}
      />
      <rect
        x={1.5}
        y={-56.5}
        width={width - 3}
        height={113}
        rx={12}
        fill={accent}
        opacity={0.055}
      />
      <T x={18} y={18} size={49} color={accent} mono>
        {ref(entry.n)}
      </T>
      <T x={135} y={18} size={51} color={ink}>
        {entry.text}
      </T>
    </g>
  );
}

// One hundred illustrative strokes flow from the four agents to the log.
// The measured replay is the only scene that draws one mark per actual entry.
export function Logbook({ s }: { s: number }) {
  const formed = ease(s, 12.35, 13.07);
  const open = hold(s, 15.08, 26.0, 0.43);
  const card = hold(s, 15.3, 25.69, 0.34);
  const confirm = hold(s, 20.54, 25.7, 0.39);
  const scan = step(s, 25.48, 27.04);
  const lookup = ease(s, 25.04, 25.56);
  const found = ease(s, 26.49, 27.31);
  const head = 417 + scan * 375;
  return (
    <g>
      <g opacity={formed}>
        <rect
          x={88}
          y={310}
          width={730}
          height={506}
          rx={18}
          stroke={lookup > 0.2 ? blue : "#456573"}
          fill="#10171d"
          strokeWidth={2.8}
        />
        <T x={121} y={390} size={64}>
          Logbook
        </T>
        <T x={778} y={388} size={57} color={blue} anchor="end" opacity={lookup}>
          Savant
        </T>
        <Wire d="M121 418H785" color="#344651" />
      </g>
      {range(100).map((i) => {
        const row = i % 4,
          group = Math.floor(i / 4);
        const start = 11.72 + group * 0.065 + row * 0.079;
        const appear = ease(s, start, start + 0.39);
        if (!appear) return null;
        const p = ease(s, start + 0.49, start + 1.86);
        const y0 = rowY[row] - 40 + (group % 5) * 20;
        const packed = 440 + i * 3.48;
        const split = i < 50 ? 438 + i * 1.94 : 684 + (i - 50) * 2.12;
        // Move vertically before crossing the panel edge to keep the heading clear.
        const align = ease(s, start + 0.36, start + 1.22);
        const y = mix(y0, mix(packed, split, open), align);
        const width = 115 + ((i * 193) % 536);
        const x = mix(1281 - Math.floor(group / 5) * 102, 122, p);
        const w = mix(57 + ((group * 43 + row * 79) % 38), width, p);
        const highlight = lookup > 0 && y < head;
        return (
          <rect
            key={i}
            x={x}
            y={y}
            width={w * appear}
            height={mix(6, 3 - open, p)}
            rx={2}
            fill={highlight ? blue : p < 0.66 ? secondary : "#718c9c"}
            opacity={
              appear *
              (1 - 0.84 * found) *
              (1 - 0.91 * confirm * (i >= 50 ? 1 : 0)) *
              (0.48 + (i % 5) * 0.09)
            }
          />
        );
      })}
      <g opacity={card}>
        <Entry index={1} x={118} y={605} accent={s > 20.7 ? green : gold} />
      </g>
      <g opacity={confirm}>
        <T x={129} y={759} color={green} size={54}>
          Lead confirmed {ref(demo.saved[1].n)}
        </T>
        <Wire
          d="M650 736 H857 Q883 736 883 710 V304 Q883 278 857 278 H721 Q699 278 699 253"
          p={ease(s, 20.98, 21.77)}
          color={green}
          w={4}
        />
      </g>
      <g opacity={Math.sin(Math.PI * scan)}>
        <rect
          x={109}
          y={head - 20}
          width={685}
          height={39}
          fill={blue}
          opacity={0.12}
        />
        <Wire d={"M110 " + head + "h685"} w={4} color={blue} />
      </g>
      {RECALL_Y.map((y, i) => {
        const p = ease(s, 26.46 + 0.33 * i, 26.92 + 0.33 * i);
        return (
          <g opacity={p} key={y}>
            <Entry index={i} x={118} y={y + 12 * (1 - p)} accent={blue} />
          </g>
        );
      })}
    </g>
  );
}

export function CheckedSources({ s }: { s: number }) {
  const checking = ease(s, 27.51, 28.24);
  return (
    <g>
      {RECALL_Y.map((y, i) => {
        const p = ease(s, 28.56 + i * 0.16, 29.24 + i * 0.16);
        const enter = ease(s, 28.99 + i * 0.18, 29.57 + i * 0.18);
        const target = i ? 640 : 574;
        return (
          <g key={y}>
            <Wire
              d={"M788 " + y + " Q835 " + y + " 887 " + target}
              w={3.5}
              p={checking}
              color={blue}
            />
            <Wire
              d={"M1109 " + target + " Q1148 " + y + " 1180 " + y}
              w={3.5}
              p={p}
              color={gold}
            />
            <g opacity={enter}>
              <Entry
                index={i}
                x={1180 - 23 * (1 - enter)}
                y={y}
                width={654}
                accent={gold}
              />
            </g>
          </g>
        );
      })}
    </g>
  );
}
