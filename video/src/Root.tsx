import { Composition } from "remotion";
import { Architecture } from "./Architecture";
import { DURATION, FPS } from "./script";

export const RemotionRoot: React.FC = () => {
  return <Composition id="Architecture" component={Architecture} durationInFrames={DURATION} fps={FPS} width={1920} height={1080} />;
};
