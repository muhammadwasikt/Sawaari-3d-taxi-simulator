/**
 * The game is always seen in landscape. On a phone held upright whose browser
 * cannot lock the screen, the whole stage is turned by 90 degrees instead. This
 * module knows about that turn, so the rest of the game can think in landscape.
 */
let turned = false;

export const isTurned = (): boolean => turned;

export function setTurned(value: boolean): void {
  turned = value;
  document.documentElement.classList.toggle('turned', value);
}

/** Size of the game's stage in CSS pixels. */
export function stageSize(): { width: number; height: number } {
  return turned ? { width: innerHeight, height: innerWidth } : { width: innerWidth, height: innerHeight };
}

/** Turns a point of the browser window into a point of the stage. */
export function toStage(clientX: number, clientY: number): { x: number; y: number } {
  return turned ? { x: clientY, y: innerWidth - clientX } : { x: clientX, y: clientY };
}

export interface StageRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** Where an element lies on the stage. */
export function stageRect(el: Element): StageRect {
  const r = el.getBoundingClientRect();
  if (!turned) return r;
  const { x: left, y: bottom } = toStage(r.left, r.top);
  const { x: right, y: top } = toStage(r.right, r.bottom);
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}
