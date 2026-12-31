import { useEffect, useState } from 'react';
import { change, settings, type Language, type Level } from '../core/settings.ts';
import { debugText, hint, place, problem, progress, screen, speed, useCell, type Screen } from '../core/store.ts';
import type { Game } from '../game.ts';
import { input } from '../player/input.ts';
import { BigMap, MiniMap } from './Maps.tsx';
import { say, useText, type Word } from './text.ts';
import { Touch } from './Touch.tsx';

const coarse = () => matchMedia('(pointer: coarse)').matches;

export function App({ game }: { game?: Game }) {
  const now = useCell(screen);
  const { language } = useCell(settings);
  const [from, setFrom] = useState<Screen>('start');
  useEffect(() => {
    document.documentElement.lang = { roman: 'ur-Latn', urdu: 'ur', english: 'en' }[language];
    document.documentElement.dir = language === 'urdu' ? 'rtl' : 'ltr';
    if (language === 'urdu') void Promise.all([import('@fontsource/noto-nastaliq-urdu/arabic-400.css'), import('@fontsource/noto-nastaliq-urdu/arabic-700.css')]);
  }, [language]);
  useEffect(() => {
    input.onKey = (code) => {
      const s = screen.get();
      if (code === 'KeyM' && s === 'play') go('map');
      else if (code === 'KeyM' && s === 'map') go('play');
      else if (code === 'Escape' && s === 'play') go('pause');
      else if (code === 'Escape' && s === 'pause') go('play');
      else if (code === 'Escape' && s === 'map') go('play');
    };
    const hide = () => { if (document.hidden && screen.get() === 'play') go('pause'); };
    // Esc frees the mouse first; the browser does not pass that key on
    const free = () => { if (!document.pointerLockElement && screen.get() === 'play' && !coarse()) go('pause'); };
    document.addEventListener('visibilitychange', hide);
    document.addEventListener('pointerlockchange', free);
    return () => { document.removeEventListener('visibilitychange', hide); document.removeEventListener('pointerlockchange', free); };
  }, []);
  const open = (s: Screen) => { setFrom(screen.get()); go(s); };
  switch (now) {
    case 'loading': return <Loading />;
    case 'start': return <Start open={open} />;
    case 'play': return game ? <Hud game={game} /> : null;
    case 'pause': return <Pause open={open} />;
    case 'map': return <Sheet title="map" back={() => go('play')} wide>{game && <BigMap pack={game.pack} />}</Sheet>;
    case 'settings': return <SettingsSheet back={() => go(from)} />;
    case 'credits': return <Credits back={() => go(from)} licence={game?.pack.licence ?? ''} />;
    case 'error': return <Failure />;
  }
}

export function go(s: Screen): void {
  input.release();
  screen.set(s);
  if (s === 'play' && !coarse()) void (document.getElementById('view') as HTMLCanvasElement).requestPointerLock?.()?.catch?.(() => {});
  else if (document.pointerLockElement) document.exitPointerLock();
}

function Loading() {
  const p = useCell(progress), t = useText();
  return (
    <main className="cover">
      <Title />
      <div className="load"><p>{t('loading')}</p><div className="bar" role="progressbar" aria-valuenow={Math.round(p * 100)}><i style={{ width: `${p * 100}%` }} /></div></div>
    </main>
  );
}

function Title() {
  const t = useText();
  return <header className="name"><p className="plate">{t('sector')} 1</p><h1>{t('title')}</h1><p className="tag">{t('tagline')}</p></header>;
}

function Start({ open }: { open: (s: Screen) => void }) {
  const t = useText();
  return (
    <main className="cover see">
      <Title />
      <nav className="menu">
        <button className="main" onClick={() => go('play')}>{t('play')}</button>
        <div className="row"><button onClick={() => open('settings')}>{t('settings')}</button><button onClick={() => open('credits')}>{t('credits')}</button></div>
        <Languages />
        <p className="hint">{t(coarse() ? 'touch' : 'keys')}</p>
        {coarse() && <p className="hint upright">{t('turn')}</p>}
      </nav>
    </main>
  );
}

function Languages() {
  const { language } = useCell(settings);
  return (
    <div className="pick" role="group" aria-label={say('language', language)}>
      {(['roman', 'urdu', 'english'] as Language[]).map((l) => (
        <button key={l} aria-pressed={l === language} lang={l === 'urdu' ? 'ur' : undefined} onClick={() => change({ language: l })}>{{ roman: 'Roman', urdu: 'اردو', english: 'English' }[l]}</button>
      ))}
    </div>
  );
}

function Hud({ game }: { game: Game }) {
  const t = useText(), street = useCell(place), debug = useCell(debugText), say = useCell(hint), v = useCell(speed);
  return (
    <>
      <Touch />
      <div className="hud">
        <MiniMap pack={game.pack} onOpen={() => go('map')} label={t('map')} />
        <p className="where"><b>{t('sector')} 1</b>{street && <span dir="auto">{street}</span>}</p>
        <button className="stop" onClick={() => go('pause')} aria-label={t('pause')}><i /><i /></button>
        {say && <p className={`say${say.startsWith('get') ? ' key' : ''}`}>{!coarse() && say.startsWith('get') && <kbd>E</kbd>}{t(say)}</p>}
        {v >= 0 && <p className="speed"><b>{v}</b> km/h</p>}
        {debug && <output className="debug">{debug}</output>}
      </div>
    </>
  );
}

function Pause({ open }: { open: (s: Screen) => void }) {
  const t = useText();
  return (
    <main className="cover see">
      <header className="name"><p className="plate">{t('sector')} 1</p><h1>{t('pause')}</h1></header>
      <nav className="menu">
        <button className="main" onClick={() => go('play')}>{t('resume')}</button>
        <div className="row"><button onClick={() => open('map')}>{t('map')}</button><button onClick={() => open('settings')}>{t('settings')}</button></div>
      </nav>
    </main>
  );
}

export function Sheet({ title, back, children, wide }: { title: Word; back: () => void; children: React.ReactNode; wide?: boolean }) {
  const t = useText();
  return <main className={`sheet${wide ? ' wide' : ''}`}><header><h2>{t(title)}</h2><button onClick={back}>{t('back')}</button></header><section>{children}</section></main>;
}

function SettingsSheet({ back }: { back: () => void }) {
  const t = useText(), s = useCell(settings);
  return (
    <Sheet title="settings" back={back}>
      <div className="field"><h3>{t('language')}</h3><Languages /></div>
      <div className="field"><h3>{t('graphics')}</h3>
        <div className="pick">{(['auto', 'low', 'medium', 'high', 'ultra'] as (Level | 'auto')[]).map((l) => <button key={l} aria-pressed={s.level === l} onClick={() => change({ level: l })}>{t(l)}</button>)}</div></div>
      <label className="field"><h3>{t('sound')}</h3><input type="range" min="0" max="1" step="0.05" value={s.sound} onChange={(e) => change({ sound: +e.target.value })} /></label>
      <label className="field"><h3>{t('look')}</h3><input type="range" min="0.3" max="2.5" step="0.1" value={s.look} onChange={(e) => change({ look: +e.target.value })} /></label>
      <label className="field"><h3>{t('buttons')}</h3><input type="range" min="0.75" max="1.5" step="0.05" value={s.buttons} onChange={(e) => change({ buttons: +e.target.value })} /></label>
      <label className="field line"><h3>{t('invert')}</h3><input type="checkbox" checked={s.invert} onChange={(e) => change({ invert: e.target.checked })} /></label>
      <label className="field line"><h3>{t('lefty')}</h3><input type="checkbox" checked={s.lefty} onChange={(e) => change({ lefty: e.target.checked })} /></label>
    </Sheet>
  );
}

function Credits({ back, licence }: { back: () => void; licence: string }) {
  const t = useText();
  return <Sheet title="credits" back={back}><h3>{t('mapData')}</h3><p dir="ltr">{licence}</p><p>{t('fronts')}</p>
    <h3>{t('art')}</h3><p dir="ltr">Textures: Poly Haven (CC0). People: based on Microsoft Rocketbox (MIT, © 2020 Microsoft), clothes our own. Fonts: Rubik, Noto Nastaliq Urdu (OFL). Engine: Babylon.js, Rapier (Apache-2.0). <a href="/LICENSES.txt">Licences</a></p></Sheet>;
}

function Failure() {
  const t = useText(), p = useCell(problem);
  return <main className="cover"><header className="name"><h1>{t('error')}</h1><p className="tag" dir="ltr">{p.split('\n')[0]}</p></header><nav className="menu"><button className="main" onClick={() => location.reload()}>{t('retry')}</button></nav></main>;
}
