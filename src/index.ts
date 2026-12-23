import { MONETIZATION_CONFIG } from './config/monetization';
import { getCityDefinition } from './data/cities';
import { applyCompletedRideToSave } from './game/economy';
import { Loader } from './ui/loader';
import { loadSettings, saveManager } from './game/saveManager';
import { resolveStartCity } from './game/startCity';
import { PWAManager } from './pwa/pwaManager';
import { homeCanonicalUrl } from './seo';
import { SawariGameEngine } from './sim/gameEngine';
import { SawariUI } from './ui/appUI';
import { guideSliders } from './ui/slider';
import { text, type TextKey } from './ui/strings';
import { fitInterface } from './ui/viewport';

fitInterface();
guideSliders();
window.addEventListener('resize', fitInterface);
window.addEventListener('sawari:stage', fitInterface);

function syncCanonicalAndSocialUrls(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const canonicalUrl = homeCanonicalUrl(MONETIZATION_CONFIG.siteUrl, window.location.origin);
  const imageUrl = `${canonicalUrl}social-preview.jpg`;

  const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonicalEl) canonicalEl.href = canonicalUrl;
  const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
  if (ogUrl) ogUrl.content = canonicalUrl;
  const ogImage = document.querySelector<HTMLMetaElement>('meta[property="og:image"]');
  if (ogImage) ogImage.content = imageUrl;
  const twImage = document.querySelector<HTMLMetaElement>('meta[name="twitter:image"]');
  if (twImage) twImage.content = imageUrl;
}

async function bootstrap(): Promise<void> {
  const canvasMount = document.getElementById('canvas-mount');
  const uiRoot = document.getElementById('ui-root');
  if (!canvasMount || !uiRoot) return;

  syncCanonicalAndSocialUrls();

  const settings = loadSettings();
  const loader = new Loader(() => settings.language);
  let saveData = await saveManager.loadSave();

  const pwa = new PWAManager();
  await pwa.init();

  const params = new URLSearchParams(window.location.search);
  const start = await resolveStartCity(pwa, params.get('city'), saveData.selectedCityId);
  saveData = { ...saveData, selectedCityId: start.cityId };

  let ui!: SawariUI;
  let engine!: SawariGameEngine;
  const say = (key: TextKey, values?: Record<string, string | number>) => ui?.notifyToast(text(settings.language, key, values));

  engine = new SawariGameEngine(canvasMount, saveData, settings, {
    onStateChange: (state) => {
      ui?.setGameState(state);
    },
    onTelemetry: (telemetry) => ui?.updateTelemetry(telemetry),
    onLoadStep: (step) => loader.step(step),
    onPauseRequested: () => ui?.togglePause(),
    onDamageChanged: (damage) => {
      const owned = saveData.ownedVehicles[saveData.selectedVehicleId];
      if (owned) {
        owned.damage = damage;
        void saveManager.writeSave(saveData);
      }
    },
    onPriorityDelta: (delta, reason) => {
      const nextPriority = Math.max(0, Math.min(100, (saveData.driverPriority ?? 50) + delta));
      saveData = { ...saveData, driverPriority: nextPriority, lastSavedAt: Date.now() };
      void saveManager.writeSave(saveData);
      engine.refreshPlayerAppearance(saveData);
      ui?.setSaveData(saveData);
      // An accepted ride shows itself in the trip card
      if (reason === 'decline') say('declined', { n: nextPriority });
      else if (reason === 'expired') say('expired', { n: nextPriority });
    },
    onRideCompleted: (fare) => {
      const xpBefore = saveData.xp;
      const { updated, newlyUnlocked } = applyCompletedRideToSave(saveData, fare);
      saveData = updated;
      void saveManager.writeSave(saveData);
      engine.refreshPlayerAppearance(saveData);
      ui.setSaveData(saveData);
      ui.showRideResult({ fare, xpBefore, missions: newlyUnlocked });
    },
    onFuelLow: () => say('fuelLow'),
    onRule: (kind, offence, fine) => {
      if (kind !== 'fine') {
        say(kind === 'warn' ? `rule_${offence}` : 'policeAlerted');
        return;
      }
      const now = Date.now();
      const entry = { id: `tx_rule_${now}`, type: 'traffic_fine' as const, label: `Traffic fine: ${offence}`, amount: -Math.min(fine, saveData.wallet), timestamp: now };
      saveData = { ...saveData, wallet: Math.max(0, saveData.wallet - fine), transactions: [entry, ...saveData.transactions].slice(0, 50), lastSavedAt: now };
      void saveManager.writeSave(saveData);
      engine.refreshPlayerAppearance(saveData);
      ui?.setSaveData(saveData);
      const { currencySymbol, currencyRate } = getCityDefinition(saveData.selectedCityId);
      say('ruleFined', { why: text(settings.language, `rule_${offence}`), price: `${currencySymbol}${Math.round(fine * currencyRate).toLocaleString()}` });
    },
    onAccident: () => say('hitPerson'),
    onPoliceFine: (amount) => {
      const nextWallet = Math.max(0, saveData.wallet - amount);
      const nextPriority = Math.max(0, (saveData.driverPriority ?? 50) - 8);
      saveData = {
        ...saveData,
        wallet: nextWallet,
        driverPriority: nextPriority,
        lastSavedAt: Date.now(),
      };
      void saveManager.writeSave(saveData);
      engine.refreshPlayerAppearance(saveData);
      ui?.setSaveData(saveData);
      const { currencySymbol, currencyRate } = getCityDefinition(saveData.selectedCityId);
      say('fined', { price: `${currencySymbol}${Math.round(amount * currencyRate).toLocaleString()}` });
    },
    onCameraMode: (mode) => ui?.showCameraMode(mode),
    onEmergencyNotice: (message) => say(message as TextKey),
  });

  ui = new SawariUI(uiRoot, engine, pwa, saveData, settings, (nextSave) => {
    saveData = nextSave;
    void saveManager.writeSave(saveData);
    ui.setSaveData(saveData);
  });

  ui.loader = loader;
  Object.assign(window, { __sawariLoader: loader });
  engine.mapSource = () => document.querySelector<HTMLCanvasElement>('#hud-minimap');
  ui.setGameState('loading');

  await engine.initialize(start.cityId, start.geography ?? undefined);

  const win = window as unknown as {
    __sawariDebug?: () => Record<string, unknown>;
    __sawariTestWarp?: () => boolean;
    __sawariAcceptDispatch?: () => boolean;
  };
  if (params.get('debug') === '1') {
    Object.assign(window, { __sawariEngine: engine, __sawariUi: ui });
    // Not in automatic tests, whose pictures it would cover
    if (!navigator.webdriver || params.has('line')) showStatus(engine);
  }
  win.__sawariDebug = () => engine.getDebugInfo();
  win.__sawariTestWarp = () => engine.warpToActiveJobTargetForTest();
  win.__sawariAcceptDispatch = () => engine.acceptDispatchOffer();

  const autostart = params.get('autostart') === '1';
  engine.setGameState(autostart ? 'playing' : 'title');
  // The loading screen stays until there is something to see behind it
  void engine.nextPicture().then(() => {
    loader.step('ready');
    loader.done();
  });
  if (start.unavailableCityId) {
    say('cityFailed', { name: getCityDefinition(start.unavailableCityId).name });
  }
}

/** Small lines over the game, so that a screenshot from a phone tells what it was doing. */
function showStatus(engine: SawariGameEngine): void {
  engine.watch.thorough = true;
  const line = document.createElement('pre');
  line.style.cssText = 'position:fixed;left:50%;bottom:2px;translate:-50% 0;z-index:99999;margin:0;padding:3px 7px;pointer-events:none;background:rgb(0 0 0 / 0.72);color:#7dffb0;font:10px/1.25 monospace;white-space:pre';
  (document.getElementById('stage') ?? document.body).append(line);
  window.setInterval(() => (line.textContent = engine.statusLines().join('\n')), 500);
}

document.addEventListener('DOMContentLoaded', () => {
  if (document.body.dataset.state === 'plain') return;
  bootstrap().catch((err: unknown) => {
    console.error('The game could not start:', err);
    window.sawariPlain(!document.createElement('canvas').getContext('webgl2'));
  });
});
