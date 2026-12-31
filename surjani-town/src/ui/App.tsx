import { useEffect, useRef, useState } from 'react';
import { change, settings, type Level, type Settings } from '../core/settings.ts';
import { debugText, hint, place, problem, progress, rate, screen, speed, useCell, type Screen } from '../core/store.ts';
import type { Game } from '../game.ts';
import { input } from '../player/input.ts';
import { apple, canPrompt, install, installed, kept } from '../pwa/keep.ts';
import { BigMap, MiniMap } from './Maps.tsx';
import { back, hear, startNav } from './nav.ts';
import { HINTS, INSTALL, KEYS, THUMBS, TIPS } from './text.ts';
import { Touch } from './Touch.tsx';

const coarse = () => matchMedia('(pointer: coarse)').matches;

export function App({ game }: { game?: Game }) {
  const now = useCell(screen);
  const [from, setFrom] = useState<Screen>('menu');
  const open = (s: Screen) => { setFrom(screen.get()); go(s); };
  // What B, Esc and Back do on this screen
  back.do = { pause: () => go('play'), map: () => go(from), settings: () => go(from), credits: () => go(from), install: () => go(from) }[now as string] ?? (() => {});
  useEffect(() => {
    if (!game) return;
    hear((k) => { game.sound.wake(); game.sound.tick(k); });
    startNav(() => screen.get() === 'play', () => go('pause'));
    input.onKey = (code) => {
      const s = screen.get();
      if (s === 'title') setTimeout(() => go('menu')); // after this key, or it would press the first button too
      else if (code === 'KeyM' && s === 'play') { setFrom('play'); go('map'); }
      else if (code === 'KeyM' && s === 'map') back.do();
      else if (code === 'Escape') { if (s === 'play') go('pause'); else back.do(); }
    };
    const hide = () => { if (document.hidden && screen.get() === 'play') go('pause'); };
    // Esc frees the mouse first; the browser does not pass that key on
    const free = () => { if (!document.pointerLockElement && screen.get() === 'play' && !coarse()) go('pause'); };
    document.addEventListener('visibilitychange', hide);
    document.addEventListener('pointerlockchange', free);
    return () => { document.removeEventListener('visibilitychange', hide); document.removeEventListener('pointerlockchange', free); };
  }, [game]);
  switch (now) {
    case 'loading': return <Loading />;
    case 'title': return <button className="title" onClick={() => { game?.sound.wake(); go('menu'); }}><Logo /><span className="press">{coarse() ? 'Tap to start' : 'Press any key'}</span></button>;
    case 'menu': return <MainMenu open={open} />;
    case 'install': return <Panel name="Install"><div className="roll"><p>{apple ? INSTALL.apple : INSTALL.other}</p><p>{INSTALL.why}</p></div></Panel>;
    case 'pause': return <Menu name="Paused" items={[['Resume', () => go('play')], ['Map', () => open('map')], ['Settings', () => open('settings')]]} />;
    case 'play': return game ? <Hud game={game} open={open} /> : null;
    case 'map': return <Panel name="Map" wide>{game && <BigMap pack={game.pack} />}</Panel>;
    case 'settings': return <SettingsPanel />;
    case 'credits': return <Panel name="Credits"><Credits licence={game?.pack.licence ?? ''} /></Panel>;
    case 'error': return <Failure />;
  }
}

export function go(s: Screen): void {
  input.release();
  screen.set(s);
  if (s !== 'play') { if (document.pointerLockElement) document.exitPointerLock(); return; }
  if (!coarse()) { void (document.getElementById('view') as HTMLCanvasElement).requestPointerLock?.()?.catch?.(() => {}); return; }
  if (!document.fullscreenElement) {
    void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
      .then(() => (screen_().lock?.('landscape') as Promise<void> | undefined)?.catch(() => {})).catch(() => {});
  }
}
const screen_ = () => globalThis.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };

function Logo() {
  return <span className="logo"><i>Karachi</i><b>Surjani</b><b>Town</b></span>;
}

function Loading() {
  const p = useCell(progress), [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]);
  return <main className="load"><Logo /><p className="hint">{tip}</p><div className="bar" role="progressbar" aria-label="Loading" aria-valuenow={Math.round(p * 100)}><i style={{ transform: `scaleX(${p})` }} /></div></main>;
}

function MainMenu({ open }: { open: (s: Screen) => void }) {
  const k = useCell(kept), has = useCell(installed), can = useCell(canPrompt);
  const items: [string, () => void][] = [['Play', () => go('play')], ['Settings', () => open('settings')]];
  if (!has) items.push(['Install', () => (can ? void install() : open('install'))]);
  items.push(['Credits', () => open('credits')]);
  const state = k < 0 ? '' : k < 1 ? `\nSaving for offline play: ${Math.round(k * 100)}%` : '\nPlays without internet';
  return <Menu name="Surjani Town" note={(coarse() ? THUMBS : KEYS) + state} items={items} />;
}

function Menu({ name, items, note }: { name: string; items: [string, () => void][]; note?: string }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  return (
    <main className="menu">
      <h1>{name}</h1>
      <nav>{items.map(([word, act], i) => <button key={word} ref={i ? undefined : first} style={{ '--i': i } as React.CSSProperties} onClick={act}>{word}</button>)}</nav>
      {note && <p className="hint">{note}</p>}
    </main>
  );
}

function Panel({ name, children, wide }: { name: string; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLButtonElement>('.scroll button, .leave')?.focus({ preventScroll: true }), []);
  return <main className={`panel${wide ? ' wide' : ''}`} ref={ref}><h2>{name}</h2><div className="scroll">{children}</div><button className="leave" data-back onClick={() => back.do()}>Back</button></main>;
}

/** One setting: a click or right goes on, left goes back */
function Row({ word, value, onSide }: { word: string; value: string; onSide: (by: number) => void }) {
  const ref = useRef<HTMLButtonElement>(null), act = useRef(onSide);
  act.current = onSide;
  useEffect(() => {
    const b = ref.current!, f = (e: Event) => act.current((e as CustomEvent<number>).detail);
    b.addEventListener('side', f);
    return () => b.removeEventListener('side', f);
  }, []);
  return (
    <button className="set" ref={ref} data-row onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onSide(e.clientX && e.clientX < r.left + r.width * 0.68 && e.clientX > r.left + r.width * 0.45 ? -1 : 1); }}>
      <span>{word}</span><em><i>◂</i>{value}<i>▸</i></em>
    </button>
  );
}

const LEVEL_NAMES: Record<Level | 'auto', string> = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };
function SettingsPanel() {
  const s = useCell(settings), levels = Object.keys(LEVEL_NAMES) as (Level | 'auto')[];
  const slide = (k: 'sound' | 'look' | 'buttons', lo: number, hi: number, step: number) => (by: number) => {
    const v = s[k] + by * step;
    change({ [k]: Math.round((v > hi + 1e-6 ? lo : v < lo - 1e-6 ? hi : v) * 100) / 100 } as Partial<Settings>);
  };
  return (
    <Panel name="Settings">
      <Row word="Graphics" value={LEVEL_NAMES[s.level]} onSide={(by) => change({ level: levels[(levels.indexOf(s.level) + by + levels.length) % levels.length] })} />
      <Row word="Sound" value={`${Math.round(s.sound * 10)}`} onSide={slide('sound', 0, 1, 0.1)} />
      <Row word="Camera speed" value={s.look.toFixed(1)} onSide={slide('look', 0.4, 2.4, 0.2)} />
      <Row word="Camera up and down" value={s.invert ? 'Inverted' : 'Normal'} onSide={() => change({ invert: !s.invert })} />
      <Row word="Touch button size" value={`${Math.round(s.buttons * 100)}%`} onSide={slide('buttons', 0.8, 1.4, 0.1)} />
      <Row word="Touch buttons" value={s.lefty ? 'Left' : 'Right'} onSide={() => change({ lefty: !s.lefty })} />
      <Row word="Frame rate" value={s.fps ? 'Shown' : 'Hidden'} onSide={() => change({ fps: !s.fps })} />
    </Panel>
  );
}

function Credits({ licence }: { licence: string }) {
  return (
    <div className="roll">
      <h3>Map</h3><p>{licence}</p><p>Streets and the places of the houses follow the map. The face of each house does not.</p>
      <h3>People</h3><p>Based on Microsoft Rocketbox, MIT licence, © 2020 Microsoft. Clothes made for this game.</p>
      <h3>Textures</h3><p>Poly Haven, CC0, and our own.</p>
      <h3>Engine and type</h3><p>Babylon.js and Rapier, Apache 2.0. Anton and Rubik, SIL Open Font License.</p>
      <p>Full licence texts: /LICENSES.txt</p>
    </div>
  );
}

function Hud({ game, open }: { game: Game; open: (s: Screen) => void }) {
  const street = useCell(place), debug = useCell(debugText), say = useCell(hint), fps = useCell(rate), v = useCell(speed);
  return (
    <>
      <Touch />
      <div className="hud">
        <MiniMap pack={game.pack} onOpen={() => open('map')} label="Map" />
        <p className="where"><b>Sector 1</b>{street && <span key={street} dir="auto">{street}</span>}</p>
        <button className="stop" onClick={() => go('pause')} aria-label="Pause"><i /><i /></button>
        {say && <p className={`say${say.startsWith('get') ? ' key' : ''}`}>{!coarse() && say.startsWith('get') && <kbd>E</kbd>}{HINTS[say]}</p>}
        {v >= 0 && <p className="speed"><b>{v}</b>km/h</p>}
        {fps && !debug && <output className="debug">{fps}</output>}
        {debug && <output className="debug">{debug}</output>}
      </div>
    </>
  );
}

function Failure() {
  const p = useCell(problem);
  return <main className="menu fail"><h1>The street is closed</h1><p className="hint">{p.split('\n')[0]}</p><nav><button onClick={() => location.reload()}>Try again</button></nav></main>;
}
