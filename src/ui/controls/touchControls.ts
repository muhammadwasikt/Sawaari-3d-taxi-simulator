import type { SawariGameEngine } from '../../sim/gameEngine';
import type { GameSettings, SteeringMode } from '../../types';
import { icon } from '../icons';
import { esc } from '../screens';
import { text, type TextKey } from '../strings';
import { stageSize, isTurned } from '../viewport';
import { TiltSteering } from './tilt';
import { WheelTurn, wheelLock, type Point } from './wheel';

interface Host {
  engine: SawariGameEngine;
  settings(): GameSettings;
  toast(message: string): void;
  /** Goes back to the arrows, for example when the phone has no sensor. */
  useMode(mode: SteeringMode): void;
}

type Grip = { finger: number; part: 'horn' | 'rim' };
type AskForSensor = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** How far the picture is turned on the phone. A turned stage is held on its side while the browser says upright. */
function screenAngle(): number {
  const own = screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0;
  return (((own + (isTurned() ? 90 : 0)) % 360) + 360) % 360;
}

const WHEEL = `<svg viewBox="0 0 120 120" aria-hidden="true">
  <defs><linearGradient id="tw-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a525d"/><stop offset="1" stop-color="#1b1f25"/></linearGradient>
    <linearGradient id="tw-spoke" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7b8490"/><stop offset="1" stop-color="#3a414b"/></linearGradient></defs>
  <path d="M14 56 46 50v20L15 68zM106 56 74 50v20l31-2zM51 72h18l-4 36H55z" fill="url(#tw-spoke)"/>
  <circle cx="60" cy="60" r="51" fill="none" stroke="#0a0c0f" stroke-width="17"/>
  <circle cx="60" cy="60" r="51" fill="none" stroke="url(#tw-rim)" stroke-width="13"/>
  <path d="M10 49a51 51 0 0 0 0 22M110 49a51 51 0 0 1 0 22" fill="none" stroke="#0d0f13" stroke-width="13"/>
  <rect x="56.500" y="2" width="7" height="14" rx="1.500" fill="#ffb21a"/>
</svg>`;

/**
 * Everything the fingers hold while driving. It lives beside the rest of the interface and
 * is rebuilt only when its own setup changes, so nothing that is drawn anew elsewhere can
 * take a wheel or a pedal out of the player's hand.
 */
export class TouchControls {
  readonly el = document.createElement('div');
  readonly wheel = new WheelTurn();
  readonly tilt = new TiltSteering();
  private drawn = '';
  private visible = false;
  private inScene = false;
  private frame = 0;
  private last = 0;
  private held = new Map<string, Set<number>>();
  private grips = new Map<number, Grip>();
  private flat: HTMLElement | null = null;
  private face: HTMLElement | null = null;
  private cabin: HTMLElement | null = null;
  private needle: HTMLElement | null = null;
  private place = '';
  private parkSince = 0;
  private parked = false;
  private listening = false;
  private allowed = false;
  private waitTimer = 0;
  /** Settings show the steering live, also while the game stands still. */
  private trying: HTMLElement | null = null;

  constructor(private host: Host) {
    this.el.id = 'touch-layer';
    this.el.className = 'g touch-layer';
    this.el.dir = 'ltr';
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    window.addEventListener('blur', () => this.releaseAll());
    window.addEventListener('pagehide', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.releaseAll();
      else this.tilt.centre();
    });
  }

  private t = (key: TextKey) => esc(text(this.host.settings().language, key));

  /** Called with every redraw of the interface; does nothing unless its own setup changed. */
  sync(visible: boolean): void {
    const { steeringMode, language, steeringSensitivity } = this.host.settings();
    this.wheel.lock = wheelLock(steeringSensitivity);
    this.tilt.sensitivity = steeringSensitivity;
    const starts = visible && !this.visible;
    if (this.visible && !visible) this.releaseAll();
    this.visible = visible;
    this.el.hidden = !visible;
    const want = `${steeringMode}:${language}`;
    if (visible && this.drawn !== want) {
      this.releaseAll();
      this.drawn = want;
      this.draw(steeringMode);
    }
    if (steeringMode !== 'tilt') this.stopTilt();
    else if (starts) {
      // A new start is a new way of holding the phone
      this.tilt.centre();
      this.toldToRaise = false;
      void this.startTilt();
    }
    if (steeringMode !== 'wheel' || !visible) this.host.engine.setHandWheel(null);
    if (!visible) this.host.engine.setAnalogSteer(0);
    this.run();
  }

  /** While people act on the screen, nothing is held. */
  setScene(on: boolean): void {
    if (on && !this.inScene) this.releaseAll();
    this.inScene = on;
  }

  releaseAll(): void {
    this.held.clear();
    this.grips.clear();
    this.wheel.releaseAll();
    this.parked = false;
    for (const el of this.el.querySelectorAll('.on')) el.classList.remove('on');
    const { engine } = this.host;
    engine.setTouchInput({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    engine.setAnalogSteer(0);
    engine.setHorn(false);
  }

  // ---- Drawing ----------------------------------------------------------------------

  private draw(mode: SteeringMode): void {
    const { t } = this;
    const hold = (kind: string, cls: string, label: TextKey, inner: string) =>
      `<button type="button" class="${cls}" data-hold="${kind}" aria-label="${t(label)}" title="${t(label)}" tabindex="-1">${inner}</button>`;
    const steering = {
      buttons: `${hold('left', 'steer', 'steerLeft', icon('left', 40))}${hold('right', 'steer', 'steerRight', icon('right', 40))}`,
      wheel: `<div class="touch-wheel" data-wheel="flat" role="slider" aria-label="${t('steering')}" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0">
          <div class="tw-face">${WHEEL}</div><span class="tw-hub">${icon('horn', 26)}</span></div>`,
      tilt: `<div class="tilt-box"><button type="button" class="tilt-centre" data-tap="centre" tabindex="-1">${icon('straight', 20)}<span>${t('centre')}</span></button>
          <div class="steer-gauge" aria-hidden="true"><i></i></div></div>`,
    }[mode];
    this.el.dataset.mode = mode;
    this.el.innerHTML = `${mode === 'wheel' ? '<div class="cabin-wheel" data-wheel="cabin" hidden></div>' : ''}
      <div class="touch-steer">${steering}</div>
      <div class="touch-pedals">
        <div class="small-tools"><button type="button" class="tool" data-tap="road" aria-label="${t('unstick')}" title="${t('unstick')}" tabindex="-1">${icon('tow', 26)}</button>
          ${hold('horn', 'tool horn', 'hornKey', icon('horn', 26))}
          ${hold('park', 'tool park', 'handbrake', 'P')}</div>
        ${hold('brake', 'pedal brake', 'brake', '<i></i><i></i><i></i>')}
        ${hold('throttle', 'pedal gas', 'gas', '<i></i><i></i><i></i><i></i>')}
      </div>`;
    this.flat = this.el.querySelector('[data-wheel=flat]');
    this.face = this.el.querySelector('.tw-face');
    this.cabin = this.el.querySelector('.cabin-wheel');
    this.needle = this.el.querySelector('.steer-gauge i');
    this.place = '';
    this.el.querySelectorAll<HTMLElement>('[data-hold]').forEach((b) => b.addEventListener('pointerdown', (e) => this.press(e, b)));
    this.el.querySelectorAll<HTMLElement>('[data-tap]').forEach((b) => b.addEventListener('pointerdown', (e) => this.tap(e, b)));
    for (const w of [this.flat, this.cabin]) w?.addEventListener('pointerdown', (e) => this.grab(e, w));
  }

  private keep(e: PointerEvent, el: HTMLElement): void {
    e.preventDefault();
    this.host.engine.sound.unlock();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Pointers made by a test cannot be captured
    }
  }

  // ---- Pedals and buttons -------------------------------------------------------------

  private press(e: PointerEvent, button: HTMLElement): void {
    this.keep(e, button);
    const kind = button.dataset.hold!;
    const fingers = this.held.get(kind) ?? new Set();
    fingers.add(e.pointerId);
    this.held.set(kind, fingers);
    if (kind === 'park') this.parkSince = e.timeStamp;
    if (kind === 'throttle' && this.parked) this.setParked(false);
    button.classList.add('on');
    this.apply(kind);
  }

  private apply(kind: string): void {
    const { engine } = this.host;
    const down = (k: string) => (this.held.get(k)?.size ?? 0) > 0;
    if (kind === 'throttle' || kind === 'brake') engine.setTouchInput({ [kind]: down(kind) ? 1 : 0 });
    else if (kind === 'park') engine.setTouchInput({ handbrake: down('park') || this.parked });
    else if (kind === 'horn') engine.setHorn(down('horn') || [...this.grips.values()].some((g) => g.part === 'horn'));
    else engine.setTouchInput({ steer: Number(down('left')) - Number(down('right')) });
  }

  /** A tap parks the car until the accelerator is used; held, it is a handbrake. */
  private setParked(parked: boolean): void {
    this.parked = parked;
    this.el.querySelector('.park')?.classList.toggle('on', parked);
    this.apply('park');
  }

  private tap(e: PointerEvent, button: HTMLElement): void {
    this.keep(e, button);
    if (button.dataset.tap === 'road') this.host.engine.returnToRoad();
    else {
      this.tilt.centre();
      this.host.toast(text(this.host.settings().language, 'centred'));
      if (!this.listening) void this.startTilt();
    }
  }

  // ---- The wheel ----------------------------------------------------------------------

  private pointOn(kind: string | undefined, e: PointerEvent): (Point & { part: Grip['part'] }) | null {
    if (kind === 'cabin') return this.host.engine.cabinWheelAt(e.clientX, e.clientY);
    const el = kind === 'try' ? this.trying?.querySelector<HTMLElement>('[data-wheel=try]') : this.flat;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const radius = (Math.min(r.width, r.height) / 2) * 0.85;
    const [x, y] = [(e.clientX - r.left - r.width / 2) / radius, (e.clientY - r.top - r.height / 2) / radius];
    return { x, y, part: kind !== 'try' && Math.hypot(x, y) < 0.42 ? 'horn' : 'rim' };
  }

  private surface = '';

  private grab(e: PointerEvent, el: HTMLElement): void {
    const at = this.pointOn(el.dataset.wheel, e);
    if (!at) return;
    this.keep(e, el);
    this.surface = el.dataset.wheel!;
    // Whatever begins on the horn stays the horn, however far the finger slides
    this.grips.set(e.pointerId, { finger: e.pointerId, part: at.part });
    if (at.part === 'horn') {
      this.flat?.classList.add('on');
      this.apply('horn');
    } else this.wheel.grab(e.pointerId, at);
  }

  private onMove = (e: PointerEvent): void => {
    if (this.grips.get(e.pointerId)?.part !== 'rim') return;
    // Every step of a fast finger counts, or the wheel could turn the short way round
    for (const step of e.getCoalescedEvents?.() ?? []) this.follow(step);
    this.follow(e);
  };

  private follow(e: PointerEvent): void {
    const at = this.pointOn(this.surface, e);
    if (at) this.wheel.move(e.pointerId, at);
  }

  private onUp = (e: PointerEvent): void => {
    const grip = this.grips.get(e.pointerId);
    if (grip) {
      this.grips.delete(e.pointerId);
      if (grip.part === 'rim') this.wheel.release(e.pointerId);
      else {
        this.flat?.classList.remove('on');
        this.apply('horn');
      }
    }
    for (const [kind, fingers] of this.held) {
      if (!fingers.delete(e.pointerId) || fingers.size > 0) continue;
      this.el.querySelector(`[data-hold=${kind}]`)?.classList.remove('on');
      if (kind === 'park') this.setParked(e.timeStamp - this.parkSince < 320 && !this.parked);
      else this.apply(kind);
    }
  };

  // ---- The sensor ---------------------------------------------------------------------

  /** Has to be called from a tap: some phones ask the player first. */
  async startTilt(): Promise<void> {
    if (this.listening) return;
    this.listening = true;
    const kind = window.DeviceOrientationEvent as unknown as AskForSensor | undefined;
    if (kind?.requestPermission && !this.allowed) {
      let answer = 'denied';
      try {
        answer = await kind.requestPermission();
      } catch {
        // Asked without a tap, for example right after loading: the next tap asks again
        answer = 'later';
      }
      if (answer !== 'granted') {
        this.listening = false;
        if (answer === 'later') window.addEventListener('click', () => this.host.settings().steeringMode === 'tilt' && void this.startTilt(), { once: true });
        else this.giveUp('tiltRefused');
        return;
      }
    }
    this.allowed = true;
    // The player may have changed the mode while the question was open
    if (this.host.settings().steeringMode !== 'tilt') {
      this.listening = false;
      return;
    }
    window.addEventListener('deviceorientation', this.onPose);
    this.tilt.centre();
    clearTimeout(this.waitTimer);
    this.waitTimer = window.setTimeout(() => {
      if (this.listening && !this.tilt.hasData) this.giveUp('tiltMissing');
    }, 1000);
  }

  private giveUp(why: TextKey): void {
    this.stopTilt();
    this.host.toast(text(this.host.settings().language, why));
    this.host.useMode('buttons');
  }

  private stopTilt(): void {
    clearTimeout(this.waitTimer);
    if (!this.listening) return;
    this.listening = false;
    window.removeEventListener('deviceorientation', this.onPose);
    this.host.engine.setAnalogSteer(0);
  }

  private onPose = (e: DeviceOrientationEvent): void => this.tilt.sample(e.beta, e.gamma, screenAngle());

  // ---- Trying it out in the settings ----------------------------------------------------

  /** `box` holds a gauge and, for the wheel, a small wheel. */
  setTrial(box: HTMLElement | null): void {
    if (this.trying && !box) this.releaseAll();
    this.trying = box;
    if (box && this.host.settings().steeringMode === 'tilt') void this.startTilt();
    const small = box?.querySelector<HTMLElement>('[data-wheel=try]');
    small?.addEventListener('pointerdown', (e) => this.grab(e, small));
    box?.querySelectorAll<HTMLElement>('[data-try]').forEach((b) => {
      const kind = b.dataset.try!;
      b.addEventListener('pointerdown', (e) => {
        this.keep(e, b);
        if (kind === 'centre') this.tilt.centre();
        else this.held.set(kind, new Set([e.pointerId]));
      });
    });
    this.run();
  }

  // ---- Every frame ----------------------------------------------------------------------

  private run(): void {
    const needed = (this.visible && this.host.settings().steeringMode !== 'buttons') || this.trying !== null;
    if (needed && !this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    } else if (!needed && this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  private trial = 0;
  /** Said once with every start. */
  private toldToRaise = false;

  private tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    this.step(Math.min(0.1, Math.max(0, (now - this.last) / 1000)));
    this.last = now;
  };

  step(dt: number): void {
    const { engine } = this.host;
    const { steeringMode, steeringSensitivity } = this.host.settings();
    let value = 0;
    if (steeringMode === 'wheel') {
      const inside = this.visible && !this.inScene ? engine.cabinWheel() : null;
      this.placeCabin(inside);
      const bar = this.surface === 'cabin' || (!this.wheel.held && inside) ? engine.barLock : null;
      this.wheel.lock = bar ? bar / Math.max(0.7, steeringSensitivity) : wheelLock(steeringSensitivity);
      this.wheel.tick(dt, this.visible ? engine.speedKmh : 30);
      value = this.wheel.value;
      if (this.visible) engine.setHandWheel(this.inScene ? null : { angle: this.wheel.angle, held: this.wheel.held });
      const degrees = `rotate(${((this.wheel.angle * 180) / Math.PI).toFixed(1)}deg)`;
      if (this.face) this.face.style.transform = degrees;
      const small = this.trying?.querySelector<HTMLElement>('[data-wheel=try] > *');
      if (small) small.style.transform = degrees;
      this.flat?.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    } else if (steeringMode === 'tilt') {
      value = this.tilt.tick(dt);
      if (this.visible && !this.inScene && !this.toldToRaise && this.tilt.lying) {
        this.toldToRaise = true;
        this.host.toast(text(this.host.settings().language, 'holdUp'));
      }
    }
    if (this.visible && steeringMode !== 'buttons') engine.setAnalogSteer(this.inScene ? 0 : value);
    if (this.needle) this.needle.style.left = `${50 + value * 50}%`;
    if (this.trying) {
      if (steeringMode === 'buttons') {
        const wanted = (this.held.get('try-right')?.size ? 1 : 0) - (this.held.get('try-left')?.size ? 1 : 0);
        const pace = dt / Math.max(0.001, 0.12 * (1 / Math.max(0.5, steeringSensitivity) - 1 / 1.75));
        this.trial = wanted === 0 ? 0 : Math.max(this.trial - pace, Math.min(this.trial + pace, wanted));
        value = this.trial;
      }
      const mark = this.trying.querySelector<HTMLElement>('.steer-gauge i');
      if (mark) mark.style.left = `${50 + value * 50}%`;
    }
  }

  /** Lays the touch area over the wheel of the car. */
  private placeCabin(box: { left: number; top: number; right: number; bottom: number } | null): void {
    const { cabin } = this;
    if (!cabin) return;
    const { width, height } = stageSize();
    const fit = Number(document.getElementById('ui-fit')?.style.getPropertyValue('--fit')) || 1;
    const px = (v: number, size: number) => Math.round((v * size) / fit);
    const place = box ? [px(box.left, width), px(box.top, height), px(box.right - box.left, width), px(box.bottom - box.top, height)].join(' ') : '';
    if (place === this.place) return;
    this.place = place;
    cabin.hidden = !box;
    const [l, t, w, h] = place.split(' ');
    if (box) cabin.style.cssText = `left:${l}px;top:${t}px;width:${w}px;height:${h}px`;
  }
}
