import { HD_MODELS } from './config/hdModels';
import { carForCity } from './game/homeCity';
import { weightOf } from './ui/notices';
import { MONETIZATION_CONFIG } from './config/monetization';
import { getCityDefinition } from './data/cities';
import { applyCompletedRideToSave, payFine } from './game/economy';
import { Loader } from './ui/loader';
import { count } from './start/count';
import { codeOf, countStart, DamagedFile, deviceFacts, GraphicsGone, reasonOf } from './start/failure';
import { openGraphics } from './start/graphics';
import { patientWasm } from './start/memory';
import { lightNext, watchStart } from './start/light';
import { watchForStaleCode } from './pwa/staleCode';
import { loadSettings, refundRickshawOnce, repairOnce, saveManager, startingQuality } from './game/saveManager';
import { settleStartCity } from './game/startCity';
import { breathe, spans } from './3d/pace';
import { loadSurfacePhotos } from './3d/surfacePhotos';
import { asset } from './config/paths';
import { VEHICLE_CATALOG } from './constants';
import { driveWasPressed, NotReached, offerPatientFetch, onWeakConnection, patientBytes, pause, rememberDrive, restart, startedWell, wishLight } from './net/patient';
import { PWAManager } from './pwa/pwaManager';
import { homeCanonicalUrl } from './seo';
import { CLOSED, PORTAL } from './config/paths';
import { SoundEngine } from './audio/soundEngine';
import type { EngineCallbacks, SawariGameEngine } from './sim/gameEngine';
import { LateEngine } from './sim/lateEngine';
import { SawariUI } from './ui/appUI';
import { CloudSave, isEmpty } from './portal/cloudSave';
import { AdBreak, followMute, loadSdk, Moments, within } from './portal/crazyGames';
import { guideSliders } from './ui/slider';
import { text, type TextKey } from './ui/strings';
import { fitInterface } from './ui/viewport';

fitInterface();
guideSliders();
window.addEventListener('resize', fitInterface);
window.addEventListener('sawari:stage', fitInterface);

function syncCanonicalAndSocialUrls(): void {
  if (CLOSED || typeof window === 'undefined' || typeof document === 'undefined') return;
  const root = homeCanonicalUrl(MONETIZATION_CONFIG.siteUrl, window.location.origin);
  const canonicalUrl = PORTAL ? root : `${root}play`;
  const imageUrl = `${root}social-preview.jpg`;

  const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonicalEl) canonicalEl.href = canonicalUrl;
  const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
  if (ogUrl) ogUrl.content = canonicalUrl;
  const ogImage = document.querySelector<HTMLMetaElement>('meta[property="og:image"]');
  if (ogImage) ogImage.content = imageUrl;
  const twImage = document.querySelector<HTMLMetaElement>('meta[name="twitter:image"]');
  if (twImage) twImage.content = imageUrl;
}

/** The game's code. Some browsers remember a failed attempt until the page is loaded again. */
async function loadGame(): Promise<typeof import('./sim/gameEngine')> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await import('./sim/gameEngine');
    } catch (err) {
      const file = document.querySelector<HTMLLinkElement>('link[rel="modulepreload"]')?.href;
      if (!file) throw err;
      if (err instanceof SyntaxError) throw new DamagedFile(file, err);
      try {
        // Waits until the file can be had
        await patientBytes(file);
      } catch (gone) {
        // A newer version has taken its place
        if (gone instanceof NotReached && restart()) return new Promise(() => {});
        throw gone;
      }
      if (attempt < 1) continue;
      if (restart()) return new Promise(() => {});
      throw new DamagedFile(file, err);
    }
  }
}

/** For the line of `?debug=1`: milliseconds from Drive to the first driven picture. */
const startTimes = { drive: 0 };

/** Where the start is, for the page and the count of failures. */
let reached = 'start';
let gaveUp = false;

/** The start failed, or the graphics went for good: once more with an empty memory and less of everything, and only then a page. */
async function giveUp(err: unknown): Promise<void> {
  if (gaveUp) return;
  gaveUp = true;
  console.error('The game could not start:', err);
  const code = codeOf(err);
  // A damaged file has nothing to do with how much the phone can do
  if (code !== 'NET-1' && code !== 'FILE-1') lightNext();
  if (code === 'NET-1' || code === 'GL-2') {
    if (restart(code === 'GL-2')) return;
  } else if (code !== 'GL-1') {
    // Asked six times over 12 seconds the graphics would say the same again; anything else may lie in what is stored
    if (code !== 'FILE-1') wishLight();
    if (await window.sawariRepair()) return;
  }
  // Files of an older version could be the reason
  void navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
  const facts = await deviceFacts();
  countStart('game_start_failed', facts, reached, code);
  window.sawariPlain(code, reasonOf(err), `${facts} · at ${reached}`);
}

async function bootstrap(): Promise<void> {
  const canvasMount = document.getElementById('canvas-mount');
  const uiRoot = document.getElementById('ui-root');
  if (!canvasMount || !uiRoot) return;

  syncCanonicalAndSocialUrls();
  // A style that did not come at all is asked for again in index.html; half of one looks like a whole one
  const style = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href*="/assets/index-"]');
  if (style?.sheet && getComputedStyle(document.documentElement).getPropertyValue('--whole').trim() !== '1') throw new DamagedFile(style.href, 'its end is missing');

  const settings = loadSettings();
  const loader = new Loader();
  onWeakConnection((weak) => loader.weak(weak));
  const { save: whole, repaired } = repairOnce(await saveManager.loadSave());
  const { save: paidBack, refund } = refundRickshawOnce(whole);
  let saveData = paidBack;
  if (repaired || refund) await saveManager.writeSave(saveData);
  const portalSdk = CLOSED ? loadSdk() : null;
  let cloud: CloudSave | null = null;
  // Only who has no career here waits a moment, for there may be one with the portal
  if (CLOSED && portalSdk && isEmpty(saveData)) {
    const data = (await within(portalSdk, 2000))?.data;
    if (data) {
      cloud = new CloudSave(data);
      saveData = cloud.take(saveData);
      saveManager.onWritten = (save) => cloud?.put(save);
      if (!isEmpty(saveData)) await saveManager.writeSave(saveData);
    }
  }

  const pwa = new PWAManager();
  const params = new URLSearchParams(window.location.search);
  const graphics = openGraphics((waits) => loader.preparing(waits));
  graphics.catch(() => {});
  patientWasm((waits) => loader.preparing(waits));
  let ui!: SawariUI;
  const say = (key: TextKey, values?: Record<string, string | number>) => ui?.notifyToast(text(key, values), weightOf(key));

  /** Rides that were finished since the page was opened. */
  let ridesHere = 0;
  const moments = CLOSED ? new Moments() : null;
  /** Driving is when the player can: not behind the loading screen, and not while the police or the ambulance have the stage. */
  const tellPortal = () => moments?.set(loader.busy, document.body.dataset.state === 'playing' && Boolean(game) && !game?.inPoliceOrRescueScene());
  if (CLOSED) loader.onBusy = tellPortal;

  const callbacks: EngineCallbacks = {
    onStateChange: (state) => {
      ui?.setGameState(state);
      if (CLOSED) tellPortal();
      if (reached === 'menu' || reached === 'driving') reached = state === 'playing' ? 'driving' : 'menu';
      if (state === 'playing' && !startTimes.drive && game) {
        startTimes.drive = -1;
        const pressed = late.pressedAt || performance.now();
        void game.nextPicture().then(() => (startTimes.drive = performance.now() - pressed));
      }
    },
    onTelemetry: (telemetry) => {
      ui?.updateTelemetry(telemetry);
      if (CLOSED) tellPortal();
    },
    onLoadStep: (step) => {
      reached = step;
      loader.step(step);
    },
    onWait: (waits) => loader.preparing(waits),
    onGraphicsGone: () => {
      if (reached === 'driving' || late.wantsToDrive) rememberDrive(true);
      void giveUp(new GraphicsGone());
    },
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
      ridesHere++;
      count('ride_completed', saveData.selectedCityId, saveData.selectedVehicleId);
      const { updated, newlyUnlocked } = applyCompletedRideToSave(saveData, fare);
      saveData = updated;
      void saveManager.writeSave(saveData);
      engine.refreshPlayerAppearance(saveData);
      ui.setSaveData(saveData);
      ui.showRideResult({ fare, xpBefore, missions: newlyUnlocked });
    },
    onFuelLow: () => say('fuelLow'),
    onRule: (kind, offence, fine, fineNext) => {
      if (kind !== 'fine') {
        if (kind === 'warn' && fineNext) say('ruleNext', { why: text(`rule_${offence}`) });
        else say(kind === 'warn' ? `rule_${offence}` : 'policeAlerted');
        return;
      }
      saveData = payFine(saveData, fine, 'traffic_fine', `Traffic fine: ${offence}`);
      void saveManager.writeSave(saveData);
      engine.refreshPlayerAppearance(saveData);
      ui?.setSaveData(saveData);
      const { currencySymbol, currencyRate } = getCityDefinition(saveData.selectedCityId);
      say('ruleFined', { why: text(`rule_${offence}`), price: `${currencySymbol}${Math.round(fine * currencyRate).toLocaleString('en-US')}` });
    },
    onAccident: () => say('hitPerson'),
    onRideOff: () => window.setTimeout(() => say('rideOffAccident'), 3500),
    onPoliceFine: (amount) => {
      const nextPriority = Math.max(0, (saveData.driverPriority ?? 50) - 8);
      saveData = {
        ...payFine(saveData, amount, 'accident_penalty', 'Fine paid to the police'),
        driverPriority: nextPriority,
        lastSavedAt: Date.now(),
      };
      void saveManager.writeSave(saveData);
      engine.refreshPlayerAppearance(saveData);
      ui?.setSaveData(saveData);
      const { currencySymbol, currencyRate } = getCityDefinition(saveData.selectedCityId);
      say('fined', { price: `${currencySymbol}${Math.round(amount * currencyRate).toLocaleString('en-US')}` });
    },
    onCameraMode: (mode) => ui?.showCameraMode(mode),
    onEmergencyNotice: (message) => say(message as TextKey),
  };

  const sound = new SoundEngine(settings);
  let game: SawariGameEngine | null = null;
  if (CLOSED) tellPortal();
  const late: LateEngine = new LateEngine(sound, () => saveData, () => {
    rememberDrive(true);
    loader.front();
  });
  const { engine } = late;
  // At the first touch already: the page may be on its way to a new start
  let standing = false;
  document.addEventListener('pointerdown', (e) => {
    if (!standing && (e.target as Element).closest?.('.title-play')) rememberDrive(true);
  }, true);
  watchStart(late.ready.then((g) => g.nextPicture()));

  ui = new SawariUI(uiRoot, engine, pwa, saveData, settings, (nextSave) => {
    saveData = nextSave;
    void saveManager.writeSave(saveData);
    ui.setSaveData(saveData);
  });

  if (CLOSED) void portalSdk?.then((sdk) => {
    if (!sdk) return;
    followMute(sdk, (on) => sound.hush('portal', on));
    moments?.attach(sdk.game);
    const ads = new AdBreak(sdk, (on) => sound.hush('ad', on), () => document.body.dataset.state === 'playing' && engine.setGameState('paused'));
    ui.betweenRides = () => (ridesHere > 1 ? ads.show() : Promise.resolve());
    if (cloud || !sdk.data) return;
    // The game has long begun with what lies here
    cloud = new CloudSave(sdk.data);
    const found = cloud.take(saveData);
    const { selectedCityId, selectedVehicleId } = saveData;
    if (found !== saveData) saveData = { ...found, selectedCityId, selectedVehicleId: found.ownedVehicles[selectedVehicleId] ? selectedVehicleId : found.selectedVehicleId };
    saveManager.onWritten = (save) => cloud?.put(save);
    void saveManager.writeSave(saveData);
    engine.refreshPlayerAppearance(saveData);
    ui.setSaveData(saveData);
  });

  // Another tab may have earned and spent meanwhile
  saveManager.onOther = (change) => {
    saveData = change(saveData);
    engine.refreshPlayerAppearance(saveData);
    ui.setSaveData(saveData);
  };
  const catchUp = (): void => void (document.visibilityState === 'visible' && saveManager.catchUp());
  document.addEventListener('visibilitychange', catchUp);
  window.addEventListener('focus', catchUp);

  ui.loader = loader;
  Object.assign(window, { __sawariLoader: loader });
  const autostart = params.get('autostart') === '1';
  if (autostart) ui.setGameState('loading');
  else {
    // The menu comes first; the city is built behind it
    ui.setGameState('title');
    document.body.dataset.state = 'title';
    loader.behind();
  }
  if (repaired) ui.notifyToast(text('freeRepair'), 2, 8000);
  if (refund) ui.notifyToast(text('rickshawRefund', { price: ui.money(refund) }), 2, 9000);
  const code = loadGame();
  code.catch(() => {});
  // What the city needs first comes beside the code, not after it
  void loadSurfacePhotos();
  const car = VEHICLE_CATALOG.find((v) => v.id === saveData.selectedVehicleId) ?? VEHICLE_CATALOG[0];
  // Asked here without `3d/look`, which would draw the whole 3D code into the start
  const hd = new URLSearchParams(location.search).get('look') !== 'old';
  const plainest = settings.graphicsQuality === 'lowest' || (settings.graphicsQuality === 'auto' && startingQuality() === 'lowest');
  for (const file of [`models/${car.vehicleClass}${hd && HD_MODELS.has(car.vehicleClass) ? (plainest ? '_light' : '_hd') : ''}`, hd ? 'people/hd/man_a' : 'people/man_a']) {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'preload', as: 'fetch', crossOrigin: 'anonymous', href: asset(`assets/${file}.glb`) }));
  }

  // The page was loaded again after Drive had been pressed
  if (!autostart && driveWasPressed()) engine.setGameState('playing');

  if (!import.meta.env.DEV) watchForStaleCode(() => document.body.dataset.state === 'title' && !document.querySelector('.sheet, .page-sheet, .gar'), () => saveManager.writeSave(saveData));

  await pwa.init();
  const before = saveData.selectedCityId;
  const settle = () => settleStartCity(pwa, saveData.selectedCityId === before ? params.get('city') : null, () => saveData.selectedCityId);
  let start = await settle();
  // Without a map there is no city; the connection will come back
  for (let i = 0; !start.geography && i < 1000; i++) {
    loader.weak(true);
    await pause(i);
    start = await settle();
  }
  loader.weak(false);
  const wanted = saveData.selectedCityId;
  if (start.cityId !== wanted) {
    // Another city only stands in for the player's own, which stays in the save
    if (start.unavailableCityId === wanted) saveManager.standIn = { shown: start.cityId, own: wanted };
    saveData = { ...saveData, selectedCityId: start.cityId };
    ui.setSaveData(saveData);
  }

  // A rickshaw outside Cairo, by a link, an old save or because another city stands in
  const { save: fits, moved } = carForCity(saveData, start.cityId);
  if (moved) {
    saveData = fits;
    ui.setSaveData(saveData);
    await saveManager.writeSave(saveData);
  }

  const { SawariGameEngine } = await code;
  await breathe();
  game = new SawariGameEngine(canvasMount, saveData, settings, callbacks, sound, await graphics);
  const made = game;
  window.addEventListener('pagehide', (e) => !e.persisted && made.letGraphicsGo());
  late.forget();
  await breathe();
  game.mapSource = () => document.querySelector<HTMLCanvasElement>('#hud-minimap');
  game.firstState = () => (autostart || late.wantsToDrive ? 'playing' : 'title');
  await game.initialize(start.cityId, start.geography ?? undefined);
  startedWell();
  standing = true;

  const win = window as unknown as {
    __sawariDebug?: () => Record<string, unknown>;
    __sawariTestWarp?: () => boolean;
    __sawariAcceptDispatch?: () => boolean;
  };
  if (params.get('debug') === '1') {
    Object.assign(window, { __sawariEngine: game, __sawariUi: ui });
    // Not in automatic tests, whose pictures it would cover
    if (!navigator.webdriver || params.has('line')) showStatus(game, loader);
  }
  if (params.get('fps') === '1') showPace(game, loader);
  win.__sawariDebug = () => game.getDebugInfo();
  win.__sawariTestWarp = () => game.warpToActiveJobTargetForTest();
  win.__sawariAcceptDispatch = () => game.acceptDispatchOffer();

  late.attach(game);
  game.setGameState(autostart || late.wantsToDrive ? 'playing' : 'title');
  ui.engineReady();
  // The loading picture stays until there is something to see behind it
  void game.nextPicture().then(() => {
    reached = document.body.dataset.state === 'playing' ? 'driving' : 'menu';
    void deviceFacts().then((facts) => countStart('game_started', facts, reached));
    loader.step('ready');
    loader.done();
    pwa.startServiceWorker();
  });
  if (moved) ui.notifyToast(text('rickshawStays', { name: moved.name }), 3, 9000);
  if (start.unavailableCityId) {
    say('cityFailed', { name: getCityDefinition(start.unavailableCityId).name });
  }
}

/** `?fps=1`: how fast it runs on this device, for a screenshot. */
function showPace(engine: SawariGameEngine, loader: Loader): void {
  const box = document.createElement('pre');
  box.id = 'pace';
  box.style.cssText = 'position:fixed;left:50%;top:2px;translate:-50% 0;z-index:99999;margin:0;padding:5px 9px;pointer-events:none;background:rgb(0 0 0 / 0.78);color:#7dffb0;font:600 9px/1.25 monospace;direction:ltr;text-align:left;white-space:pre;border-radius:4px';
  (document.getElementById('stage') ?? document.body).append(box);
  const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  /** How long the start took, and its two longest parts. */
  const start = (): string => {
    const upTo = loader.marks.findIndex(([name]) => name === 'city');
    if (upTo < 0) return 'start: -';
    const marks = loader.marks.slice(0, upTo + 1).filter(([name]) => name !== 'menu');
    const parts = marks.slice(1).map(([, at], i) => [marks[i][0], at - marks[i][1]] as const).sort((a, b) => b[1] - a[1]);
    return `start: Drive to picture ${startTimes.drive > 0 ? s(startTimes.drive) : '-'}, page to city ${s(marks[marks.length - 1][1])}\n ${parts.slice(0, 5).map(([name, ms]) => `${name} ${s(ms)}`).join('  ')}\n ${[...spans].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, ms]) => `${name} ${s(ms)}`).join('  ')}`;
  };
  window.setInterval(() => (box.textContent = [start(), ...engine.paceLines()].join('\n')), 400);
}

/** Small lines over the game, so that a screenshot from a phone tells what it was doing. */
function showStatus(engine: SawariGameEngine, loader: Loader): void {
  engine.watch.thorough = true;
  const seconds = (ms: number | undefined) => (ms && ms > 0 ? `${(ms / 1000).toFixed(1)} s` : '-');
  const when = (name: string) => seconds(loader.marks.find(([n]) => n === name)?.[1]);
  const line = document.createElement('pre');
  line.style.cssText = 'position:fixed;left:50%;bottom:2px;translate:-50% 0;z-index:99999;margin:0;padding:3px 7px;pointer-events:none;background:rgb(0 0 0 / 0.72);color:#7dffb0;font:10px/1.25 monospace;white-space:pre';
  (document.getElementById('stage') ?? document.body).append(line);
  let facts = '';
  void deviceFacts().then((text) => (facts = text));
  window.setInterval(() => (line.textContent = [facts, `menu after ${when('menu')}, city after ${when('city')}, Drive to picture ${seconds(startTimes.drive)}`, ...engine.statusLines()].join('\n')), 500);
}

document.addEventListener('DOMContentLoaded', () => {
  if (document.body.dataset.state === 'plain') return;
  offerPatientFetch();
  bootstrap().catch(giveUp);
});
