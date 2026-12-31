import { Cell } from '../core/store.ts';

/** How much of the game is on the device: -1 not yet known, 0 to 1 on the way, 1 plays without a network */
export const kept = new Cell(-1);

interface Prompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let prompt: Prompt | null = null;
export const canPrompt = new Cell(false);
export const installed = new Cell(matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true);
export const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e as Prompt; canPrompt.set(true); });
addEventListener('appinstalled', () => { installed.set(true); prompt = null; canPrompt.set(false); });

export async function install(): Promise<void> {
  const p = prompt;
  if (!p) return;
  prompt = null; canPrompt.set(false); // it can be shown only once
  await p.prompt();
}

/** Called when the game stands, so that the first start does not share the line with it. */
export async function keep(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', ({ data }) => {
    if (typeof data?.kept === 'number') kept.set(Math.min(0.99, data.kept));
    if (data?.failed) kept.set(-1);
  });
  try {
    const old = !!navigator.serviceWorker.controller;
    await navigator.serviceWorker.register('/play/sw.js', { scope: '/play/' });
    if (!old) kept.set(0);
    await navigator.serviceWorker.ready;
    kept.set(1);
    void navigator.storage?.persist?.();
  } catch (e) { kept.set(-1); console.info('not kept for offline:', e); }
}
