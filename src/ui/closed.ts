import type { SoundEngine } from '../audio/soundEngine';

const SCROLLS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'PageUp', 'PageDown', 'Home', 'End']);
const TAKES_KEYS = 'input, textarea, select';

/** Whether something under the pointer has a list of its own that can be moved. */
function movesInside(target: EventTarget | null): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
  }
  return false;
}

/** Only for the build that runs in the frame of somebody else's page (`CLOSED`). */
export function liveInFrame(sound: () => SoundEngine): void {
  // What is not for the game must not move the page around it
  window.addEventListener('keydown', (e) => {
    const target = e.target as Element;
    if (!SCROLLS.has(e.code) || target.closest?.(TAKES_KEYS) || (e.code === 'Space' && target.closest?.('button, a, summary'))) return;
    if (!movesInside(document.activeElement)) e.preventDefault();
  });
  window.addEventListener('wheel', (e) => {
    if (!movesInside(e.target)) e.preventDefault();
  }, { passive: false });
  // iOS stops the sound for a call or a notice, and gives it back only when a finger is lifted
  document.addEventListener('touchend', () => sound().back(), { passive: true });
}
