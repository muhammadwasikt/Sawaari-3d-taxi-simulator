import { MONETIZATION_CONFIG } from './config/monetization';
import { applyCompletedRideToSave } from './game/economy';
import { loadSettings, saveManager } from './game/saveManager';
import { isTouchDevice, PWAManager, requestLandscapeOrientation } from './pwa/pwaManager';
import { homeCanonicalUrl } from './seo';
import { SawariGameEngine } from './sim/gameEngine';
import { initWebAds } from './ui/adManager';
import { SawariUI } from './ui/appUI';

export { isTouchDevice, requestLandscapeOrientation };

function syncCanonicalAndSocialUrls(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const canonicalUrl = homeCanonicalUrl(MONETIZATION_CONFIG.siteUrl, window.location.origin);
  const iconUrl = `${canonicalUrl}pwa-512x512.png`;

  const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonicalEl) canonicalEl.href = canonicalUrl;
  const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
  if (ogUrl) ogUrl.content = canonicalUrl;
  const ogImage = document.querySelector<HTMLMetaElement>('meta[property="og:image"]');
  if (ogImage) ogImage.content = iconUrl;
  const twImage = document.querySelector<HTMLMetaElement>('meta[name="twitter:image"]');
  if (twImage) twImage.content = iconUrl;
}

async function bootstrap(): Promise<void> {
  const canvasMount = document.getElementById('canvas-mount');
  const uiRoot = document.getElementById('ui-root');
  if (!canvasMount || !uiRoot) return;

  syncCanonicalAndSocialUrls();
  initWebAds();

  const settings = loadSettings();
  let saveData = await saveManager.loadSave();

  const pwa = new PWAManager();
  await pwa.init();

  const params = new URLSearchParams(window.location.search);
  const queryCity = params.get('city');
  if (queryCity) {
    saveData = { ...saveData, selectedCityId: queryCity };
  }

  // Ensure selected city is actually available offline; fallback only if unselected/corrupted
  let initialCityGeo = await pwa.getCityGeography(saveData.selectedCityId);
  if (!initialCityGeo) {
    saveData = { ...saveData, selectedCityId: 'tokyo_shibuya' };
    initialCityGeo = await pwa.getCityGeography('tokyo_shibuya');
  }

  let ui!: SawariUI;
  let engine!: SawariGameEngine;

  engine = new SawariGameEngine(canvasMount, saveData, settings, {
    onStateChange: (state) => {
      if (state === 'playing' && isTouchDevice()) {
        void requestLandscapeOrientation(false);
      }
      ui?.setGameState(state);
    },
    onTelemetry: (telemetry) => ui?.updateTelemetry(telemetry),
    onLoadingProgress: (pct, label) => ui?.setLoadingProgress(pct, label),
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
      if (reason === 'accept') {
        ui?.notifyToast(`Dispatch accepted (+${delta} Priority · ${nextPriority})`);
      } else if (reason === 'decline') {
        ui?.notifyToast(`Dispatch declined (${delta} Priority · ${nextPriority})`);
      } else if (reason === 'expired') {
        ui?.notifyToast(`Dispatch expired (${delta} Priority · ${nextPriority})`);
      }
    },
    onRideCompleted: (fare) => {
      const { updated, newlyUnlocked } = applyCompletedRideToSave(saveData, fare);
      saveData = updated;
      void saveManager.writeSave(saveData);
      engine.refreshPlayerAppearance(saveData);
      ui.setSaveData(saveData);
      ui.showFareSummary(fare);
      if (newlyUnlocked.length > 0) {
        ui.notifyToast('Achievement unlocked!');
      }
    },
    onAccident: (message) => ui?.notifyToast(message),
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
      ui?.notifyToast(`Police fined you $${amount} for the accident!`);
    },
    onEmergencyNotice: (message) => ui?.notifyToast(message),
  });

  ui = new SawariUI(uiRoot, engine, pwa, saveData, settings, (nextSave) => {
    saveData = nextSave;
    void saveManager.writeSave(saveData);
    ui.setSaveData(saveData);
  });

  ui.setGameState('loading');

  await engine.initialize(saveData.selectedCityId, initialCityGeo ?? undefined);

  const win = window as unknown as {
    __sawariDebug?: () => Record<string, unknown>;
    __sawariTestWarp?: () => boolean;
    __sawariAcceptDispatch?: () => boolean;
  };
  if (params.get('debug') === '1') {
    (window as unknown as { __sawariEngine?: SawariGameEngine }).__sawariEngine = engine;
  }
  win.__sawariDebug = () => engine.getDebugInfo();
  win.__sawariTestWarp = () => engine.warpToActiveJobTargetForTest();
  win.__sawariAcceptDispatch = () => engine.acceptDispatchOffer();

  const autostart = params.get('autostart') === '1';
  engine.setGameState(autostart ? 'playing' : 'title');
}

document.addEventListener('DOMContentLoaded', () => {
  void bootstrap();
});
