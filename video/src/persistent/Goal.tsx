import {
  BrandMark,
  Canvas,
  Flag,
  T,
  Tick,
  Wire,
  blue,
  ease,
  green,
  hold,
  ink,
  mix,
  move,
  ref,
  secondary,
  step,
  useSeconds,
} from "./drawing";
import demo from "./evidence.json";

const criteriaX = [699, 1055, 1510];
const confirms = [21.64, 33.13, 34.21];
const repository = "github.com/mberto10/Swarmwire";

function Goal({ s }: { s: number }) {
  const arrive = ease(s, 10.96, 11.46);
  return (
    <g
      opacity={Math.min(arrive, 1 - ease(s, 35.56, 35.88))}
      transform={move(0, 13 * (1 - arrive))}
    >
      <Flag x={111} y={225} k={1.21} />
      <T x={162} y={247} color={green} size={65}>
        {demo.goal}
      </T>
      {demo.criteria.map(({ text }, i) => {
        const p = ease(s, 11.38 + i * 0.29, 11.88 + i * 0.29);
        const done = ease(s, confirms[i], confirms[i] + 0.32);
        return (
          <g
            key={text}
            opacity={p}
            transform={move(criteriaX[i], 225 + 12 * (1 - p))}
          >
            <Tick
              p={done}
              r={25}
              glow={step(s, confirms[i], confirms[i] + 0.88)}
            />
            <T x={43} y={19} size={55} color={done > 0.3 ? green : secondary}>
              {text}
            </T>
          </g>
        );
      })}
    </g>
  );
}

export function Identity() {
  const s = useSeconds();
  const exit = ease(s, 53.42, 54.95);
  const showing = 1 - ease(s, 53.32, 53.84);
  const example = hold(s, 10.94, 35.89, 0.32);
  const recorded = Math.max(1 - ease(s, 10.61, 10.97), ease(s, 35.9, 36.18));
  return (
    <Canvas>
      <g opacity={showing}>
        <T
          x={1834}
          y={109}
          anchor="end"
          color={blue}
          size={59}
          opacity={recorded}
        >
          Development replay
        </T>
        <T
          x={1834}
          y={109}
          anchor="end"
          color={secondary}
          size={59}
          opacity={example}
        >
          Illustration
        </T>
        <Wire d="M88 156H1832" color="#39434d" />
      </g>
      <Goal s={s} />
      <g
        transform={move(
          mix(128, 960, exit * exit),
          mix(85, 191, exit) - 62 * Math.sin(Math.PI * exit),
          mix(0.82, 1.42, exit),
        )}
      >
        <BrandMark />
      </g>
      <g
        transform={move(
          mix(361, 960, exit),
          mix(109, 390, exit),
          mix(0.48, 1.04, exit),
        )}
      >
        <T anchor="middle" size={150} spacing={-6} color={ink}>
          Swarmwire
        </T>
      </g>
      <g
        opacity={ease(s, 55.02, 55.54)}
        transform={move(960, 569 + 14 * (1 - ease(s, 55.02, 55.54)))}
      >
        <T anchor="middle" size={86}>
          Persistent collective intelligence
        </T>
        <T anchor="middle" y={102} size={86}>
          for long-running agent swarms.
        </T>
      </g>
      <T
        x={960}
        y={880}
        anchor="middle"
        color={blue}
        mono
        size={58}
        opacity={ease(s, 55.98, 56.52)}
      >
        {repository}
      </T>
    </Canvas>
  );
}

export function Signoff() {
  const s = useSeconds() + 31.9;
  return (
    <Canvas opacity={hold(s, 31.9, 35.9, 0.27)}>
      <T x={105} y={385} size={64}>
        Lead sign-off
      </T>
      <T x={902} y={385} size={64}>
        Evidence
      </T>
      <Wire d="M100 420 H1820" color="#3f4952" />
      {demo.criteria.map(({ text, evidence, finding }, i) => {
        const y = 501 + i * 128;
        const link =
          i === 0 ? 1 : ease(s, confirms[i] - 0.52, confirms[i] + 0.07);
        const p = i === 0 ? 1 : ease(s, confirms[i], confirms[i] + 0.32);
        return (
          <g key={text} transform={move(137, y)}>
            <Tick
              r={29}
              p={p}
              glow={step(s, confirms[i], confirms[i] + 0.83)}
            />
            <T x={63} y={20} size={65} color={p > 0.4 ? green : ink}>
              {text}
            </T>
            <Wire d="M730 0H515" w={4} color="#313c45" />
            <Wire d="M730 0H515" p={link} w={4} color={green} />
            <circle
              cx={730 - 215 * link}
              cy={0}
              r={6}
              fill={green}
              opacity={link}
            />
            <T
              x={768}
              y={20}
              size={62}
              mono
              color={link > 0.1 ? blue : secondary}
            >
              {ref(evidence)}
            </T>
            <T x={925} y={20} size={64} color={p > 0.4 ? ink : secondary}>
              {finding}
            </T>
          </g>
        );
      })}
    </Canvas>
  );
}
