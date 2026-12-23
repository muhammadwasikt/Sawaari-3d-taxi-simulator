import React from 'react';
import { Composition } from 'remotion';
import { SawariPromo } from './SawariPromo';
import { SawariStreets, STREETS_FRAMES } from './SawariStreets';

export const PROMO_FPS = 30;
export const PROMO_WIDTH = 1280;
export const PROMO_HEIGHT = 720;
export const PROMO_DURATION_FRAMES = 80 * PROMO_FPS; // 2400 frames = 80s

export const RemotionRoot: React.FC = () => {
  return (
    <>
    <Composition id="SawariStreets" component={SawariStreets} durationInFrames={STREETS_FRAMES} fps={PROMO_FPS} width={PROMO_WIDTH} height={PROMO_HEIGHT} />
    {/* The first video, of the game as it was in its first version */}
    <Composition
      id="SawariPromo"
      component={SawariPromo}
      durationInFrames={PROMO_DURATION_FRAMES}
      fps={PROMO_FPS}
      width={PROMO_WIDTH}
      height={PROMO_HEIGHT}
    />
    </>
  );
};
