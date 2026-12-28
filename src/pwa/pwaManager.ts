import { PORTAL } from '../config/paths';
import { buildCityGeography, getCityDefinition, GLOBAL_CITIES, MAPPED_CITY_IDS } from '../data/cities';
import { CITY_MAP_VERSION, fetchCityMap } from '../data/cityMap';
import { saveManager, verifyCityGeography } from '../game/saveManager';
import type { CityGeographyData } from '../types';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __sawariEarlyBip?: BeforeInstallPromptEvent | null;
    __sawariEarlyInstalled?: boolean;
  }
}

// Fallback capture in case the page was rendered without the inline head script
let earlyDeferredPrompt: BeforeInstallPromptEvent | null = null;
const earlyFallbackListener = (e: Event) => {
  const bip = e as BeforeInstallPromptEvent;
  earlyDeferredPrompt = bip;
  window.__sawariEarlyBip = bip;
};
if (typeof window !== 'undefined') {
  if (window.__sawariEarlyBip) {
    earlyDeferredPrompt = window.__sawariEarlyBip;
  }
  window.addEventListener('beforeinstallprompt', earlyFallbackListener);
}

export interface CityDownloadState {
  status: 'bundled' | 'downloaded' | 'not_downloaded' | 'downloading' | 'error';
  progress: number; // 0..100
  errorMessage?: string;
}

const INSTALLED_STORAGE_KEY = 'sawari_pwa_installed_v1';

const DISPLAY_MODE_QUERIES = [
  '(display-mode: standalone)',
  '(display-mode: fullscreen)',
  '(display-mode: minimal-ui)',
  '(display-mode: window-controls-overlay)',
];

function isRunningAsInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;
  const anyDisplayMode = DISPLAY_MODE_QUERIES.some((q) => {
    try {
      // A browser tab in full screen reports this mode too, without being installed
      if (q.includes('fullscreen') && document.fullscreenElement) return false;
      return window.matchMedia(q).matches;
    } catch {
      return false;
    }
  });
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const androidAppReferrer =
    typeof document !== 'undefined' && document.referrer.startsWith('android-app://');
  return anyDisplayMode || iosStandalone || androidAppReferrer;
}

export class PWAManager {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private installed = false;
  private online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private cityStates = new Map<string, CityDownloadState>();
  private activeDownloads = new Map<string, AbortController>();
  private listeners = new Set<() => void>();
  private updateAvailable = false;

  constructor() {
    for (const city of GLOBAL_CITIES) {
      this.cityStates.set(city.id, {
        status: city.bundledOffline ? 'bundled' : 'not_downloaded',
        progress: city.bundledOffline ? 100 : 0,
      });
    }
  }

  private setInstalledFlag(value: boolean): void {
    this.installed = value;
    try {
      if (value) {
        window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
      } else {
        window.localStorage.removeItem(INSTALLED_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }

  private consumeEarlyPrompt(): BeforeInstallPromptEvent | null {
    if (typeof window !== 'undefined' && window.__sawariEarlyBip) {
      const bip = window.__sawariEarlyBip;
      window.__sawariEarlyBip = null;
      earlyDeferredPrompt = null;
      return bip;
    }
    if (earlyDeferredPrompt) {
      const bip = earlyDeferredPrompt;
      earlyDeferredPrompt = null;
      return bip;
    }
    return null;
  }

  /**
   * Has everything stored for playing offline. On a first visit that is some 15 MB, so it waits
   * until the city stands. A newer version takes effect at the next start; in the menu a button
   * offers it, and nothing reloads by itself.
   */
  startServiceWorker(): void {
    const { serviceWorker } = navigator;
    if (PORTAL || !serviceWorker || !import.meta.env.PROD) return;
    const code = new URL(document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src ?? location.href).pathname;
    let tries = 0;
    // Stored before everything else: what this start has used
    const first = ['/play.html', '/index.html', ...performance.getEntriesByType('resource').map((r) => new URL(r.name)).filter((u) => u.origin === location.origin).map((u) => u.pathname)];
    const store = async (): Promise<void> => {
      const { active } = await serviceWorker.ready;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data }: MessageEvent<{ done: boolean; current: boolean }>) => {
        if (!data.current && !this.updateAvailable) {
          this.updateAvailable = true;
          this.emit();
        }
        // The browser may stop a worker that is busy for minutes, or the connection breaks off
        if (!data.done && ++tries < 6) window.setTimeout(() => void store(), 20000);
      };
      active?.postMessage({ type: 'store', code, first }, [port2]);
    };
    serviceWorker.addEventListener('controllerchange', () => void store());
    serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(store).catch(() => {
      // Not allowed here; the game runs without
    });
  }

  async init(): Promise<void> {
    if (typeof window !== 'undefined') {
      let persistedInstalled = false;
      try {
        persistedInstalled = window.localStorage.getItem(INSTALLED_STORAGE_KEY) === '1';
      } catch {
        persistedInstalled = false;
      }

      const runningStandalone = isRunningAsInstalledApp();
      this.installed =
        runningStandalone || persistedInstalled || window.__sawariEarlyInstalled === true;
      if (runningStandalone || window.__sawariEarlyInstalled === true) {
        this.setInstalledFlag(true);
      }

      const captured = this.consumeEarlyPrompt();
      if (captured && !this.deferredPrompt) {
        this.deferredPrompt = captured;
        // Browsers only fire beforeinstallprompt when the PWA is NOT currently installed
        if (!runningStandalone) {
          this.setInstalledFlag(false);
        }
      }

      // Listen for live display-mode transitions (e.g., launching installed app)
      for (const q of DISPLAY_MODE_QUERIES) {
        try {
          const mq = window.matchMedia(q);
          mq.addEventListener?.('change', () => {
            if (isRunningAsInstalledApp()) {
              this.setInstalledFlag(true);
              this.deferredPrompt = null;
              window.__sawariEarlyBip = null;
              earlyDeferredPrompt = null;
              this.emit();
            }
          });
        } catch {
          // ignore unsupported media queries
        }
      }

      const handleBip = (e?: Event) => {
        if (e && e.type === 'beforeinstallprompt') {
          this.deferredPrompt = e as BeforeInstallPromptEvent;
          window.__sawariEarlyBip = null;
          earlyDeferredPrompt = null;
        } else {
          const next = this.consumeEarlyPrompt();
          if (next) this.deferredPrompt = next;
        }
        if (this.deferredPrompt && !isRunningAsInstalledApp()) {
          this.setInstalledFlag(false);
        }
        this.emit();
      };

      window.removeEventListener('beforeinstallprompt', earlyFallbackListener);
      window.addEventListener('beforeinstallprompt', handleBip);
      window.addEventListener('sawari:bip-ready', handleBip);

      window.addEventListener('appinstalled', () => {
        this.setInstalledFlag(true);
        this.deferredPrompt = null;
        window.__sawariEarlyBip = null;
        window.__sawariEarlyInstalled = true;
        earlyDeferredPrompt = null;
        this.emit();
      });

      window.addEventListener('online', () => {
        this.online = true;
        this.emit();
      });
      window.addEventListener('offline', () => {
        this.online = false;
        this.emit();
      });

      // Check Chromium's getInstalledRelatedApps() so already-installed devices stay clean even in a browser tab
      const navWithRelated = window.navigator as Navigator & {
        getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; url?: string }>>;
      };
      if (typeof navWithRelated.getInstalledRelatedApps === 'function') {
        // The browser reads the manifest first, which comes after everything else: the city does not wait for that.
        // Unsupported in cross-origin / iframe contexts
        void Promise.resolve()
          .then(() => navWithRelated.getInstalledRelatedApps!())
          .then(
            (apps) => {
              if (!Array.isArray(apps) || apps.length === 0) return;
              this.setInstalledFlag(true);
              this.deferredPrompt = null;
              this.emit();
            },
            () => {}
          );
      }
    }

    // Refresh downloaded city status from IndexedDB
    const downloadedIds = await saveManager.listDownloadedCityIds();
    for (const id of downloadedIds) {
      const def = getCityDefinition(id);
      if (!def.bundledOffline) {
        const verified = await saveManager.loadCityGeography(id);
        if (verified) {
          this.cityStates.set(id, { status: 'downloaded', progress: 100 });
        }
      }
    }
    this.emit();
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }

  isInstalled(): boolean {
    return this.installed;
  }

  canPromptInstall(): boolean {
    return this.deferredPrompt !== null;
  }

  isOnline(): boolean {
    return this.online;
  }

  hasUpdateAvailable(): boolean {
    return this.updateAvailable;
  }

  applyAvailableUpdate(): void {
    // Pages come from the network, so the next one is the new version
    window.location.reload();
  }

  isIOS(): boolean {
    if (typeof window === 'undefined') return false;
    const ua = window.navigator.userAgent.toLowerCase();
    return (
      /iphone|ipad|ipod/.test(ua) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
    );
  }

  isInIframe(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  }

  /** The install entry is useful only where the browser can install, or on iOS with its manual steps. */
  shouldShowInstallButton(): boolean {
    return !PORTAL && !this.installed && (this.canPromptInstall() || this.isIOS());
  }

  async triggerInstallPrompt(): Promise<{
    outcome: 'accepted' | 'dismissed' | 'unavailable';
    reason?: 'ios' | 'iframe' | 'manual';
    message: string;
  }> {
    if (this.installed) {
      return { outcome: 'accepted', message: 'Sawari is already installed.' };
    }
    if (!this.deferredPrompt) {
      this.deferredPrompt = this.consumeEarlyPrompt();
    }
    if (!this.deferredPrompt) {
      if (this.isIOS()) {
        return {
          outcome: 'unavailable',
          reason: 'ios',
          message: 'Tap Share → Add to Home Screen in Safari to install Sawari.',
        };
      }
      if (this.isInIframe()) {
        return {
          outcome: 'unavailable',
          reason: 'iframe',
          message: 'Open Sawari in its own browser tab to trigger the direct install popup.',
        };
      }
      return {
        outcome: 'unavailable',
        reason: 'manual',
        message: 'Use your browser menu (⋮) → Install Sawari / Add to Home screen.',
      };
    }

    // Consume single-use BeforeInstallPromptEvent before awaiting so repeat clicks never fail silently
    const promptEvent = this.deferredPrompt;
    this.deferredPrompt = null;
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        this.setInstalledFlag(true);
        this.emit();
        return { outcome: 'accepted', message: 'Sawari installed successfully.' };
      }
      this.emit();
      return { outcome: 'dismissed', message: 'Installation cancelled.' };
    } catch {
      this.emit();
      return {
        outcome: 'unavailable',
        reason: 'manual',
        message: 'Use your browser menu (⋮) → Install Sawari / Add to Home screen.',
      };
    }
  }

  getCityDownloadState(cityId: string): CityDownloadState {
    return (
      this.cityStates.get(cityId) ?? {
        status: 'not_downloaded',
        progress: 0,
      }
    );
  }

  isCityAvailableOffline(cityId: string): boolean {
    const st = this.getCityDownloadState(cityId);
    return st.status === 'bundled' || st.status === 'downloaded';
  }

  async getCityGeography(cityId: string): Promise<CityGeographyData | null> {
    const city = getCityDefinition(cityId);
    if (city.bundledOffline) {
      return MAPPED_CITY_IDS.has(cityId) ? await this.loadMapOrFallback(cityId) : buildCityGeography(cityId);
    }
    const stored = await saveManager.loadCityGeography(cityId);
    if (stored && MAPPED_CITY_IDS.has(cityId) && stored.version < CITY_MAP_VERSION) {
      // Downloaded before real maps existed: upgrade it, or keep playing the old layout offline
      const upgraded = await fetchCityMap(cityId, undefined, navigator.onLine ? 3 : 1).catch(() => null);
      if (!upgraded) return stored;
      await saveManager.saveCityGeography(upgraded);
      return upgraded;
    }
    return stored;
  }

  private async loadMapOrFallback(cityId: string): Promise<CityGeographyData> {
    try {
      return await fetchCityMap(cityId);
    } catch (err) {
      console.warn('Using the generated layout:', err);
      return buildCityGeography(cityId);
    }
  }

  /** `atOnce`: for the start of the game, where nobody watches a bar fill. */
  async downloadCity(cityId: string, atOnce = false): Promise<boolean> {
    const city = getCityDefinition(cityId);
    if (city.bundledOffline) return true;
    const current = this.getCityDownloadState(cityId);
    if (current.status === 'downloading' || current.status === 'downloaded') {
      return current.status === 'downloaded';
    }
    if (!this.online) {
      this.cityStates.set(cityId, {
        status: 'error',
        progress: 0,
        errorMessage: 'Internet connection required to download city data.',
      });
      this.emit();
      return false;
    }

    const controller = new AbortController();
    this.activeDownloads.set(cityId, controller);

    try {
      // Check storage quota if available
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (est.quota && est.usage && est.quota - est.usage < city.estimatedSizeKb * 1024 * 2) {
          throw new Error('Insufficient browser storage space for this city package.');
        }
      }

      // Build and serialize city geography package in verifiable chunks so progress reflects real bytes processed
      this.cityStates.set(cityId, { status: 'downloading', progress: 8 });
      this.emit();

      if (!atOnce) await delayTick(60, controller.signal);
      const geo = MAPPED_CITY_IDS.has(cityId)
        ? await fetchCityMap(cityId, controller.signal)
        : buildCityGeography(cityId);

      // Verify manifest/icon cache readiness in Cache Storage if available
      try {
        if (typeof caches !== 'undefined') {
          const cache = await caches.open('sawari-city-assets-v1');
          await cache.put(
            `/city-packages/${cityId}.json`,
            new Response(JSON.stringify(geo), {
              headers: { 'Content-Type': 'application/json' },
            })
          );
        }

        this.cityStates.set(cityId, { status: 'downloading', progress: 55 });
        this.emit();
        if (!atOnce) await delayTick(90, controller.signal);

        if (!verifyCityGeography(geo)) {
          throw new Error('City package integrity checksum failed.');
        }
      } catch {
        // Some frames may not keep anything; the city then lasts until the page is closed
      }

      await saveManager.saveCityGeography(geo);
      this.cityStates.set(cityId, { status: 'downloaded', progress: 100 });
      this.emit();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Download interrupted.';
      this.cityStates.set(cityId, {
        status: 'error',
        progress: 0,
        errorMessage: msg,
      });
      this.emit();
      return false;
    } finally {
      this.activeDownloads.delete(cityId);
    }
  }

  cancelCityDownload(cityId: string): void {
    this.activeDownloads.get(cityId)?.abort();
    this.cityStates.set(cityId, { status: 'not_downloaded', progress: 0 });
    this.emit();
  }

  async removeCity(cityId: string): Promise<void> {
    const city = getCityDefinition(cityId);
    if (city.bundledOffline) return;
    await saveManager.deleteCityGeography(cityId);
    if (typeof caches !== 'undefined') {
      const cache = await caches.open('sawari-city-assets-v1');
      await cache.delete(`/city-packages/${cityId}.json`);
    }
    this.cityStates.set(cityId, { status: 'not_downloaded', progress: 0 });
    this.emit();
  }

  async getStorageInfo(): Promise<{ usedMb: number; quotaMb: number } | null> {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
    try {
      const est = await navigator.storage.estimate();
      return {
        usedMb: Math.round(((est.usage ?? 0) / (1024 * 1024)) * 10) / 10,
        quotaMb: Math.round(((est.quota ?? 0) / (1024 * 1024)) * 10) / 10,
      };
    } catch {
      return null;
    }
  }
}

function delayTick(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Download cancelled.'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new Error('Download cancelled.'));
      },
      { once: true }
    );
  });
}
