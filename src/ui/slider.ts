import { stageRect, stageTurn, toStage } from './viewport';

/**
 * Sliders on a turned stage. Browsers follow the finger only along the glass, so a slider that
 * stands upright there would jump to the touched place and then stay.
 */
export function guideSliders(): void {
  let slider: HTMLInputElement | null = null;
  let finger = -1;
  const follow = (e: PointerEvent, el: HTMLInputElement) => {
    const r = stageRect(el);
    const [min, max, step] = [Number(el.min), Number(el.max), Number(el.step) || 1];
    // The knob has a width, and its middle does not reach the ends
    const knob = 8;
    let part = (toStage(e.clientX, e.clientY).x - r.left - knob) / Math.max(1, r.width - 2 * knob);
    if (getComputedStyle(el).direction === 'rtl') part = 1 - part;
    const value = min + Math.round((Math.max(0, Math.min(1, part)) * (max - min)) / step) * step;
    if (Math.abs(Number(el.value) - value) < step / 2) return;
    el.value = String(value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  window.addEventListener('pointerdown', (e) => {
    const el = e.target as HTMLInputElement;
    if (stageTurn() === 0 || !el.matches?.('input[type=range]')) return;
    slider = el;
    finger = e.pointerId;
    follow(e, el);
  });
  window.addEventListener('pointermove', (e) => {
    if (slider && e.pointerId === finger) follow(e, slider);
  });
  const end = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    const el = slider;
    slider = null;
    finger = -1;
    el?.dispatchEvent(new Event('change', { bubbles: true }));
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
