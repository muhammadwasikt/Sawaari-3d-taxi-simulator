import '@fontsource-variable/rubik/wght.css';
import '@fontsource/anton/latin-400.css';
import './ui/style.css';
import { createRoot } from 'react-dom/client';
import { problem, screen } from './core/store.ts';
import { Game } from './game.ts';
import { input } from './player/input.ts';
import { keep } from './pwa/keep.ts';
import { App } from './ui/App.tsx';

const canvas = document.getElementById('view') as HTMLCanvasElement;

async function boot(): Promise<void> {
  try {
    const game = new Game(canvas);
    (globalThis as { surjani?: Game }).surjani = game; // for the checks in tools/
    root.render(<App game={game} />);
    await game.load();
    input.start(canvas);
    game.start();
    screen.set('title');
    void keep();
  } catch (e) {
    console.error(e);
    problem.set(String((e as Error)?.message ?? e));
    screen.set('error');
  }
}

// Nothing here may behave like a page
for (const e of ['contextmenu', 'gesturestart', 'dragstart', 'selectstart']) addEventListener(e, (v) => v.preventDefault());

const root = createRoot(document.getElementById('ui')!);
root.render(<App />);
void boot();
