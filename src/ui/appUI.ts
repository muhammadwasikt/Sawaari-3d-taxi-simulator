import {
  ACHIEVEMENTS,
  PAINT_SWATCHES,
  UI_TRANSLATIONS,
  VEHICLE_CATALOG,
} from '../constants';
import { getCityDefinition, GLOBAL_CITIES } from '../data/cities';
import {
  calculateRepairCost,
  calculateUpgradeCost,
  purchaseVehicleInSave,
  repairVehicleInSave,
  upgradeVehicleInSave,
  xpRequiredForLevel,
} from '../game/economy';
import { FEEDBACK_CONSTRAINTS, type FeedbackCategory } from '../firebase/feedbackConstraints';
import { sampleRouteGuidancePoints } from '../game/navigation';
import { persistSettings } from '../game/saveManager';
import { isTouchDevice, requestLandscapeOrientation, type PWAManager } from '../pwa/pwaManager';
import type { SawariGameEngine } from '../sim/gameEngine';
import { activateAdSlotsIn, renderAdSlotHtml } from './adManager';
import type {
  DispatchOfferView,
  FareBreakdown,
  GameSettings,
  GameState,
  PlayerSaveData,
  TelemetrySnapshot,
  TurnManeuver,
  VehicleUpgrades,
} from '../types';

type ActiveModal =
  | 'none'
  | 'cities'
  | 'garage'
  | 'career'
  | 'settings'
  | 'credits'
  | 'feedback'
  | 'install';

const RPM_ARC_LENGTH = 141.37; // semi-circle radius 45 => pi * 45

const MAP_CREDIT_HTML =
  'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" class="underline hover:text-amber-300">OpenStreetMap contributors</a>, <a href="https://overturemaps.org" target="_blank" rel="noopener noreferrer" class="underline hover:text-amber-300">Overture Maps Foundation</a>';

export class SawariUI {
  private root: HTMLElement;
  private engine: SawariGameEngine;
  private pwa: PWAManager;
  private saveData: PlayerSaveData;
  private settings: GameSettings;
  private onSaveUpdated: (save: PlayerSaveData) => void;

  private gameState: GameState = 'loading';
  private activeModal: ActiveModal = 'none';
  private lastFare: FareBreakdown | null = null;
  private toastMessage = '';
  private toastTimer = 0;
  private installNotice = '';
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
  private speedValueEl: HTMLElement | null = null;
  private gearValueEl: HTMLElement | null = null;
  private fuelValueEl: HTMLElement | null = null;
  private conditionValueEl: HTMLElement | null = null;
  private surfaceBadgeEl: HTMLElement | null = null;
  private priorityBadgeEl: HTMLElement | null = null;
  private walletValueEl: HTMLElement | null = null;
  private rpmArcEl: SVGPathElement | null = null;
  private navCardEl: HTMLElement | null = null;
  private jobBannerEl: HTMLElement | null = null;
  private emergencyBannerEl: HTMLElement | null = null;
  private stopCaptionEl: HTMLElement | null = null;
  private toastEl: HTMLElement | null = null;
  private dispatchOfferEl: HTMLElement | null = null;
  private dispatchTimerTextEl: HTMLElement | null = null;
  private dispatchTimerBarEl: HTMLElement | null = null;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private dmgZoneEls: Record<'front' | 'rear' | 'left' | 'right' | 'windshield', SVGElement | null> = {
    front: null,
    rear: null,
    left: null,
    right: null,
    windshield: null,
  };
  private steeringWheelEl: HTMLElement | null = null;
  private renderAbort: AbortController | null = null;
  private lastJobFingerprint = '';
  private lastNavFingerprint = '';
  private lastEmergencyFingerprint = '';
  private renderedOfferId = '';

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

  private t(key: string): string {
    return UI_TRANSLATIONS[this.settings.language]?.[key] ?? UI_TRANSLATIONS.en[key] ?? key;
  }

  private fmtMoney(baseCredits: number, cityId = this.saveData.selectedCityId): string {
    const city = getCityDefinition(cityId);
    const val = Math.round(baseCredits * city.currencyRate);
    return `${city.currencySymbol}${val.toLocaleString()}`;
  }

  setLoadingProgress(percent: number, label: string): void {
    if (this.loadingBarEl) {
      this.loadingBarEl.style.width = `${Math.round(percent)}%`;
    }
    if (this.loadingTextEl) {
      this.loadingTextEl.textContent = `${Math.round(percent)}% — ${label}`;
    }
  }

  setGameState(state: GameState): void {
    this.gameState = state;
    if (state === 'playing') {
      this.activeModal = 'none';
      this.engine.setGaragePreviewMode(false);
    }
    this.render();
  }

  setSaveData(save: PlayerSaveData): void {
    this.saveData = save;
    if (this.gameState === 'playing' && (this.priorityBadgeEl || this.walletValueEl)) {
      if (this.priorityBadgeEl) {
        this.priorityBadgeEl.textContent = `PRIO ${save.driverPriority}`;
      }
      if (this.walletValueEl) {
        this.walletValueEl.textContent = this.fmtMoney(save.wallet);
      }
    } else {
      this.render();
    }
  }

  showFareSummary(fare: FareBreakdown): void {
    this.lastFare = fare;
    this.render();
  }

  notifyToast(message: string): void {
    this.toastMessage = message;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastMessage = '';
      if (this.toastEl) {
        this.toastEl.textContent = '';
        this.toastEl.classList.add('hidden');
      } else {
        this.render();
      }
    }, 3200);
    // Update toast in place without destroying held touch buttons or causing DOM rebuild stutter
    if (this.toastEl) {
      this.toastEl.textContent = message;
      this.toastEl.classList.remove('hidden');
    } else {
      this.render();
    }
  }

  togglePause(): void {
    if (this.gameState === 'playing') {
      this.engine.setGameState('paused');
    } else if (this.gameState === 'paused') {
      this.activeModal = 'none';
      this.engine.setGaragePreviewMode(false);
      this.engine.setGameState('playing');
    }
  }

  updateTelemetry(t: TelemetrySnapshot): void {
    if (this.gameState !== 'playing') return;

    if (this.speedValueEl) this.speedValueEl.textContent = String(t.speedKmh);
    if (this.gearValueEl) this.gearValueEl.textContent = t.gear;
    if (this.fuelValueEl) this.fuelValueEl.textContent = `${t.fuelPercent}%`;
    if (this.conditionValueEl) this.conditionValueEl.textContent = `${t.conditionPercent}%`;
    if (this.priorityBadgeEl) this.priorityBadgeEl.textContent = `PRIO ${t.driverPriority}`;

    if (this.rpmArcEl) {
      const clampedRpm = Math.max(0.08, Math.min(1, t.rpmNormalized));
      const offset = RPM_ARC_LENGTH * (1 - clampedRpm);
      this.rpmArcEl.setAttribute('stroke-dashoffset', offset.toFixed(1));
      this.rpmArcEl.setAttribute(
        'stroke',
        clampedRpm > 0.85 ? '#ef4444' : clampedRpm > 0.65 ? '#f59e0b' : '#22c55e'
      );
    }

    if (this.surfaceBadgeEl) {
      const label =
        t.surfaceType === 'asphalt' ? 'ASPHALT' : t.surfaceType === 'wet' ? 'WET ROAD' : 'OFF-ROAD';
      this.surfaceBadgeEl.textContent = label;
      this.surfaceBadgeEl.className = `px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider ${
        t.surfaceType === 'asphalt'
          ? 'bg-slate-800 text-slate-300'
          : t.surfaceType === 'wet'
            ? 'bg-sky-900/80 text-sky-300 border border-sky-500/40'
            : 'bg-amber-950/90 text-amber-300 border border-amber-500/50'
      }`;
    }

    // Update 4-zone damage schematic colors
    const colorFor = (v: number) => (v < 15 ? '#22c55e' : v < 45 ? '#f59e0b' : '#ef4444');
    if (this.dmgZoneEls.front) this.dmgZoneEls.front.setAttribute('fill', colorFor(t.damage.front));
    if (this.dmgZoneEls.rear) this.dmgZoneEls.rear.setAttribute('fill', colorFor(t.damage.rear));
    if (this.dmgZoneEls.left) this.dmgZoneEls.left.setAttribute('fill', colorFor(t.damage.left));
    if (this.dmgZoneEls.right) this.dmgZoneEls.right.setAttribute('fill', colorFor(t.damage.right));
    if (this.dmgZoneEls.windshield) {
      this.dmgZoneEls.windshield.setAttribute('stroke', colorFor(t.damage.windshield));
    }

    // Turn-by-Turn Navigation Guidance
    const navFp = t.navInstruction
      ? `${t.navInstruction.maneuver}:${t.navInstruction.streetName}:${Math.round(t.navInstruction.distanceToTurnM / 5)}:${t.navInstruction.recalculated ? 1 : 0}:${t.navInstruction.wrongWay ? 1 : 0}`
      : 'none';
    if (navFp !== this.lastNavFingerprint) {
      this.lastNavFingerprint = navFp;
      this.updateNavCard(t);
    }

    // Active ride banner
    const jobFp = t.activeJob
      ? `active:${t.activeJob.id}:${t.activeJob.state}:${t.nearestDistToTargetM}:${t.activeJob.satisfaction}`
      : 'idle';
    if (jobFp !== this.lastJobFingerprint) {
      this.lastJobFingerprint = jobFp;
      this.updateActiveJobBanner(t);
    }

    // 30-second Automatic Dispatch Offer Banner (stable button DOM while timer ticks)
    this.updateDispatchOfferBanner(t.pendingDispatchOffer, Boolean(t.activeJob));

    // Police pursuit & ambulance rescue banner
    this.updateEmergencyBanner(t.emergencyStatus);

    if (this.steeringWheelEl && !this.wheelDragging) {
      const targetDeg = Math.round((-t.steeringAngleRad / 0.56) * 120);
      this.wheelVisualDeg = targetDeg;
      this.steeringWheelEl.style.transform = `rotate(${targetDeg}deg)`;
    }

    this.drawMinimap(t);
  }

  private updateNavCard(t: TelemetrySnapshot): void {
    if (!this.navCardEl) return;
    const nav = t.navInstruction;
    if (!nav || !t.activeJob) {
      this.navCardEl.classList.add('hidden');
      return;
    }

    const isPickup = t.activeJob.state === 'EN_ROUTE_PICKUP';
    const accent = nav.wrongWay
      ? 'border-rose-500 text-rose-300'
      : isPickup
        ? 'border-emerald-500/60 text-emerald-300'
        : 'border-amber-500/60 text-amber-300';
    this.navCardEl.innerHTML = `
      <div class="flex items-center gap-2.5">
        <div class="w-8 h-8 rounded-lg bg-slate-900 border ${accent} flex items-center justify-center shrink-0">
          ${this.renderManeuverSvg(nav.maneuver)}
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <span class="text-xs font-extrabold ${nav.wrongWay ? 'text-rose-300' : 'text-white'} truncate">${escapeHtml(nav.instructionText)}</span>
            ${
              nav.wrongWay
                ? '<span class="px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-300 text-[9px] font-bold uppercase shrink-0">Wrong Way</span>'
                : nav.recalculated
                  ? '<span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase shrink-0">Rerouted</span>'
                  : ''
            }
          </div>
          <div class="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5 tabular-nums">
            <span>${escapeHtml(nav.streetName)}</span>
            <span>·</span>
            <span>Rem ${nav.remainingDistanceM} m</span>
          </div>
        </div>
      </div>
    `;
    this.navCardEl.classList.remove('hidden');
  }

  private renderManeuverSvg(m: TurnManeuver): string {
    if (m === 'left' || m === 'slight_left') {
      return '<svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>';
    }
    if (m === 'right' || m === 'slight_right') {
      return '<svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14l5-5-5-5"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/></svg>';
    }
    if (m === 'uturn') {
      return '<svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14l-4 4-4-4"/><path d="M5 18V9a6 6 0 0 1 12 0v9"/></svg>';
    }
    if (m === 'roundabout') {
      return '<svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v6"/><path d="M15 5l-3-3-3 3"/><path d="M12 16v6"/></svg>';
    }
    if (m === 'arrive') {
      return '<svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>';
  }

  private updateActiveJobBanner(t: TelemetrySnapshot): void {
    if (!this.jobBannerEl) return;
    if (!t.activeJob) {
      this.jobBannerEl.classList.add('hidden');
      return;
    }

    const j = t.activeJob;
    const phaseLabel =
      j.state === 'EN_ROUTE_PICKUP'
        ? `${this.t('pickupPrompt')} · ${j.pickupLabel}`
        : j.state === 'BOARDING'
          ? this.t('boardingPrompt')
          : j.state === 'EN_ROUTE_DROPOFF'
            ? `${this.t('dropoffPrompt')} · ${j.dropoffLabel}`
            : this.t('exitingPrompt');
    const badgeColor =
      j.state === 'EN_ROUTE_PICKUP' || j.state === 'BOARDING'
        ? 'bg-emerald-500 text-slate-950'
        : 'bg-amber-400 text-slate-950';

    this.jobBannerEl.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span class="px-2 py-0.5 rounded text-[10px] font-black uppercase shrink-0 ${badgeColor}">
            ${j.state === 'EN_ROUTE_PICKUP' ? 'PICKUP' : j.state === 'EN_ROUTE_DROPOFF' ? 'ON TRIP' : 'TRANSIT'}
          </span>
          <span class="text-xs font-bold text-white truncate">${escapeHtml(j.passengerName)}</span>
        </div>
        <span class="text-xs font-extrabold tabular-nums text-amber-400 shrink-0">${t.nearestDistToTargetM} m</span>
      </div>
      <div class="mt-1 text-[11px] text-slate-200 truncate">${escapeHtml(phaseLabel)}</div>
      <div class="mt-1.5 flex items-center justify-between text-[10px] text-slate-300">
        <span>Rating <strong class="tabular-nums text-white">${j.satisfaction}%</strong></span>
        <span>Fare <strong class="tabular-nums text-emerald-400">${this.fmtMoney(j.baseFare * j.vipMultiplier)}</strong></span>
        <button type="button" data-action="cancel-job" class="px-2 py-0.5 rounded bg-rose-500/25 border border-rose-400/50 text-rose-200 hover:bg-rose-500/40 pointer-events-auto">
          ${escapeHtml(this.t('cancelJob'))}
        </button>
      </div>
    `;
    this.jobBannerEl.classList.remove('hidden');
  }

  private updateEmergencyBanner(status: TelemetrySnapshot['emergencyStatus']): void {
    if (!this.emergencyBannerEl) return;
    const anyActive = Boolean(
      status && (status.policeActive || status.policeStopActive || status.ambulanceActive)
    );
    if (!status || !anyActive) {
      if (this.lastEmergencyFingerprint !== 'idle') {
        this.lastEmergencyFingerprint = 'idle';
        this.emergencyBannerEl.classList.add('hidden');
        this.emergencyBannerEl.innerHTML = '';
        if (this.stopCaptionEl) {
          this.stopCaptionEl.classList.add('hidden');
          this.stopCaptionEl.textContent = '';
        }
      }
      return;
    }

    const fp = `${status.policeActive ? 1 : 0}:${status.policeStopActive ? 1 : 0}:${status.policeStopPhase ?? 'none'}:${status.policeStopCaption ?? ''}:${status.policeDistanceM}:${status.fineAmount}:${status.ambulanceActive ? 1 : 0}:${status.ambulanceState}:${status.ambulanceDistanceM}`;
    if (fp === this.lastEmergencyFingerprint) return;
    this.lastEmergencyFingerprint = fp;

    const badges: string[] = [];
    if (status.policeStopActive) {
      badges.push(
        `<div class="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/90 border border-amber-400/90 shadow-[0_0_12px_rgba(245,158,11,0.45)] text-[10px] sm:text-xs font-extrabold tracking-wide text-white">
          <span class="w-2 h-2 rounded-full bg-rose-500 animate-pulse"></span>
          <span class="w-2 h-2 rounded-full bg-sky-500 animate-pulse"></span>
          <span>POLICE STOP</span>
          <span class="text-amber-300 tabular-nums">$${status.fineAmount}</span>
        </div>`
      );
    } else if (status.policeActive) {
      badges.push(
        `<div class="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/90 border border-rose-500/80 shadow-[0_0_12px_rgba(239,68,68,0.45)] text-[10px] sm:text-xs font-extrabold tracking-wide text-white animate-pulse">
          <span class="w-2 h-2 rounded-full bg-rose-500"></span>
          <span class="w-2 h-2 rounded-full bg-sky-500"></span>
          <span>POLICE PURSUIT</span>
          <span class="text-amber-300 tabular-nums">$${status.fineAmount}</span>
          <span class="text-slate-300 tabular-nums">${status.policeDistanceM}m</span>
        </div>`
      );
    }
    if (status.ambulanceActive) {
      const ambLabel =
        status.ambulanceState === 'rescuing'
          ? 'AMBULANCE RESCUING'
          : `AMBULANCE ${status.ambulanceDistanceM}m`;
      badges.push(
        `<div class="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/90 border border-emerald-400/70 text-[10px] sm:text-xs font-extrabold tracking-wide text-emerald-200">
          <span class="w-2 h-2 rounded-full bg-rose-500 animate-pulse"></span>
          <span class="tabular-nums">${ambLabel}</span>
        </div>`
      );
    }

    this.emergencyBannerEl.innerHTML = badges.join('');
    this.emergencyBannerEl.classList.remove('hidden');

    if (this.stopCaptionEl) {
      if (status.policeStopActive && status.policeStopCaption) {
        this.stopCaptionEl.textContent = status.policeStopCaption;
        this.stopCaptionEl.classList.remove('hidden');
      } else {
        this.stopCaptionEl.classList.add('hidden');
        this.stopCaptionEl.textContent = '';
      }
    }
  }

  private updateDispatchOfferBanner(
    offerView: DispatchOfferView | null,
    hasActiveJob = false
  ): void {
    if (!this.dispatchOfferEl) return;
    if (hasActiveJob) {
      this.dispatchOfferEl.classList.add('hidden');
      this.renderedOfferId = '__active__';
      return;
    }

    this.dispatchOfferEl.classList.remove('hidden');
    if (!offerView) {
      if (this.renderedOfferId !== '__scanning__') {
        this.renderedOfferId = '__scanning__';
        this.dispatchOfferEl.innerHTML = `
          <div class="flex items-center justify-between gap-2 text-[11px] text-slate-300">
            <span class="flex items-center gap-1.5">
              <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
              <span>Scanning for nearby fares…</span>
            </span>
            <button type="button" data-action="refresh-jobs" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 text-[10px] font-bold pointer-events-auto">
              Ping
            </button>
          </div>
        `;
        this.dispatchTimerTextEl = null;
        this.dispatchTimerBarEl = null;
      }
      return;
    }

    const j = offerView.job;
    if (this.renderedOfferId !== j.id) {
      this.renderedOfferId = j.id;
      const fareStr = this.fmtMoney(j.baseFare * j.vipMultiplier);
      this.dispatchOfferEl.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <span class="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-black uppercase">DISPATCH</span>
            <span class="text-xs font-extrabold text-white">${escapeHtml(j.passengerName)}</span>
            ${j.vipMultiplier > 1 ? '<span class="px-1 rounded bg-amber-400/20 text-amber-300 text-[9px] font-bold">VIP</span>' : ''}
          </div>
          <span id="dispatch-timer-text" class="text-xs font-black tabular-nums text-amber-300">${offerView.secondsRemaining}s</span>
        </div>
        <div class="mt-1 text-[11px] text-slate-200 truncate">
          ${escapeHtml(j.pickupLabel)} → ${escapeHtml(j.dropoffLabel)}
        </div>
        <div class="mt-1 flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
          <span>Route: ${j.estimatedDistanceM} m</span>
          <span class="text-emerald-400 font-bold text-xs">${fareStr}</span>
        </div>
        <div class="mt-1.5 w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div id="dispatch-timer-bar" class="h-full bg-amber-400 transition-all duration-150" style="width:${Math.round(offerView.progressRatio * 100)}%"></div>
        </div>
        <div class="mt-2 grid grid-cols-2 gap-1.5">
          <button type="button" data-action="decline-dispatch" class="py-1.5 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[11px] font-bold pointer-events-auto">
            ${escapeHtml(this.t('declineJob'))} (-5)
          </button>
          <button type="button" data-action="accept-dispatch" class="py-1.5 px-2 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-black pointer-events-auto">
            ${escapeHtml(this.t('acceptJob'))} (+5)
          </button>
        </div>
      `;
      this.dispatchTimerTextEl = this.dispatchOfferEl.querySelector('#dispatch-timer-text');
      this.dispatchTimerBarEl = this.dispatchOfferEl.querySelector('#dispatch-timer-bar');
    } else {
      if (this.dispatchTimerTextEl) {
        this.dispatchTimerTextEl.textContent = `${offerView.secondsRemaining}s`;
        this.dispatchTimerTextEl.className = `text-xs font-black tabular-nums ${
          offerView.secondsRemaining <= 8 ? 'text-rose-400' : 'text-amber-300'
        }`;
      }
      if (this.dispatchTimerBarEl) {
        this.dispatchTimerBarEl.style.width = `${Math.round(offerView.progressRatio * 100)}%`;
        this.dispatchTimerBarEl.className = `h-full transition-all duration-150 ${
          offerView.secondsRemaining <= 8 ? 'bg-rose-500' : 'bg-amber-400'
        }`;
      }
    }
  }

  private drawMinimap(t: TelemetrySnapshot): void {
    const canvas = this.minimapCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#090e16';
    ctx.fillRect(0, 0, w, h);

    const { city, graph } = this.engine.getCityContext();
    const scale = 0.42;
    const cx = w / 2;
    const cy = h / 2;

    const toMap = (wx: number, wz: number) => ({
      x: cx + (wx - t.playerX) * scale,
      y: cy + (wz - t.playerZ) * scale,
    });

    // Roads
    ctx.strokeStyle = '#334155';
    ctx.lineJoin = 'round';
    for (const seg of graph.segments) {
      const path = graph.paths.get(seg.id);
      if (!path?.project(t.playerX, t.playerZ, w / scale)) continue;
      ctx.lineWidth = Math.max(1.5, seg.width * scale * 0.8);
      ctx.beginPath();
      for (let i = 0; i < path.points.length; i += 2) {
        const p = toMap(path.points[i], path.points[i + 1]);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    // Active dynamic A* route highlight aligned to legal lanes & roundabouts
    const routeIds = t.activeRouteNodeIds.length > 1 ? t.activeRouteNodeIds : t.activeJob?.routeNodeIds ?? [];
    if (t.activeJob && routeIds.length > 1) {
      const routePts = sampleRouteGuidancePoints({
        graph,
        routeNodeIds: routeIds,
        drivingSide: city.drivingSide,
        playerX: t.playerX,
        playerZ: t.playerZ,
        flowPhaseM: 0,
        spacingM: 9,
        maxArrows: 60,
      });
      ctx.strokeStyle = t.activeJob.state === 'EN_ROUTE_PICKUP' ? '#22c55e' : '#f59e0b';
      ctx.lineWidth = 2.6;
      if (routePts.length > 0) {
        ctx.beginPath();
        const first = toMap(t.playerX, t.playerZ);
        ctx.moveTo(first.x, first.y);
        for (const pt of routePts) {
          const mp = toMap(pt.x, pt.z);
          ctx.lineTo(mp.x, mp.y);
        }
        ctx.stroke();
      }
    }

    // Traffic dots
    ctx.fillStyle = '#94a3b8';
    for (const tp of this.engine.getTrafficPositions()) {
      const p = toMap(tp.x, tp.z);
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }

    // Active pickup / dropoff target marker
    if (t.activeJob) {
      const tx = t.activeJob.state === 'EN_ROUTE_PICKUP' ? t.activeJob.pickupX : t.activeJob.dropoffX;
      const tz = t.activeJob.state === 'EN_ROUTE_PICKUP' ? t.activeJob.pickupZ : t.activeJob.dropoffZ;
      const p = toMap(tx, tz);
      ctx.fillStyle = t.activeJob.state === 'EN_ROUTE_PICKUP' ? '#22c55e' : '#fbbf24';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player taxi arrow at center
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-t.playerHeadingRad);
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(0, 7);
    ctx.lineTo(-5, -5);
    ctx.lineTo(5, -5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  render(): void {
    const bannerHtml = this.renderInstallBanner();
    const toastHidden = this.toastMessage ? '' : 'hidden';
    const toastHtml = `<div id="hud-toast" class="${toastHidden} fixed bottom-56 sm:bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg cockpit-bezel border border-amber-400/60 text-xs sm:text-sm font-bold text-amber-200 pointer-events-none max-w-[90vw] text-center">${escapeHtml(this.toastMessage)}</div>`;

    let bodyHtml = '';
    if (this.gameState === 'loading') {
      bodyHtml = this.renderLoadingScreen();
    } else if (this.gameState === 'title') {
      bodyHtml = this.renderTitleScreen();
    } else if (this.gameState === 'playing') {
      bodyHtml = this.renderPlayingHud();
    } else if (this.gameState === 'paused') {
      bodyHtml = this.renderPauseModal();
    } else if (this.gameState === 'ride_summary') {
      bodyHtml = this.renderFareSummaryModal();
    }

    const modalHtml = this.activeModal !== 'none' ? this.renderModalOverlay() : '';

    this.root.innerHTML = `
      <div class="relative w-full h-full pointer-events-none">
        ${bannerHtml}
        ${bodyHtml}
        ${modalHtml}
        ${toastHtml}
      </div>
    `;

    this.renderedOfferId = '__init__';
    this.lastJobFingerprint = '__init__';
    this.lastNavFingerprint = '__init__';
    this.bindRenderedReferences();
  }

  private renderInstallBanner(): string {
    if (!this.pwa.shouldShowBanner()) return '';
    const offlineBadge = !this.pwa.isOnline()
      ? '<span class="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[11px] font-semibold">Offline Mode</span>'
      : '';
    const subText = this.pwa.canPromptInstall()
      ? 'Play offline & launch full screen like a native app'
      : this.pwa.isIOS()
        ? 'Tap Install for quick Safari Home Screen steps'
        : 'Add to Home Screen for instant offline play';

    return `
      <div id="pwa-install-banner" class="sawari-install-banner pointer-events-auto fixed top-0 left-0 right-0 z-40 flex items-center justify-between gap-2 px-3 py-1.5 bg-[#080c12]/96 backdrop-blur border-b border-amber-500/45 text-xs shadow-lg">
        <div class="flex items-center gap-2.5 min-w-0">
          <img src="/pwa-192x192.png" alt="Sawari Icon" class="w-6 h-6 rounded shrink-0" />
          <div class="flex items-center gap-2 min-w-0">
            <span class="font-extrabold text-white tracking-wide shrink-0">${escapeHtml(this.t('installSawari'))}</span>
            <span class="hidden sm:inline text-[11px] text-slate-300 truncate">${escapeHtml(this.installNotice || subText)}</span>
            ${offlineBadge}
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button type="button" data-action="install-pwa" class="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs shadow-sm">
            ${escapeHtml(this.t('installBtn'))}
          </button>
          <button type="button" data-action="dismiss-banner" aria-label="Dismiss install banner" class="px-2 py-1 rounded text-slate-300 hover:text-white hover:bg-slate-800">
            ✕
          </button>
        </div>
      </div>
    `;
  }

  private renderLoadingScreen(): string {
    return `
      <div class="pointer-events-auto fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#080c12] px-6">
        <div class="w-full max-w-md flex flex-col items-center gap-5">
          ${this.renderBrandSvg()}
          <div class="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden border border-slate-700">
            <div id="loading-progress-bar" class="h-full bg-amber-400 transition-all duration-150" style="width: 10%"></div>
          </div>
          <p id="loading-progress-text" class="text-xs text-slate-300 tabular-nums">10% — Initializing Sawari...</p>
        </div>
      </div>
    `;
  }

  private renderTitleScreen(): string {
    if (this.activeModal !== 'none') return '';
    const city = getCityDefinition(this.saveData.selectedCityId);
    const vehicle =
      VEHICLE_CATALOG.find((v) => v.id === this.saveData.selectedVehicleId) ?? VEHICLE_CATALOG[0];
    const topOffset = this.pwa.shouldShowBanner() ? 'pt-12' : 'pt-5 sm:pt-8';
    const xrBtn = this.engine.isXRSupported()
      ? `<button type="button" data-action="toggle-xr" class="px-2.5 py-1 rounded bg-sky-500/20 border border-sky-400/50 text-sky-300 text-[11px] font-bold hover:bg-sky-500/30">Enter VR</button>`
      : '';

    return `
      <div class="sawari-title-screen fixed inset-0 flex flex-col justify-between p-4 sm:p-8 ${topOffset} pointer-events-none">
        <div class="sawari-title-panel compact-title-panel max-w-md flex flex-col gap-4 pointer-events-auto cockpit-bezel border border-amber-500/35 rounded-xl p-5 sm:p-6">
          ${this.renderBrandSvg()}
          <h1 class="text-[11px] sm:text-xs font-medium text-slate-300 leading-snug -mt-1">
            Free Global 3D Taxi Simulator — Drive Metro Central, London, Tokyo &amp; Cairo with realistic physics, live dispatch rides, and offline PWA play.
          </h1>
          <div class="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-300 border-y border-slate-800 py-2">
            <span>City: <strong class="text-white">${escapeHtml(city.name)}</strong> (${city.drivingSide.toUpperCase()})</span>
            <span>Cab: <strong class="text-amber-300">${escapeHtml(vehicle.name)}</strong></span>
            <span>Wallet: <strong class="text-emerald-400 tabular-nums">${this.fmtMoney(this.saveData.wallet)}</strong></span>
            <span>Priority: <strong class="text-sky-300 tabular-nums">${this.saveData.driverPriority}</strong></span>
          </div>

          <div class="flex flex-col gap-2">
            <button type="button" data-start="true" class="w-full py-2.5 sm:py-3 px-5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-base tracking-wide">
              ${escapeHtml(this.saveData.totalRidesCompleted > 0 ? this.t('continueCareer') : this.t('driveNow'))}
            </button>
            <div class="grid grid-cols-2 gap-2">
              <button type="button" data-open-modal="cities" class="py-2 px-3 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs sm:text-sm font-semibold">
                ${escapeHtml(this.t('cities'))}
              </button>
              <button type="button" data-open-modal="garage" class="py-2 px-3 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs sm:text-sm font-semibold">
                ${escapeHtml(this.t('garage'))}
              </button>
              <button type="button" data-open-modal="career" class="py-2 px-3 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs sm:text-sm font-semibold">
                ${escapeHtml(this.t('career'))}
              </button>
              <button type="button" data-open-modal="settings" class="py-2 px-3 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs sm:text-sm font-semibold">
                ${escapeHtml(this.t('settings'))}
              </button>
            </div>
            <div class="flex items-center ${this.pwa.shouldShowInstallButton() ? 'justify-between' : 'justify-end'} pt-1 gap-2">
              ${
                this.pwa.shouldShowInstallButton()
                  ? `<button type="button" data-action="install-pwa" class="px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/55 text-xs font-bold text-amber-300">${escapeHtml(this.t('installSawari'))}</button>`
                  : ''
              }
              <div class="flex items-center gap-2">
                ${xrBtn}
                <button type="button" data-open-modal="feedback" class="text-xs font-semibold text-amber-300 hover:text-amber-200">
                  Feedback
                </button>
                <button type="button" data-open-modal="credits" class="text-xs text-slate-400 hover:text-slate-200">
                  ${escapeHtml(this.t('credits'))}
                </button>
              </div>
            </div>
            <div class="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-1.5 border-t border-slate-800/80 text-[11px] text-slate-400">
              <a href="/about.html" class="hover:text-amber-300 transition-colors">Guide</a>
              <span aria-hidden="true">·</span>
              <a href="/privacy.html" class="hover:text-amber-300 transition-colors">Privacy Policy</a>
              <span aria-hidden="true">·</span>
              <a href="/terms.html" class="hover:text-amber-300 transition-colors">Terms</a>
            </div>
          </div>
          ${renderAdSlotHtml('menu')}
        </div>

        <div class="w-full text-center text-[10px] text-slate-300 hud-text-stroke">${MAP_CREDIT_HTML}</div>
        <div class="sawari-title-footer w-full text-center text-[11px] sm:text-xs text-slate-200 hud-text-stroke tracking-wide">
          WASD / Arrows Drive · Space Handbrake · C Camera · H Horn · Esc Pause
        </div>
      </div>
    `;
  }

  private renderBrandSvg(): string {
    return `
      <div class="flex items-center gap-3">
        <svg viewBox="0 0 64 64" class="w-11 h-11 sm:w-12 sm:h-12 shrink-0" aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#111827" stroke="#f59e0b" stroke-width="2.5"/>
          <rect x="20" y="10" width="24" height="7" rx="3" fill="#fbbf24"/>
          <path d="M13 35 L19 20 C20 18 22 17 25 17 H39 C42 17 44 18 45 20 L51 35 Z" fill="#f59e0b"/>
          <path d="M20 33 L24 22 H40 L44 33 Z" fill="#1e293b"/>
          <rect x="10" y="34" width="44" height="14" rx="4" fill="#f59e0b"/>
          <rect x="14" y="38" width="9" height="5" rx="1.5" fill="#fef3c7"/>
          <rect x="41" y="38" width="9" height="5" rx="1.5" fill="#fef3c7"/>
          <rect x="14" y="48" width="9" height="6" rx="2" fill="#0f172a"/>
          <rect x="41" y="48" width="9" height="6" rx="2" fill="#0f172a"/>
        </svg>
        <div>
          <div class="text-2xl sm:text-3xl font-black tracking-tight text-white leading-none">SAWARI</div>
          <div class="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.2em] text-amber-400 mt-1">Global 3D Taxi Simulator</div>
        </div>
      </div>
    `;
  }

  private renderPlayingHud(): string {
    const city = getCityDefinition(this.saveData.selectedCityId);
    const topPad = this.pwa.shouldShowBanner() ? 'top-11' : 'top-2.5 sm:top-3';
    const muteLabel = this.engine.sound.isMuted() ? 'Unmute sound' : 'Mute sound';
    const clusterPosClass = this.showTouchControls ? 'hud-cluster-touch' : 'hud-cluster-desktop';
    const xrHudBtn = this.engine.isXRSupported()
      ? `<button type="button" data-action="toggle-xr" aria-label="Toggle VR mode" title="Toggle VR" tabindex="-1" class="w-7 h-7 sm:w-9 sm:h-9 rounded-lg cockpit-bezel border ${this.engine.isXRActive() ? 'border-sky-400 text-sky-300' : 'border-slate-700 text-slate-200'} hover:border-amber-400 flex items-center justify-center text-[10px] font-bold">VR</button>`
      : '';

    return `
      <!-- Top-Left: Driver Telemetry Strip + Turn-by-Turn Navigation + Auto-Dispatch Offer -->
      <div class="hud-left-stack fixed ${topPad} left-2.5 sm:left-3 z-20 flex flex-col gap-1.5 sm:gap-2 max-w-[calc(100vw-145px)] sm:max-w-[335px] pointer-events-none">
        <div class="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg cockpit-bezel border border-slate-700/85 text-[11px] sm:text-xs">
          <span class="font-bold text-white truncate">${escapeHtml(city.name)}</span>
          <span class="text-slate-500">·</span>
          <span id="hud-wallet" class="font-bold text-emerald-400 tabular-nums shrink-0">${this.fmtMoney(this.saveData.wallet)}</span>
          <span class="text-slate-500">·</span>
          <span id="hud-priority" class="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-sky-300 font-bold text-[10px] tabular-nums shrink-0">PRIO ${this.saveData.driverPriority}</span>
        </div>

        <div id="hud-nav-card" class="hidden rounded-lg cockpit-bezel border border-slate-700/90 px-2.5 py-2"></div>
        <div id="hud-active-job" class="hidden rounded-lg cockpit-bezel border border-amber-500/45 px-2.5 py-2"></div>
        <div id="hud-dispatch-offer" data-testid="dispatch-offer-panel" class="hidden rounded-lg cockpit-bezel border border-amber-500/45 px-2.5 py-2"></div>
      </div>

      <!-- Top-Center: Emergency Response Banner (Police Pursuit / Ambulance Rescue) -->
      <div id="hud-emergency-banner" class="hidden fixed ${this.pwa.shouldShowBanner() ? 'top-20 md:top-11' : 'top-14 md:top-3'} left-1/2 -translate-x-1/2 z-20 pointer-events-none flex flex-wrap items-center justify-center gap-2 max-w-[92vw]"></div>

      <!-- Bottom-Center: Police Stop Dialogue Caption -->
      <div id="hud-stop-caption" class="hidden fixed bottom-24 sm:bottom-10 left-1/2 -translate-x-1/2 z-30 pointer-events-none max-w-[90vw] px-4 py-2 rounded-xl cockpit-bezel border border-amber-400/70 text-xs sm:text-sm font-bold text-amber-100 text-center shadow-[0_6px_22px_rgba(0,0,0,0.6)]"></div>

      <!-- Top-Right: Utility Buttons + Minimap -->
      <div class="sawari-hud-right fixed ${topPad} right-2.5 sm:right-3 z-20 flex flex-col items-end gap-1.5 sm:gap-2 pointer-events-none">
        <div class="flex items-center gap-1 sm:gap-1.5 pointer-events-auto">
          <button type="button" data-action="toggle-touch" aria-label="Toggle touch controls" title="Toggle Touch Controls" tabindex="-1" class="w-7 h-7 sm:w-9 sm:h-9 rounded-lg cockpit-bezel border border-slate-700 hover:border-amber-400 text-slate-200 flex items-center justify-center text-[9px] sm:text-xs font-bold">
            PAD
          </button>
          <button type="button" data-action="cycle-camera" aria-label="Switch camera view" title="Switch Camera (C)" tabindex="-1" class="w-7 h-7 sm:w-9 sm:h-9 rounded-lg cockpit-bezel border border-slate-700 hover:border-amber-400 text-slate-200 flex items-center justify-center text-[9px] sm:text-xs font-bold">
            CAM
          </button>
          <button type="button" data-action="toggle-mute" aria-label="${muteLabel}" title="Mute / Unmute" tabindex="-1" class="w-7 h-7 sm:w-9 sm:h-9 rounded-lg cockpit-bezel border border-slate-700 hover:border-amber-400 text-slate-200 flex items-center justify-center text-[9px] sm:text-xs font-bold">
            ${this.engine.sound.isMuted() ? 'MUTE' : 'SFX'}
          </button>
          ${xrHudBtn}
          <button type="button" data-action="pause-game" aria-label="Pause game" title="Pause (Esc)" tabindex="-1" class="w-7 h-7 sm:w-9 sm:h-9 rounded-lg cockpit-bezel border border-amber-500/50 hover:bg-amber-500 hover:text-slate-950 text-amber-300 flex items-center justify-center text-[10px] sm:text-xs font-bold">
            ❚❚
          </button>
        </div>

        <div class="rounded-lg overflow-hidden border border-slate-700 cockpit-bezel p-1">
          <canvas id="hud-minimap" width="136" height="136" class="hud-minimap-compact block rounded w-20 h-20 sm:w-[136px] sm:h-[136px]"></canvas>
        </div>
      </div>

      <!-- Cockpit Instrument Cluster: RPM Arc Gauge, Speed, Gear, Surface & 4-Zone Damage -->
      <div class="sawari-instrument-cluster fixed ${clusterPosClass} z-20 flex items-center gap-2.5 px-3 py-2 rounded-xl cockpit-bezel border border-slate-700/90 pointer-events-none">
        <!-- 4-Zone Damage Schematic SVG -->
        <div class="flex flex-col items-center">
          <svg viewBox="0 0 44 64" class="hud-dmg-svg w-7 h-9 sm:w-8 sm:h-11" aria-label="Vehicle damage schematic">
            <rect id="dmg-front" x="10" y="3" width="24" height="8" rx="3" fill="#22c55e"/>
            <rect id="dmg-rear" x="10" y="53" width="24" height="8" rx="3" fill="#22c55e"/>
            <rect id="dmg-left" x="3" y="13" width="7" height="38" rx="3" fill="#22c55e"/>
            <rect id="dmg-right" x="34" y="13" width="7" height="38" rx="3" fill="#22c55e"/>
            <rect x="12" y="13" width="20" height="38" rx="4" fill="#1e293b" stroke="#64748b" stroke-width="1.5"/>
            <line id="dmg-windshield" x1="14" y1="22" x2="30" y2="22" stroke="#22c55e" stroke-width="3" stroke-linecap="round"/>
          </svg>
          <span id="hud-cond" class="text-[10px] font-bold tabular-nums text-slate-200">100%</span>
        </div>

        <div class="h-11 w-px bg-slate-800"></div>

        <!-- SVG RPM Arc & Digital Speedometer -->
        <div class="flex flex-col items-center min-w-[84px] sm:min-w-[96px]">
          <div class="hud-rpm-box relative w-24 h-12 flex items-end justify-center">
            <svg viewBox="0 0 110 60" class="w-full h-full overflow-visible" aria-hidden="true">
              <path d="M 10 55 A 45 45 0 0 1 100 55" fill="none" stroke="#1e293b" stroke-width="7" stroke-linecap="round"/>
              <path id="hud-rpm-arc" d="M 10 55 A 45 45 0 0 1 100 55" fill="none" stroke="#22c55e" stroke-width="7" stroke-linecap="round"
                stroke-dasharray="${RPM_ARC_LENGTH}" stroke-dashoffset="${(RPM_ARC_LENGTH * 0.84).toFixed(1)}"/>
            </svg>
            <div class="absolute bottom-0 flex items-baseline gap-1">
              <span id="hud-speed" class="hud-speed-num text-2xl font-black tabular-nums text-white leading-none">0</span>
              <span class="text-[9px] font-bold uppercase text-amber-400">KM/H</span>
            </div>
          </div>
          <div class="flex items-center gap-1.5 sm:gap-2 mt-0.5 text-[9px] sm:text-[10px] text-slate-300">
            <span>GEAR <strong id="hud-gear" class="text-amber-300 tabular-nums">N</strong></span>
            <span>FUEL <strong id="hud-fuel" class="text-emerald-400 tabular-nums">100%</strong></span>
            <span id="hud-surface" class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[9px] font-bold tracking-wider">ASPHALT</span>
          </div>
        </div>
      </div>

      ${this.showTouchControls ? this.renderMobileControls() : ''}
    `;
  }

  private renderMobileControls(): string {
    const mode = this.settings.steeringMode;
    let steeringHtml = '';

    if (mode === 'wheel') {
      steeringHtml = `
        <div class="pointer-events-auto flex flex-col items-center gap-1 select-none">
          <div id="touch-wheel" class="sawari-steer-wheel w-28 h-28 sm:w-32 sm:h-32 rounded-full flex items-center justify-center touch-none cursor-grab active:cursor-grabbing will-change-transform drop-shadow-[0_6px_14px_rgba(0,0,0,0.65)]" style="transform: rotate(${Math.round(this.wheelVisualDeg)}deg)" aria-label="Touch steering wheel">
            <svg viewBox="0 0 120 120" class="w-full h-full pointer-events-none" aria-hidden="true">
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
          </div>
          <span class="text-[10px] text-slate-200 font-semibold tracking-wider hud-text-stroke">TURN WHEEL</span>
        </div>
      `;
    } else if (mode === 'tilt') {
      steeringHtml = `
        <div class="pointer-events-auto flex flex-col gap-1.5">
          <button type="button" data-action="calibrate-tilt" class="px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs">
            ${this.tiltActive ? 'Calibrate Tilt' : 'Enable Tilt'}
          </button>
          <div class="flex gap-2">
            <button type="button" data-hold="left" aria-label="Steer Left" class="sawari-steer-button w-14 h-12 rounded-lg cockpit-bezel border border-slate-600 text-white font-bold text-lg">◀</button>
            <button type="button" data-hold="right" aria-label="Steer Right" class="sawari-steer-button w-14 h-12 rounded-lg cockpit-bezel border border-slate-600 text-white font-bold text-lg">▶</button>
          </div>
        </div>
      `;
    } else {
      steeringHtml = `
        <div class="pointer-events-auto flex items-center gap-2">
          <button type="button" data-hold="left" aria-label="Steer Left" class="sawari-steer-button w-14 h-14 sm:w-16 sm:h-16 rounded-xl cockpit-bezel border-2 border-slate-600 active:border-amber-400 text-white font-black text-xl sm:text-2xl touch-none">◀</button>
          <button type="button" data-hold="right" aria-label="Steer Right" class="sawari-steer-button w-14 h-14 sm:w-16 sm:h-16 rounded-xl cockpit-bezel border-2 border-slate-600 active:border-amber-400 text-white font-black text-xl sm:text-2xl touch-none">▶</button>
        </div>
      `;
    }

    return `
      <div class="sawari-touch-steer-zone fixed bottom-3 left-2.5 sm:left-3 z-20">${steeringHtml}</div>
      <div class="sawari-touch-pedal-zone fixed bottom-3 right-2.5 sm:right-3 z-20 flex flex-col items-end gap-1.5 pointer-events-auto">
        <div class="flex items-center gap-1.5">
          <button type="button" data-action="return-to-road" aria-label="Put a stuck taxi back on the road" class="sawari-pedal-button w-12 h-9 rounded-lg cockpit-bezel border border-slate-600 active:bg-sky-600 text-sky-300 font-bold text-[10px] touch-none">STUCK?</button>
          <button type="button" data-action="horn" aria-label="Horn" class="sawari-pedal-button w-12 h-9 rounded-lg cockpit-bezel border border-slate-600 active:bg-amber-500 text-amber-300 font-bold text-[10px] touch-none">HORN</button>
          <button type="button" data-hold="handbrake" aria-label="Handbrake" class="sawari-pedal-button w-12 h-9 rounded-lg cockpit-bezel border border-rose-500/60 active:bg-rose-600 text-rose-300 font-bold text-[10px] touch-none">PARK</button>
        </div>
        <div class="flex items-end gap-2">
          <button type="button" data-hold="brake" aria-label="Brake or Reverse" class="sawari-pedal-button w-14 h-16 sm:w-16 sm:h-20 rounded-xl bg-rose-950/95 border-2 border-rose-500 active:bg-rose-600 text-white font-bold text-[11px] touch-none">BRAKE<br/>REV</button>
          <button type="button" data-hold="throttle" aria-label="Accelerate" class="sawari-pedal-button w-14 h-20 sm:w-16 sm:h-24 rounded-xl bg-emerald-950/95 border-2 border-emerald-400 active:bg-emerald-600 text-white font-bold text-xs touch-none">GAS</button>
        </div>
      </div>
    `;
  }

  private renderPauseModal(): string {
    if (this.activeModal !== 'none') return '';
    return `
      <div data-modal-open="true" class="sawari-modal-overlay pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#080c12]/80 p-4">
        <div class="sawari-modal-dialog sawari-pause-dialog w-full max-w-sm rounded-xl cockpit-bezel border border-amber-500/40 p-5 sm:p-6 flex flex-col gap-3">
          <h2 class="text-2xl font-black text-white text-center">${escapeHtml(this.t('paused'))}</h2>
          <button type="button" data-action="resume-game" class="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold">
            ${escapeHtml(this.t('resume'))}
          </button>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" data-open-modal="garage" class="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-white">${escapeHtml(this.t('garage'))}</button>
            <button type="button" data-open-modal="cities" class="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-white">${escapeHtml(this.t('cities'))}</button>
            <button type="button" data-open-modal="career" class="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-white">${escapeHtml(this.t('career'))}</button>
            <button type="button" data-open-modal="settings" class="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-white">${escapeHtml(this.t('settings'))}</button>
          </div>
          <button type="button" data-open-modal="feedback" class="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-sm font-semibold text-amber-300">
            Feedback
          </button>
          <button type="button" data-action="restart-shift" class="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-slate-200">
            ${escapeHtml(this.t('restart'))}
          </button>
          <button type="button" data-action="back-to-title" class="w-full py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-sm font-semibold text-slate-300">
            ${escapeHtml(this.t('mainMenu'))}
          </button>
        </div>
      </div>
    `;
  }

  private renderFareSummaryModal(): string {
    const f = this.lastFare;
    if (!f) return '';
    return `
      <div data-modal-open="true" class="sawari-modal-overlay pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#080c12]/80 p-4">
        <div class="sawari-modal-dialog sawari-fare-dialog w-full max-w-md rounded-xl cockpit-bezel border border-emerald-500/45 p-5 sm:p-6 flex flex-col gap-3.5">
          <div class="text-center">
            <div class="text-xs font-bold uppercase tracking-widest text-emerald-400">Ride Completed</div>
            <h2 class="text-2xl font-black text-white mt-0.5">${escapeHtml(f.passengerName)} Arrived</h2>
            <p class="text-xs text-slate-300 mt-1">${escapeHtml(f.pickupLabel)} → ${escapeHtml(f.dropoffLabel)} (${f.distanceM}m · ${f.durationSec}s)</p>
          </div>

          <div class="rounded-lg bg-slate-950 border border-slate-800 p-3 text-sm flex flex-col gap-1.5 tabular-nums">
            <div class="flex justify-between text-slate-300"><span>Base Fare</span><span>${this.fmtMoney(f.baseFare)}</span></div>
            <div class="flex justify-between text-emerald-400"><span>Satisfaction & Time Bonus</span><span>+${this.fmtMoney(f.tipBonus)}</span></div>
            ${f.damagePenalty > 0 ? `<div class="flex justify-between text-rose-400"><span>Collision Penalty</span><span>-${this.fmtMoney(f.damagePenalty)}</span></div>` : ''}
            <div class="border-t border-slate-800 my-1"></div>
            <div class="flex justify-between text-white font-semibold"><span>Gross Fare</span><span>${this.fmtMoney(f.grossFare)}</span></div>
            <div class="flex justify-between text-slate-400 text-xs"><span>Platform Fee (15%)</span><span>-${this.fmtMoney(f.platformFee)}</span></div>
            <div class="flex justify-between text-amber-400 font-black text-base pt-1"><span>Driver Payout (85%)</span><span>+${this.fmtMoney(f.driverShare)}</span></div>
          </div>

          <div class="grid grid-cols-2 gap-2 text-center">
            <div class="rounded-lg bg-slate-950 border border-slate-800 py-2">
              <div class="text-[11px] text-slate-400">Satisfaction</div>
              <div class="text-lg font-bold text-white tabular-nums">${f.satisfaction}%</div>
            </div>
            <div class="rounded-lg bg-slate-950 border border-slate-800 py-2">
              <div class="text-[11px] text-slate-400">XP Earned</div>
              <div class="text-lg font-bold text-amber-400 tabular-nums">+${f.xpEarned} XP</div>
            </div>
          </div>

          <button type="button" data-action="continue-after-fare" class="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm">
            Continue Driving
          </button>
          ${renderAdSlotHtml('summary')}
        </div>
      </div>
    `;
  }

  private renderModalOverlay(): string {
    const isGarage = this.activeModal === 'garage';
    const wrapperClass = isGarage
      ? 'sawari-modal-shell sawari-garage-shell pointer-events-auto fixed inset-x-0 bottom-0 z-40 max-h-[54vh] bg-[#090d14]/96 border-t border-amber-500/45 flex flex-col overflow-hidden'
      : 'sawari-modal-shell pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#080c12]/85 p-4';

    let content = '';
    if (this.activeModal === 'cities') content = this.renderCitiesModal();
    else if (this.activeModal === 'garage') content = this.renderGarageModal();
    else if (this.activeModal === 'career') content = this.renderCareerModal();
    else if (this.activeModal === 'settings') content = this.renderSettingsModal();
    else if (this.activeModal === 'credits') content = this.renderCreditsModal();
    else if (this.activeModal === 'feedback') content = this.renderFeedbackModal();
    else if (this.activeModal === 'install') content = this.renderInstallGuideModal();

    return `<div data-modal-open="true" class="${wrapperClass}">${content}</div>`;
  }

  private renderInstallGuideModal(): string {
    const canPrompt = this.pwa.canPromptInstall();
    const isIos = this.pwa.isIOS();
    const isIframe = this.pwa.isInIframe();
    const openUrl = typeof window !== 'undefined' ? window.location.href : '/';
    const stepsHtml = canPrompt
      ? `
          <p class="text-xs sm:text-sm text-slate-200 leading-relaxed">
            Your browser's direct install popup is ready! Tap below to install <strong class="text-amber-300">Sawari</strong> onto your device.
          </p>
        `
      : isIos
        ? `
            <ol class="list-decimal list-inside space-y-2 text-xs sm:text-sm text-slate-200 leading-relaxed">
              <li>Tap the <strong class="text-amber-300">Share</strong> icon in Safari's toolbar.</li>
              <li>Scroll down and tap <strong class="text-amber-300">Add to Home Screen</strong>.</li>
              <li>Tap <strong class="text-emerald-400">Add</strong> to install Sawari as a full-screen app.</li>
            </ol>
          `
        : isIframe
          ? `
            <p class="text-xs sm:text-sm text-slate-200 leading-relaxed">
              This page is open inside an embedded preview frame, where browsers block the automatic install popup.
            </p>
            <ol class="list-decimal list-inside space-y-2 text-xs sm:text-sm text-slate-200 leading-relaxed">
              <li>Tap <strong class="text-amber-300">Open in New Tab</strong> below to launch Sawari directly in your browser.</li>
              <li>Tap <strong class="text-emerald-400">Install</strong> on the new tab to trigger the native install popup.</li>
            </ol>
          `
          : `
            <p class="text-xs sm:text-sm text-slate-200 leading-relaxed">
              Your browser did not offer the automatic popup right now (this can happen if it was previously dismissed, in Incognito mode, or on a browser without one-click install).
            </p>
            <ol class="list-decimal list-inside space-y-2 text-xs sm:text-sm text-slate-200 leading-relaxed">
              <li>Click the <strong class="text-amber-300">Install App</strong> icon on the right side of the browser address bar (or open the browser menu <strong class="text-amber-300">⋮</strong>).</li>
              <li>Select <strong class="text-emerald-400">Install Sawari</strong> / <strong class="text-emerald-400">Add to Home screen</strong>.</li>
              <li>Once installed, the banner and install button disappear automatically.</li>
            </ol>
          `;

    const primaryActionHtml = canPrompt
      ? `<button type="button" data-action="install-pwa" class="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm">Install Sawari Now</button>`
      : isIframe
        ? `<a href="${escapeHtml(openUrl)}" target="_blank" rel="noopener noreferrer" class="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm text-center block">Open in New Tab</a>`
        : `<button type="button" data-close-modal="true" class="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm">Got It</button>`;

    return `
      <div class="sawari-modal-dialog w-full max-w-md rounded-xl cockpit-bezel border border-amber-500/45 p-5 flex flex-col gap-4">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-3">
            <img src="/pwa-192x192.png" alt="Sawari" class="w-10 h-10 rounded-lg border border-amber-500/40" />
            <div>
              <h2 class="text-lg font-black text-white leading-tight">Install Sawari App</h2>
              <p class="text-[11px] font-semibold text-amber-300">Full-Screen · Offline Ready · Fast Launch</p>
            </div>
          </div>
          <button type="button" data-close-modal="true" class="shrink-0 whitespace-nowrap px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold">Close</button>
        </div>
        ${stepsHtml}
        ${primaryActionHtml}
      </div>
    `;
  }

  private renderCitiesModal(): string {
    return `
      <div class="sawari-modal-dialog sawari-cities-dialog w-full max-w-3xl rounded-xl cockpit-bezel border border-slate-700 p-4 sm:p-5 flex flex-col gap-3 sm:gap-4 overflow-hidden">
        <div class="flex items-start justify-between gap-3 shrink-0 pb-2.5 border-b border-slate-800/90">
          <div class="min-w-0">
            <h2 class="text-lg sm:text-xl font-black text-white leading-tight">Global Cities</h2>
            <p class="text-xs text-slate-300 mt-0.5 leading-snug">Select a city or download regional packages for offline play.</p>
          </div>
          <button type="button" data-close-modal="true" class="shrink-0 whitespace-nowrap px-3 py-1.5 min-h-[2.1rem] rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white">Close</button>
        </div>

        <div class="sawari-cities-grid grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 overflow-y-auto sawari-scroll min-h-0 flex-1 pr-0.5">
          ${GLOBAL_CITIES.map((c) => {
            const dl = this.pwa.getCityDownloadState(c.id);
            const isSelected = this.saveData.selectedCityId === c.id;
            const available = dl.status === 'bundled' || dl.status === 'downloaded';

            let actionHtml = '';
            if (dl.status === 'downloading') {
              actionHtml = `
                <div class="w-full flex flex-col gap-1">
                  <div class="w-full h-2 rounded bg-slate-800 overflow-hidden">
                    <div class="h-full bg-amber-400" style="width:${dl.progress}%"></div>
                  </div>
                  <div class="flex items-center justify-between gap-2 text-[11px] text-amber-300">
                    <span class="whitespace-nowrap">Downloading ${dl.progress}%</span>
                    <button type="button" data-cancel-city="${c.id}" class="shrink-0 whitespace-nowrap underline font-semibold">Cancel</button>
                  </div>
                </div>
              `;
            } else if (available) {
              actionHtml = `
                <div class="flex items-center gap-2">
                  <button type="button" data-select-city="${c.id}" class="flex-1 min-w-0 whitespace-nowrap px-3 py-2 min-h-[2.25rem] rounded-lg ${
                    isSelected ? 'bg-emerald-500 text-slate-950' : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  } font-bold text-xs">
                    ${isSelected ? 'Active City' : 'Play Here'}
                  </button>
                  ${
                    !c.bundledOffline && !isSelected
                      ? `<button type="button" data-remove-city="${c.id}" class="shrink-0 whitespace-nowrap px-3 py-2 min-h-[2.25rem] rounded-lg bg-slate-800 hover:bg-rose-900/60 text-slate-200 text-xs font-semibold">Remove</button>`
                      : ''
                  }
                </div>
              `;
            } else {
              actionHtml = `
                <button type="button" data-download-city="${c.id}" class="w-full whitespace-nowrap px-3 py-2 min-h-[2.25rem] rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs">
                  ${escapeHtml(this.t('downloadCity'))} (${c.estimatedSizeKb} KB)
                </button>
                ${dl.errorMessage ? `<div class="text-[11px] text-rose-400 mt-1">${escapeHtml(dl.errorMessage)}</div>` : ''}
              `;
            }

            const statusLabel = c.bundledOffline
              ? 'Bundled Offline'
              : available
                ? 'Offline Ready'
                : 'Not Downloaded';

            return `
              <div class="rounded-xl bg-slate-950 border ${isSelected ? 'border-amber-400' : 'border-slate-800'} p-3 sm:p-3.5 flex flex-col justify-between gap-2.5 min-w-0">
                <div class="min-w-0">
                  <div class="flex items-start justify-between gap-2 min-w-0">
                    <h3 class="text-sm sm:text-base font-bold text-white leading-tight min-w-0">${escapeHtml(c.name)}</h3>
                    <span class="shrink-0 whitespace-nowrap px-2 py-0.5 rounded text-[10px] font-bold uppercase leading-none ${
                      available ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                    }">
                      ${statusLabel}
                    </span>
                  </div>
                  <div class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-amber-300 mt-1">
                    <span class="whitespace-nowrap">${escapeHtml(c.country)}</span>
                    <span aria-hidden="true">·</span>
                    <span class="whitespace-nowrap">${c.drivingSide === 'left' ? 'Drives on the left' : 'Drives on the right'}</span>
                    <span aria-hidden="true">·</span>
                    <span class="whitespace-nowrap font-semibold">${escapeHtml(c.currencyCode)}</span>
                  </div>
                  <p class="text-xs text-slate-300 mt-1.5 leading-snug">${escapeHtml(c.description)}</p>
                </div>
                <div class="pt-0.5">${actionHtml}</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  private renderGarageModal(): string {
    const selectedSpec =
      VEHICLE_CATALOG.find((v) => v.id === this.saveData.selectedVehicleId) ?? VEHICLE_CATALOG[0];
    const owned = this.saveData.ownedVehicles[selectedSpec.id];
    const repairCost = owned ? calculateRepairCost(owned.damage, selectedSpec) : 0;

    return `
      <div class="sawari-garage-content max-w-6xl mx-auto w-full flex flex-col gap-2.5 min-h-0 flex-1">
        <div class="sawari-garage-header flex items-center justify-between gap-2 shrink-0 pb-2 border-b border-slate-800/90">
          <div class="flex flex-col sm:flex-row sm:items-center gap-x-2.5 gap-y-0.5 min-w-0">
            <h2 class="text-sm sm:text-lg font-black text-white whitespace-nowrap leading-tight">Garage & Fleet</h2>
            <span class="text-[11px] sm:text-xs font-bold text-emerald-400 tabular-nums whitespace-nowrap">Wallet: ${this.fmtMoney(this.saveData.wallet)}</span>
          </div>
          <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button type="button" data-action="rotate-garage" class="whitespace-nowrap px-2.5 py-1.5 min-h-[2rem] rounded-lg bg-slate-800 text-xs font-semibold text-slate-100 hover:bg-slate-700">Rotate ↻</button>
            <button type="button" data-close-modal="true" class="whitespace-nowrap px-3 py-1.5 min-h-[2rem] rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold">Done</button>
          </div>
        </div>

        <div class="sawari-garage-body flex flex-col gap-2.5 overflow-y-auto sawari-scroll min-h-0 flex-1 pr-0.5">
          <div class="sawari-garage-fleet grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 sm:gap-2 shrink-0">
            ${VEHICLE_CATALOG.map((v) => {
              const isOwned = Boolean(this.saveData.ownedVehicles[v.id]);
              const isActive = this.saveData.selectedVehicleId === v.id;
              const locked = !isOwned && this.saveData.level < v.unlockLevel;
              return `
                <button type="button" data-garage-vehicle="${v.id}" class="text-left p-2 rounded-lg border min-w-0 transition-colors ${
                  isActive
                    ? 'bg-amber-500/20 border-amber-400'
                    : 'bg-slate-900 border-slate-800 hover:border-slate-600'
                }">
                  <div class="text-xs font-bold text-white truncate">${escapeHtml(v.name)}</div>
                  <div class="text-[10px] uppercase text-slate-400 truncate">${v.vehicleClass.replace('_', ' ')} · ${v.topSpeedKmh} km/h</div>
                  <div class="text-[11px] font-bold mt-1 whitespace-nowrap ${isOwned ? 'text-emerald-400' : locked ? 'text-rose-400' : 'text-amber-300'}">
                    ${isActive ? 'Selected' : isOwned ? 'Owned' : locked ? `Unlock Lv.${v.unlockLevel}` : this.fmtMoney(v.price)}
                  </div>
                </button>
              `;
            }).join('')}
          </div>

          ${
            owned
              ? `
            <div class="sawari-garage-details grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-900/95 border border-slate-800 rounded-xl p-2.5 sm:p-3 shrink-0">
              <!-- Condition & Repair -->
              <div class="flex flex-col justify-between gap-2 min-w-0">
                <div class="flex items-center justify-between gap-2 text-xs">
                  <span class="text-slate-300 whitespace-nowrap">Condition</span>
                  <strong class="tabular-nums whitespace-nowrap ${owned.damage.overallCondition > 75 ? 'text-emerald-400' : 'text-amber-400'}">${owned.damage.overallCondition}%</strong>
                </div>
                <p class="text-[11px] text-slate-400 leading-snug">${escapeHtml(selectedSpec.description)}</p>
                <button type="button" data-action="repair-vehicle" ${repairCost === 0 ? 'disabled' : ''} class="w-full whitespace-nowrap py-2 px-3 min-h-[2.2rem] rounded-lg ${
                  repairCost === 0
                    ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                } font-bold text-xs">
                  ${repairCost === 0 ? 'Pristine (100%)' : `Repair (${this.fmtMoney(repairCost)})`}
                </button>
              </div>

              <!-- Performance Upgrades -->
              <div class="flex flex-col gap-1.5 min-w-0">
                ${(['engine', 'handling', 'armor'] as (keyof VehicleUpgrades)[]).map((u) => {
                  const lvl = owned.upgrades[u];
                  const cost = calculateUpgradeCost(u, lvl, selectedSpec);
                  return `
                    <div class="flex items-center justify-between gap-2 text-xs bg-slate-950 px-2.5 py-1.5 rounded border border-slate-800">
                      <span class="capitalize text-slate-200 whitespace-nowrap">${u} <strong class="text-amber-400 tabular-nums">Lv.${lvl}/3</strong></span>
                      <button type="button" data-upgrade="${u}" ${lvl >= 3 ? 'disabled' : ''} class="shrink-0 whitespace-nowrap px-2.5 py-1 min-h-[1.75rem] rounded ${
                        lvl >= 3
                          ? 'bg-slate-800 text-slate-500'
                          : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold'
                      } text-[11px] tabular-nums">
                        ${lvl >= 3 ? 'MAX' : this.fmtMoney(cost)}
                      </button>
                    </div>
                  `;
                }).join('')}
              </div>

              <!-- Paint Customization -->
              <div class="flex flex-col gap-2 min-w-0">
                <span class="text-xs text-slate-300 font-semibold whitespace-nowrap">Taxi Paint & Finish</span>
                <div class="flex flex-wrap gap-2">
                  ${PAINT_SWATCHES.map(
                    (sw) => `
                    <button type="button" data-paint="${sw.hex}" aria-label="Paint ${sw.name}" title="${sw.name}"
                      class="w-7 h-7 rounded-full border-2 shrink-0 ${owned.paintHex === sw.hex ? 'border-white scale-110' : 'border-slate-700'}"
                      style="background-color:${sw.hex}"></button>
                  `
                  ).join('')}
                </div>
                <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 mt-auto">
                  <span class="whitespace-nowrap">Fare Bonus: <strong class="text-amber-300">${selectedSpec.baseFareMultiplier.toFixed(2)}x</strong></span>
                  <span aria-hidden="true">·</span>
                  <span class="whitespace-nowrap">Seats: <strong class="text-white">${selectedSpec.passengerCapacity}</strong></span>
                </div>
              </div>
            </div>
          `
              : ''
          }
        </div>
      </div>
    `;
  }

  private renderCareerModal(): string {
    const reqXp = xpRequiredForLevel(this.saveData.level);
    const dailyPct = Math.min(100, Math.round((this.saveData.dailyEarnings / this.saveData.dailyTarget) * 100));

    return `
      <div class="sawari-modal-dialog w-full max-w-2xl max-h-[86vh] rounded-xl cockpit-bezel border border-slate-700 p-5 flex flex-col gap-4 overflow-y-auto sawari-scroll">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-xl font-black text-white">Taxi Career Profile</h2>
            <p class="text-xs text-slate-300">Level ${this.saveData.level} · ${this.saveData.xp} / ${reqXp} XP · Priority Score ${this.saveData.driverPriority}/100</p>
          </div>
          <button type="button" data-close-modal="true" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white">Close</button>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center tabular-nums">
          <div class="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
            <div class="text-[11px] text-slate-400">Wallet</div>
            <div class="text-lg font-black text-emerald-400">${this.fmtMoney(this.saveData.wallet)}</div>
          </div>
          <div class="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
            <div class="text-[11px] text-slate-400">Rides</div>
            <div class="text-lg font-black text-white">${this.saveData.totalRidesCompleted}</div>
          </div>
          <div class="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
            <div class="text-[11px] text-slate-400">Satisfaction</div>
            <div class="text-lg font-black text-amber-400">${this.saveData.averageSatisfaction}%</div>
          </div>
          <div class="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
            <div class="text-[11px] text-slate-400">Dispatch Prio</div>
            <div class="text-lg font-black text-sky-400">${this.saveData.driverPriority}</div>
          </div>
        </div>

        <div class="rounded-lg bg-slate-950 border border-slate-800 p-3">
          <div class="flex justify-between text-xs mb-1">
            <span class="text-slate-300 font-semibold">Daily Target</span>
            <span class="tabular-nums text-amber-300">${this.fmtMoney(this.saveData.dailyEarnings)} / ${this.fmtMoney(this.saveData.dailyTarget)} (${dailyPct}%)</span>
          </div>
          <div class="w-full h-2 rounded bg-slate-800 overflow-hidden">
            <div class="h-full bg-amber-400" style="width:${dailyPct}%"></div>
          </div>
        </div>

        <div>
          <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Achievements</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${ACHIEVEMENTS.map((a) => {
              const unlocked = this.saveData.unlockedAchievements.includes(a.id);
              return `
                <div class="rounded-lg border p-2.5 ${unlocked ? 'bg-emerald-950/30 border-emerald-500/40' : 'bg-slate-950 border-slate-800'}">
                  <div class="flex justify-between text-xs font-bold">
                    <span class="${unlocked ? 'text-emerald-300' : 'text-slate-200'}">${escapeHtml(a.title)}</span>
                    <span class="text-amber-400">+${this.fmtMoney(a.rewardCredits)}</span>
                  </div>
                  <div class="text-[11px] text-slate-400 mt-0.5">${escapeHtml(a.description)}</div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div>
          <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Recent Rides</h3>
          ${
            this.saveData.rideHistory.length === 0
              ? '<p class="text-xs text-slate-500">No completed rides yet. Accept a dispatch offer while driving!</p>'
              : `<div class="flex flex-col gap-1.5">
                  ${this.saveData.rideHistory
                    .slice(0, 6)
                    .map(
                      (r) => `
                    <div class="flex items-center justify-between text-xs rounded bg-slate-950 border border-slate-800 px-3 py-1.5">
                      <span>${escapeHtml(r.passengerName)} · ${escapeHtml(r.pickupLabel)} → ${escapeHtml(r.dropoffLabel)}</span>
                      <span class="font-bold text-emerald-400 tabular-nums">+${this.fmtMoney(r.driverShare)} (85%)</span>
                    </div>
                  `
                    )
                    .join('')}
                </div>`
          }
        </div>
      </div>
    `;
  }

  private renderSettingsModal(): string {
    const s = this.settings;
    return `
      <div class="sawari-modal-dialog sawari-settings-dialog w-full max-w-lg max-h-[86vh] rounded-xl cockpit-bezel border border-slate-700 p-5 flex flex-col gap-3.5 overflow-y-auto sawari-scroll text-xs">
        <div class="flex items-center justify-between">
          <h2 class="text-xl font-black text-white">Settings</h2>
          <button type="button" data-close-modal="true" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 font-bold text-white">Close</button>
        </div>

        <label class="flex items-center justify-between gap-3">
          <span class="text-slate-200 font-semibold">Graphics Quality</span>
          <select data-setting="graphicsQuality" class="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white">
            ${(['low', 'medium', 'high', 'ultra'] as const)
              .map((q) => `<option value="${q}" ${s.graphicsQuality === q ? 'selected' : ''}>${q.toUpperCase()}</option>`)
              .join('')}
          </select>
        </label>

        <label class="flex items-center justify-between gap-3">
          <span class="text-slate-200 font-semibold">Time of Day</span>
          <select data-setting="timeOfDay" class="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white">
            <option value="day" ${s.timeOfDay === 'day' ? 'selected' : ''}>Daylight</option>
            <option value="sunset" ${s.timeOfDay === 'sunset' ? 'selected' : ''}>Golden Sunset</option>
            <option value="night" ${s.timeOfDay === 'night' ? 'selected' : ''}>Night</option>
          </select>
        </label>

        <label class="flex items-center justify-between gap-3">
          <span class="text-slate-200 font-semibold">Weather</span>
          <select data-setting="weather" class="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white">
            <option value="clear" ${s.weather === 'clear' ? 'selected' : ''}>Clear</option>
            <option value="rain" ${s.weather === 'rain' ? 'selected' : ''}>Rain (Wet Grip)</option>
          </select>
        </label>

        <label class="flex items-center justify-between gap-3">
          <span class="text-slate-200 font-semibold">Mobile Steering Mode</span>
          <select data-setting="steeringMode" class="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white">
            <option value="buttons" ${s.steeringMode === 'buttons' ? 'selected' : ''}>Touch Buttons</option>
            <option value="wheel" ${s.steeringMode === 'wheel' ? 'selected' : ''}>On-Screen Wheel</option>
            <option value="tilt" ${s.steeringMode === 'tilt' ? 'selected' : ''}>Gyroscope Tilt</option>
          </select>
        </label>

        <label class="flex items-center justify-between gap-3">
          <span class="text-slate-200 font-semibold">Camera Distance</span>
          <input type="range" min="0.8" max="1.4" step="0.05" value="${s.cameraDistance}" data-setting-range="cameraDistance" class="w-40 accent-amber-400"/>
        </label>

        <label class="flex items-center justify-between gap-3">
          <span class="text-slate-200 font-semibold">Master Audio Volume</span>
          <input type="range" min="0" max="1" step="0.05" value="${s.masterVolume}" data-setting-range="masterVolume" class="w-40 accent-amber-400"/>
        </label>

        <label class="flex items-center justify-between gap-3">
          <span class="text-slate-200 font-semibold">Language</span>
          <select data-setting="language" class="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white">
            <option value="en" ${s.language === 'en' ? 'selected' : ''}>English</option>
            <option value="es" ${s.language === 'es' ? 'selected' : ''}>Español</option>
            <option value="fr" ${s.language === 'fr' ? 'selected' : ''}>Français</option>
            <option value="ar" ${s.language === 'ar' ? 'selected' : ''}>العربية</option>
            <option value="ja" ${s.language === 'ja' ? 'selected' : ''}>日本語</option>
          </select>
        </label>

        <label class="flex items-center justify-between gap-3 pt-1">
          <span class="text-slate-200 font-semibold">Simplified Boarding (Accessibility)</span>
          <input type="checkbox" ${s.simplifiedBoarding ? 'checked' : ''} data-setting-check="simplifiedBoarding" class="w-4 h-4 accent-amber-400"/>
        </label>

        <div class="pt-3 border-t border-slate-800 flex items-center justify-between gap-3">
          <span class="text-slate-300 text-xs">Found a bug or have an idea?</span>
          <button type="button" data-open-modal="feedback" class="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 text-xs font-bold">
            Send Feedback
          </button>
        </div>
      </div>
    `;
  }

  private renderFeedbackModal(): string {
    const stars = [1, 2, 3, 4, 5]
      .map(
        (n) => `<button type="button" data-feedback-star="${n}" aria-label="Rate ${n} star${n > 1 ? 's' : ''}" class="w-9 h-9 rounded-lg border text-lg font-bold transition-colors ${
          n <= this.feedbackRating
            ? 'bg-amber-500/25 border-amber-400 text-amber-300'
            : 'bg-slate-900 border-slate-700 text-slate-500 hover:text-slate-300'
        }">★</button>`
      )
      .join('');

    return `
      <div class="sawari-modal-dialog w-full max-w-md rounded-xl cockpit-bezel border border-amber-500/40 p-5 flex flex-col gap-3.5 text-sm">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-lg font-black text-white">Send Feedback</h2>
            <p class="text-[11px] text-slate-400">Saved directly to our database — no email required.</p>
          </div>
          <button type="button" data-close-modal="true" class="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white">Close</button>
        </div>

        ${
          this.feedbackSuccess
            ? `<div class="rounded-lg bg-emerald-500/15 border border-emerald-500/40 p-4 text-center flex flex-col gap-2">
                <div class="text-emerald-300 font-extrabold text-base">Thank you for your feedback!</div>
                <p class="text-xs text-slate-300">Your message has been saved safely. It helps us improve Sawari.</p>
                <button type="button" data-close-modal="true" class="mt-1 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs">Done</button>
              </div>`
            : `<form id="sawari-feedback-form" class="flex flex-col gap-3">
                <div class="flex flex-col gap-1.5">
                  <span class="text-xs font-semibold text-slate-200">Rating</span>
                  <div class="flex items-center gap-2">${stars}</div>
                </div>

                <label class="flex flex-col gap-1">
                  <span class="text-xs font-semibold text-slate-200">Category</span>
                  <select id="feedback-category" class="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white">
                    <option value="general" ${this.feedbackCategory === 'general' ? 'selected' : ''}>General Feedback</option>
                    <option value="bug" ${this.feedbackCategory === 'bug' ? 'selected' : ''}>Bug Report</option>
                    <option value="suggestion" ${this.feedbackCategory === 'suggestion' ? 'selected' : ''}>Feature Suggestion</option>
                  </select>
                </label>

                <label class="flex flex-col gap-1">
                  <span class="text-xs font-semibold text-slate-200">Message</span>
                  <textarea id="feedback-message" rows="4" minlength="${FEEDBACK_CONSTRAINTS.messageMinLength}" maxlength="${FEEDBACK_CONSTRAINTS.messageMaxLength}" required placeholder="Tell us what you liked, or describe a bug..." class="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 resize-none focus:outline-none focus:border-amber-400">${escapeHtml(this.feedbackMessage)}</textarea>
                  <span id="feedback-char-count" class="text-[10px] text-slate-400 text-right">${this.feedbackMessage.length}/${FEEDBACK_CONSTRAINTS.messageMaxLength}</span>
                </label>

                ${
                  this.feedbackError
                    ? `<div class="rounded bg-rose-500/20 border border-rose-500/40 px-2.5 py-1.5 text-xs text-rose-200">${escapeHtml(this.feedbackError)}</div>`
                    : ''
                }

                <button type="submit" ${this.feedbackSubmitting ? 'disabled' : ''} class="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-sm">
                  ${this.feedbackSubmitting ? 'Sending...' : 'Submit Feedback'}
                </button>
              </form>`
        }
      </div>
    `;
  }

  private renderCreditsModal(): string {
    return `
      <div class="sawari-modal-dialog sawari-credits-dialog w-full max-w-md rounded-xl cockpit-bezel border border-slate-700 p-5 flex flex-col gap-3 text-xs text-slate-300">
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-black text-white">Credits & Attribution</h2>
          <button type="button" data-close-modal="true" class="px-3 py-1 rounded bg-slate-800 text-white font-bold">Close</button>
        </div>
        <p><strong class="text-white">SAWARI</strong> — Global 3D Taxi Simulator</p>
        <p><strong>Framework & Rendering:</strong> Three.js, with XR Blocks for headsets, GLB PBR pipeline with bundled multi-class vehicle & rigged skeletal character models.</p>
        <p><strong>Physics:</strong> Rapier3D WASM SIMD raycast vehicle suspension, surface grip, and collision impulses.</p>
        <p><strong>Navigation & Cities:</strong> A* street routing and turn-by-turn guidance on real streets.</p>
        <p><strong>Map data:</strong> ${MAP_CREDIT_HTML}. Includes data from Microsoft, Google Open Buildings, USGS 3DEP, TomTom and Qian Shi et al., <a href="https://doi.org/10.5281/zenodo.8174931" target="_blank" rel="noopener noreferrer" class="text-amber-300 hover:underline">doi:10.5281/zenodo.8174931</a> (CC BY 4.0). The game's <a href="/assets/cities/README.txt" target="_blank" class="text-amber-300 hover:underline">city files</a> are available under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer" class="text-amber-300 hover:underline">Open Database License</a>. Surface photos: Poly Haven (CC0). People: MakeHuman (CC0). Shop names, signs, facades, some heights and road widths are invented.</p>
        <p><strong>Audio:</strong> Zero-dependency Web Audio API procedural synthesizer.</p>
        <div class="pt-2 border-t border-slate-800 flex flex-wrap gap-3 text-xs">
          <a href="/about.html" class="text-amber-300 hover:underline">Driver Guide</a>
          <a href="/privacy.html" class="text-amber-300 hover:underline">Privacy Policy</a>
          <a href="/terms.html" class="text-amber-300 hover:underline">Terms of Use</a>
        </div>
      </div>
    `;
  }

  private bindRenderedReferences(): void {
    this.loadingBarEl = this.root.querySelector('#loading-progress-bar');
    this.loadingTextEl = this.root.querySelector('#loading-progress-text');
    this.speedValueEl = this.root.querySelector('#hud-speed');
    this.gearValueEl = this.root.querySelector('#hud-gear');
    this.fuelValueEl = this.root.querySelector('#hud-fuel');
    this.conditionValueEl = this.root.querySelector('#hud-cond');
    this.surfaceBadgeEl = this.root.querySelector('#hud-surface');
    this.priorityBadgeEl = this.root.querySelector('#hud-priority');
    this.walletValueEl = this.root.querySelector('#hud-wallet');
    this.rpmArcEl = this.root.querySelector('#hud-rpm-arc');
    this.navCardEl = this.root.querySelector('#hud-nav-card');
    this.jobBannerEl = this.root.querySelector('#hud-active-job');
    this.emergencyBannerEl = this.root.querySelector('#hud-emergency-banner');
    this.stopCaptionEl = this.root.querySelector('#hud-stop-caption');
    this.toastEl = this.root.querySelector('#hud-toast');
    this.dispatchOfferEl = this.root.querySelector('#hud-dispatch-offer');
    this.minimapCanvas = this.root.querySelector('#hud-minimap');
    this.steeringWheelEl = this.root.querySelector('#touch-wheel');
    this.dmgZoneEls = {
      front: this.root.querySelector('#dmg-front'),
      rear: this.root.querySelector('#dmg-rear'),
      left: this.root.querySelector('#dmg-left'),
      right: this.root.querySelector('#dmg-right'),
      windshield: this.root.querySelector('#dmg-windshield'),
    };
    this.lastJobFingerprint = '';
    this.lastNavFingerprint = '';
    this.lastEmergencyFingerprint = '';
    this.renderedOfferId = '';
    activateAdSlotsIn(this.root);

    // Start CTA
    this.root.querySelectorAll<HTMLElement>('[data-start="true"]').forEach((el) => {
      el.addEventListener('click', () => {
        el.blur();
        this.engine.sound.unlock();
        this.engine.sound.playChime('click');
        if (isTouchDevice()) {
          void requestLandscapeOrientation(true);
        }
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
        this.engine.setGaragePreviewMode(m === 'garage');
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
      el.addEventListener('click', () => {
        this.activeModal = 'none';
        this.engine.setGaragePreviewMode(false);
        this.render();
      });
    });

    // Settings input bindings
    this.root.querySelectorAll<HTMLSelectElement>('[data-setting]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const key = sel.dataset.setting as keyof GameSettings;
        (this.settings as unknown as Record<string, unknown>)[key] = sel.value;
        persistSettings(this.settings);
        this.engine.updateSettings(this.settings);
        if (key === 'steeringMode' && sel.value !== 'tilt') {
          this.disableTiltListener();
        }
        if (key === 'steeringMode' && sel.value !== 'wheel') {
          this.wheelDragging = false;
          this.wheelVisualDeg = 0;
          this.engine.setTouchInput({ steer: 0 });
        }
        if (key === 'language' || key === 'steeringMode') this.render();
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
          const dx = e.clientX - startX;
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
          startX = e.clientX;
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
      const target = (e.target as HTMLElement).closest<HTMLElement>(
        '[data-action], [data-accept-job], [data-select-city], [data-download-city], [data-cancel-city], [data-remove-city], [data-garage-vehicle], [data-upgrade], [data-paint]'
      );
      if (!target) return;

      if (target.dataset.acceptJob) {
        this.engine.acceptJob(target.dataset.acceptJob);
        this.lastJobFingerprint = '';
        return;
      }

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

      if (target.dataset.garageVehicle) {
        const spec = VEHICLE_CATALOG.find((v) => v.id === target.dataset.garageVehicle);
        if (spec) {
          const res = purchaseVehicleInSave(this.saveData, spec);
          if (res.ok) {
            this.onSaveUpdated(res.updated);
            this.engine.refreshPlayerAppearance(res.updated);
            this.engine.sound.playChime('pickup');
          } else if (res.reason) {
            this.notifyToast(res.reason);
          }
        }
        return;
      }

      if (target.dataset.upgrade) {
        const spec = VEHICLE_CATALOG.find((v) => v.id === this.saveData.selectedVehicleId);
        if (spec) {
          const res = upgradeVehicleInSave(
            this.saveData,
            spec,
            target.dataset.upgrade as keyof VehicleUpgrades
          );
          if (res.ok) {
            this.onSaveUpdated(res.updated);
            this.engine.refreshPlayerAppearance(res.updated);
            this.engine.sound.playChime('pickup');
          } else if (res.reason) {
            this.notifyToast(res.reason);
          }
        }
        return;
      }

      if (target.dataset.paint) {
        const owned = this.saveData.ownedVehicles[this.saveData.selectedVehicleId];
        if (owned) {
          const next: PlayerSaveData = {
            ...this.saveData,
            ownedVehicles: {
              ...this.saveData.ownedVehicles,
              [owned.id]: { ...owned, paintHex: target.dataset.paint },
            },
          };
          this.onSaveUpdated(next);
          this.engine.refreshPlayerAppearance(next);
        }
        return;
      }

      const action = target.dataset.action;
      if (!action) return;

      if (action === 'accept-dispatch') {
        this.engine.acceptDispatchOffer();
        this.renderedOfferId = '';
        this.lastJobFingerprint = '';
      } else if (action === 'decline-dispatch') {
        this.engine.declineDispatchOffer();
        this.renderedOfferId = '';
      } else if (action === 'toggle-xr') {
        void this.engine.toggleXRSession();
      } else if (action === 'install-pwa') {
        void this.pwa.triggerInstallPrompt().then((res) => {
          if (res.outcome === 'unavailable') {
            this.installNotice = res.message;
            this.activeModal = 'install';
            this.render();
          } else if (res.outcome === 'accepted') {
            this.activeModal = 'none';
            this.notifyToast('Sawari installed!');
            this.render();
          } else {
            this.render();
          }
        });
      } else if (action === 'dismiss-banner') {
        this.pwa.dismissBanner();
      } else if (action === 'pause-game') {
        target.blur();
        this.togglePause();
      } else if (action === 'resume-game') {
        if (isTouchDevice()) {
          void requestLandscapeOrientation(true);
        }
        this.activeModal = 'none';
        this.engine.setGaragePreviewMode(false);
        this.engine.setGameState('playing');
      } else if (action === 'restart-shift') {
        if (isTouchDevice()) {
          void requestLandscapeOrientation(true);
        }
        this.activeModal = 'none';
        this.engine.setGaragePreviewMode(false);
        this.engine.jobs.resetShift();
        void this.engine.spawnPlayerAtStart(false);
        this.engine.setGameState('playing');
      } else if (action === 'back-to-title') {
        this.activeModal = 'none';
        this.engine.setGaragePreviewMode(false);
        this.engine.setGameState('title');
      } else if (action === 'continue-after-fare') {
        this.lastFare = null;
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
        this.lastJobFingerprint = '';
      } else if (action === 'refresh-jobs') {
        this.engine.refreshJobOffers();
        this.lastJobFingerprint = '';
      } else if (action === 'repair-vehicle') {
        const spec = VEHICLE_CATALOG.find((v) => v.id === this.saveData.selectedVehicleId);
        if (spec) {
          const res = repairVehicleInSave(this.saveData, spec);
          if (res.ok) {
            this.onSaveUpdated(res.updated);
            this.engine.refreshPlayerAppearance(res.updated);
            this.engine.sound.playChime('fare');
            this.notifyToast('Vehicle repaired to 100%!');
          } else if (res.reason) {
            this.notifyToast(res.reason);
          }
        }
      } else if (action === 'rotate-garage') {
        this.engine.rotateGaragePreview(Math.PI / 3);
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
    const geo = await this.pwa.getCityGeography(cityId);
    if (!geo) {
      this.notifyToast('Please download this city first before switching.');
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
    this.notifyToast(`Switched to ${getCityDefinition(cityId).name}`);
    this.render();
  }

  private readTiltAxisDeg(e: DeviceOrientationEvent): number | null {
    const orientAngle =
      typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number'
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
