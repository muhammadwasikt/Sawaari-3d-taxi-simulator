import React from "react";
import { Composition } from "remotion";
import { SawariPromo, type PromoProps } from "./SawariPromo";

const defaultProps: PromoProps = {
  footage: [],\n  music: undefined,
  gameUrl: "playsawari.online",
};

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="SawariPromo16x9" component={SawariPromo} durationInFrames={1800} fps={30} width={1920} height={1080} defaultProps={defaultProps} />
    <Composition id="SawariPromo9x16" component={SawariPromo} durationInFrames={1800} fps={30} width={1080} height={1920} defaultProps={defaultProps} />
  </>
);
