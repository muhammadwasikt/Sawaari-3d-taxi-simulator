import { drivesIn, RICKSHAW_CITY } from '../game/homeCity';
import { asset } from '../config/paths';
import { PAINT_SWATCHES, PRISTINE_DAMAGE, VEHICLE_CATALOG } from '../constants';
import { calculateRepairCost, calculateUpgradeCost, repairVehicleInSave, upgradeVehicleInSave } from '../game/economy';
import { buyVehicle, driveVehicle, paintVehicle, TOP_SPEED_MAX, vehicleStats, vehicleStatus, type VehicleStats } from '../game/garage';
import type { SawariGameEngine } from '../sim/gameEngine';
import type { DamageState, PlayerSaveData, VehicleSpec, VehicleUpgrades } from '../types';
import { icon } from './icons';
import { text, type TextKey } from './strings';
import { stageRect, toStage } from './viewport';

type Tab = 'stats' | 'upgrades' | 'paint' | 'repair';
const UPGRADES: (keyof VehicleUpgrades)[] = ['engine', 'handling', 'armor'];

export interface GarageHost {
  engine: SawariGameEngine;
  getSave(): PlayerSaveData;
  /** Stores the save and hands it to every other part of the game. */
  commit(save: PlayerSaveData): void;
  money(credits: number): string;
  toast(message: string): void;
  /** Opens a city, with the vehicle that the save names. */
  goTo(cityId: string): void;
  close(): void;
}

/**
 * The showroom screen. It owns its part of the page and stays in place while the
 * rest of the interface redraws, so the car, the scroll position and the focus are kept.
 */
export class GarageView {
  private el: HTMLElement | null = null;
  private viewed: VehicleSpec = VEHICLE_CATALOG[0];
  private tab: Tab = 'stats';
  private paint: string | null = null;
  private asking = false;
  private resize: ResizeObserver | null = null;

  constructor(private host: GarageHost) {}

  get isOpen(): boolean {
    return this.el !== null;
  }

  open(): void {
    if (this.el) return;
    const save = this.host.getSave();
    this.viewed = VEHICLE_CATALOG.find((v) => v.id === save.selectedVehicleId) ?? VEHICLE_CATALOG[0];
    this.tab = 'stats';
    this.paint = null;
    this.asking = false;
    this.el = document.createElement('section');
    // Its panels come in once, not again with every car one looks at
    this.el.className = 'g gar fresh';
    const el = this.el;
    window.setTimeout(() => el.classList.remove('fresh'), 600);
    this.el.dataset.modalOpen = 'true';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', this.t('garage'));
    document.getElementById('ui-root')!.after(this.el);
    this.el.addEventListener('click', this.onClick);
    this.el.addEventListener('submit', this.onSubmit);
    window.addEventListener('keydown', this.onKey, true);
    this.host.engine.setGaragePreviewMode(true);
    this.render();
    this.resize = new ResizeObserver(() => this.fitStage());
    this.resize.observe(this.el);
    // Opened before the game is ready: the dark room at once, the car when it comes
    if (!this.host.engine.getShowroom()) {
      this.el.classList.add('waiting');
      this.el.dataset.wait = text('loadCar');
    }
    this.showCar(1);
    this.el.querySelector<HTMLElement>('[data-g="close"]')?.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.el) return;
    window.removeEventListener('keydown', this.onKey, true);
    this.resize?.disconnect();
    this.el.remove();
    this.el = null;
    this.host.engine.setGaragePreviewMode(false);
  }

  private t = (key: TextKey, values?: Record<string, string | number>): string => esc(text(key, values));

  private look(): { paintHex: string; plateText: string; damage: DamageState } {
    const owned = this.host.getSave().ownedVehicles[this.viewed.id];
    return {
      paintHex: this.paint ?? owned?.paintHex ?? this.viewed.defaultPaintHex,
      plateText: this.host.engine.getPlateText(),
      damage: owned?.damage ?? PRISTINE_DAMAGE,
    };
  }

  /** There is a car to show now. */
  refresh(): void {
    this.fitStage();
    this.showCar(1);
    this.el?.classList.remove('waiting');
  }

  private showCar(side: number): void {
    void this.host.engine.getShowroom()?.show(this.viewed, this.look(), side);
  }

  private view(spec: VehicleSpec, side: number): void {
    if (spec === this.viewed) return;
    this.viewed = spec;
    this.paint = null;
    this.asking = false;
    if (!this.host.getSave().ownedVehicles[spec.id]) this.tab = 'stats';
    this.host.engine.sound.playChime('click');
    this.render();
    this.showCar(side);
    this.el?.querySelector('.gar-strip [aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }

  private step(by: number): void {
    const i = VEHICLE_CATALOG.indexOf(this.viewed);
    this.view(VEHICLE_CATALOG[(i + by + VEHICLE_CATALOG.length) % VEHICLE_CATALOG.length], by);
  }

  // ---- Actions -------------------------------------------------------------

  private onKey = (e: KeyboardEvent): void => {
    const inStrip = (e.target as HTMLElement).closest?.('.gar-tabs');
    if (e.code === 'Escape') {
      if (this.asking) {
        this.asking = false;
        this.render();
      } else this.host.close();
    } else if (!this.asking && !inStrip && e.code === 'ArrowLeft') this.step(-1);
    else if (!this.asking && !inStrip && e.code === 'ArrowRight') this.step(1);
    else {
      // Let buttons work, but keep driving keys away from the game behind
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  private onSubmit = (e: Event): void => {
    e.preventDefault();
    if (!this.asking) return;
    this.asking = false;
    const result = buyVehicle(this.host.getSave(), this.viewed);
    if (result.ok) {
      this.host.commit(result.updated);
      this.host.engine.sound.playPurchase();
      this.host.engine.getShowroom()?.celebrate();
      this.host.toast(text('bought', { name: this.viewed.name }));
    }
    this.render();
  };

  private onClick = (e: Event): void => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-g]');
    if (!target || (target as HTMLButtonElement).disabled) return;
    const { g: action, value } = target.dataset;
    const save = this.host.getSave();
    const { engine } = this.host;
    const say = (key: TextKey, values?: Record<string, string | number>) => this.host.toast(text(key, values));

    if (action === 'close') this.host.close();
    else if (action === 'prev') this.step(-1);
    else if (action === 'next') this.step(1);
    else if (action === 'view') {
      const spec = VEHICLE_CATALOG.find((v) => v.id === value)!;
      this.view(spec, Math.sign(VEHICLE_CATALOG.indexOf(spec) - VEHICLE_CATALOG.indexOf(this.viewed)) || 1);
    } else if (action === 'tab') {
      this.tab = value as Tab;
      if (this.paint) {
        this.paint = null;
        engine.getShowroom()?.setPaint(this.look().paintHex);
      }
      engine.sound.playChime('click');
      this.render();
    } else if (action === 'ask-buy') {
      this.asking = true;
      this.render();
      this.el?.querySelector<HTMLElement>('.gar-ask [data-g="cancel"]')?.focus();
    } else if (action === 'cancel') {
      this.asking = false;
      this.render();
    } else if (action === 'go-cairo') {
      const result = driveVehicle(save, this.viewed, engine.isRideActive());
      if (!result.ok) return say('rideActive');
      this.host.commit(result.updated);
      this.host.goTo(RICKSHAW_CITY);
    } else if (action === 'drive') {
      const result = driveVehicle(save, this.viewed, engine.isRideActive());
      if (result.ok) {
        this.host.commit(result.updated);
        engine.refreshPlayerAppearance(result.updated);
        engine.sound.playChime('pickup');
        engine.getShowroom()?.celebrate();
        say('nowDriving', { name: this.viewed.name });
      } else if (result.reason === 'in_ride') say('rideActive');
      this.render();
    } else if (action === 'swatch') {
      this.paint = value!;
      engine.getShowroom()?.setPaint(value!);
      this.render();
    } else if (action === 'apply-paint' && this.paint) {
      const result = paintVehicle(save, this.viewed, this.paint);
      if (!result.ok) return;
      this.paint = null;
      this.host.commit(result.updated);
      engine.refreshPlayerAppearance(result.updated);
      engine.sound.playChime('pickup');
      say('painted');
      this.render();
    } else if (action === 'upgrade') {
      const part = value as keyof VehicleUpgrades;
      const result = upgradeVehicleInSave(save, this.viewed, part);
      if (!result.ok) return;
      this.host.commit(result.updated);
      engine.refreshPlayerAppearance(result.updated);
      engine.sound.playPurchase();
      engine.getShowroom()?.celebrate();
      say('upgraded', { part: text(part) });
      this.render();
    } else if (action === 'repair') {
      const result = repairVehicleInSave(save, this.viewed);
      if (!result.ok) return;
      this.host.commit(result.updated);
      engine.refreshPlayerAppearance(result.updated);
      engine.getShowroom()?.setDamage(PRISTINE_DAMAGE);
      engine.getShowroom()?.celebrate();
      engine.sound.playPurchase();
      say('repaired');
      this.render();
    }
  };

  // ---- Drawing ---------------------------------------------------------------

  private render(): void {
    if (!this.el) return;
    const save = this.host.getSave();
    const spec = this.viewed;
    const status = vehicleStatus(save, spec);
    const owned = save.ownedVehicles[spec.id];
    const { t } = this;
    const money = (n: number) => esc(this.host.money(n));
    const scroll = this.el.querySelector('.gar-strip')?.scrollLeft ?? 0;
    const focus = (document.activeElement as HTMLElement | null)?.dataset;
    const focused = focus?.g ? `[data-g="${focus.g}"]${focus.value ? `[data-value="${focus.value}"]` : ''}` : '';

    // Rickshaws stay in their city; it is said beside the price as well
    const local = !drivesIn(spec.id, '');
    const here = drivesIn(spec.id, save.selectedCityId);
    const tag =
      status.kind === 'active' ? `${icon('check', 18)}${t('driving')}`
      : status.kind === 'owned' ? `${icon('key', 18)}${t('owned')}`
      : status.kind === 'locked' ? `${icon('lock', 18)}${t('lockedAt', { n: status.level })}`
      : money(spec.price);
    const action =
      status.kind === 'active' ? `<div class="status">${icon('check')}${t('driving')}</div>`
      : status.kind === 'owned' && !here ? `<button type="button" class="g-btn g-btn-main" data-g="go-cairo">${icon('pin', 24)}${t('goCairo')}</button>`
      : status.kind === 'owned' ? `<button type="button" class="g-btn g-btn-main" data-g="drive">${icon('key', 24)}${t('driveThis')}</button>`
      : status.kind === 'locked' ? `<div class="status">${icon('lock')}${t('lockedAt', { n: status.level })}</div>`
      : status.kind === 'short' ? `<div class="status short">${icon('wallet')}${t('missing', { price: this.host.money(status.missing) })}</div>`
      : `<button type="button" class="g-btn g-btn-main" data-g="ask-buy">${icon('cart', 24)}${t('buyFor', { price: this.host.money(spec.price) })}</button>`;

    const tabs: Tab[] = owned ? ['stats', 'upgrades', 'paint', 'repair'] : ['stats'];
    this.el.innerHTML = `
      <header class="gar-top">
        <button type="button" class="g-btn g-icon-btn" data-g="close" aria-label="${t('back')}">${icon('back', 24)}</button>
        <h2>${t('garage')}</h2>
        <span class="g-chip">${icon('star', 18)}${t('level', { n: save.level })}</span>
        <span class="g-chip">${icon('wallet', 18)}<span data-wallet>${money(save.wallet)}</span></span>
      </header>
      <div class="gar-stage" title="${t('dragHint')}">
        <button type="button" class="g-btn g-icon-btn gar-arrow gar-prev" data-g="prev" aria-label="${t('prevCar')}">${icon('back', 26)}</button>
        <button type="button" class="g-btn g-icon-btn gar-arrow gar-next" data-g="next" aria-label="${t('nextCar')}">${icon('next', 26)}</button>
        <div class="gar-name" aria-live="polite"><span class="gar-tag">${tag}${local ? `<span class="gar-local">${icon('pin', 16)}${t('cairoOnly')}</span>` : ''}</span><h3>${esc(spec.name)}</h3><p>${esc(spec.description)}</p></div>
      </div>
      <div class="gar-side">
        <div class="gar-tabs" role="tablist">${tabs
          .map((id) => `<button type="button" role="tab" data-g="tab" data-value="${id}" aria-selected="${id === this.tab}">${t(id)}</button>`)
          .join('')}</div>
        <div class="gar-panel" role="tabpanel">${this.renderPanel(save, money)}</div>
      </div>
      <footer class="gar-foot">
        <div class="gar-strip">${VEHICLE_CATALOG.map((v) => {
          const s = vehicleStatus(save, v).kind;
          const mine = s === 'active' || s === 'owned';
          return `<button type="button" data-g="view" data-value="${v.id}" class="${s === 'locked' ? 'locked' : mine ? 'mine' : ''}" aria-current="${v === spec}" aria-label="${esc(v.name)}">
            <img src="${asset(`assets/ui/cars/${v.id}.webp`)}" alt="" width="264" height="168" draggable="false">
            <span>${mine ? icon('check', 16) : s === 'locked' ? `${icon('lock', 15)}${v.unlockLevel}` : money(v.price)}</span></button>`;
        }).join('')}</div>
        <div class="gar-act">${action}</div>
      </footer>
      ${this.asking && status.kind === 'buyable'
        ? `<div class="gar-ask"><form><div class="g-checker"></div><div class="in">
            <h3>${t('confirmBuy', { name: spec.name })}</h3>${local ? `<p class="note">${icon('pin', 18)} ${t('cairoOnlyBuy')}</p>` : ''}
            <dl><dt>${t('walletNow')}</dt><dd>${money(save.wallet)}</dd><dt>${t('price')}</dt><dd>− ${money(spec.price)}</dd>
              <dt>${t('walletAfter')}</dt><dd class="total">${money(status.balanceAfter)}</dd></dl>
            <div class="row"><button type="button" class="g-btn" data-g="cancel">${t('cancel')}</button>
              <button type="submit" class="g-btn g-btn-main">${t('buy')}</button></div></div></form></div>`
        : ''}`;
    this.el.querySelector('.gar-strip')!.scrollLeft = scroll;
    if (focused) this.el.querySelector<HTMLElement>(focused)?.focus({ preventScroll: true });
    this.bindStage();
    this.fitStage();
  }

  private renderPanel(save: PlayerSaveData, money: (n: number) => string): string {
    const { t, viewed: spec } = this;
    const owned = save.ownedVehicles[spec.id];
    if (this.tab === 'upgrades' && owned) {
      const now = vehicleStats(spec, owned.upgrades);
      return UPGRADES.map((part) => {
        const level = owned.upgrades[part];
        if (level >= 3) {
          return `<div class="gar-up"><h4>${t(part)}</h4><span class="note">${t('maxed')}</span><button type="button" class="g-btn" disabled>${icon('check')}</button></div>`;
        }
        const next = vehicleStats(spec, { ...owned.upgrades, [part]: level + 1 });
        const gains = (['speed', 'acceleration', 'handling', 'strength'] as const)
          .filter((k) => next[k] > now[k])
          .map((k) => `${t(k)} <bdi>+${next[k] - now[k]}${k === 'speed' ? ' km/h' : ''}</bdi>`);
        const cost = calculateUpgradeCost(part, level, spec);
        const short = cost - save.wallet;
        return `<div class="gar-up"><h4>${t(part)}</h4><span><span class="note stage-note">${t('stage', { n: level })}<br></span><span class="gain">${gains.join('<br>')}</span></span>
          <button type="button" class="g-btn ${short > 0 ? '' : 'g-btn-main'}" data-g="upgrade" data-value="${part}" ${short > 0 ? 'disabled' : ''}>${
            short > 0 ? t('missing', { price: this.host.money(short) }) : t('upgradeFor', { price: this.host.money(cost) })
          }</button></div>`;
      }).join('');
    }
    if (this.tab === 'paint' && owned) {
      const chosen = this.paint ?? owned.paintHex;
      return `<p class="note gar-paint-note">${t('paintFree')}${spec.vehicleClass === 'tuk_tuk' ? ` ${t('rickshawLooks')}` : ''}</p><div class="gar-paints">${PAINT_SWATCHES.map(
        (s) => `<button type="button" data-g="swatch" data-value="${s.hex}" aria-pressed="${s.hex === chosen}" aria-label="${esc(s.name)}" title="${esc(s.name)}" style="background:${s.hex}">${
          s.hex === owned.paintHex ? icon('check', 24) : ''
        }</button>`
      ).join('')}</div>
      <button type="button" class="g-btn g-btn-main" data-g="apply-paint" ${this.paint && this.paint !== owned.paintHex ? '' : 'disabled'}>${icon('paint')}${t('applyPaint')}</button>`;
    }
    if (this.tab === 'repair' && owned) {
      const cost = calculateRepairCost(owned.damage, spec);
      const short = cost - save.wallet;
      const zones = (['front', 'rear', 'left', 'right', 'windshield'] as const)
        .map((zone) => this.bar(t(zone), `${Math.round(100 - owned.damage[zone])}%`, 100 - owned.damage[zone], 100 - owned.damage[zone], 100))
        .join('');
      return `${this.bar(t('condition'), `${owned.damage.overallCondition}%`, owned.damage.overallCondition, owned.damage.overallCondition, 100)}<div class="gar-zones">${zones}</div>
        ${cost === 0 ? `<p class="note">${t('noDamage')}</p>` : `<button type="button" class="g-btn g-btn-main" data-g="repair" ${short > 0 ? 'disabled' : ''}>${icon('wrench')}${
          short > 0 ? t('missing', { price: this.host.money(short) }) : t('repairFor', { price: this.host.money(cost) })
        }</button>`}`;
    }
    const current = VEHICLE_CATALOG.find((v) => v.id === save.selectedVehicleId) ?? VEHICLE_CATALOG[0];
    const mine = vehicleStats(current, save.ownedVehicles[current.id]?.upgrades);
    const stats = vehicleStats(spec, owned?.upgrades);
    const row = (key: keyof VehicleStats & TextKey, max: number, unit = '') => {
      const diff = stats[key] - mine[key];
      const mark = diff === 0 ? '' : ` <span class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '+' : '−'}${Math.abs(diff)}</span>`;
      return this.bar(t(key), `${stats[key]}${unit}${mark}`, stats[key], mine[key], max);
    };
    return `${row('speed', TOP_SPEED_MAX, ' km/h')}${row('acceleration', 100)}${row('handling', 100)}${row('braking', 100)}${row('strength', 100)}
      <div class="gar-facts"><div>${icon('seat')}${t('seats')} <b>${stats.seats}</b></div><div>${icon('coin')}${t('fareBonus')} <b>×${stats.fare.toFixed(2)}</b></div></div>
      ${current === spec ? '' : `<p class="note versus">${t('versus', { name: current.name })}</p>`}`;
  }

  /** One labelled bar. The part gained or lost against `compare` gets its own colour. */
  private bar(label: string, value: string, amount: number, compare: number, max: number): string {
    const pc = (n: number) => `${Math.max(0, Math.min(100, (n / max) * 100)).toFixed(1)}%`;
    const layers =
      amount > compare ? `<i class="up" style="width:${pc(amount)}"></i><i style="width:${pc(compare)}"></i>`
      : amount < compare ? `<i class="down" style="width:${pc(compare)}"></i><i style="width:${pc(amount)}"></i>`
      : `<i style="width:${pc(amount)}"></i>`;
    return `<div class="gar-stat"><span>${label}</span><b class="g-num">${value}</b><div class="gar-bar">${layers}</div></div>`;
  }

  // ---- Turning and zooming the car -------------------------------------------

  private fitStage(): void {
    const stageEl = this.el?.querySelector('.gar-stage');
    const headEl = this.el?.querySelector('.gar-top');
    if (!stageEl || !headEl) return;
    const stage = stageRect(stageEl);
    const head = stageRect(headEl);
    const y = head.bottom;
    const nameEl = this.el?.querySelector('.gar-name');
    const floor = nameEl ? stageRect(nameEl).top : stage.bottom;
    this.host.engine.getShowroom()?.setFreeArea({ x: stage.left, y, width: stage.width, height: Math.max(80, floor - y - stage.height * 0.05) });
  }

  private bindStage(): void {
    const stage = this.el!.querySelector<HTMLElement>('.gar-stage')!;
    const room = () => this.host.engine.getShowroom();
    const held = new Map<number, { x: number; y: number }>();
    const spread = () => {
      const [a, b] = [...held.values()];
      return Math.hypot(a.x - b.x, a.y - b.y) || 1;
    };
    stage.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      held.set(e.pointerId, toStage(e.clientX, e.clientY));
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      const last = held.get(e.pointerId);
      if (!last) return;
      const before = held.size === 2 ? spread() : 0;
      const now = toStage(e.clientX, e.clientY);
      held.set(e.pointerId, now);
      if (held.size === 2) room()?.zoom(before / spread());
      else room()?.rotate(now.x - last.x, now.y - last.y);
    });
    const release = (e: PointerEvent) => held.delete(e.pointerId);
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      room()?.zoom(Math.exp(Math.sign(e.deltaY) * 0.09));
    }, { passive: false });
  }
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
