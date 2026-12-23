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

/** Smallest stages the two layouts are drawn for. Every screen shows one of them, scaled as a whole. */
const PHONE = { width: 693, height: 390 };
const LARGE = { width: 1180, height: 720 };

/** Scales the interface so that a small phone shows the same arrangement as a large one. */
export function fitInterface(): void {
  const el = document.getElementById('ui-fit');
  if (!el) return;
  const { width, height } = stageSize();
  const probe = document.createElement('i');
  probe.className = 'g';
  probe.style.cssText = 'position:absolute;visibility:hidden;width:calc(var(--sl) + var(--sr));height:calc(var(--st) + var(--sb))';
  const phone = height < 620 || width < 1000;
  el.style.setProperty('--fit', '1');
  el.append(probe);
  // Room lost to a notch, beyond the margins the layout has anyway
  const lostX = Math.max(0, probe.offsetWidth - 32);
  const lostY = Math.max(0, probe.offsetHeight - 24);
  probe.remove();
  const design = phone ? PHONE : LARGE;
  const scale = Math.min((height - lostY) / design.height, (width - lostX) / design.width, 2.5);
  el.classList.toggle('small', phone);
  el.style.setProperty('--fit', scale.toFixed(4));
  el.style.width = `${width / scale}px`;
  el.style.height = `${height / scale}px`;
  el.style.transform = scale === 1 ? '' : `scale(${scale})`;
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
