import React from 'react';
import { Composition, Still } from 'remotion';
import { SawariPromo } from './SawariPromo';
import { SawariSocial, SocialCover, socialFrames } from './SawariSocial';
import { SawariStreets, STREETS_FRAMES } from './SawariStreets';

export const PROMO_FPS = 30;
export const PROMO_WIDTH = 1280;
export const PROMO_HEIGHT = 720;
export const PROMO_DURATION_FRAMES = 80 * PROMO_FPS; // 2400 frames = 80s

export const RemotionRoot: React.FC = () => {
  return (
    <>
    <Composition id="SocialWide" component={SawariSocial} defaultProps={{ shape: 'wide' as const }} durationInFrames={socialFrames('wide')} fps={PROMO_FPS} width={1920} height={1080} />
    <Composition id="SocialUpright" component={SawariSocial} defaultProps={{ shape: 'upright' as const }} durationInFrames={socialFrames('upright')} fps={PROMO_FPS} width={1080} height={1920} />
    <Still id="CoverWide" component={SocialCover} defaultProps={{ shape: 'wide' as const }} width={1920} height={1080} />
    <Still id="CoverUpright" component={SocialCover} defaultProps={{ shape: 'upright' as const }} width={1080} height={1920} />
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
