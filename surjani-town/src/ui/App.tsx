import { useEffect, useRef, useState } from 'react';
import { fromFile, game as saved, kept as going, toFile } from '../core/save.ts';
import { change, settings, type Level, type Settings } from '../core/settings.ts';
import { dark, debugText, found, goal, hint, line, place, problem, progress, rate, reward, screen, speed, talk, useCell, type Screen } from '../core/store.ts';
import type { Game } from '../game.ts';
import { input } from '../player/input.ts';
import { apple, canPrompt, install, installed, kept } from '../pwa/keep.ts';
import { BigMap, MiniMap } from './Maps.tsx';
import { back, hear, startNav } from './nav.ts';
import { FIND_STAR, FOR_A_STAR, JOBS, SIDE_STAR } from '../missions/jobs.ts';
import { HINTS, INSTALL, KEYS, THUMBS, TIPS } from './text.ts';
import { Touch } from './Touch.tsx';

const coarse = () => matchMedia('(pointer: coarse)').matches;

export function App({ game }: { game?: Game }) {
  const now = useCell(screen);
  const [from, setFrom] = useState<Screen>('menu');
  const open = (s: Screen) => { setFrom(screen.get()); go(s); };
  // What B, Esc and Back do on this screen
  back.do = { pause: () => go('play'), map: () => go(from), settings: () => go(from), credits: () => go(from), install: () => go(from), anew: () => go('menu'), progress: () => go(from), talk: () => { game?.answer(false); go('play'); }, reward: () => go('play') }[now as string] ?? (() => {});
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
  return <>{view()}<Dark /></>;
  function view() { switch (now) {
    case 'loading': return <Loading />;
    case 'title': return <button className="title" onClick={() => { game?.sound.wake(); go('menu'); }}><Logo /><span className="press">{coarse() ? 'Tap to start' : 'Press any key'}</span></button>;
    case 'menu': return <MainMenu game={game} open={open} />;
    case 'anew': return <Menu name="Start again?" note="Your money and your finished jobs will be gone." items={[['Keep playing', () => void game?.enter(false).then(() => go('play'))], ['Start again', () => void game?.enter(true).then(() => go('play'))]]} />;
    case 'progress': return <Panel name="Sector 1">{game && <Progress game={game} />}</Panel>;
    case 'talk': return game ? <Talk game={game} /> : null;
    case 'reward': return <Reward />;
    case 'install': return <Panel name="Install"><div className="roll"><p>{apple ? INSTALL.apple : INSTALL.other}</p><p>{INSTALL.why}</p></div></Panel>;
    case 'pause': return <Menu name="Paused" items={[['Resume', () => go('play')], ['Map', () => open('map')], ['Sector 1', () => open('progress')], ...(game?.missions.now ? [['Give up the job', () => { game.giveUp(); go('play'); }] as [string, () => void]] : []), ['Settings', () => open('settings')]]} />;
    case 'play': return game ? <Hud game={game} open={open} /> : null;
    case 'map': return <Panel name="Map" wide>{game && <BigMap pack={game.pack} seen={seen(game)} />}</Panel>;
    case 'settings': return <SettingsPanel />;
    case 'credits': return <Panel name="Credits"><Credits licence={game?.pack.licence ?? ''} /></Panel>;
    case 'error': return <Failure />;
  } }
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

function MainMenu({ game, open }: { game?: Game; open: (s: Screen) => void }) {
  const has2 = useCell(going), begin = (anew: boolean) => void game?.enter(anew).then(() => go('play'));
  const k = useCell(kept), has = useCell(installed), can = useCell(canPrompt);
  const items: [string, () => void][] = has2 ? [['Continue', () => begin(false)], ['New Game', () => open('anew')]] : [['New Game', () => begin(true)]];
  items.push(['Settings', () => open('settings')]);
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
  const [file, setFile] = useState('File');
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
      <Row word="Saved game" value={file} onSide={(by) => setFile(by > 0 ? (toFile(), 'Written') : (void fromFile().then((ok) => setFile(ok ? 'Brought in' : 'Not a saved game')), '...'))} />
      <p className="hint">Saved game: right writes it into a file, left brings one in.</p>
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

const seen = (game: Game) => { const s = saved.get().found; return game.finds.filter((f) => s.includes(f.id)); };

function Star({ on }: { on: boolean }) { return <svg className={`star${on ? ' on' : ''}`} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.6l3 6.9 7.4.6-5.6 4.9 1.7 7.3L12 17.5 5.5 21.3l1.7-7.3L1.6 9.1 9 8.5z" /></svg>; }

/** The three stars of the sector and what is still wanted for them */
function Progress({ game }: { game: Game }) {
  const s = useCell(saved), t = game.tally;
  return (
    <div className="roll stars">
      <h3><Star on={t.stars[0]} />Story jobs: {Math.min(t.story, FOR_A_STAR)} of {FOR_A_STAR}</h3>
      <p>{JOBS.filter((j) => !j.side && s.jobs[j.id]).map((j) => j.name).join(', ') || 'Look for the amber lozenges.'}</p>
      <h3><Star on={t.stars[1]} />Side jobs: {Math.min(t.side, SIDE_STAR)} of {SIDE_STAR}</h3>
      <p>Teal lozenges. The same people have new errands every time.</p>
      <h3><Star on={t.stars[2]} />Places found: {t.finds} of {FIND_STAR}</h3>
      <p>{seen(game).map((f) => f.name).join(', ') || 'Nobody tells you where they are. Look round.'}</p>
      <p className="hint">Two stars will open Sector 2. It is being built and is not in the game yet.</p>
    </div>
  );
}

/** The talk before a job: one line after the other, then yes or no */
function Talk({ game }: { game: Game }) {
  const t = useCell(talk), [n, setN] = useState(0), last = !t || n >= t.lines.length - 1;
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), [n]);
  if (!t) return null;
  const say = (yes: boolean) => { game.answer(yes); go('play'); };
  return (
    <main className="menu talk">
      <p className="who">{t.who}</p>
      <p className="says" key={n} aria-live="polite">{t.lines[n]}</p>
      {last && <p className="deal"><b>Rs {t.pay}</b> and up to Rs {t.tip} more {t.well}.{t.time > 0 && ` ${clock(t.time)} minutes.`}</p>}
      <nav>{last ? <><button ref={first} style={{ '--i': 0 } as React.CSSProperties} onClick={() => say(true)}>I'll do it</button><button data-back style={{ '--i': 1 } as React.CSSProperties} onClick={() => say(false)}>Not now</button></>
        : <button ref={first} onClick={() => setN(n + 1)}>Go on</button>}</nav>
    </main>
  );
}

const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

/** Counts up to a number, a coin at a time */
function useCount(to: number, after: number): number {
  const [v, set] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { set(to); return; }
    let id = 0; const t0 = performance.now() + after;
    const f = (t: number) => { const k = Math.max(0, Math.min(1, (t - t0) / 900)); set(Math.round(to * (1 - (1 - k) ** 3))); if (k < 1) id = requestAnimationFrame(f); };
    id = requestAnimationFrame(f);
    return () => cancelAnimationFrame(id);
  }, [to, after]);
  return v;
}

function Reward() {
  const r = useCell(reward), pay = useCount(r ? r.pay + r.tip : 0, 700), first = useRef<HTMLButtonElement>(null), { money } = useCell(saved);
  // Not at once, or the key that handed over the last glass would press it too
  useEffect(() => { const t = setTimeout(() => first.current?.focus({ preventScroll: true }), 900); return () => clearTimeout(t); }, []);
  if (!r) return null;
  return (
    <main className={`won${r.ok ? '' : ' lost'}`}>
      <h1><span>{r.star ? 'A star!' : r.ok ? 'Job done' : 'Not today'}</span></h1>
      <p className="says">{r.late}</p>
      {r.ok && <>
        <p className="sum">Rs {pay}</p>
        <p className="deal">{r.tip ? `Rs ${r.tip} of it on top for good work. ` : ''}{clock(r.seconds)}{r.best ? ', your best time' : ''}. In your pocket: Rs {money}.</p>
        {r.star && <p className="earned"><Star on />{r.star}</p>}
        <div className="steps" role="img" aria-label={`${r.done} of ${r.need} jobs for a star`}>{Array.from({ length: r.need }, (_, i) => <i key={i} className={i < r.done ? 'on' : ''} style={{ '--i': i } as React.CSSProperties} />)}<span>{Math.min(r.done, r.need)} of {r.need} jobs to a star</span></div>
      </>}
      <nav className="menu-like"><button ref={first} onClick={() => go('play')}>Back to the street</button></nav>
    </main>
  );
}

export function Dark() { return <div className={`dark${useCell(dark) ? ' on' : ''}`} aria-hidden="true" />; }

/** Hints that are no offer to press something */
const NO = ['slower', 'noRoom'];
function Hud({ game, open }: { game: Game; open: (s: Screen) => void }) {
  const street = useCell(place), debug = useCell(debugText), say = useCell(hint), fps = useCell(rate), v = useCell(speed), g = useCell(goal), said = useCell(line), here = useCell(found), { money } = useCell(saved);
  return (
    <>
      <Touch />
      <div className="hud">
        <MiniMap pack={game.pack} onOpen={() => open('map')} label="Map" />
        <p className="where"><b>Sector 1</b>{street && <span key={street} dir="auto">{street}</span>}</p>
        <p className="money">Rs {money.toLocaleString('en')}</p>
        {g && <p className={`goal${g.left >= 0 && g.left < 30 ? ' hurry' : ''}`}><b key={g.text}>{g.text}</b><span>{g.far >= 0 && `${g.far} m`}{g.left >= 0 && <em>{clock(g.left)}</em>}</span>{g.meter && <span className="meter"><i><u style={{ transform: `scaleX(${g.meter.v})` }} /></i>{g.meter.word}: {g.meter.note}</span>}</p>}
        {here && <p className="found" role="status" key={here.name}>{here.star && <span className="count">A star!</span>}<b>{here.name}</b><span>{here.says}</span><span className="count">{here.n} of {FIND_STAR} places, Rs 50</span></p>}
        {said && !here && <p className="line" key={said.says} role="status"><b>{said.who}</b>{said.says}</p>}
        <button className="stop" onClick={() => go('pause')} aria-label="Pause"><i /><i /></button>
        {say && <p className={`say${!NO.includes(say) ? ' key' : ''}`}>{!coarse() && !NO.includes(say) && <kbd>E</kbd>}{HINTS[say]}</p>}
        {v >= 0 && <p className="speed"><b>{v}</b>km/h</p>}
        {fps && !debug && <output className="debug">{fps}</output>}
        {debug && <output className="debug">{debug}</output>}
        {g?.meter?.lean !== undefined && <div className="balance" role="img" aria-label={`Ladder leans ${g.meter.lean > 0 ? 'right' : 'left'}`}><i className={Math.abs(g.meter.lean) > 0.6 ? 'bad' : ''} style={{ transform: `translateX(${g.meter.lean * 100}%)` }} /></div>}
      </div>
    </>
  );
}

function Failure() {
  const p = useCell(problem);
  return <main className="menu fail"><h1>The street is closed</h1><p className="hint">{p.split('\n')[0]}</p><nav><button onClick={() => location.reload()}>Try again</button></nav></main>;
}
