import React from 'react';
import { AbsoluteFill, Audio, OffthreadVideo, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { TransitionSeries, linearTiming } from '@remotion/transitions';
import { fade } from '@remotion/transitions/fade';

const FPS = 30;
const BLEND = 10;
const INK = '#f4f1ea';
const AMBER = '#ffb21a';

/** Clips from scripts/record-clips.mjs, in seconds, with what is said about them. */
const CLIPS: [name: string, seconds: number, title: string, line: string, top?: number][] = [
  ['cairo', 4.2, 'Cairo', 'Palms, balconies and painted trucks'],
  ['newyork', 4.2, 'New York', 'Real street maps, driven on the right'],
  ['offer', 5, 'London', 'Take the ride and follow the arrows, on the left'],
  ['boarding', 5, 'Passengers get in', 'They walk over, open the door and sit down', 190],
  ['inside', 4, 'Tokyo at night', 'Drive from the seat of the driver', 190],
  ['wheel', 4, 'Steer your way', 'Arrows, tilt, or the wheel of the car itself', 190],
  ['paying', 5, 'Fares', 'Paid at the window, with a tip for a smooth ride'],
  ['garage', 4.4, 'Nine vehicles', '', 72],
  ['accident', 6, 'Drive with care', ''],
  ['rain', 4.2, 'Night and rain', 'Choose the time and the weather'],
];
const END = 2.3;

export const STREETS_FRAMES = Math.round((CLIPS.reduce((n, c) => n + c[1], 0) + END) * FPS - CLIPS.length * BLEND);

export const Lettering: React.FC = () => (
  <style>{`
    @font-face { font-family: 'Sawari Display'; src: url('${staticFile('fonts/barlow-condensed-latin-700-normal.woff2')}') format('woff2'); font-weight: 700; }
    @font-face { font-family: 'Sawari Display'; src: url('${staticFile('fonts/barlow-condensed-latin-800-italic.woff2')}') format('woff2'); font-weight: 800; font-style: italic; }
  `}</style>
);

/** Words at the bottom, or `top` pixels down where something of the game is below. They go after two seconds, before a bill or a wheel is under them. */
const Words: React.FC<{ title: string; line: string; top?: number }> = ({ title, line, top }) => {
  const frame = useCurrentFrame();
  const shift = interpolate(frame, [6, 18], [-30, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: (t) => 1 - (1 - t) ** 3 });
  const shown = interpolate(frame, [6, 14, 62, 72], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <div style={{ position: 'absolute', left: 48, ...(top ? { top } : { bottom: 44 }), opacity: shown, transform: `translateX(${shift}px)`, background: 'rgba(14,17,22,0.88)', borderLeft: `9px solid ${AMBER}`, padding: '14px 26px 17px', color: INK, fontFamily: 'Sawari Display' }}>
      <div style={{ fontWeight: 800, fontStyle: 'italic', fontSize: 58, lineHeight: 1 }}>{title}</div>
      {line && <div style={{ fontWeight: 700, fontSize: 28, lineHeight: 1.15, marginTop: 4 }}>{line}</div>}
    </div>
  );
};

const End: React.FC = () => {
  const frame = useCurrentFrame();
  const grow = interpolate(frame, [0, 16], [0.94, 1], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: '#0b0d11', color: INK, fontFamily: 'Sawari Display', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 24, background: `repeating-conic-gradient(${AMBER} 0 25%, #14161a 0 50%) 0 0 / 24px 24px` }} />
      <div style={{ textAlign: 'center', transform: `scale(${grow})` }}>
        <div style={{ fontWeight: 800, fontStyle: 'italic', fontSize: 168, lineHeight: 0.95 }}>Sawari</div>
        <div style={{ fontWeight: 700, fontSize: 44, marginTop: 14 }}>Free in your browser. Offline too.</div>
        <div style={{ fontWeight: 700, fontSize: 34, marginTop: 10, color: AMBER }}>New York · London · Tokyo · Cairo</div>
      </div>
    </AbsoluteFill>
  );
};

/** Gameplay video from the streets of the game as they are now. */
export const SawariStreets: React.FC = () => {
  const volume = (f: number) => interpolate(f, [0, 20, STREETS_FRAMES - 50, STREETS_FRAMES - 1], [0, 0.75, 0.75, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: '#0b0d11' }}>
      <Lettering />
      <Audio src={staticFile('audio/soundtrack.mp3')} volume={volume} />
      <TransitionSeries>
        {CLIPS.flatMap(([name, seconds, title, line, top]) => [
          <TransitionSeries.Sequence key={name} durationInFrames={Math.round(seconds * FPS)}>
            <OffthreadVideo src={staticFile(`clips/${name}.mp4`)} muted />
            <Words title={title} line={line} top={top} />
          </TransitionSeries.Sequence>,
          <TransitionSeries.Transition key={`${name}-out`} timing={linearTiming({ durationInFrames: BLEND })} presentation={fade()} />,
        ])}
        <TransitionSeries.Sequence durationInFrames={Math.round(END * FPS)}>
          <End />
        </TransitionSeries.Sequence>
      </TransitionSeries>
    </AbsoluteFill>
  );
};
