import { getCityDefinition } from '../data/cities';
import { FEEDBACK_CONSTRAINTS, type FeedbackCategory } from '../firebase/feedbackConstraints';
import { persistSettings } from '../game/saveManager';
import type { PWAManager } from '../pwa/pwaManager';
import type { SawariGameEngine } from '../sim/gameEngine';
import type { GameSettings, GameState, PlayerSaveData, TelemetrySnapshot } from '../types';
import { activateAdSlotsIn, renderAdSlotHtml } from './adManager';
import { FirstRide } from './firstRide';
import { GarageView } from './garageView';
import { Hud } from './hud';
import { icon } from './icons';
import { MenuKeys } from './menuKeys';
import {
  careerScreen,
  citiesScreen,
  creditsScreen,
  feedbackScreen,
  installScreen,
  loadingScreen,
  moreScreen,
  pauseScreen,
  resultScreen,
  settingsScreen,
  titleScreen,
  type CareerTab,
  type SettingsTab,
  type RideResult,
  type ScreenContext,
} from './screens';
import { Landscape } from './landscape';
import { text, type TextKey } from './strings';
import { isTurned, toStage } from './viewport';

type ActiveModal =
  | 'none'
  | 'cities'
  | 'garage'
  | 'career'
  | 'settings'
  | 'credits'
  | 'feedback'
  | 'install'
  | 'more';

/** A selector that finds the same control again after a redraw. */
function focusSelector(el: HTMLElement): string | null {
  const parts = Object.entries(el.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v ?? '')}"]`);
  return el.id ? `#${el.id}` : parts.length ? parts.join('') : null;
}

export class SawariUI {
  private root: HTMLElement;
  private engine: SawariGameEngine;
  private pwa: PWAManager;
  private saveData: PlayerSaveData;
  private settings: GameSettings;
  private onSaveUpdated: (save: PlayerSaveData) => void;

  private garage: GarageView;

  private gameState: GameState = 'loading';
  private activeModal: ActiveModal = 'none';
  private hud: Hud;
  private firstRide: FirstRide;
  private drawnScreen = '';
  private settingsTab: SettingsTab = 'game';
  private careerTab: CareerTab = 'progress';
  private result: RideResult | null = null;
  private resultShown: RideResult | null = null;
  private toastMessage = '';
  private toastTimer = 0;
  private showTouchControls: boolean;
  private touchManuallyToggled = false;
  private feedbackRating = 5;
  private feedbackCategory: FeedbackCategory = 'general';
  private feedbackMessage = '';
  private feedbackSubmitting = false;
  private feedbackError = '';
  private feedbackSuccess = false;

  // Tilt gyroscope listener ref
  private tiltActive = false;
  private tiltHandler: ((e: DeviceOrientationEvent) => void) | null = null;
  private needsTiltCalibration = false;
  private smoothedTiltSteer = 0;

  // Steering wheel interactive drag state
  private wheelDragging = false;
  private wheelVisualDeg = 0;

  // High-frequency HUD refs (updated without rebuilding DOM!)
  private loadingBarEl: HTMLElement | null = null;
  private loadingTextEl: HTMLElement | null = null;
  private toastEl: HTMLElement | null = null;
  private steeringWheelEl: HTMLElement | null = null;
  private renderAbort: AbortController | null = null;

  constructor(
    root: HTMLElement,
    engine: SawariGameEngine,
    pwa: PWAManager,
    saveData: PlayerSaveData,
    settings: GameSettings,
    onSaveUpdated: (save: PlayerSaveData) => void
  ) {
    this.root = root;
    this.engine = engine;
    this.pwa = pwa;
    this.saveData = saveData;
    this.settings = settings;
    this.onSaveUpdated = onSaveUpdated;
    this.hud = new Hud(engine, this.context);
    this.firstRide = new FirstRide(() => this.settings.language);
    new Landscape(() => {
      if (this.gameState === 'playing') this.engine.setGameState('paused');
    });
    new MenuKeys(
      () => this.gameState !== 'playing' && this.gameState !== 'loading',
      () => this.goBack(),
      () => (this.gameState === 'playing' || this.gameState === 'paused' ? this.togglePause() : undefined)
    );
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.gameState === 'title' && this.activeModal !== 'none' && !e.defaultPrevented) this.closeModal();
    });
    this.garage = new GarageView({
      engine,
      getSave: () => this.saveData,
      commit: (save) => this.onSaveUpdated(save),
      language: () => this.settings.language,
      money: (credits) => this.fmtMoney(credits),
      toast: (message) => this.notifyToast(message),
      close: () => {
        this.activeModal = 'none';
        this.render();
      },
    });
    this.showTouchControls =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 860);

    this.bindRootDelegation();
    this.pwa.subscribe(() => {
      if (this.gameState !== 'playing') {
        this.render();
      }
    });
    if (typeof window !== 'undefined') {
      const syncTouchLayout = () => {
        if (this.touchManuallyToggled) return;
        const shouldShow =
          'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 860;
        if (shouldShow !== this.showTouchControls) {
          this.showTouchControls = shouldShow;
          this.render();
        }
      };
      window.addEventListener('resize', syncTouchLayout);
      window.addEventListener('orientationchange', () => {
        syncTouchLayout();
        window.setTimeout(syncTouchLayout, 140);
      });
    }
  }

  private goBack(): void {
    if (this.activeModal === 'garage' || this.activeModal !== 'none') this.closeModal();
    else if (this.gameState === 'paused') this.togglePause();
  }

  private fmtMoney(baseCredits: number, cityId = this.saveData.selectedCityId): string {
    const city = getCityDefinition(cityId);
    const val = Math.round(baseCredits * city.currencyRate);
    return `${city.currencySymbol}${val.toLocaleString()}`;
  }

  setLoadingProgress(percent: number): void {
    if (this.loadingBarEl) this.loadingBarEl.style.width = `${Math.round(percent)}%`;
    if (this.loadingTextEl) this.loadingTextEl.textContent = `${Math.round(percent)}%`;
  }

  setGameState(state: GameState): void {
    this.gameState = state;
    if (state === 'playing') {
      this.activeModal = 'none';
      this.firstRide.start(this.root, this.saveData.totalRidesCompleted);
    }
    this.render();
  }

  setSaveData(save: PlayerSaveData): void {
    this.saveData = save;
    if (this.gameState === 'playing' && this.hud.refreshPurse()) return;
    this.render();
  }

  showRideResult(result: RideResult): void {
    this.result = result;
    this.firstRide.finish();
    this.render();
  }

  /** Names the new camera and remembers it for next time. */
  showCameraMode(mode: GameSettings['cameraMode']): void {
    persistSettings(this.settings);
    this.notifyToast(text(this.settings.language, `cam_${mode}` as TextKey));
  }

  notifyToast(message: string): void {
    this.toastMessage = message;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastMessage = '';
      if (this.toastEl) {
        this.toastEl.textContent = '';
        this.toastEl.hidden = true;
      } else {
        this.render();
      }
    }, 3200);
    // Update toast in place without destroying held touch buttons or causing DOM rebuild stutter
    if (this.toastEl) {
      this.toastEl.textContent = message;
      this.toastEl.hidden = false;
    } else {
      this.render();
    }
  }

  togglePause(): void {
    if (this.activeModal !== 'none') this.closeModal();
    else if (this.gameState === 'playing') this.engine.setGameState('paused');
    else if (this.gameState === 'paused') this.engine.setGameState('playing');
  }

  private closeModal(): void {
    // Credits, feedback and the install guide are reached from "More"
    const fromMore = this.gameState === 'title' && ['credits', 'install', 'feedback'].includes(this.activeModal);
    this.activeModal = fromMore ? 'more' : 'none';
    this.render();
  }

  updateTelemetry(t: TelemetrySnapshot): void {
    if (this.gameState !== 'playing') return;
    this.hud.update(t);
    this.firstRide.update(t, this.showTouchControls);
    if (this.steeringWheelEl && !this.wheelDragging) {
      this.wheelVisualDeg = Math.round((-t.steeringAngleRad / 0.56) * 120);
      this.steeringWheelEl.style.transform = `rotate(${this.wheelVisualDeg}deg)`;
    }
  }

  /** What the menu screens draw from. */
  private context = (): ScreenContext => ({
    save: this.saveData,
    settings: this.settings,
    pwa: this.pwa,
    xr: this.engine.isXRSupported(),
    muted: this.engine.sound.isMuted(),
    money: (credits) => this.fmtMoney(credits),
  });

  private renderScreen(): string {
    const ctx = this.context();
    if (this.gameState === 'loading') return loadingScreen(ctx);
    switch (this.activeModal) {
      case 'garage':
        return '';
      case 'cities':
        return citiesScreen(ctx);
      case 'career':
        return careerScreen(ctx, this.careerTab);
      case 'settings':
        return settingsScreen(ctx, this.settingsTab);
      case 'more':
        return moreScreen(ctx);
      case 'credits':
        return creditsScreen(ctx);
      case 'install':
        return installScreen(ctx);
      case 'feedback':
        return feedbackScreen(ctx, {
          rating: this.feedbackRating,
          category: this.feedbackCategory,
          message: this.feedbackMessage,
          sending: this.feedbackSubmitting,
          error: this.feedbackError,
          sent: this.feedbackSuccess,
          min: FEEDBACK_CONSTRAINTS.messageMinLength,
          max: FEEDBACK_CONSTRAINTS.messageMaxLength,
        });
    }
    if (this.gameState === 'title') return titleScreen(ctx, renderAdSlotHtml('menu'));
    if (this.gameState === 'paused') return pauseScreen(ctx);
    if (this.gameState === 'ride_summary') return this.result ? resultScreen(ctx, this.result, renderAdSlotHtml('summary')) : '';
    return this.hud.html(this.showTouchControls ? this.renderMobileControls() : '', this.showTouchControls && this.settings.steeringMode === 'wheel');
  }

  render(): void {
    if (this.activeModal === 'garage') this.garage.open();
    else this.garage.close();
    const screen = `${this.gameState}:${this.activeModal}`;
    const same = screen === this.drawnScreen;
    this.drawnScreen = screen;
    // Redrawing the same screen keeps the reader's place and the focused control
    const active = document.activeElement as HTMLElement | null;
    const focusPath = same && active && this.root.contains(active) ? focusSelector(active) : null;

    const rtl = this.settings.language === 'ar';
    document.documentElement.lang = this.settings.language;
    this.engine.setTitleSide(rtl ? -1 : 1);
    this.root.innerHTML = `<div class="ui ${same ? 'still' : ''}" dir="${rtl ? 'rtl' : 'ltr'}">${this.renderScreen()}
      <div id="hud-toast" class="g toast" role="status" ${this.toastMessage ? '' : 'hidden'}>${escapeHtml(this.toastMessage)}</div></div>`;

    this.bindRenderedReferences();
    this.firstRide.setVisible(this.gameState === 'playing');
    if (focusPath) this.root.querySelector<HTMLElement>(focusPath)?.focus({ preventScroll: true });
    else if (!same && this.gameState !== 'playing') this.root.querySelector<HTMLElement>('.title-play, .sheet .g-icon-btn')?.focus({ preventScroll: true });
    if (this.gameState === 'ride_summary' && this.activeModal === 'none') this.animateResult();
  }

  /** Counts the money up and fills the XP bar once per ride. */
  private animateResult(): void {
    if (this.resultShown === this.result || !this.result) return;
    this.resultShown = this.result;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const numbers = [...this.root.querySelectorAll<HTMLElement>('.result [data-count]')];
    const bar = this.root.querySelector<HTMLElement>('.xp i');
    const begin = performance.now();
    const step = (now: number) => {
      if (!numbers[0]?.isConnected) return;
      const k = Math.min(1, Math.max(0, now - begin) / 1100);
      const eased = 1 - (1 - k) ** 3;
      for (const el of numbers) el.textContent = this.fmtMoney(Number(el.dataset.count) * eased);
      if (bar) bar.style.width = `${Number(bar.dataset.from) + (Number(bar.dataset.to) - Number(bar.dataset.from)) * eased}%`;
      if (k < 1) requestAnimationFrame(step);
    };
    step(begin);
  }

  private renderMobileControls(): string {
    const t = (key: TextKey) => escapeHtml(text(this.settings.language, key));
    const mode = this.settings.steeringMode;
    const arrows = `<button type="button" class="steer" data-hold="left" aria-label="${t('steerLeft')}" tabindex="-1">${icon('left', 40)}</button>
      <button type="button" class="steer" data-hold="right" aria-label="${t('steerRight')}" tabindex="-1">${icon('right', 40)}</button>`;
    const steering =
      mode === 'wheel'
        ? `
          <div id="touch-wheel" class="touch-wheel" style="transform: rotate(${Math.round(this.wheelVisualDeg)}deg)" aria-label="${t('steering')}">
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <defs>
                <radialGradient id="swRimGrad" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stop-color="#334155"/>
                  <stop offset="55%" stop-color="#1e293b"/>
                  <stop offset="100%" stop-color="#090d14"/>
                </radialGradient>
                <linearGradient id="swSpokeGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stop-color="#94a3b8"/>
                  <stop offset="50%" stop-color="#475569"/>
                  <stop offset="100%" stop-color="#1e293b"/>
                </linearGradient>
                <radialGradient id="swHubGrad" cx="40%" cy="32%" r="65%">
                  <stop offset="0%" stop-color="#334155"/>
                  <stop offset="100%" stop-color="#0f172a"/>
                </radialGradient>
              </defs>
              <!-- Outer leather rim -->
              <circle cx="60" cy="60" r="50" fill="none" stroke="#020617" stroke-width="15"/>
              <circle cx="60" cy="60" r="50" fill="none" stroke="url(#swRimGrad)" stroke-width="12"/>
              <circle cx="60" cy="60" r="50" fill="none" stroke="#64748b" stroke-opacity="0.35" stroke-width="1.5"/>
              <!-- Grip bolster stitching accents (9 & 3 o'clock) -->
              <path d="M 11 49 A 50 50 0 0 0 11 71" fill="none" stroke="#0f172a" stroke-width="13" stroke-linecap="round"/>
              <path d="M 109 49 A 50 50 0 0 1 109 71" fill="none" stroke="#0f172a" stroke-width="13" stroke-linecap="round"/>
              <!-- 12 o'clock amber centering marker -->
              <rect x="57" y="4" width="6" height="12" rx="2" fill="#f59e0b" stroke="#0f172a" stroke-width="1"/>
              <!-- Three sculpted metallic spokes -->
              <path d="M 16 55 L 48 52 L 48 66 L 16 65 Z" fill="url(#swSpokeGrad)" stroke="#0f172a" stroke-width="1.5"/>
              <path d="M 104 55 L 72 52 L 72 66 L 104 65 Z" fill="url(#swSpokeGrad)" stroke="#0f172a" stroke-width="1.5"/>
              <path d="M 52 72 L 68 72 L 64 106 L 56 106 Z" fill="url(#swSpokeGrad)" stroke="#0f172a" stroke-width="1.5"/>
              <!-- Inner recessed ring shadow -->
              <circle cx="60" cy="60" r="44" fill="none" stroke="#020617" stroke-opacity="0.5" stroke-width="2"/>
              <!-- Center airbag hub pad -->
              <circle cx="60" cy="60" r="19" fill="url(#swHubGrad)" stroke="#475569" stroke-width="2"/>
              <circle cx="60" cy="60" r="14" fill="none" stroke="#f59e0b" stroke-opacity="0.65" stroke-width="1.2"/>
              <!-- Sawari emblem inside hub -->
              <path d="M 53 63 L 60 51 L 67 63 M 56 59 L 64 59" fill="none" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>`
        : mode === 'tilt'
          ? `<button type="button" class="g-btn g-btn-main g-icon-btn" data-action="calibrate-tilt" aria-label="${t('tilt')}" title="${t('tilt')}" tabindex="-1">${icon('wheel', 26)}</button>${arrows}`
          : arrows;
    return `<div class="touch-steer">${steering}</div>
      <div class="touch-pedals">
        <div class="small-tools"><button type="button" class="tool" data-action="return-to-road" aria-label="${t('unstick')}" title="${t('unstick')}" tabindex="-1">${icon('tow', 26)}</button>
          <button type="button" class="tool" data-action="horn" aria-label="${t('hornKey')}" title="${t('hornKey')}" tabindex="-1">${icon('horn', 26)}</button>
          <button type="button" class="tool park" data-hold="handbrake" aria-label="${t('handbrake')}" title="${t('handbrake')}" tabindex="-1">P</button></div>
        <button type="button" class="pedal brake" data-hold="brake" aria-label="${t('brake')}" tabindex="-1"><i></i><i></i><i></i></button>
        <button type="button" class="pedal gas" data-hold="throttle" aria-label="${t('gas')}" tabindex="-1"><i></i><i></i><i></i><i></i></button>
      </div>`;
  }

  private bindRenderedReferences(): void {
    this.loadingBarEl = this.root.querySelector('#loading-progress-bar');
    this.loadingTextEl = this.root.querySelector('#loading-progress-text');
    this.toastEl = this.root.querySelector('#hud-toast');
    this.steeringWheelEl = this.root.querySelector('#touch-wheel');
    this.hud.bind(this.root);
    activateAdSlotsIn(this.root);

    // Start CTA
    this.root.querySelectorAll<HTMLElement>('[data-start="true"]').forEach((el) => {
      el.addEventListener('click', () => {
        el.blur();
        this.engine.sound.unlock();
        this.engine.sound.playChime('click');
        this.engine.setGameState('playing');
      });
    });

    // Modal openers / closers
    this.root.querySelectorAll<HTMLElement>('[data-open-modal]').forEach((el) => {
      el.addEventListener('click', () => {
        const m = el.dataset.openModal as ActiveModal;
        this.activeModal = m;
        if (m === 'feedback') {
          this.feedbackError = '';
          this.feedbackSuccess = false;
        }
        this.render();
      });
    });

    // Feedback modal bindings (rating stars, category, message, submit to Firestore)
    const fbForm = this.root.querySelector<HTMLFormElement>('#sawari-feedback-form');
    if (fbForm) {
      const catEl = fbForm.querySelector<HTMLSelectElement>('#feedback-category');
      const msgEl = fbForm.querySelector<HTMLTextAreaElement>('#feedback-message');
      const countEl = fbForm.querySelector<HTMLElement>('#feedback-char-count');

      catEl?.addEventListener('change', () => {
        this.feedbackCategory = catEl.value as FeedbackCategory;
      });
      msgEl?.addEventListener('input', () => {
        this.feedbackMessage = msgEl.value;
        if (countEl) {
          countEl.textContent = `${this.feedbackMessage.length}/${FEEDBACK_CONSTRAINTS.messageMaxLength}`;
        }
      });
      fbForm.querySelectorAll<HTMLElement>('[data-feedback-star]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.feedbackRating = parseInt(btn.dataset.feedbackStar ?? '5', 10) || 5;
          if (msgEl) this.feedbackMessage = msgEl.value;
          if (catEl) this.feedbackCategory = catEl.value as FeedbackCategory;
          this.render();
        });
      });
      fbForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (this.feedbackSubmitting) return;
        const message = (msgEl?.value ?? this.feedbackMessage).trim();
        this.feedbackMessage = message;
        if (catEl) this.feedbackCategory = catEl.value as FeedbackCategory;
        if (message.length < FEEDBACK_CONSTRAINTS.messageMinLength) {
          this.feedbackError = `Please write at least ${FEEDBACK_CONSTRAINTS.messageMinLength} characters.`;
          this.render();
          return;
        }
        this.feedbackSubmitting = true;
        this.feedbackError = '';
        this.render();
        // Firebase is only needed once somebody actually sends feedback
        void import('../firebase/feedbackService')
          .then(({ submitFeedback }) =>
            submitFeedback({
              rating: this.feedbackRating,
              category: this.feedbackCategory,
              message,
              cityId: this.saveData.selectedCityId,
              vehicleId: this.saveData.selectedVehicleId,
            })
          )
          .then(() => {
            this.feedbackSubmitting = false;
            this.feedbackSuccess = true;
            this.feedbackMessage = '';
            this.feedbackRating = 5;
            this.feedbackCategory = 'general';
            this.notifyToast('Feedback saved! Thank you.');
            this.render();
          })
          .catch(() => {
            this.feedbackSubmitting = false;
            this.feedbackError = 'Could not save feedback right now. Please try again.';
            this.render();
          });
      });
    }

    this.root.querySelectorAll<HTMLElement>('[data-close-modal="true"]').forEach((el) => {
      el.addEventListener('click', () => this.closeModal());
    });

    // Settings input bindings
    this.root.querySelector('[data-sound-switch]')?.addEventListener('change', () => this.engine.sound.setMuted(!this.engine.sound.isMuted()));
    this.root.querySelectorAll<HTMLElement>('[data-career-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        this.careerTab = button.dataset.careerTab as CareerTab;
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLElement>('[data-settings-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        this.settingsTab = button.dataset.settingsTab as SettingsTab;
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-set]').forEach((button) => {
      button.addEventListener('click', () => {
        const key = button.dataset.set as keyof GameSettings;
        const value = button.dataset.value!;
        (this.settings as unknown as Record<string, unknown>)[key] = value;
        persistSettings(this.settings);
        this.engine.updateSettings(this.settings);
        if (key === 'steeringMode' && value !== 'tilt') this.disableTiltListener();
        if (key === 'steeringMode' && value !== 'wheel') {
          this.wheelDragging = false;
          this.wheelVisualDeg = 0;
          this.engine.setTouchInput({ steer: 0 });
        }
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLInputElement>('[data-setting-range]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const key = inp.dataset.settingRange as keyof GameSettings;
        (this.settings as unknown as Record<string, unknown>)[key] = parseFloat(inp.value);
        persistSettings(this.settings);
        this.engine.updateSettings(this.settings);
      });
    });

    this.root.querySelectorAll<HTMLInputElement>('[data-setting-check]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const key = chk.dataset.settingCheck as keyof GameSettings;
        (this.settings as unknown as Record<string, unknown>)[key] = chk.checked;
        persistSettings(this.settings);
        this.engine.updateSettings(this.settings);
      });
    });

    // Abort any stale listeners from previous render before binding fresh control listeners
    this.renderAbort?.abort();
    this.renderAbort = new AbortController();
    const signal = this.renderAbort.signal;
    // Reset held touch controls whenever the HUD tears down so pedals can never get stuck on
    this.engine.setTouchInput({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    this.wheelDragging = false;

    // Touch hold buttons (pedals, steer buttons, handbrake) with pointer capture & multi-touch safety
    let leftHeld = false;
    let rightHeld = false;
    const syncSteerTouch = () => {
      this.engine.setTouchInput({ steer: (leftHeld ? 1 : 0) - (rightHeld ? 1 : 0) });
    };

    this.root.querySelectorAll<HTMLElement>('[data-hold]').forEach((btn) => {
      const kind = btn.dataset.hold;
      const activePointers = new Set<number>();
      const setActive = (pressed: boolean) => {
        if (pressed) this.engine.sound.unlock();
        if (kind === 'throttle') this.engine.setTouchInput({ throttle: pressed ? 1 : 0 });
        else if (kind === 'brake') this.engine.setTouchInput({ brake: pressed ? 1 : 0 });
        else if (kind === 'handbrake') this.engine.setTouchInput({ handbrake: pressed });
        else if (kind === 'left') {
          leftHeld = pressed;
          syncSteerTouch();
        } else if (kind === 'right') {
          rightHeld = pressed;
          syncSteerTouch();
        }
      };
      btn.addEventListener(
        'pointerdown',
        (e) => {
          e.preventDefault();
          activePointers.add(e.pointerId);
          try {
            btn.setPointerCapture(e.pointerId);
          } catch {
            // Ignore synthetic test pointers without active capture support
          }
          setActive(true);
        },
        { signal }
      );
      const release = (e: PointerEvent) => {
        if (!activePointers.has(e.pointerId)) return;
        activePointers.delete(e.pointerId);
        if (activePointers.size === 0) {
          setActive(false);
        }
      };
      btn.addEventListener('pointerup', release, { signal });
      btn.addEventListener('pointercancel', release, { signal });
      btn.addEventListener('lostpointercapture', release, { signal });
      // Window-level fallback in case pointer capture drops on mobile browsers
      window.addEventListener('pointerup', release, { signal });
      window.addEventListener('pointercancel', release, { signal });
    });

    // Interactive real circular steering wheel using angular delta around wheel center
    if (this.steeringWheelEl) {
      let dragPointerId: number | null = null;
      let lastAngleRad = 0;
      let wheelAngleDeg = this.wheelVisualDeg;
      let centerX = 0;
      let centerY = 0;
      let useLinearFallback = false;
      let startX = 0;
      const MAX_VISUAL_DEG = 125;
      const wheelEl = this.steeringWheelEl;

      const applyWheelDeg = (deg: number) => {
        wheelAngleDeg = Math.max(-MAX_VISUAL_DEG, Math.min(MAX_VISUAL_DEG, deg));
        this.wheelVisualDeg = wheelAngleDeg;
        wheelEl.style.transform = `rotate(${wheelAngleDeg.toFixed(1)}deg)`;
        // Positive clockwise wheel rotation => RIGHT turn => negative physics steer
        const normalizedSteer = -(wheelAngleDeg / MAX_VISUAL_DEG);
        this.engine.setTouchInput({ steer: Math.abs(normalizedSteer) < 0.03 ? 0 : normalizedSteer });
      };

      const normalizeDeltaRad = (delta: number): number => {
        let d = delta;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return d;
      };

      const updateFromPointer = (e: PointerEvent) => {
        if (useLinearFallback) {
          const dx = toStage(e.clientX, e.clientY).x - startX;
          applyWheelDeg(dx * 2.1);
          return;
        }
        const angle = Math.atan2(e.clientY - centerY, e.clientX - centerX);
        const deltaDeg = (normalizeDeltaRad(angle - lastAngleRad) * 180) / Math.PI;
        lastAngleRad = angle;
        applyWheelDeg(wheelAngleDeg + deltaDeg);
      };

      wheelEl.addEventListener(
        'pointerdown',
        (e) => {
          e.preventDefault();
          dragPointerId = e.pointerId;
          this.wheelDragging = true;
          const rect = wheelEl.getBoundingClientRect();
          centerX = rect.left + rect.width * 0.5;
          centerY = rect.top + rect.height * 0.5;
          startX = toStage(e.clientX, e.clientY).x;
          const radius = Math.hypot(e.clientX - centerX, e.clientY - centerY);
          useLinearFallback = radius < 14;
          lastAngleRad = Math.atan2(e.clientY - centerY, e.clientX - centerX);
          this.engine.sound.unlock();
          try {
            wheelEl.setPointerCapture(e.pointerId);
          } catch {
            // Fallback for synthetic events
          }
        },
        { signal }
      );
      window.addEventListener(
        'pointermove',
        (e) => {
          if (dragPointerId === e.pointerId) updateFromPointer(e);
        },
        { signal }
      );
      const endDrag = (e: PointerEvent) => {
        if (dragPointerId === e.pointerId) {
          dragPointerId = null;
          this.wheelDragging = false;
          wheelAngleDeg = 0;
          this.wheelVisualDeg = 0;
          wheelEl.style.transform = 'rotate(0deg)';
          this.engine.setTouchInput({ steer: 0 });
        }
      };
      window.addEventListener('pointerup', endDrag, { signal });
      window.addEventListener('pointercancel', endDrag, { signal });
    }
  }

  private bindRootDelegation(): void {
    this.root.addEventListener('click', (e) => {
      const pressed = (e.target as HTMLElement).closest('button, a');
      if (pressed && this.gameState !== 'playing' && !pressed.matches('[data-start]')) {
        this.engine.sound.unlock();
        this.engine.sound.playChime('click');
      }
      const target = (e.target as HTMLElement).closest<HTMLElement>(
        '[data-action], [data-select-city], [data-download-city], [data-cancel-city], [data-remove-city]'
      );
      if (!target) return;

      if (target.dataset.selectCity) {
        void this.handleSelectCity(target.dataset.selectCity);
        return;
      }
      if (target.dataset.downloadCity) {
        void this.pwa.downloadCity(target.dataset.downloadCity);
        return;
      }
      if (target.dataset.cancelCity) {
        this.pwa.cancelCityDownload(target.dataset.cancelCity);
        return;
      }
      if (target.dataset.removeCity) {
        void this.pwa.removeCity(target.dataset.removeCity);
        return;
      }

      const action = target.dataset.action;
      if (!action) return;

      if (action === 'accept-dispatch') {
        this.engine.acceptDispatchOffer();
      } else if (action === 'decline-dispatch') {
        this.engine.declineDispatchOffer();
      } else if (action === 'toggle-xr') {
        void this.engine.toggleXRSession();
      } else if (action === 'install-pwa') {
        void this.pwa.triggerInstallPrompt().then((res) => {
          if (res.outcome === 'unavailable') {
            this.activeModal = 'install';
            this.render();
          } else if (res.outcome === 'accepted') {
            this.activeModal = 'none';
            this.notifyToast(text(this.settings.language, 'installed'));
            this.render();
          } else {
            this.render();
          }
        });
      } else if (action === 'update-game') {
        this.pwa.applyAvailableUpdate();
      } else if (action === 'pause-game') {
        target.blur();
        this.togglePause();
      } else if (action === 'resume-game') {
        this.activeModal = 'none';
        this.engine.setGameState('playing');
      } else if (action === 'restart-shift') {
        this.activeModal = 'none';
        this.engine.jobs.resetShift();
        void this.engine.spawnPlayerAtStart(false);
        this.engine.setGameState('playing');
      } else if (action === 'back-to-title') {
        this.activeModal = 'none';
        this.engine.setGameState('title');
      } else if (action === 'continue-after-fare') {
        this.result = null;
        this.engine.setGameState('playing');
      } else if (action === 'toggle-mute') {
        target.blur();
        this.engine.sound.setMuted(!this.engine.sound.isMuted());
        this.render();
      } else if (action === 'cycle-camera') {
        target.blur();
        this.engine.cycleCameraMode();
      } else if (action === 'toggle-touch') {
        target.blur();
        this.touchManuallyToggled = true;
        this.showTouchControls = !this.showTouchControls;
        this.render();
      } else if (action === 'cancel-job') {
        this.engine.cancelJob();
      } else if (action === 'refresh-jobs') {
        this.engine.refreshJobOffers();
      } else if (action === 'return-to-road') {
        this.engine.returnToRoad();
      } else if (action === 'horn') {
        this.engine.sound.unlock();
        this.engine.sound.playHorn();
      } else if (action === 'calibrate-tilt') {
        void this.enableAndCalibrateTilt();
      }
    });
  }

  private async handleSelectCity(cityId: string): Promise<void> {
    if (this.engine.isRideActive()) {
      this.notifyToast(text(this.settings.language, 'cityInRide'));
      return;
    }
    const geo = await this.pwa.getCityGeography(cityId);
    if (!geo) {
      this.notifyToast(text(this.settings.language, 'cityFirst'));
      return;
    }
    const updated: PlayerSaveData = {
      ...this.saveData,
      selectedCityId: cityId,
      lastSavedAt: Date.now(),
    };
    this.onSaveUpdated(updated);
    await this.engine.loadCity(cityId, geo);
    this.activeModal = 'none';
    this.notifyToast(text(this.settings.language, 'cityNow', { name: getCityDefinition(cityId).name }));
    this.render();
  }

  private readTiltAxisDeg(e: DeviceOrientationEvent): number | null {
    // On a turned stage the phone is held on its side while the browser still reports upright
    const orientAngle = isTurned()
      ? 90
      : typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number'
        ? screen.orientation.angle
        : typeof (window as unknown as { orientation?: number }).orientation === 'number'
          ? (window as unknown as { orientation?: number }).orientation!
          : 0;

    // Normalize screen angle to 0, 90, 180, 270
    const norm = ((Math.round(orientAngle / 90) * 90) % 360 + 360) % 360;
    if (norm === 90) {
      return typeof e.beta === 'number' ? e.beta : null; // tilting right => +beta
    }
    if (norm === 270) {
      return typeof e.beta === 'number' ? -e.beta : null; // inverted landscape => flip beta
    }
    if (norm === 180) {
      return typeof e.gamma === 'number' ? -e.gamma : null; // upside-down portrait
    }
    // Standard portrait: tilting right => +gamma
    return typeof e.gamma === 'number' ? e.gamma : null;
  }

  private disableTiltListener(): void {
    if (this.tiltHandler) {
      window.removeEventListener('deviceorientation', this.tiltHandler);
      this.tiltHandler = null;
    }
    this.tiltActive = false;
    this.needsTiltCalibration = false;
    this.smoothedTiltSteer = 0;
    this.engine.setTiltSteer(0);
  }

  private async enableAndCalibrateTilt(): Promise<void> {
    try {
      const DOE = window.DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (DOE && typeof DOE.requestPermission === 'function') {
        const perm = await DOE.requestPermission();
        if (perm !== 'granted') {
          this.notifyToast('Orientation sensor permission denied. Using touch fallback.');
          return;
        }
      }

      this.needsTiltCalibration = true;
      this.smoothedTiltSteer = 0;
      this.engine.setTiltSteer(0);

      if (!this.tiltHandler) {
        this.tiltHandler = (e: DeviceOrientationEvent) => {
          if (this.settings.steeringMode !== 'tilt') {
            this.disableTiltListener();
            return;
          }
          const rawDeg = this.readTiltAxisDeg(e);
          if (rawDeg === null || !Number.isFinite(rawDeg)) return;

          if (this.needsTiltCalibration) {
            this.settings.tiltCalibrationOffset = rawDeg;
            this.needsTiltCalibration = false;
            this.smoothedTiltSteer = 0;
            this.engine.setTiltSteer(0);
            return;
          }

          let deltaDeg = rawDeg - this.settings.tiltCalibrationOffset;
          if (deltaDeg > 180) deltaDeg -= 360;
          if (deltaDeg < -180) deltaDeg += 360;

          // Deadzone prevents micro-shake drift on straight roads
          const DEADZONE_DEG = 3.2;
          const MAX_TILT_DEG = 26.0;
          let targetSteer = 0;
          if (Math.abs(deltaDeg) > DEADZONE_DEG) {
            const eff = Math.sign(deltaDeg) * (Math.abs(deltaDeg) - DEADZONE_DEG);
            const norm = Math.max(-1, Math.min(1, eff / (MAX_TILT_DEG - DEADZONE_DEG)));
            // Right tilt (+deltaDeg) => negative physics steer (turn RIGHT)
            targetSteer = Math.max(-1, Math.min(1, -norm * this.settings.steeringSensitivity));
          }

          this.smoothedTiltSteer += (targetSteer - this.smoothedTiltSteer) * 0.25;
          if (Math.abs(this.smoothedTiltSteer) < 0.015) this.smoothedTiltSteer = 0;
          this.engine.setTiltSteer(this.smoothedTiltSteer);
        };
        window.addEventListener('deviceorientation', this.tiltHandler);
        this.tiltActive = true;
      } else {
        this.notifyToast('Tilt steering centered!');
      }
      this.render();
    } catch {
      this.notifyToast('Gyroscope unavailable on this device. Touch steering remains active.');
    }
  }
}

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
