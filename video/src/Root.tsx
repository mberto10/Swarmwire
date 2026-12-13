import { Composition, Still } from "remotion";
import { Architecture } from "./Architecture";
import { Overview } from "./overview/Overview";
import { duration as overviewFrames } from "./overview/sequence";
import { DURATION, FPS } from "./script";
import { PersistentFilm } from "./persistent/Film";
import { Cover } from "./persistent/Cover";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="SwarmwireOverview"
      component={Overview}
      durationInFrames={overviewFrames}
      fps={FPS}
      width={1920}
      height={1080}
    />
    <Composition
      id="SwarmwirePersistentV2"
      component={PersistentFilm}
      durationInFrames={1800}
      fps={30}
      width={1920}
      height={1080}
    />
    <Still id="SwarmwireCoverV2" component={Cover} width={1920} height={1080} />
    <Composition
      id="Architecture"
      component={Architecture}
      durationInFrames={DURATION}
      fps={FPS}
      width={1920}
      height={1080}
    />
  </>
);
