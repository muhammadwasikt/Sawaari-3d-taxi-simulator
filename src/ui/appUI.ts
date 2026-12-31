import { count } from '../start/count';
import { CLOSED, hasTouch } from '../config/paths';
import { liveInFrame } from './closed';
import { carForCity, RICKSHAW_CITY, RICKSHAW_ID } from '../game/homeCity';
import { fuelOffer, payFuel } from '../game/economy';
import { getCityDefinition } from '../data/cities';
import { FEEDBACK_CONSTRAINTS, type FeedbackCategory } from '../firebase/feedbackConstraints';
import { persistSettings } from '../game/saveManager';
import type { PWAManager } from '../pwa/pwaManager';
import type { SawariGameEngine } from '../sim/gameEngine';
import type { GameSettings, GameState, PlayerSaveData, SteeringMode, TelemetrySnapshot } from '../types';
import { TouchControls } from './controls/touchControls';
import { FirstRide } from './firstRide';
import { GarageView } from './garageView';
import { Hud } from './hud';
import { icon } from './icons';
import { MenuKeys } from './menuKeys';
import {
  careerScreen,
  dayScreen,
  citiesScreen,
  creditsScreen,
  legalScreen,
  feedbackScreen,
  installScreen,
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
import type { Loader } from './loader';
import './shell';
import { Notices } from './notices';
import { text, type TextKey } from './strings';

type ActiveModal =
  | 'none'
  | 'cities'
  | 'garage'
  | 'career'
  | 'day'
  | 'settings'
  | 'credits'
  | 'feedback'
  | 'install'
  | 'more'
  | 'privacy'
  | 'terms';

/** A selector that finds the same control again after a redraw. */
function focusSelector(el: HTMLElement): string | null {
  const parts = Object.entries(el.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v ?? '')}"]`);
  return el.id ? `#${el.id}` : parts.length ? parts.join('') : null;
}

/** Made once: a new one for every amount takes a weak phone several milliseconds. */
const THOUSANDS = new Intl.NumberFormat('en-US');

export class SawariUI {
  private root: HTMLElement;
  private engine: SawariGameEngine;
  private pwa: PWAManager;
  private saveData: PlayerSaveData;
  private settings: GameSettings;
  private onSaveUpdated: (save: PlayerSaveData) => void;

  private garage: GarageView;

  private gameState: GameState = 'loading';
  /** The loading screen, shown again when the city changes. */
  loader: Loader | null = null;
  private activeModal: ActiveModal = 'none';
  private hud: Hud;
  private firstRide: FirstRide;
  private drawnScreen = '';
  private settingsTab: SettingsTab = 'game';
  private careerTab: CareerTab = 'progress';
  private result: RideResult | null = null;
  private resultShown: RideResult | null = null;
  private toastMessage = '';
  private showTouchControls: boolean;
  private fingerUsed = false;
  private touchManuallyToggled = false;
  private feedbackRating = 5;
  private feedbackCategory: FeedbackCategory = 'general';
  private feedbackMessage = '';
  private feedbackSubmitting = false;
  private feedbackError = '';
  private feedbackSuccess = false;

  private controls: TouchControls;

  // High-frequency HUD refs (updated without rebuilding DOM!)
  private toastEl: HTMLElement | null = null;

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
    this.firstRide = new FirstRide();
    this.controls = new TouchControls({
      engine,
      settings: () => this.settings,
      toast: (message) => this.notifyToast(message),
      useMode: (mode) => this.setSteeringMode(mode),
    });
    root.after(this.controls.el);
    const { sawariShell: shell } = window;
    shell.onBack = () => this.backGesture();
    let awayAt = -Infinity;
    shell.onAway = () => {
      awayAt = performance.now();
      if (this.gameState === 'playing') this.engine.setGameState('paused');
    };
    new Landscape(() => {
      if (this.gameState === 'playing') this.engine.setGameState('paused');
      else {
        // Browsers use the back gesture up for leaving full screen. It still means "back".
        window.setTimeout(() => {
          if (!document.hidden && performance.now() - awayAt > 1500) shell.back() || (this.activeModal !== 'none' && this.goBack());
        }, 250);
      }
    }, () => this.settings.steeringMode === 'tilt' && this.gameState === 'playing');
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
      money: (credits) => this.fmtMoney(credits),
      toast: (message) => this.notifyToast(message),
      goTo: (cityId) => {
        this.garage.close();
        this.activeModal = 'none';
        void this.handleSelectCity(cityId, true);
      },
      close: () => {
        this.activeModal = 'none';
        this.render();
      },
    });
    const touchLayout = () => hasTouch() || (CLOSED ? this.fingerUsed : window.innerWidth < 860);
    this.showTouchControls = typeof window !== 'undefined' && touchLayout();
    if (CLOSED) {
      liveInFrame(() => this.engine.sound);
      window.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch' || this.fingerUsed) return;
        this.fingerUsed = true;
        if (this.touchManuallyToggled || this.showTouchControls) return;
        this.showTouchControls = true;
        this.render();
      }, true);
    }

    this.bindRootDelegation();
    this.pwa.subscribe(() => {
      if (this.gameState !== 'playing') {
        this.render();
      }
    });
    if (typeof window !== 'undefined') {
      const syncTouchLayout = () => {
        if (this.touchManuallyToggled) return;
        const shouldShow = touchLayout();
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

  /** What the back gesture of the phone does. */
  private backGesture(): boolean {
    if (this.activeModal !== 'none') this.goBack();
    else if (this.gameState === 'playing') this.engine.setGameState('paused');
    else {
      if (this.gameState !== 'loading') this.notifyToast(text('backAgain'));
      return false;
    }
    return true;
  }

  private goBack(): void {
    if (window.sawariShell.back()) return;
    if (this.activeModal === 'garage' || this.activeModal !== 'none') this.closeModal();
    else if (this.gameState === 'paused') this.togglePause();
  }

  money(credits: number): string {
    return this.fmtMoney(credits);
  }

  private fmtMoney(baseCredits: number, cityId = this.saveData.selectedCityId): string {
    const city = getCityDefinition(cityId);
    const val = Math.round(baseCredits * city.currencyRate);
    return `${city.currencySymbol}${THOUSANDS.format(val)}`;
  }

  setGameState(state: GameState): void {
    this.gameState = state;
    if (state === 'playing') {
      this.activeModal = 'none';
      this.firstRide.start(this.root, this.saveData.totalRidesCompleted);
    }
    this.render();
  }

  /** The game has taken over from its stand-in. */
  engineReady(): void {
    if (this.activeModal === 'garage') this.garage.refresh();
  }

  setSaveData(save: PlayerSaveData): void {
    this.saveData = save;
    if (this.gameState === 'playing' && this.hud.refreshPurse()) return;
    this.render();
  }

  /** What a portal has between the bill of one ride and the next drive. */
  betweenRides: (() => Promise<void>) | null = null;
  private inBreak = false;

  showRideResult(result: RideResult): void {
    this.result = result;
    this.firstRide.finish();
    this.render();
  }

  /** Names the new camera and remembers it for next time. */
  showCameraMode(mode: GameSettings['cameraMode']): void {
    persistSettings(this.settings);
    this.notifyToast(text(`cam_${mode}` as TextKey));
  }

  notifyToast(message: string, weight = 1, ms = 3200): void {
    this.notices.add(message, weight, ms);
  }

  private notices = new Notices((message) => {
    this.toastMessage = message;
    document.body.classList.toggle('noticed', message !== '');
    // In place, without destroying held touch buttons
    if (this.toastEl) {
      this.toastEl.textContent = message;
      this.toastEl.hidden = message === '';
    } else this.render();
  });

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
    this.controls.setScene(t.scene);
  }

  /** What the menu screens draw from. */
  private context = (): ScreenContext => ({
    save: this.saveData,
    settings: this.settings,
    pwa: this.pwa,
    muted: this.engine.sound.isMuted(),
    money: (credits) => this.fmtMoney(credits),
  });

  private renderScreen(): string {
    const ctx = this.context();
    if (this.gameState === 'loading') return '';
    switch (this.activeModal) {
      case 'garage':
        return '';
      case 'cities':
        return citiesScreen(ctx);
      case 'career':
        return careerScreen(ctx, this.careerTab);
      case 'day':
        return dayScreen(ctx);
      case 'settings':
        return settingsScreen(ctx, this.settingsTab);
      case 'more':
        return moreScreen(ctx);
      case 'credits':
        return creditsScreen(ctx);
      case 'privacy':
      case 'terms':
        return CLOSED ? legalScreen(ctx, this.activeModal) : '';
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
    if (this.gameState === 'title') return titleScreen(ctx);
    if (this.gameState === 'paused') return pauseScreen(ctx, this.engine.fuel);
    if (this.gameState === 'ride_summary') return this.result ? resultScreen(ctx, this.result) : '';
    return this.hud.html(this.showTouchControls ? this.settings.steeringMode : null);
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

    this.root.innerHTML = `<div class="ui ${same ? 'still' : ''}">${this.renderScreen()}
      <div id="hud-toast" class="g toast" role="status" ${this.toastMessage ? '' : 'hidden'}>${escapeHtml(this.toastMessage)}</div></div>`;

    this.bindRenderedReferences();
    this.controls.sync(this.gameState === 'playing' && this.activeModal === 'none' && this.showTouchControls);
    this.controls.setTrial(this.root.querySelector('.try-steer'));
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

  private setSteeringMode(mode: SteeringMode): void {
    this.settings.steeringMode = mode;
    persistSettings(this.settings);
    this.engine.updateSettings(this.settings);
    this.controls.releaseAll();
    // Asked for at once, because some phones allow the question only during a tap
    if (mode === 'tilt') void this.controls.startTilt();
    this.render();
  }

  private bindRenderedReferences(): void {
    this.toastEl = this.root.querySelector('#hud-toast');
    this.hud.bind(this.root);

    // Start CTA
    this.root.querySelectorAll<HTMLElement>('[data-start="true"]').forEach((el) => {
      el.addEventListener('click', () => {
        el.blur();
        this.engine.sound.unlock();
        this.engine.sound.playChime('click');
        count('drive_pressed', this.saveData.selectedCityId, this.saveData.selectedVehicleId);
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
      const msgEl = fbForm.querySelector<HTMLTextAreaElement>('#feedback-message');
      const countEl = fbForm.querySelector<HTMLElement>('#feedback-char-count');

      fbForm.querySelectorAll<HTMLElement>('[data-feedback-category]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.feedbackCategory = btn.dataset.feedbackCategory as FeedbackCategory;
          if (msgEl) this.feedbackMessage = msgEl.value;
          this.render();
        });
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
          this.render();
        });
      });
      fbForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (CLOSED || this.feedbackSubmitting) return;
        const message = (msgEl?.value ?? this.feedbackMessage).trim();
        this.feedbackMessage = message;
        if (message.length < FEEDBACK_CONSTRAINTS.messageMinLength) {
          this.feedbackError = text('fbShort', { n: FEEDBACK_CONSTRAINTS.messageMinLength });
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
            this.notifyToast(text('fbThanks'));
            this.render();
          })
          .catch(() => {
            this.feedbackSubmitting = false;
            this.feedbackError = text('fbFailed');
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
        if (key === 'steeringMode') this.setSteeringMode(value as SteeringMode);
        else this.render();
      });
    });

    this.root.querySelectorAll<HTMLInputElement>('[data-setting-range]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const key = inp.dataset.settingRange as keyof GameSettings;
        (this.settings as unknown as Record<string, unknown>)[key] = parseFloat(inp.value);
        persistSettings(this.settings);
        this.engine.updateSettings(this.settings);
        this.controls.sync(false);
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
  }

  private bindRootDelegation(): void {
    // Browsers make no click from a second finger, so a button tapped while a pedal is held gets one here
    let second: { id: number; on: Element } | null = null;
    let swallowUntil = 0;
    this.root.addEventListener('click', (e) => {
      if (e.isTrusted && performance.now() < swallowUntil) e.stopImmediatePropagation();
    }, true);
    this.root.addEventListener('pointerdown', (e) => {
      const on = this.gameState === 'playing' && !e.isPrimary ? (e.target as Element).closest('button') : null;
      if (on) second = { id: e.pointerId, on };
    });
    this.root.addEventListener('pointerup', (e) => {
      if (second?.id !== e.pointerId) return;
      const { on } = second;
      second = null;
      if ((e.target as Element).closest('button') !== on) return;
      (on as HTMLElement).click();
      // Should this browser send a click after all, the tap still counts once
      swallowUntil = performance.now() + 500;
    });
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
      } else if (action === 'install-pwa') {
        void this.pwa.triggerInstallPrompt().then((res) => {
          if (res.outcome === 'unavailable') {
            this.activeModal = 'install';
            this.render();
          } else if (res.outcome === 'accepted') {
            this.activeModal = 'none';
            this.notifyToast(text('installed'));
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
      } else if (action === 'refuel') {
        const { percent, cost } = fuelOffer(this.saveData, this.engine.fuel);
        this.onSaveUpdated(payFuel(this.saveData, cost));
        this.engine.fillUp(percent);
        this.engine.sound.playChime('fare');
        this.notifyToast(text('filled'));
        this.render();
      } else if (action === 'restart-shift') {
        this.activeModal = 'none';
        this.engine.jobs.resetShift();
        void this.engine.spawnPlayerAtStart(false);
        this.engine.setGameState('playing');
      } else if (action === 'end-shift') {
        this.activeModal = 'day';
        this.render();
      } else if (action === 'back-to-title') {
        this.activeModal = 'none';
        this.engine.setGameState('title');
      } else if (action === 'continue-after-fare') {
        const goOn = () => {
          this.result = null;
          this.engine.setGameState('playing');
        };
        if (CLOSED && this.betweenRides) {
          // The bill stays, and its button can be pressed once only
          if (this.inBreak) return;
          this.inBreak = (target as HTMLButtonElement).disabled = true;
          target.setAttribute('aria-busy', 'true');
          void this.betweenRides().then(() => {
            this.inBreak = false;
            goOn();
          });
        } else goOn();
      } else if (action === 'toggle-mute') {
        target.blur();
        this.engine.sound.setMuted(!this.engine.sound.isMuted());
        this.render();
      } else if (action === 'skip-scene') {
        target.blur();
        this.engine.skipScene();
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
      }
    });
  }

  /** Counts the choices of a city: only the last one is carried through. */
  private cityTurn = 0;

  /** `fetch` also downloads a city that is not on the device yet. */
  private async handleSelectCity(cityId: string, fetch = false): Promise<void> {
    if (this.engine.isRideActive()) {
      this.notifyToast(text('cityInRide'));
      return;
    }
    const turn = ++this.cityTurn;
    if (fetch && !(await this.pwa.getCityGeography(cityId))) await this.pwa.downloadCity(cityId);
    const geo = await this.pwa.getCityGeography(cityId);
    if (!geo) {
      this.notifyToast(text('cityFirst'));
      return;
    }
    // Another one was chosen meanwhile
    if (turn !== this.cityTurn) return;
    const { selectedCityId: from, selectedVehicleId: car } = this.saveData;
    const { save: updated, moved } = carForCity({ ...this.saveData, selectedCityId: cityId, lastSavedAt: Date.now() }, cityId);
    this.onSaveUpdated(updated);
    this.engine.refreshPlayerAppearance(updated);
    this.loader?.again();
    this.loader?.step('streets');
    // The screen has to be there before the long work begins
    await new Promise((done) => window.setTimeout(done, 60));
    try {
      await this.engine.loadCity(cityId, geo);
      if (turn !== this.cityTurn) return;
      this.loader?.step('light');
      await this.engine.nextPicture();
      this.loader?.step('ready');
    } catch (err) {
      if (turn !== this.cityTurn) return;
      console.error('The city could not be built:', err);
      // The name, the money and the streets always belong to the same city
      const old = await this.pwa.getCityGeography(from);
      if (!old) throw err;
      this.onSaveUpdated({ ...this.saveData, selectedCityId: from, selectedVehicleId: car, lastSavedAt: Date.now() });
      this.engine.refreshPlayerAppearance(this.saveData);
      await this.engine.loadCity(from, old);
      this.notifyToast(text('cityFailed', { name: getCityDefinition(cityId).name }), 3, 6000);
      return this.render();
    } finally {
      this.loader?.done();
    }
    this.activeModal = 'none';
    const waits = cityId === RICKSHAW_CITY && updated.ownedVehicles[RICKSHAW_ID] && updated.selectedVehicleId !== RICKSHAW_ID;
    if (moved) this.notifyToast(text('rickshawStays', { name: moved.name }), 3, 6000);
    else this.notifyToast(waits ? text('rickshawWaits') : text('cityNow', { name: getCityDefinition(cityId).name }));
    this.render();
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
