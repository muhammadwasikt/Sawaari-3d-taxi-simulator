import React from 'react';
import { Composition } from 'remotion';
import { SawariPromo } from './SawariPromo';

export const PROMO_FPS = 30;
export const PROMO_WIDTH = 1280;
export const PROMO_HEIGHT = 720;
export const PROMO_DURATION_FRAMES = 65 * PROMO_FPS; // 1950 frames = 65s

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="SawariPromo"
      component={SawariPromo}
      durationInFrames={PROMO_DURATION_FRAMES}
      fps={PROMO_FPS}
      width={PROMO_WIDTH}
      height={PROMO_HEIGHT}
    />
  );
};
