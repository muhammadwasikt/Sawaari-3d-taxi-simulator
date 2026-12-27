import { limitOnSign, speedIn, usesMiles } from '../game/units';
import { sampleRouteGuidancePoints } from '../game/navigation';
import type { SawariGameEngine } from '../sim/gameEngine';
import type { DispatchOfferView, SteeringMode, TelemetrySnapshot, TurnManeuver } from '../types';
import { icon, type IconName } from './icons';
import { esc, mainStreet, type ScreenContext } from './screens';
import { text, type TextKey } from './strings';

const TURN_ICON: Record<TurnManeuver, IconName> = {
  left: 'turnLeft',
  slight_left: 'bearLeft',
  right: 'turnRight',
  slight_right: 'bearRight',
  uturn: 'uturn',
  roundabout: 'roundabout',
  arrive: 'pin',
  straight: 'straight',
};

const ARC = Math.PI * 1.5 * 62;
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Everything drawn over the road while driving. */
export class Hud {
  private el: Record<string, HTMLElement | null> = {};
  private root: HTMLElement | null = null;
  private shown = '';
  private offerId = '';
  private map: CanvasRenderingContext2D | null = null;

  constructor(private engine: SawariGameEngine, private ctx: () => ScreenContext) {}

  private t = (key: TextKey, values?: Record<string, string | number>): string =>
    esc(text(key, values));

  /** `touch` is the way of steering when there are controls under the fingers. */
  html(touch: SteeringMode | null): string {
    const { t } = this;
    const ctx = this.ctx();
    const miles = usesMiles(ctx.save.selectedCityId);
    const muted = this.engine.sound.isMuted();
    const tool = (action: string, name: IconName, label: string, extra = false) =>
      `<button type="button" class="tool ${extra ? 'extra' : ''}" data-action="${action}" aria-label="${label}" title="${label}" tabindex="-1">${icon(name, 24)}</button>`;
    return `<div class="g hud ${touch ? `with-touch with-${touch}` : ''}">
      <div class="hud-left">
        <div id="hud-trip" class="trip" hidden></div>
        <div id="hud-dispatch-offer" data-testid="dispatch-offer-panel" class="offer" hidden></div>
      </div>
      <div id="hud-emergency-banner" class="alerts" aria-live="polite"></div>
      <div id="hud-stop-caption" class="caption" hidden></div>
      <button type="button" class="skip-scene" data-action="skip-scene" tabindex="-1">${t('skip')}${touch ? '' : ' <kbd>Space</kbd>'}${icon('next', 20)}</button>
      <div class="hud-right">
        <div class="tools">${tool('toggle-touch', 'touch', t('touchToggle'), true)}${tool('cycle-camera', 'camera', t('cameraView'))}${tool('toggle-mute', muted ? 'mute' : 'sound', t(muted ? 'soundOn' : 'soundOff'), true)}${tool('pause-game', 'pause', t('pauseKey'))}</div>
        <canvas id="hud-minimap" width="300" height="300" aria-hidden="true"></canvas>
        <p class="purse"><b id="hud-wallet">${esc(ctx.money(ctx.save.wallet))}</b><span title="${t('priority')}">${icon('star', 15)}<span id="hud-priority">${ctx.save.driverPriority}</span></span></p>
      </div>
      <div class="dash">
        <svg viewBox="0 0 150 150" aria-hidden="true"><g transform="rotate(135 75 75)"><circle cx="75" cy="75" r="62" class="dial" stroke-dasharray="${ARC.toFixed(1)} 999"/>
          <circle cx="75" cy="75" r="62" class="red" stroke-dasharray="${(ARC * 0.14).toFixed(1)} 999" stroke-dashoffset="${(-ARC * 0.86).toFixed(1)}"/>
          <circle cx="75" cy="75" r="62" id="hud-rpm-arc" class="revs" stroke-dasharray="0 999"/></g></svg>
        <div class="speed"><b id="hud-speed" class="g-num">0</b><span>${miles ? 'mph' : 'km/h'}</span></div>
        <b id="hud-limit" class="limit g-num" hidden></b><i id="hud-signal" class="signal" hidden></i>
        <b id="hud-gear" class="gear g-num">N</b>
        <div class="gauges"><span title="Fuel">${icon('fuel', 16)}<i><i id="hud-fuel"></i></i></span><span title="${t('condition')}">${icon('car', 16)}<i><i id="hud-cond"></i></i></span></div>
        <span id="hud-surface" class="surface" hidden></span>
      </div>
    </div>`;
  }

  bind(root: HTMLElement): void {
    this.root = root.querySelector('.hud');
    this.el = {};
    this.shown = '';
    this.offerId = '';
    this.map = root.querySelector<HTMLCanvasElement>('#hud-minimap')?.getContext('2d') ?? null;
    for (const id of ['trip', 'dispatch-offer', 'emergency-banner', 'stop-caption', 'wallet', 'priority', 'rpm-arc', 'speed', 'limit', 'signal', 'gear', 'fuel', 'cond', 'surface']) {
      this.el[id] = root.querySelector(`#hud-${id}`);
    }
  }

  /** Money and priority change without redrawing the controls the player is holding. */
  refreshPurse(): boolean {
    if (!this.root || !this.el.wallet) return false;
    const { save, money } = this.ctx();
    this.el.wallet.textContent = money(save.wallet);
    this.el.priority!.textContent = String(save.driverPriority);
    return true;
  }

  update(t: TelemetrySnapshot): void {
    if (!this.root) return;
    const { el } = this;
    const miles = usesMiles(this.ctx().save.selectedCityId);
    // Writing the same again would have the page laid out once more
    const write = (to: HTMLElement, text: string) => {
      if (to.textContent !== text) to.textContent = text;
    };
    write(el.speed!, String(Math.round(speedIn(Math.abs(t.speedKmh), miles))));
    el.limit!.hidden = !t.road;
    if (t.road) {
      write(el.limit!, String(limitOnSign(t.road.limitKmh, miles)));
      el.limit!.classList.toggle('over', Math.abs(t.speedKmh) > t.road.limitKmh + 4);
    }
    el.signal!.hidden = !t.road?.signal;
    el.signal!.dataset.colour = t.road?.signal ?? '';
    write(el.gear!, t.gear);
    const revs = Math.max(0, Math.min(1, t.rpmNormalized));
    el['rpm-arc']!.setAttribute('stroke-dasharray', `${(revs * ARC).toFixed(1)} 999`);
    this.meter(el.fuel!, t.fuelPercent);
    this.meter(el.cond!, t.conditionPercent);
    const surface = t.surfaceType === 'shoulder' ? 'offRoad' : t.surfaceType === 'wet' ? 'wetRoad' : null;
    el.surface!.hidden = !surface;
    if (surface) el.surface!.innerHTML = this.t(surface);
    this.updateTrip(t);
    this.updateOffer(t.activeJob ? null : t.pendingDispatchOffer, Boolean(t.activeJob));
    this.updateAlerts(t.emergencyStatus);
    this.root.classList.toggle('scene', t.scene);
    this.root.classList.toggle('can-skip', t.skippable);
    document.body.classList.toggle('in-scene', t.scene);
    this.drawMap(t);
  }

  private meter(bar: HTMLElement, percent: number): void {
    const width = `${Math.max(0, Math.min(100, percent)).toFixed(0)}%`;
    if (bar.style.width === width) return;
    bar.style.width = width;
    bar.className = percent < 25 ? 'bad' : percent < 55 ? 'warn' : '';
  }

  private updateTrip(t: TelemetrySnapshot): void {
    const box = this.el.trip!;
    const j = t.activeJob;
    if (!j) {
      if (!box.hidden) box.hidden = true;
      this.shown = '';
      return;
    }
    const { t: say } = this;
    const driving = j.state === 'EN_ROUTE_PICKUP' || j.state === 'EN_ROUTE_DROPOFF';
    const nav = driving ? t.navInstruction : null;
    const toPickup = j.state === 'EN_ROUTE_PICKUP' || j.state === 'BOARDING';
    const metres = nav ? Math.max(0, Math.round(nav.distanceToTurnM / 5) * 5) : 0;
    const left = nav ? nav.remainingDistanceM : t.nearestDistToTargetM;
    const seconds = j.pickedUpAtMs > 0 ? Math.max(0, Math.floor((t.playMs - j.pickedUpAtMs) / 1000)) : null;
    const key = [j.id, j.state, nav?.maneuver, nav?.streetName, metres, nav?.wrongWay, nav?.recalculated, Math.round(left / 5), j.satisfaction, seconds].join();
    if (key === this.shown) return;
    this.shown = key;
    const mood: IconName = j.satisfaction >= 80 ? 'happy' : j.satisfaction >= 55 ? 'fine' : 'angry';
    const phase = say(({ EN_ROUTE_PICKUP: 'pickup', BOARDING: 'boarding', EN_ROUTE_DROPOFF: 'dropoff' } as Record<string, TextKey>)[j.state] ?? 'leaving');
    const far = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
    const turn = nav
      ? `<div class="turn ${nav.wrongWay ? 'wrong' : ''}">${icon(nav.wrongWay ? 'uturn' : TURN_ICON[nav.maneuver], 46)}
          <div>${nav.wrongWay ? `<strong>${say('turnAround')}</strong>` : `<b class="g-num">${nav.maneuver === 'arrive' ? say('arrive') : far(metres)}</b>${nav.recalculated ? `<em>${say('rerouted')}</em>` : ''}<span>${esc(mainStreet(nav.streetName))}</span>`}</div></div>`
      : '';
    box.className = `trip ${toPickup ? 'to-pickup' : ''}`;
    box.innerHTML = `${turn}<div class="ride">
        <span class="mood ${mood}" title="${j.satisfaction}%">${icon(mood, 30)}</span>
        <div class="who"><strong>${esc(j.passengerName)}</strong><b class="g-num">${esc(this.ctx().money(j.baseFare * j.vipMultiplier))}</b>
          <span>${phase} · <bdi>${far(Math.round(left))}${seconds !== null ? ` · ${clock(seconds)}` : ''}</bdi></span><span>${esc(mainStreet(toPickup ? j.pickupLabel : j.dropoffLabel))}</span></div>
        <button type="button" class="tool" data-action="cancel-job" aria-label="${say('cancelRide')}" title="${say('cancelRide')}" tabindex="-1">${icon('close', 20)}</button></div>`;
    box.hidden = false;
  }

  private updateOffer(offer: DispatchOfferView | null, busy: boolean): void {
    const box = this.el['dispatch-offer']!;
    const { t } = this;
    const id = busy ? 'busy' : offer ? offer.job.id : 'looking';
    if (id !== this.offerId) {
      this.offerId = id;
      box.hidden = busy;
      box.classList.toggle('looking', id === 'looking');
      if (id === 'looking') {
        box.innerHTML = `<span>${t('looking')}</span><button type="button" class="g-btn" data-action="refresh-jobs" tabindex="-1">${t('callNow')}</button>`;
      } else if (offer) {
        const j = offer.job;
        const far = j.estimatedDistanceM >= 1000 ? `${(j.estimatedDistanceM / 1000).toFixed(1)} km` : `${Math.round(j.estimatedDistanceM)} m`;
        box.innerHTML = `<div class="offer-bar"><i></i></div><div class="offer-in"><div class="offer-top"><strong>${esc(j.passengerName)}${j.vipMultiplier > 1 ? ' <em>VIP</em>' : ''}</strong><b class="g-num">${esc(this.ctx().money(j.baseFare * j.vipMultiplier))}</b>
            <span>${esc(mainStreet(j.pickupLabel))} → ${esc(mainStreet(j.dropoffLabel))}</span><span class="when">${far}<br><span class="left"></span></span></div>
          <div class="offer-act"><button type="button" class="g-btn" data-action="decline-dispatch" tabindex="-1">${t('decline')}</button>
            <button type="button" class="g-btn g-btn-main" data-action="accept-dispatch" tabindex="-1">${icon('check', 24)}${t('accept')}</button></div></div>`;
        this.engine.sound.playChime('pickup');
      }
    }
    if (!offer || busy) return;
    const left = box.querySelector<HTMLElement>('.left');
    const bar = box.querySelector<HTMLElement>('.offer-bar i');
    if (left) left.textContent = `${offer.secondsRemaining} s`;
    if (bar) bar.style.width = `${Math.round(offer.progressRatio * 100)}%`;
    box.classList.toggle('hurry', offer.secondsRemaining <= 8);
  }

  private updateAlerts(status: TelemetrySnapshot['emergencyStatus']): void {
    const box = this.el['emergency-banner']!;
    const caption = this.el['stop-caption']!;
    const { t } = this;
    const lines: string[] = [];
    // No figure before the car is on its way
    const far = (m: number) => (m > 0 && m < 900 ? ` · ${m} m` : '');
    if (status?.policeStopActive || status?.policeActive) {
      const detail = status.policeStopActive ? '' : far(status.policeDistanceM);
      lines.push(`<p class="police"><i></i><i></i>${t(status.policeStopActive ? 'policeStop' : 'policeChase')} · ${esc(this.ctx().money(status.fineAmount))}${detail}</p>`);
    }
    if (status?.ambulanceActive) lines.push(`<p>${t('ambulance')}${far(status.ambulanceDistanceM)}</p>`);
    const html = lines.join('');
    if (box.dataset.html !== html) {
      box.dataset.html = html;
      box.innerHTML = html;
      // The hint has the same place and waits until the alert is over
      document.body.classList.toggle('stage-busy', html !== '');
    }
    const line = status?.policeStopActive ? status.policeStopCaption : undefined;
    const words = line ? text(line as TextKey, { price: this.ctx().money(status!.fineAmount) }) : '';
    if (caption.textContent !== words) caption.textContent = words;
    caption.hidden = !words;
    caption.classList.toggle('big', line === 'fineIs');
    document.body.classList.toggle('speaking', words !== '');
  }

  private streetsOf: unknown = null;
  private streets: { way: Path2D; box: number[]; width: number }[] = [];

  private drawMap(t: TelemetrySnapshot): void {
    const c = this.map;
    if (!c) return;
    const size = c.canvas.width;
    const { city, graph } = this.engine.getCityContext();
    const scale = 1.05;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, size, size);
    c.save();
    c.beginPath();
    c.arc(size / 2, size / 2, size / 2 - 5, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = 'rgb(17 21 27 / 0.9)';
    c.fillRect(0, 0, size, size);
    // The map turns with the taxi, so ahead is always up
    c.translate(size / 2, size * 0.6);
    c.rotate(t.playerHeadingRad + Math.PI);
    c.scale(scale, scale);
    c.translate(-t.playerX, -t.playerZ);
    c.lineJoin = c.lineCap = 'round';
    const line = (points: ArrayLike<number>) => {
      c.beginPath();
      for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
      c.stroke();
    };
    c.strokeStyle = '#59616e';
    if (this.streetsOf !== graph) {
      this.streetsOf = graph;
      this.streets = graph.segments.flatMap((seg) => {
        const points = graph.paths.get(seg.id)?.points;
        if (!points) return [];
        const way = new Path2D();
        const box = [Infinity, -Infinity, Infinity, -Infinity];
        for (let i = 0; i < points.length; i += 2) {
          way.lineTo(points[i], points[i + 1]);
          box[0] = Math.min(box[0], points[i]);
          box[1] = Math.max(box[1], points[i]);
          box[2] = Math.min(box[2], points[i + 1]);
          box[3] = Math.max(box[3], points[i + 1]);
        }
        return [{ way, box, width: Math.max(5, seg.width) }];
      });
    }
    const reachM = size / scale;
    for (const { way, box, width } of this.streets) {
      if (box[0] - reachM > t.playerX || box[1] + reachM < t.playerX || box[2] - reachM > t.playerZ || box[3] + reachM < t.playerZ) continue;
      c.lineWidth = width;
      c.stroke(way);
    }
    const j = t.activeJob;
    const toPickup = j?.state === 'EN_ROUTE_PICKUP' || j?.state === 'BOARDING';
    const colour = toPickup ? '#4fd6a0' : '#ffb21a';
    const route = t.activeRouteNodeIds.length > 1 ? t.activeRouteNodeIds : (j?.routeNodeIds ?? []);
    if (j && route.length > 1) {
      const points = sampleRouteGuidancePoints({
        graph,
        routeNodeIds: route,
        drivingSide: city.drivingSide,
        playerX: t.playerX,
        playerZ: t.playerZ,
        flowPhaseM: 0,
        spacingM: 9,
        maxArrows: 60,
      });
      c.strokeStyle = colour;
      c.lineWidth = 6;
      line([t.playerX, t.playerZ, ...points.flatMap((p) => [p.x, p.z])]);
    }
    c.fillStyle = '#c3c9d2';
    for (const car of this.engine.getTrafficPositions()) c.fillRect(car.x - 2.5, car.z - 2.5, 5, 5);
    if (j) {
      // Keep the goal visible at the rim when it is further away
      const [x, z] = toPickup ? [j.pickupX, j.pickupZ] : [j.dropoffX, j.dropoffZ];
      const [dx, dz] = [x - t.playerX, z - t.playerZ];
      const reach = (size * 0.36) / scale;
      const k = Math.min(1, reach / (Math.hypot(dx, dz) || 1));
      c.fillStyle = colour;
      c.strokeStyle = '#11151b';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(t.playerX + dx * k, t.playerZ + dz * k, 9, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    c.restore();
    c.setTransform(1, 0, 0, 1, size / 2, size * 0.6);
    c.fillStyle = '#fff';
    c.strokeStyle = '#11151b';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(0, -17);
    c.lineTo(12, 13);
    c.lineTo(0, 7);
    c.lineTo(-12, 13);
    c.closePath();
    c.stroke();
    c.fill();
  }
}
