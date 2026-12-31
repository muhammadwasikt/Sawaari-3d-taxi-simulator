import { useEffect, useRef, useState } from 'react';
import { settings } from '../core/settings.ts';
import { hint, speed, useCell } from '../core/store.ts';
import { input, type Button } from '../player/input.ts';
import { HINTS, PADS } from './text.ts';

const REACH = 52;

/** One half of the glass walks, the other looks. The fingers write into `input` without waking React. */
export function Touch() {
  const area = useRef<HTMLDivElement>(null), ring = useRef<HTMLDivElement>(null), knob = useRef<HTMLDivElement>(null);
  const { lefty, buttons } = useCell(settings);
  useEffect(() => {
    const el = area.current!;
    type Finger = { id: number; x: number; y: number } | null;
    let walk = null as Finger, look = null as Finger;
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      const half = e.clientX < innerWidth / 2 !== lefty;
      if (half && !walk) {
        walk = { id: e.pointerId, x: e.clientX, y: e.clientY };
        ring.current!.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;opacity:1`;
        knob.current!.style.transform = '';
      } else if (!look) { look = { id: e.pointerId, x: e.clientX, y: e.clientY }; input.looking = true; }
      try { el.setPointerCapture(e.pointerId); } catch { /* made by a test */ }
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (walk?.id === e.pointerId) {
        let dx = e.clientX - walk.x, dy = e.clientY - walk.y;
        const d = Math.hypot(dx, dy), k = d > REACH ? REACH / d : 1;
        dx *= k; dy *= k;
        knob.current!.style.transform = `translate(${dx}px, ${dy}px)`;
        input.setStick(d < 7 ? 0 : dx / REACH, d < 7 ? 0 : -dy / REACH);
      } else if (look?.id === e.pointerId) {
        input.turn((e.clientX - look.x) * 0.0055, (e.clientY - look.y) * 0.0045);
        look.x = e.clientX; look.y = e.clientY;
      }
    };
    const up = (e: PointerEvent) => {
      if (walk?.id === e.pointerId) { walk = null; input.setStick(0, 0); ring.current!.style.opacity = '0'; }
      if (look?.id === e.pointerId) { look = null; input.looking = false; }
    };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    return () => { input.release(); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
  }, [lefty]);
  return (
    <div className={`touch${lefty ? ' lefty' : ''}`} style={{ '--b': `${Math.round(64 * buttons)}px` } as React.CSSProperties}>
      <div className="glass" ref={area} />
      <div className="ring" ref={ring}><div className="knob" ref={knob} /></div>
      <Pads />
    </div>
  );
}

/** On foot: run and jump. At the wheel: brake and horn */
function Pads() {
  const driving = useCell(speed) >= 0, can = useCell(hint);
  return (
    <div className="pads">
      {can && can !== 'slower' && can !== 'noRoom' && <Pad button="use" word={can} />}
      {driving ? <><Pad button="horn" /><Pad button="brake" /></> : <><RunButton /><Pad button="jump" /></>}
    </div>
  );
}

export function Pad({ button, word }: { button: Button; word?: keyof typeof HINTS }) {
  useEffect(() => () => input.press(button, false), [button]);
  return (
    <button className={`pad pad-${button}`} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { input.press(button, true); e.currentTarget.setPointerCapture?.(e.pointerId); }}
      onPointerUp={() => input.press(button, false)} onPointerCancel={() => input.press(button, false)}>{word === 'give' ? 'Give' : word === 'take' || word === 'fetch' ? 'Take' : word === 'pull' ? 'Switch' : word ? HINTS[word] : PADS[button]}</button>
  );
}

/** Stays pressed: holding a third finger down is no fun */
function RunButton() {
  const [on, setOn] = useState(false);
  return <button className={`pad pad-run${on ? ' on' : ''}`} aria-pressed={on} onPointerDown={() => setOn(input.toggle('run'))}>{PADS.run}</button>;
}
