import React from 'react';
import { AbsoluteFill, Audio, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { Lettering } from './SawariStreets';
import cuts from './socialCuts.json';

const BEAT = 15;
const INK = '#f4f1ea';
const DARK = '#0b0d11';
const AMBER = '#ffb21a';

export type Shape = 'wide' | 'upright';
type Cut = [name: string, beats: number, skipped: number, title: string, line: string];
const cutsOf = (shape: Shape) => cuts[shape] as unknown as Cut[];
export const socialFrames = (shape: Shape) => cutsOf(shape).reduce((n, c) => n + c[1], 0) * BEAT;

const still = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const out = (t: number) => 1 - (1 - t) ** 3;

/** On the narrow picture long words go into two lines of nearly the same length. */
const split = (title: string, upright: boolean) => {
  if (!upright || title.length < 21 || title === 'Your taxi. Four cities.') return title;
  const words = title.split(' ');
  const at = words.reduce((best, _, i) => (Math.abs(words.slice(0, i).join(' ').length - title.length / 2) < Math.abs(words.slice(0, best).join(' ').length - title.length / 2) ? i : best), 1);
  return `${words.slice(0, at).join(' ')}\n${words.slice(at).join(' ')}`;
};

/** Words that stand still as soon as they are there. The very first ones are there at once. */
const Words: React.FC<{ title: string; line: string; upright: boolean; frames: number; first: boolean; low: boolean }> = ({ title, line, upright, frames, first, low }) => {
  const frame = useCurrentFrame();
  const come = first ? 1 : interpolate(frame, [2, 9], [0, 1], { ...still, easing: out });
  const go = interpolate(frame, [frames - 4, frames], [1, 0], still);
  // Of an upright film the apps cover the top 250 and the bottom 400 of 1920 lines
  const place = upright ? { left: 60, right: 130, ...(low ? { bottom: 430 } : { top: 270 }) } : { left: 72, right: 72, bottom: 64 };
  return (
    <div style={{ position: 'absolute', ...place, opacity: Math.min(come, go), transform: `translateX(${(come - 1) * 70}px)`, fontFamily: 'Sawari Display', color: INK }}>
      <div style={{ width: 'fit-content', whiteSpace: 'pre-line', background: AMBER, color: DARK, fontWeight: 800, fontStyle: 'italic', fontSize: upright ? 104 : 92, lineHeight: 0.98, padding: upright ? '12px 30px 20px' : '8px 28px 16px' }}>{split(title, upright)}</div>
      {line && (
        <div>
          <div style={{ display: 'inline-block', background: DARK, fontWeight: 700, fontSize: upright ? 58 : 46, lineHeight: 1.05, padding: '10px 30px 14px' }}>{line}</div>
        </div>
      )}
    </div>
  );
};

/** The game's own card once more and larger, cut from the same picture: on a phone it would be too small to read. */
const Card: React.FC<{ src: string; skipped: number }> = ({ src, skipped }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const from = { x: 27, y: 20, w: 443, h: 219 };
  const k = 2;
  const come = interpolate(frame, [4, 12], [0, 1], { ...still, easing: out });
  return (
    <div style={{ position: 'absolute', left: (width - from.w * k) / 2 - 20, top: 480, width: from.w * k, height: from.h * k, overflow: 'hidden', borderRadius: 22, opacity: come, transform: `scale(${0.7 + come * 0.3})`, boxShadow: '0 18px 70px rgba(0,0,0,0.6)' }}>
      <OffthreadVideo src={src} muted trimBefore={skipped} style={{ position: 'absolute', width: width * k, height: height * k, left: -from.x * k, top: -from.y * k, maxWidth: 'none' }} />
    </div>
  );
};

const Shot: React.FC<{ cut: Cut; shape: Shape; first: boolean }> = ({ cut: [name, beats, skipped, title, line], shape, first }) => {
  const frame = useCurrentFrame();
  const upright = shape === 'upright';
  const src = staticFile(`clips/${shape}/${name}.mp4`);
  // Every cut lands with a small push
  const push = 1 + 0.07 * Math.exp(-frame / 3.5);
  return (
    <AbsoluteFill style={{ background: DARK, overflow: 'hidden' }}>
      <OffthreadVideo src={src} trimBefore={skipped * BEAT} volume={(f) => interpolate(f, [0, 3, beats * BEAT - 4, beats * BEAT], [0, 0.8, 0.8, 0], still)} style={{ width: '100%', height: '100%', transform: `scale(${push})` }} />
      {name === 'offer' && upright && <Card src={src} skipped={skipped * BEAT} />}
      <Words title={title} line={line} upright={upright} frames={beats * BEAT} first={first} low={name === 'offer' || name === 'garage'} />
      <AbsoluteFill style={{ background: '#fff', opacity: first ? 0 : 0.35 * Math.exp(-frame / 1.4) }} />
    </AbsoluteFill>
  );
};

const End: React.FC<{ upright: boolean }> = ({ upright }) => {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  const grow = interpolate(frame, [0, 12], [1.12, 1], { ...still, easing: out });
  const later = interpolate(frame, [12, 20], [0, 1], still);
  const size = upright ? 1 : 0.92;
  return (
    <AbsoluteFill style={{ background: DARK, color: INK, fontFamily: 'Sawari Display', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
      <OffthreadVideo src={staticFile(`clips/${upright ? 'upright' : 'wide'}/hook.mp4`)} muted style={{ position: 'absolute', width: '100%', height: '100%', filter: 'blur(14px) brightness(0.32)', transform: 'scale(1.1)' }} />
      <div style={{ position: 'relative', transform: `scale(${grow})`, width: width * 0.86, marginTop: upright ? -150 : 0 }}>
        <div style={{ fontWeight: 800, fontStyle: 'italic', fontSize: 250 * size, lineHeight: 0.9 }}>Sawari</div>
        <div style={{ height: 26, margin: '26px auto 34px', width: 620, background: `repeating-conic-gradient(${AMBER} 0 25%, ${DARK} 0 50%) 0 0 / 26px 26px` }} />
        <div style={{ fontWeight: 700, fontSize: 82 * size, lineHeight: 1.05 }}>Play free in your browser</div>
        <div style={{ display: 'inline-block', background: AMBER, color: DARK, fontWeight: 800, fontStyle: 'italic', fontSize: 122 * size, lineHeight: 1, padding: '14px 40px 24px', marginTop: 34 }}>playsawari.online</div>
        <div style={{ fontWeight: 700, fontSize: 54 * size, marginTop: 30, opacity: later }}>No download · Phone and computer</div>
      </div>
    </AbsoluteFill>
  );
};

/** For social media: everything in it is filmed in the running game by scripts/film-shots.mjs with scripts/shots/social.mjs. */
export const SawariSocial: React.FC<{ shape: Shape }> = ({ shape }) => {
  let at = 0;
  return (
    <AbsoluteFill style={{ background: DARK }}>
      <Lettering />
      <Audio src={staticFile(`audio/social-${shape}.mp3`)} volume={0.8} />
      {cutsOf(shape).map((cut, i) => {
        const from = at;
        at += cut[1] * BEAT;
        return (
          <Sequence key={cut[0]} from={from} durationInFrames={cut[1] * BEAT}>
            {cut[0] === 'end' ? <End upright={shape === 'upright'} /> : <Shot cut={cut} shape={shape} first={i === 0} />}
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

/** The picture that stands for the film before somebody plays it. */
export const SocialCover: React.FC<{ shape: Shape }> = ({ shape }) => {
  const upright = shape === 'upright';
  return (
    <AbsoluteFill style={{ background: DARK, fontFamily: 'Sawari Display', color: INK }}>
      <Lettering />
      <OffthreadVideo src={staticFile(`clips/${shape}/hook.mp4`)} muted trimBefore={upright ? 66 : 30} style={{ width: '100%', height: '100%' }} />
      <AbsoluteFill style={{ background: upright ? 'linear-gradient(rgba(11,13,17,0.75), rgba(11,13,17,0) 45%)' : 'linear-gradient(90deg, rgba(11,13,17,0) 45%, rgba(11,13,17,0.86) 72%)' }} />
      <div style={{ position: 'absolute', ...(upright ? { left: 70, right: 70, top: 280 } : { right: 80, top: 170, width: 760 }), textAlign: upright ? 'left' : 'right' }}>
        <div style={{ fontWeight: 800, fontStyle: 'italic', fontSize: upright ? 210 : 190, lineHeight: 0.88 }}>Drive a taxi</div>
        <div style={{ display: 'inline-block', background: AMBER, color: DARK, fontWeight: 800, fontStyle: 'italic', fontSize: upright ? 150 : 140, lineHeight: 0.95, padding: '12px 34px 26px', marginTop: 28 }}>in 4 cities</div>
        <div style={{ fontWeight: 700, fontSize: upright ? 72 : 64, lineHeight: 1.1, marginTop: 30 }}>Free in your browser</div>
      </div>
    </AbsoluteFill>
  );
};
