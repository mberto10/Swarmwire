import {
  Canvas,
  T,
  Wire,
  Tick,
  Tray,
  Packet,
  Person,
  blue,
  gold,
  green,
  ink,
  secondary,
  ease,
  hold,
  mix,
  move,
  useSeconds,
  range,
} from "./drawing";
import { CheckedSources, Logbook, roles, rowY } from "./Logbook";
import demo from "./evidence.json";

function Snap({ s, check = false }: { s: number; check?: boolean }) {
  const show = check ? ease(s, 27.75, 28.09) : hold(s, 16.31, 20.62, 0.42);
  if (!show) return null;
  const state = check ? (s < 28.59 ? "Checking" : "Verified") : "Route";
  return (
    <g
      opacity={show}
      transform={move(check ? 998 : 1026, 605, 0.93 + 0.07 * show)}
    >
      <rect
        x={-121}
        y={-86}
        width={242}
        height={172}
        rx={22}
        stroke={gold}
        fill="#211c16"
        strokeWidth={3}
      />
      <T y={-4} anchor="middle" size={70} color={gold}>
        Snap
      </T>
      <T y={54} anchor="middle" size={49} color={secondary}>
        {state}
      </T>
    </g>
  );
}

function Agents({ s }: { s: number }) {
  const quiet = hold(s, 16.93, 21.02, 0.52);
  const fromTeam = ease(s, 20.34, 21.1);
  const moveUp = ease(s, 27.14, 27.92);
  const blank = hold(s, 21.8, 24.75, 0.4);
  const receive = ease(s, 18.3, 19.22);
  return (
    <g>
      {roles.map((role, i) => {
        const isReader = i === 2;
        const arrive = ease(s, 11.38 + i * 0.12, 11.81 + i * 0.12);
        const tray = hold(s, 16.18, 20.6, 0.39);
        const x = isReader ? mix(1452, 1063 + 185 * moveUp, fromTeam) : 1452;
        const y = isReader ? mix(rowY[i], 389, fromTeam) : rowY[i];
        const focus = isReader ? quiet : 0;
        const a = focus * (1 - fromTeam);
        const color = moveUp > 0.4 ? blue : a > 0.4 ? gold : ink;
        const alpha = isReader
          ? 1 - 0.56 * blank
          : (1 - 0.64 * quiet) * (1 - ease(s, 20.44, 20.81));
        return (
          <g key={role} opacity={arrive * alpha}>
            <g opacity={tray}>
              <Tray
                x={1284}
                y={rowY[i]}
                k={1.04}
                color={isReader ? gold : "#929ba2"}
              />
            </g>
            <g transform={move(x + 20 * (1 - arrive), y)}>
              <Person
                name={"A" + (i + 1)}
                accent={color}
                lit={Math.max(a, moveUp)}
                r={55}
              />
              <T
                x={79}
                y={19 - 26 * a}
                size={57}
                opacity={1 - ease(s, 27.24, 27.52)}
              >
                {role}
              </T>
              {isReader ? (
                <g>
                  <T x={78} y={53} size={44} color={gold} opacity={a}>
                    {receive > 0.65 ? "Tests passed" : "Awaiting tests"}
                  </T>
                  <T x={79} y={21} size={64} opacity={ease(s, 27.52, 27.83)}>
                    Inbox
                  </T>
                </g>
              ) : null}
            </g>
          </g>
        );
      })}
    </g>
  );
}

function Routing({ s }: { s: number }) {
  const send = ease(s, 16.68, 17.92);
  const receive = ease(s, 18.03, 19.25);
  const x = send < 1 ? mix(778, 1026, send) : mix(1026, 1284, receive);
  const y = mix(605, 626, receive * receive);
  return (
    <g opacity={hold(s, 16.28, 20.62, 0.38)}>
      <Wire d="M788 605H921" color={gold} w={4} p={ease(s, 16.42, 17.46)} />
      {rowY.map((r, i) => (
        <Wire
          key={i}
          d={"M1136 605 C1201 605 1163 " + r + " 1213 " + r}
          w={i === 2 ? 4 : 2.7}
          color={i === 2 ? gold : "#39434e"}
          p={ease(s, 16.5 + i * 0.06, 17.6 + i * 0.06)}
        />
      ))}
      <g opacity={ease(s, 16.73, 17.03)}>
        <Packet n={demo.saved[1].n} x={x} y={y} k={1.1} />
      </g>
      <Snap s={s} />
      <T
        x={1285}
        y={729}
        size={44}
        color={gold}
        anchor="middle"
        opacity={ease(s, 18.93, 19.34)}
      >
        Inbox
      </T>
    </g>
  );
}

function Session({ s }: { s: number }) {
  const end = ease(s, 21.38, 22.26);
  const saved = hold(s, 22.27, 24.82, 0.38);
  const focus = hold(s, 24.82, 27.68, 0.37);
  const title = hold(s, 20.79, 27.26, 0.32);
  return (
    <g>
      <g opacity={title}>
        <T
          x={1811}
          y={410}
          anchor="end"
          size={57}
          opacity={1 - ease(s, 21.62, 21.94)}
        >
          Session 1
        </T>
        <T
          x={1811}
          y={410}
          anchor="end"
          size={57}
          color={secondary}
          opacity={hold(s, 21.94, 24.58, 0.27)}
        >
          Closed
        </T>
        <T
          x={1811}
          y={410}
          anchor="end"
          size={57}
          opacity={ease(s, 24.58, 24.95)}
        >
          Session 2
        </T>
      </g>
      <g opacity={ease(s, 20.79, 21.11) * (1 - end)}>
        {range(12).map((i) => (
          <rect
            key={i}
            x={1016 + end * (90 + i * 23)}
            y={499 + i * 22}
            width={(391 + ((i * 83) % 383)) * (1 - end)}
            height={7}
            rx={3}
            fill="#7e8d98"
          />
        ))}
      </g>
      <g opacity={saved} transform={move(1055, 599 + 12 * (1 - saved))}>
        <Tick p={saved} r={34} />
        <T x={71} y={23} size={68} color={green}>
          Progress saved
        </T>
      </g>
      <g opacity={focus} transform={move(1010, 530 + 11 * (1 - focus))}>
        <T size={48} color={blue}>
          Current focus
        </T>
        <T size={74} y={85}>
          Move traffic to v2
        </T>
        <g opacity={ease(s, 25.25, 25.76)}>
          <Tray x={66} y={183} color={secondary} k={0.92} />
          <T x={166} y={211} size={53} color={secondary}>
            Open inbox
          </T>
        </g>
      </g>
    </g>
  );
}

export function MemoryLoop() {
  const s = useSeconds() + 11;
  return (
    <Canvas opacity={hold(s, 11, 31.9, 0.26)}>
      <Logbook s={s} />
      <Agents s={s} />
      {s >= 16.28 && s < 20.86 ? <Routing s={s} /> : null}
      {s > 20.7 && s < 27.7 ? <Session s={s} /> : null}
      {s >= 27.5 ? (
        <>
          <CheckedSources s={s} />
          <Snap s={s} check />
        </>
      ) : null}
    </Canvas>
  );
}
