/** Moves through menus with keys or a gamepad. Buttons in one column; left and right change the value of a row. */
type Sounds = (kind: 'move' | 'ok' | 'back') => void;
let sound: Sounds = () => {};
export const hear = (s: Sounds): void => { sound = s; };

const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.menu button, .panel button, .won button')].filter((b) => !b.disabled);
export const back = { do: (): void => {} };

function move(by: number): void {
  const list = buttons();
  if (!list.length) return;
  const i = list.indexOf(document.activeElement as HTMLButtonElement);
  const next = list[i < 0 ? 0 : (i + by + list.length) % list.length];
  next.focus(); next.scrollIntoView({ block: 'nearest' });
  sound('move');
}
function side(by: number): void {
  const b = document.activeElement as HTMLElement | null;
  if (b?.dataset.row !== undefined) b.dispatchEvent(new CustomEvent('side', { detail: by }));
}

export function startNav(playing: () => boolean, pause: () => void): void {
  addEventListener('keydown', (e) => {
    if (playing()) return;
    const by: Record<string, () => void> = { ArrowDown: () => move(1), KeyS: () => move(1), ArrowUp: () => move(-1), KeyW: () => move(-1), ArrowLeft: () => side(-1), KeyA: () => side(-1), ArrowRight: () => side(1), KeyD: () => side(1), Tab: () => move(e.shiftKey ? -1 : 1) };
    if (by[e.code]) { e.preventDefault(); by[e.code](); }
  });
  // Every button of the interface answers the finger and the mouse
  document.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest?.('button'); if (b && !b.closest('.touch')) sound(b.dataset.back === undefined ? 'ok' : 'back'); }, true);
  document.addEventListener('pointerover', (e) => { const b = (e.target as HTMLElement).closest?.<HTMLButtonElement>('.menu button, .panel button, .won button'); if (e.pointerType === 'mouse' && b && b !== document.activeElement) { b.focus({ preventScroll: true }); sound('move'); } });
  let held = new Set<number>(), again = 0;
  const look = (now: number) => {
    requestAnimationFrame(look);
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (!pad) return;
    const down = new Set<number>();
    pad.buttons.forEach((b, i) => { if (b.pressed) down.add(i); });
    if (pad.axes[1] < -0.6) down.add(12); if (pad.axes[1] > 0.6) down.add(13); if (pad.axes[0] < -0.6) down.add(14); if (pad.axes[0] > 0.6) down.add(15);
    const fresh = (i: number) => down.has(i) && (!held.has(i) || (i > 11 && i < 16 && now > again));
    if (playing()) { if (fresh(9)) pause(); } else {
      const act = [12, 13, 14, 15].find(fresh);
      if (act !== undefined) { again = now + (held.has(act) ? 110 : 380); if (act < 14) move(act === 12 ? -1 : 1); else side(act === 14 ? -1 : 1); }
      if ((down.has(0) && !held.has(0)) || (down.has(9) && !held.has(9))) {
        const t = document.querySelector<HTMLElement>('.title');
        if (t) t.click(); else { const b = document.activeElement as HTMLElement; if (b?.tagName === 'BUTTON') b.click(); else move(0); }
      }
      if (down.has(1) && !held.has(1)) back.do();
    }
    held = down;
  };
  requestAnimationFrame(look);
}
