import { AbsoluteFill } from "remotion";
import { BrandMark, Canvas, T, blue, move, secondary } from "./drawing";
import { Field } from "./Review";
import { backdrop } from "./Film";
import review from "../release.json";
export function Cover() {
  return (
    <AbsoluteFill style={{ background: backdrop }}>
      <Canvas>
        <g transform={move(152, 161, 1.2)}>
          <BrandMark />
        </g>
        <T x={248} y={204} size={135} spacing={-5}>
          Swarmwire
        </T>
        <T x={89} y={395} size={82}>
          Persistent collective
        </T>
        <T x={89} y={492} size={82}>
          intelligence for
        </T>
        <T x={89} y={589} size={82}>
          long-running
        </T>
        <T x={89} y={686} size={82}>
          agent swarms.
        </T>
        <T x={91} y={883} size={60} color={blue}>
          Built with SubQ Savant
        </T>
        <g transform={move(-21, -47, 1.01)}>
          <Field scan={1} first={1} second={1} link={1} labels poster />
        </g>
        <T x={1402} y={892} size={61} anchor="middle" color={secondary}>
          {review.entries.toLocaleString("en-US")} entries · one review
        </T>
      </Canvas>
    </AbsoluteFill>
  );
}
