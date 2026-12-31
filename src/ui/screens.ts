import { asset, CLOSED, page } from '../config/paths';
import { CLOSED_DETAILS, DETAILS, HEADING, HOME_LINKS, SUMMARY } from '../config/about';
import { CLOSED_PRIVACY, CLOSED_TERMS } from '../config/closedTexts';
import { dayBook, earnedToday, fuelOffer, keptOf } from '../game/economy';
import { ACHIEVEMENTS, VEHICLE_CATALOG } from '../constants';
import { getCityDefinition, GLOBAL_CITIES } from '../data/cities';
import { levelProgress } from '../game/level';
import type { PWAManager } from '../pwa/pwaManager';
import type { AchievementDef, FareBreakdown, GameSettings, PlayerSaveData } from '../types';
import { icon, type IconName } from './icons';
import { text, type TextKey } from './strings';

/** What every menu screen needs to draw itself. */
export interface ScreenContext {
  save: PlayerSaveData;
  settings: GameSettings;
  pwa: PWAManager;
  muted: boolean;
  money(credits: number): string;
}

export function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** "6th Avenue / West 33rd Street" is a corner; its first street is enough to read at a glance. */
export const mainStreet = (label: string): string => label.split(' / ')[0];

const say = (ctx: ScreenContext) => (key: TextKey, values?: Record<string, string | number>) =>
  esc(text(key, values));

export const MAP_CREDIT =
  'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>, <a href="https://overturemaps.org" target="_blank" rel="noopener noreferrer">Overture Maps Foundation</a>';

const picture = (cityId: string) => asset(`assets/ui/cities/${cityId}.webp`);

export const LOGO = '<div class="logo" role="img" aria-label="Sawari"><span aria-hidden="true">SAWARI</span><i class="g-checker"></i></div>';

function levelBadge(ctx: ScreenContext): string {
  const t = say(ctx);
  const p = levelProgress(ctx.save.xp);
  const r = 19;
  const round = 2 * Math.PI * r;
  return `<div class="lvl"><svg viewBox="0 0 46 46" aria-hidden="true"><circle cx="23" cy="23" r="${r}"/><circle class="on" cx="23" cy="23" r="${r}" stroke-dasharray="${((p.into / p.need) * round).toFixed(1)} ${round.toFixed(1)}"/></svg>
    <b>${p.level}</b><span>${t('level', { n: p.level })}<small>${t('toNextLevel', { n: p.need - p.into, next: p.level + 1 })}</small></span></div>`;
}

// ---- Title ------------------------------------------------------------------

export function titleScreen(ctx: ScreenContext): string {
  const t = say(ctx);
  const { save } = ctx;
  const city = getCityDefinition(save.selectedCityId);
  const item = (modal: string, name: IconName, label: string) =>
    `<button type="button" class="menu-item" data-open-modal="${modal}">${icon(name, 24)}<span>${label}</span></button>`;
  return `<section class="g title">
    <div class="title-menu">
      ${LOGO}
      <nav>
        <button type="button" class="g-btn g-btn-main title-play" data-start="true">${icon('play', 28)}${t(save.totalRidesCompleted > 0 ? 'resumeDrive' : 'play')}</button>
        ${item('garage', 'car', t('garage'))}${item('cities', 'pin', t('cities'))}${item('career', 'trophy', t('career'))}${item('settings', 'gear', t('settings'))}${item('more', 'more', t('more'))}
      </nav>
    </div>
    <div class="title-hud">
      ${ctx.pwa.hasUpdateAvailable() ? `<button type="button" class="g-chip" data-action="update-game">${icon('refresh', 18)}${t('update')}</button>` : ''}
      ${levelBadge(ctx)}
      <span class="g-chip">${icon('wallet', 18)}${esc(ctx.money(save.wallet))}</span>
      <button type="button" class="g-chip" data-open-modal="cities">${icon('pin', 18)}${esc(city.name)}</button>
    </div>
    <footer class="title-foot"><details class="title-about"><summary><span class="long">${HEADING}</span><span class="short">${t('aboutGame')}</span></summary>
        <div><h1>${HEADING}</h1><p>${SUMMARY}</p><p>${CLOSED ? CLOSED_DETAILS : DETAILS}</p>${CLOSED ? '' : `<nav>${HOME_LINKS.map(([href, label]) => `<a href="${page(href)}">${label}</a>`).join('')}</nav>`}</div></details></footer>
  </section>`;
}

/** Frame shared by all full-screen menus. */
function sheet(ctx: ScreenContext, title: string, body: string, wide = false): string {
  return `<section class="g sheet" data-modal-open="true" role="dialog" aria-modal="true" aria-label="${title}">
    <header class="sheet-top"><button type="button" class="g-btn g-icon-btn" data-close-modal="true" aria-label="${say(ctx)('back')}">${icon('back', 24)}</button><h2>${title}</h2></header>
    <div class="sheet-body ${wide ? 'wide' : ''}">${body}</div></section>`;
}

// ---- Cities -----------------------------------------------------------------

export function citiesScreen(ctx: ScreenContext): string {
  const t = say(ctx);
  const cards = GLOBAL_CITIES.map((c) => {
    const dl = ctx.pwa.getCityDownloadState(c.id);
    const here = ctx.save.selectedCityId === c.id;
    const ready = dl.status === 'bundled' || dl.status === 'downloaded';
    const size = c.estimatedSizeKb >= 1000 ? `${(c.estimatedSizeKb / 1000).toFixed(1)} MB` : `${c.estimatedSizeKb} KB`;
    const action = here
      ? `<span class="city-here">${icon('check')}${t('youAreHere')}</span>`
      : dl.status === 'downloading'
        ? `<div class="city-dl"><div class="load-bar"><i style="width:${dl.progress}%"></i></div><span>${t('downloading', { n: dl.progress })}</span>
            <button type="button" class="g-btn g-icon-btn" data-cancel-city="${c.id}" aria-label="${t('cancel')}">${icon('close')}</button></div>`
        : ready
          ? `<button type="button" class="g-btn g-btn-main" data-select-city="${c.id}">${icon('play')}${t('playHere')}</button>
             ${c.bundledOffline ? '' : `<button type="button" class="g-btn" data-remove-city="${c.id}">${t('remove')}</button>`}`
          : `<button type="button" class="g-btn g-btn-main" data-download-city="${c.id}">${icon('download')}${t('download', { size: `\u2066${size}\u2069` })}</button>`;
    return `<article class="city ${here ? 'here' : ''}">
      <img src="${picture(c.id)}" alt="" width="960" height="540" draggable="false">
      <div class="city-in"><h3>${esc(c.name)}</h3>
        <p class="city-facts"><span>${icon('road', 18)}${t(c.drivingSide === 'left' ? 'leftSide' : 'rightSide')}</span><span>${icon('coin', 18)}${esc(c.currencyCode)}</span>${ready ? `<span>${icon('check', 18)}${t('ready')}</span>` : ''}</p>
        <div class="city-act">${action}</div>${dl.errorMessage ? `<p class="bad">${esc(dl.errorMessage)}</p>` : ''}</div></article>`;
  }).join('');
  return sheet(ctx, t('cities'), `<div class="cities">${cards}</div>`, true);
}

// ---- Career -----------------------------------------------------------------

function missionProgress(save: PlayerSaveData, a: AchievementDef): number {
  if (save.unlockedAchievements.includes(a.id)) return 1;
  const now =
    a.id === 'collector' ? Object.keys(save.ownedVehicles).length
    : a.id === 'distance_10km' ? save.totalDistanceM
    : a.id === 'smooth_operator' ? 0
    : save.totalRidesCompleted;
  return Math.min(1, now / a.target);
}

export const missionName = (ctx: ScreenContext, id: string): [name: string, task: string] =>
  text(id as TextKey).split('|') as [string, string];

export type CareerTab = 'progress' | 'today' | 'missions' | 'rides';

/** The day in a few lines: what came in, and what it cost with what is left. Side by side where the screen is low. */
function dayBill(ctx: ScreenContext): [came: string, went: string] {
  const t = say(ctx);
  const d = dayBook(ctx.save);
  const kept = keptOf(d);
  const row = (label: string, credits: number, sign: string) => (credits ? `<div><span>${label}</span><b class="g-num">${sign}${esc(ctx.money(credits))}</b></div>` : '');
  return [`<div class="sum">${row(t('faresOf', { n: d.rides }), d.fares, '')}${row(t('tips'), d.tips, '+')}${row(t('bonuses'), d.bonuses, '+')}</div>`, `<div class="sum">${row(t('damageFee'), d.damage, '−')}${row(t('platformFee'), d.platform, '−')}${row(t('fuelCost'), d.fuel, '−')}${row(t('repairsCost'), d.repairs, '−')}${row(t('finesCost'), d.fines, '−')}</div>
      <p class="earned"><span>${t('youKeep')}</span><b class="g-num">${kept < 0 ? '−' : ''}${esc(ctx.money(Math.abs(kept)))}</b></p>`];
}

/** Whether today has anything to show. */
const hasDay = (save: PlayerSaveData): boolean => { const { date: _, ...sums } = dayBook(save); return Object.values(sums).some((v) => v > 0); };

/** Before the driver goes home: once, from the pause menu to the main menu. Empty when nothing has happened today. */
export function dayScreen(ctx: ScreenContext): string {
  const t = say(ctx);
  if (!hasDay(ctx.save)) return '';
  const [came, went] = dayBill(ctx);
  return `<section class="g result" data-modal-open="true" role="dialog" aria-modal="true" aria-label="${t('yourDay')}"><div class="result-card"><div class="g-checker"></div>
      <div class="result-in"><div><h2>${t('yourDay')}</h2><p class="note">${t('yourDaySub')}</p>${came}</div><div>${went}
      <button type="button" class="g-btn g-btn-main title-play" data-action="back-to-title">${icon('home', 24)}${t('mainMenu')}</button></div></div></div></section>`;
}

/** Tabs above one page at a time, so no menu needs scrolling. */
function tabbed<T extends string>(kind: 'settings' | 'career', open: T, tabs: [T, IconName, string][], page: string): string {
  return `<div><div class="tabs" role="tablist">${tabs
    .map(([id, name, label]) => `<button type="button" role="tab" data-${kind}-tab="${id}" aria-selected="${id === open}">${icon(name, 20)}${label}</button>`)
    .join('')}</div><div role="tabpanel">${page}</div></div>`;
}

export function careerScreen(ctx: ScreenContext, tab: CareerTab): string {
  const t = say(ctx);
  const { save } = ctx;
  const goal = Math.min(1, earnedToday(save) / save.dailyTarget);
  const fact = (label: string, value: string) => `<div><b class="g-num">${value}</b><span>${label}</span></div>`;
  const missions = ACHIEVEMENTS.map((a) => {
    const done = missionProgress(save, a);
    const [name, task] = missionName(ctx, a.id);
    return `<li class="${done >= 1 ? 'done' : ''}"><span class="medal">${icon(done >= 1 ? 'check' : 'star', 24)}</span>
      <div><h4>${esc(name)}</h4><p>${esc(task)}</p><div class="load-bar"><i style="width:${(done * 100).toFixed(0)}%"></i></div></div>
      <b>${done >= 1 ? t('done') : `+${esc(ctx.money(a.rewardCredits))}`}</b></li>`;
  }).join('');
  const rides = save.rideHistory.slice(0, 8).map((r) => `<li><span>${esc(r.passengerName)}<small>→ ${esc(mainStreet(r.dropoffLabel))}</small></span>
      <b>+${esc(ctx.money(r.driverShare))}</b></li>`).join('');
  const pages: Record<CareerTab, string> = {
    progress: `<div class="career-top">${levelBadge(ctx)}<div class="facts">${fact(t('rides'), String(save.totalRidesCompleted))}${fact(t('rating'), `${save.averageSatisfaction}%`)}${fact(t('distance'), `${(save.totalDistanceM / 1000).toFixed(1)} km`)}${fact(t('priority'), String(save.driverPriority))}</div></div>
      <div class="goal"><h3>${t('dailyGoal')}</h3><b>${esc(ctx.money(earnedToday(save)))} / ${esc(ctx.money(save.dailyTarget))}</b><div class="load-bar"><i style="width:${(goal * 100).toFixed(0)}%"></i></div></div>`,
    today: hasDay(save) ? `<div class="day">${dayBill(ctx).map((half) => `<div>${half}</div>`).join('')}</div><p class="note">${t('notInBill')}</p>` : `<p class="note">${t('nothingToday')}</p>`,
    missions: `<ul class="missions two">${missions}</ul>`,
    rides: rides ? `<ul class="rides two">${rides}</ul>` : `<p class="note">${t('noRides')}</p>`,
  };
  const tabs: [CareerTab, IconName, string][] = [
    ['progress', 'trophy', t('progress')],
    ['today', 'wallet', t('today')],
    ['missions', 'star', t('missions')],
    ['rides', 'car', t('recentRides')],
  ];
  return sheet(ctx, t('career'), tabbed('career', tab, tabs, pages[tab]));
}

// ---- Settings ---------------------------------------------------------------

export type SettingsTab = 'game' | 'controls' | 'camera' | 'sound' | 'graphics';

export function settingsScreen(ctx: ScreenContext, tab: SettingsTab): string {
  const t = say(ctx);
  const s = ctx.settings;
  const choice = (key: keyof GameSettings, label: string, options: [value: string, label: string][]) =>
    `<div class="set"><span id="set-${key}">${label}</span><div class="seg" role="group" aria-labelledby="set-${key}">${options
      .map(([value, name]) => `<button type="button" data-set="${key}" data-value="${value}" aria-pressed="${String(s[key]) === value}">${name}</button>`)
      .join('')}</div></div>`;
  const range = (key: keyof GameSettings, label: string, min: number, max: number) =>
    `<label class="set"><span>${label}</span><input type="range" min="${min}" max="${max}" step="0.05" value="${s[key]}" data-setting-range="${key}"></label>`;
  const same = (keys: TextKey[]) => keys.map((k): [string, string] => [k, t(k)]);
  const key = (k: string, label: string) => `<div><kbd>${k}</kbd>${label}</div>`;
  const tabs: [SettingsTab, IconName, string][] = [
    ['game', 'car', t('tabGame')],
    ['controls', 'touch', t('controls')],
    ['camera', 'camera', t('camera')],
    ['sound', 'sound', t('tabSound')],
    ['graphics', 'gear', t('graphics')],
  ];
  const pages: Record<SettingsTab, string> = {
    game: `${choice('timeOfDay', t('time'), same(['day', 'sunset', 'night']))}${choice('weather', t('weather'), same(['clear', 'rain']))}
      ${choice('traffic', t('traffic'), (['low', 'normal', 'busy'] as const).map((k): [string, string] => [k, t(`traffic_${k}`)]))}
      ${choice('trafficRules', t('trafficRules'), same(['full', 'warn']))}`,
    controls: `${choice('steeringMode', t('steering'), same(['buttons', 'wheel', 'tilt']))}
      <p class="set-note">${t(`how_${s.steeringMode}`)}</p>${range('steeringSensitivity', t('sensitivity'), 0.5, 1.75)}
      <div class="set"><span>${t('tryIt')}</span><div class="try-steer">${trySteering(s.steeringMode, t)}</div></div>
      ${matchMedia('(pointer: coarse)').matches ? '' : `<div class="keys">${key('W A S D', t('keysDrive'))}${key('Space', t('handbrake'))}${key('C', t('cameraView'))}${key('H', t('hornKey'))}${key('R', t('unstick'))}${key('Esc', t('pauseKey'))}</div>`}`,
    camera: `${choice('cameraMode', t('camera'), (['chase', 'inside', 'far', 'hood', 'cinematic'] as const).map((m): [string, string] => [m, t(`cam_${m}`)]))}
      ${s.cameraMode === 'inside' ? `<label class="set"><span>${t('headMotion')}</span><input type="checkbox" class="switch" data-setting-check="headMotion" ${s.headMotion ? 'checked' : ''}></label>` : range('cameraDistance', t('camDistance'), 0.8, 1.4)}
      <label class="set"><span>${t('shortScenes')}<small>${t('shortScenesSub')}</small></span><input type="checkbox" class="switch" data-setting-check="shortScenes" ${s.shortScenes ? 'checked' : ''}></label>
      <label class="set"><span>${t('easyBoarding')}<small>${t('easyBoardingSub')}</small></span><input type="checkbox" class="switch" data-setting-check="simplifiedBoarding" ${s.simplifiedBoarding ? 'checked' : ''}></label>`,
    sound: `<label class="set"><span>${t('soundSwitch')}</span><input type="checkbox" class="switch" data-sound-switch ${ctx.muted ? '' : 'checked'}></label>
      ${range('masterVolume', t('volume'), 0, 1)}${range('engineVolume', t('engineVolume'), 0, 1)}${range('sfxVolume', t('sfxVolume'), 0, 1)}`,
    graphics: `${choice('graphicsQuality', t('graphics'), same(['auto', 'lowest', 'low', 'medium', 'high', 'ultra']))}
      <p class="set-note">${t(s.graphicsQuality === 'auto' ? 'autoSub' : `about_${s.graphicsQuality}`)}</p>
      <label class="set"><span>${t('limitFps')}<small>${t('limitFpsSub')}</small></span><input type="checkbox" class="switch" data-setting-check="limitFps" ${s.limitFps ? 'checked' : ''}></label>`,
  };
  return sheet(ctx, t('settings'), tabbed('settings', tab, tabs, pages[tab]));
}

/** The chosen way of steering, to try before driving. */
function trySteering(mode: GameSettings['steeringMode'], t: ReturnType<typeof say>): string {
  const gauge = '<div class="steer-gauge" aria-hidden="true"><i></i></div>';
  const button = (kind: string, label: string, inner: string) => `<button type="button" class="try" data-try="${kind}" aria-label="${label}">${inner}</button>`;
  if (mode === 'buttons') return `${button('try-left', t('steerLeft'), icon('left', 24))}${gauge}${button('try-right', t('steerRight'), icon('right', 24))}`;
  if (mode === 'wheel') return `<div class="try-wheel" data-wheel="try">${icon('wheel', 48)}</div>${gauge}`;
  return `${gauge}${button('centre', t('centre'), t('centre'))}`;
}

// ---- More, credits, install ---------------------------------------------------

export function moreScreen(ctx: ScreenContext): string {
  const t = say(ctx);
  const row = (attr: string, name: IconName, label: string, sub = '') =>
    `<button type="button" class="menu-item" ${attr}>${icon(name, 24)}<span>${label}${sub ? `<small>${sub}</small>` : ''}</span></button>`;
  const link = (href: string, name: IconName, label: string) => `<a class="menu-item" href="${page(href)}">${icon(name, 24)}<span>${label}</span></a>`;
  if (CLOSED) return sheet(ctx, t('more'), `<div class="more">${row('data-open-modal="credits"', 'info', t('credits'))}${row('data-open-modal="privacy"', 'shield', t('privacy'))}${row('data-open-modal="terms"', 'shield', t('terms'))}</div>`);
  return sheet(ctx, t('more'), `<div class="more">
      ${ctx.pwa.shouldShowInstallButton() ? row('data-action="install-pwa"', 'download', t('install'), t('installSub')) : ''}
      ${row('data-open-modal="feedback"', 'chat', t('feedback'))}${link('/guide.html', 'book', t('guide'))}${row('data-open-modal="credits"', 'info', t('credits'))}
      ${link('/privacy.html', 'shield', t('privacy'))}${link('/terms.html', 'shield', t('terms'))}</div>`);
}

/** Privacy or terms, where the game has no pages beside it. */
export function legalScreen(ctx: ScreenContext, kind: 'privacy' | 'terms'): string {
  const words = kind === 'privacy' ? CLOSED_PRIVACY : CLOSED_TERMS;
  return sheet(ctx, say(ctx)(kind), `<div class="prose" lang="en" dir="ltr" tabindex="0" style="height:100%;overflow:auto;touch-action:pan-y">${words.map(([h, p]) => `<p><strong>${h}.</strong> ${p}</p>`).join('')}</div>`);
}

export function creditsScreen(ctx: ScreenContext): string {
  const t = say(ctx);
  const out = (href: string, label: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  const names = `Microsoft, Google Open Buildings, USGS 3DEP, TomTom, Qian Shi et al., ${out('https://doi.org/10.5281/zenodo.8174931', 'doi:10.5281/zenodo.8174931')}`;
  const line = (label: string, words: string) => `<strong>${label}:</strong> ${words}`;
  return sheet(ctx, t('credits'), `<div class="prose">
      <p>${line(t('creditMap'), `<bdi>${MAP_CREDIT.replace(/^Map data /, '')}</bdi>.`)} ${t('creditMapRest', { names: '[1]', licence: '[2]', files: '[3]' })
        .replace('[1]', `<bdi>${names}</bdi>`)
        .replace('[2]', out('https://opendatacommons.org/licenses/odbl/1-0/', '<bdi>Open Database License</bdi>'))
        .replace('[3]', out(asset('assets/cities/README.txt'), '<bdi>README</bdi>'))}</p>
      <p>${t('creditInvented')}</p>
      <p>${line(t('creditPhotos'), '<bdi>Poly Haven (CC0)</bdi>.')} ${line(t('creditPeople'), `<bdi>Microsoft Rocketbox (${out(asset('assets/people/hd/LICENSE.txt'), 'MIT, © 2020 Microsoft')}), MakeHuman (CC0)</bdi>.`)} ${line(t('creditLetters'), '<bdi>Barlow Condensed, The Barlow Project Authors (SIL Open Font License 1.1)</bdi>.')} ${line(t('creditSoftware'), '<bdi>Three.js, Rapier</bdi>.')} ${t('creditSound')}</p></div>`);
}

export function installScreen(ctx: ScreenContext): string {
  const { pwa } = ctx;
  const t = say(ctx);
  const steps = pwa.isIOS() ? [t('iosStep1'), t('iosStep2'), t('iosStep3')] : pwa.isInIframe() ? [t('frameStep1'), t('frameStep2')] : [t('menuStep1'), t('menuStep2')];
  const button = pwa.canPromptInstall()
    ? `<button type="button" class="g-btn g-btn-main" data-action="install-pwa">${icon('download')}${t('install')}</button>`
    : pwa.isInIframe()
      ? `<a class="g-btn g-btn-main" href="${esc(location.href)}" target="_blank" rel="noopener noreferrer">${t('newTab')}</a>`
      : '';
  return sheet(ctx, t('install'), `<div class="prose"><p>${t('installSub')}</p>${pwa.canPromptInstall() ? '' : `<ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol>`}${button}</div>`);
}

export interface FeedbackState {
  rating: number;
  category: string;
  message: string;
  sending: boolean;
  error: string;
  sent: boolean;
  min: number;
  max: number;
}

export function feedbackScreen(ctx: ScreenContext, f: FeedbackState): string {
  const t = say(ctx);
  if (f.sent) return sheet(ctx, t('feedback'), `<div class="prose"><p>${t('fbThanks')}</p><button type="button" class="g-btn g-btn-main" data-close-modal="true">${t('close')}</button></div>`);
  return sheet(ctx, t('feedback'), `<form id="sawari-feedback-form" novalidate class="settings">
      <div class="set"><span>${t('fbRating')}</span><div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="${n <= f.rating ? 'on' : ''}" data-feedback-star="${n}" aria-label="${t('fbStars', { n })}" aria-pressed="${n === f.rating}">${icon('star', 30)}</button>`).join('')}</div></div>
      <div class="set"><span id="feedback-about">${t('fbAbout')}</span><div class="seg" role="group" aria-labelledby="feedback-about">${[['general', t('fbGeneral')], ['bug', t('fbBug')], ['suggestion', t('fbIdea')]]
        .map(([v, l]) => `<button type="button" data-feedback-category="${v}" aria-pressed="${f.category === v}">${l}</button>`).join('')}</div></div>
      <label class="set tall"><span>${t('fbMessage')}</span><textarea id="feedback-message" rows="5" minlength="${f.min}" maxlength="${f.max}" required>${esc(f.message)}</textarea><small id="feedback-char-count">${f.message.length}/${f.max}</small></label>
      ${f.error ? `<p class="bad" role="alert">${esc(f.error)}</p>` : ''}
      <button type="submit" class="g-btn g-btn-main" ${f.sending ? 'disabled' : ''}>${f.sending ? t('fbSending') : t('feedback')}</button></form>`);
}

// ---- Pause ------------------------------------------------------------------

export function pauseScreen(ctx: ScreenContext, tank: number): string {
  const t = say(ctx);
  const fuel = fuelOffer(ctx.save, tank);
  const item = (attr: string, name: IconName, label: string) => `<button type="button" class="menu-item" ${attr}>${icon(name, 24)}<span>${label}</span></button>`;
  return `<section class="g pause" data-modal-open="true" role="dialog" aria-modal="true" aria-label="${t('paused')}"><div class="title-menu"><h2>${t('paused')}</h2><nav>
      <button type="button" class="g-btn g-btn-main title-play" data-action="resume-game">${icon('play', 28)}${t('resume')}</button>
      ${item('data-open-modal="garage"', 'car', t('garage'))}${item('data-open-modal="cities"', 'pin', t('cities'))}${item('data-open-modal="career"', 'trophy', t('career'))}${item('data-open-modal="settings"', 'gear', t('settings'))}
      ${fuel.percent > 4 ? item('data-action="refuel"', 'fuel', `${t('fillUp')} · ${fuel.cost ? esc(ctx.money(fuel.cost)) : t('free')}`) : ''}
      ${item('data-action="restart-shift"', 'restart', t('restart'))}${CLOSED ? '' : item('data-open-modal="feedback"', 'chat', t('feedback'))}${item(`data-action="${hasDay(ctx.save) ? 'end-shift' : 'back-to-title'}"${CLOSED && fuel.percent > 4 ? ' style="grid-column:1/-1"' : ''}`, 'home', t('mainMenu'))}</nav></div></section>`;
}

// ---- Ride result --------------------------------------------------------------

export interface RideResult {
  fare: FareBreakdown;
  xpBefore: number;
  missions: string[];
}

export function resultScreen(ctx: ScreenContext, { fare: f, xpBefore, missions }: RideResult): string {
  const t = say(ctx);
  const before = levelProgress(xpBefore);
  const after = levelProgress(ctx.save.xp);
  const up = after.level > before.level;
  const stars = Math.max(1, Math.round(f.satisfaction / 20));
  const row = (label: string, credits: number, sign = '') =>
    `<div><span>${label}</span><b class="g-num">${sign}<span data-count="${credits}">${esc(ctx.money(credits))}</span></b></div>`;
  const cars = up ? VEHICLE_CATALOG.filter((v) => v.unlockLevel > before.level && v.unlockLevel <= after.level) : [];
  const bonus = (id: string) => ACHIEVEMENTS.find((a) => a.id === id)?.rewardCredits ?? 0;
  const total = f.driverShare + missions.reduce((sum, id) => sum + bonus(id), 0);
  const news = [
    ...(up ? [`${icon('up')}${t('levelUp', { n: after.level })}`] : []),
    ...(cars.length ? [`${icon('car')}${t('unlockedCar', { name: cars.map((v) => v.name).join(', ') })}`] : []),
    ...missions.map((id) => `${icon('trophy')}${t('missionDone', { name: missionName(ctx, id)[0] })}${bonus(id) ? ` <b class="g-num">+${esc(ctx.money(bonus(id)))}</b>` : ''}`),
  ];
  return `<section class="g result" data-modal-open="true" role="dialog" aria-modal="true" aria-label="${t('rideDone')}"><div class="result-card"><div class="g-checker"></div>
      <div class="result-in"><div><h2>${t('rideDone')}</h2><p class="note">${esc(f.passengerName)} · ${esc(mainStreet(f.pickupLabel))} → ${esc(mainStreet(f.dropoffLabel))}</p>
      <div class="stars big" role="img" aria-label="${stars}/5">${[1, 2, 3, 4, 5].map((n) => `<span class="${n <= stars ? 'on' : ''}" style="--i:${n}">${icon('star', 40)}</span>`).join('')}</div>
      <p class="earned"><span>${t('youEarned')}</span><b class="g-num" data-count="${total}">${esc(ctx.money(total))}</b></p>
      <div class="xp"><span>${t('level', { n: after.level })}</span><b>+${f.xpEarned} XP</b><div class="load-bar"><i data-from="${up ? 0 : ((before.into / before.need) * 100).toFixed(1)}" data-to="${((after.into / after.need) * 100).toFixed(1)}" style="width:${((after.into / after.need) * 100).toFixed(1)}%"></i></div></div>
      </div><div>
      <div class="sum">${row(t('baseFare'), f.baseFare)}${f.tipBonus ? row(t('tips'), f.tipBonus, '+') : ''}${f.cleanBonus ? row(t('cleanDrive'), f.cleanBonus, '+') : ''}${f.damagePenalty ? row(t('damageFee'), f.damagePenalty, '−') : ''}${row(t('platformFee'), f.platformFee, '−')}${total > f.driverShare ? row(t('missions'), total - f.driverShare, '+') : ''}</div>
      ${news.length ? `<ul class="news">${news.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}
      <button type="button" class="g-btn g-btn-main title-play" data-action="continue-after-fare">${icon('play', 24)}${t('keepDriving')}</button></div></div></div></section>`;
}
