import {
  Canvas,
  T,
  Tick,
  Wire,
  blue,
  gold,
  green,
  ink,
  secondary,
  ease,
  hold,
  move,
  mix,
  step,
  range,
  useSeconds,
} from "./drawing";
import review from "../release.json";
const fmt = (n: number) => n.toLocaleString("en-US");
const { pass, fail } = review;
const distance = Number(fail.label.slice(1)) - Number(pass.label.slice(1));

// One dash per saved entry, indexed in reading order. Both scenes and the
// poster use this same field and the source labels from the recorded review.
const columns = 101;
function at(i: number) {
  return {
    x: 1002 + (i % columns) * 8.15,
    y: 242 + Math.floor(i / columns) * 9.85,
  };
}
const marks = range(review.entries)
  .map((i) => {
    const { x, y } = at(i);
    return "M" + (x - 1.9).toFixed(1) + " " + y.toFixed(1) + "h3.8";
  })
  .join("");
const [a, b] = [pass, fail].map((e) => at(Number(e.label.slice(1)) - 1));
// Subdivide the cubic so its visible end and the moving dot always agree.
const along = (p: typeof a, q: typeof a, t: number) => ({
  x: mix(p.x, q.x, t),
  y: mix(p.y, q.y, t),
});
const xy = (p: typeof a) => p.x + " " + p.y;
function curve(t: number) {
  const c = { x: a.x - 94, y: 142 },
    d = { x: 827, y: 520 };
  const ac = along(a, c, t),
    cd = along(c, d, t),
    db = along(d, b, t);
  const c1 = along(ac, cd, t),
    tip = along(c1, along(cd, db, t), t);
  return { d: "M" + xy(a) + " C" + xy(ac) + " " + xy(c1) + " " + xy(tip), tip };
}

export function Field({
  scan,
  recorded = 1,
  first,
  second,
  link,
  send = 0,
  labels = false,
  poster = false,
}: {
  scan: number;
  recorded?: number;
  first: number;
  second: number;
  link: number;
  send?: number;
  labels?: boolean;
  poster?: boolean;
}) {
  const head = 217 + 580 * scan;
  const { d: arc, tip } = curve(link);
  return (
    <g>
      <defs>
        <clipPath id="written-entries">
          <rect x={964} y={200} width={910} height={585 * recorded} />
        </clipPath>
        <clipPath id="swarm-scan">
          <rect x={964} y={200} width={910} height={head - 200} />
        </clipPath>
      </defs>
      <g opacity={1 - ease(send, 0, 0.5)}>
        <path
          d={marks}
          fill="none"
          stroke="#51616d"
          clipPath="url(#written-entries)"
          strokeWidth="3.3"
          strokeLinecap="round"
        />
        <path
          d={marks}
          fill="none"
          stroke={poster ? "#4a8696" : "#397387"}
          strokeWidth="3.3"
          strokeLinecap="round"
          clipPath="url(#swarm-scan)"
        />
        <g opacity={Math.sin(Math.PI * scan)}>
          <rect
            x={989}
            width={842}
            y={head - 22}
            height={42}
            fill={blue}
            opacity={0.095}
            rx={8}
          />
          <Wire d={"M989 " + head + "h842"} w={4} color={blue} />
        </g>
        <Wire d={arc} p={link > 0 ? 1 : 0} w={17} color="#0b141a" />
        <Wire d={arc} p={link > 0 ? 1 : 0} w={6} color={blue} />
        {link > 0 && link < 1 ? (
          <circle cx={tip.x} cy={tip.y} fill={ink} r={9} />
        ) : null}
        {[a, b].map(({ x, y }, i) => {
          const show = i ? second : first;
          const color = i ? gold : green;
          const text = labels
            ? i
              ? fail.label
              : pass.label
            : i
              ? "Failed later"
              : "Passed";
          const width = labels ? 248 : i ? 326 : 237;
          return (
            <g key={i} opacity={show} transform={move(x, y, 0.9 + 0.1 * show)}>
              <rect
                x={-53}
                y={-48}
                rx={46}
                width={width + 53}
                height={96}
                fill="#0b1115"
                stroke={color}
                strokeWidth={2.5}
              />
              {i === 0 ? (
                <Tick p={show} r={30} />
              ) : (
                <g>
                  <circle r={30} fill={color} />
                  <path
                    d="M0 -16 V4 M0 15v.1"
                    stroke="#1b130a"
                    strokeWidth={7}
                    strokeLinecap="round"
                  />
                </g>
              )}
              <T
                x={47}
                y={labels ? 16 : 18}
                size={labels ? 47 : 53}
                mono={labels}
                color={ink}
              >
                {text}
              </T>
            </g>
          );
        })}
      </g>
      {send > 0 ? (
        <g>
          <g
            opacity={ease(send, 0.32, 0.86)}
            transform={move(1412, 398 + 18 * (1 - send))}
          >
            <T size={75} anchor="middle" color={gold}>
              {review.owner}’s inbox
            </T>
            <Wire
              d="M-300 102 V275 Q-300 303 -272 303 H272 Q300 303 300 275 V102"
              w={5}
              color={gold}
              p={send}
            />
          </g>
          {[a, b].map(({ x, y }, i) => {
            const p = i ? ease(send, 0.51, 1) : ease(send, 0.22, 0.85);
            return (
              <g
                key={i}
                opacity={p}
                transform={move(
                  mix(x, 1412, p),
                  mix(y, 499 + 119 * i, p),
                  0.43 + 0.57 * p,
                )}
              >
                <rect
                  x={-261}
                  y={-47}
                  width={522}
                  height={94}
                  rx={14}
                  fill="#141b1e"
                  stroke={i ? gold : green}
                  strokeWidth={3}
                />
                <T
                  size={56}
                  y={19}
                  anchor="middle"
                  mono
                  color={i ? gold : green}
                >
                  {(i ? fail : pass).label} · {(i ? fail : pass).writer}
                </T>
              </g>
            );
          })}
        </g>
      ) : null}
    </g>
  );
}

export function Intro() {
  const s = useSeconds();
  const p = ease(s, 4.35, 5.08);
  return (
    <Canvas opacity={1 - ease(s, 10.56, 11)}>
      <T x={91} y={323} color={blue} size={81}>
        SubQ Savant
      </T>
      <g opacity={1 - ease(s, 4.28, 4.65)} transform={move(0, -17 * p)}>
        <T x={87} y={505} size={128}>
          {review.agents} agents
        </T>
        <T x={87} y={653} size={128}>
          {fmt(review.entries)} entries
        </T>
        <T x={93} y={749} size={61} color={blue}>
          One shared log
        </T>
      </g>
      <g opacity={ease(s, 4.67, 5.1)} transform={move(0, 20 * (1 - p))}>
        <T x={80} y={495} size={164} spacing={-6} color={ink}>
          {fmt(review.tokens)}
        </T>
        <T x={92} y={617} size={83}>
          input tokens
        </T>
        <T x={94} y={742} size={61} color={blue} opacity={ease(s, 5.8, 6.35)}>
          One request · {review.seconds.toFixed(1)} s
        </T>
      </g>
      <Field
        recorded={mix(0.762, 1, ease(s, 0.65, 2.7))}
        first={0.9 + 0.1 * ease(s, 0, 0.52)}
        second={ease(s, 2.19, 2.75)}
        scan={step(s, 4.98, 8.48)}
        link={ease(s, 7.88, 9.34)}
      />
    </Canvas>
  );
}

export function Handoff() {
  const s = useSeconds() + 35.9;
  const send = ease(s, 44.58, 46.63);
  const first = ease(s, 37.18, 37.85),
    second = ease(s, 39.58, 40.21);
  const found = ease(s, 41.91, 43.48);
  return (
    <Canvas opacity={hold(s, 35.9, 47.9, 0.3)}>
      <T x={91} y={297} color={secondary} size={64}>
        Simulated release
      </T>
      {[pass, fail].map(({ label, writer }, i) => {
        const visible = i ? second : first;
        return (
          <g
            key={label}
            opacity={visible}
            transform={move(92, 417 + i * 224 + (1 - visible) * 20)}
          >
            <T x={2} y={0} size={54} mono color={secondary}>
              {writer} · {label}
            </T>
            <T y={100} size={82} color={i ? gold : green}>
              {i ? "macOS tests failed" : "macOS tests passed"}
            </T>
          </g>
        );
      })}
      <Field
        first={first}
        second={second}
        labels
        link={found}
        scan={step(s, 36.06, 38.91)}
        send={send}
      />
      <g opacity={hold(s, 42, 44.93, 0.38)} transform={move(1411, 309)}>
        <rect x={-356} y={-65} width={712} height={99} rx={14} fill="#0b141a" />
        <T anchor="middle" size={63} color={blue}>
          {fmt(distance)} entries apart
        </T>
      </g>
    </Canvas>
  );
}

export function Results() {
  const s = useSeconds() + 47.9;
  const total = review.discoveries + review.misses;
  return (
    <Canvas opacity={hold(s, 47.9, 53.9, 0.34)}>
      <T x={90} y={297} size={88}>
        {review.checkpoints} reviews · {total} planted issues
      </T>
      <T x={567} y={436} size={61} color={secondary}>
        Correct deliveries
      </T>
      <T x={1611} y={436} size={61} anchor="middle" color={secondary}>
        False alarms
      </T>
      <Wire d="M90 478 H1830" color="#424c55" />
      {[review, review.keyword].map((item, i) => {
        const y = 583 + 152 * i;
        const accent = i ? secondary : blue;
        const active = ease(s, 48.28 + 0.28 * i, 48.78 + 0.28 * i);
        return (
          <g
            key={i}
            opacity={active}
            transform={move(0, y + 14 * (1 - active))}
          >
            <T x={92} y={24} size={71} color={accent}>
              {i ? "Keyword rule" : "Swarmwire"}
            </T>
            {range(total).map((j) => (
              <rect
                key={j}
                x={570 + j * 22}
                width={16}
                height={62}
                rx={4}
                y={-34}
                fill={j < item.discoveries ? accent : "#34404c"}
              />
            ))}
            <T x={1320} y={24} anchor="end" mono size={65} color={accent}>
              {item.discoveries}/{total}
            </T>
            <T
              x={1611}
              y={25}
              anchor="middle"
              mono
              size={80}
              color={i ? gold : green}
            >
              {item.falseAlarms}
            </T>
          </g>
        );
      })}
    </Canvas>
  );
}
