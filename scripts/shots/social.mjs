/**
 * The two films for social media, 30 pictures a second: wide (SIZE=1920x1080) and upright (SIZE=1080x1920), both with
 * SOUND=1 and DENSE=2 (wide) or 3 (upright). The cameras know which of the two they film. `up` in the length is for the upright one.
 *   node scripts/film-shots.mjs <url> <folder> scripts/shots/social.mjs
 * What is made of them stands in promo-video/src/SawariSocial.tsx.
 */
const upright = (() => { const [w, h] = (globalThis.process?.env.SIZE ?? '1920x1080').split('x').map(Number); return h > w; })();
const sec = (wide, up) => (upright ? up : wide);

/** Before the car, low, on the side of the pavement. */
const front = ({ t, mid, wide }) => ({ eye: [-mid * (wide ? 1.75 : 1.35), 0.72 + t * 0.09, (wide ? 5.6 : 6.4) - t * 0.25], aim: [0, wide ? 0.85 : 1.35, 0], fov: wide ? 40 : 56 });
const chase = ({ t, wide }) => ({ eye: [0, (wide ? 2.5 : 2.9) + t * 0.12, wide ? -6.6 : -7.6], aim: [0, wide ? 1.2 : 1.9, 5], fov: wide ? 54 : 68 });
/** Beside the front wheel, close to the road. */
const wheel = ({ t, mid, wide }) => ({ eye: [mid * (wide ? 2.7 : 2.9), 0.55, 0.2 + t * 0.5], aim: [mid * 0.5, 0.62, wide ? 1.0 : 1.2], fov: wide ? 50 : 72 });
/** A place that was chosen by eye, among those with a free view. */
const near = (x, z, view) => `(e, S) => { const all = S.places([${view}]); const j = ${x === null ? `all[${z}]` : `all.sort((a, b) => Math.hypot(a.pickupX - ${x}, a.pickupZ - ${z}) - Math.hypot(b.pickupX - ${x}, b.pickupZ - ${z}))[0]`}; S.meet(j); return [j.pickupX, j.pickupZ].map(Math.round).join(); }`;
const boarding = (e) => /BOARDING/.test(e.jobs.activeJob?.state ?? '') && e.pedestrians.boarding;
/** From behind and beside, where the door opens. */
const door = ({ p, h, S, e, wide }) => {
  S.fixed ??= [p.x, p.z, h];
  const a = (e.carFrame.kerb * (wide ? 128 : 138) * Math.PI) / 180;
  const d = wide ? 5 : 5.4;
  return { fixed: S.fixed, follow: 0.4, eye: [Math.sin(a) * d, 1.55, Math.cos(a) * d], aim: [e.carFrame.kerb * 0.5, wide ? 0.85 : 1.15, wide ? -0.4 : 0.1], fov: wide ? 42 : 58 };
};
const beforeRickshaw = ({ p, h, S, e, wide }) => {
  S.fixed ??= [p.x, p.z, h];
  if (e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF' && !e.sceneBusy) { S.hold = false; S.pace = 7; S.gentle = 0.42; }
  const a = (e.carFrame.kerb * 38 * Math.PI) / 180;
  const d = wide ? 5.6 : 6.4;
  return { fixed: S.fixed, follow: wide ? 0.75 : 0.9, eye: [Math.sin(a) * d, 1.5, Math.cos(a) * d], aim: [0, wide ? 0.95 : 1.3, 0], fov: wide ? 44 : 60 };
};
const own = ({ wide }) => ({ wider: wide ? 1 : 1.45 });
/** At the front window on the side of the pavement: an upright picture holds the person outside and the driver one behind the other. */
const atWindow = `({ t, wide, e }) => (wide ? { wider: 1 } : { eye: [e.carFrame.kerb * 0.95, 1.72, 3.3 - t * 0.06], aim: [e.carFrame.kerb * 0.54, 1.32, 0], fov: 62 })`;
const quiet = { traffic: 0.6 };

export const SHOTS = {
  hook: { traffic: 0.25, city: 'tokyo_shibuya', time: 'night', weather: 'rain', car: 'modern_taxi', at: [203.4, -440, -0.281], pace: 9, lead: 3, sec: sec(3, 2.6), cam: front },
  // The same on a dry road, without the glare of the wet one: for the portals
  neon: { traffic: 0.35, city: 'tokyo_shibuya', time: 'night', car: 'modern_taxi', at: [203.4, -440, -0.281], pace: 8, lead: 3, sec: sec(3, 3), cam: front },
  newyork: { city: 'metro_central', at: [464.1, -77.2, -2.073], pace: 11, lead: 3, sec: sec(2.6, 2), cam: chase },
  london: { city: 'london_thames', time: 'day', at: [-52.2, -354, -2.968], pace: 9, lead: 3.4, sec: sec(2.6, 2), cam: chase },
  cairo: { ...quiet, city: 'cairo_nile', car: 'city_tuk_tuk', at: [-17.5, 313.3, -1.825], pace: 9, lead: 3, sec: sec(2.6, 2), cam: front },
  // The game's own card, as the player sees it
  offer: { city: 'metro_central', car: 'classic_sedan', hud: true, at: [7.1, 476.6, 2.638], pace: 8, sec: sec(3.6, 3), prepare: (e) => { 
      // The passenger of the next two shots is a man: an offer with a man's name
      for (let n = 0; n < 60 && !/^(Marcus|Liam|Mateo|Noah|Andre|Kevin|Omar|Daniel)/.test(e.jobs.pendingDispatchOffer?.passengerName ?? ''); n++) {
        if (e.jobs.pendingDispatchOffer) e.declineDispatchOffer();
        e.jobs.scheduleNextAutoOffer(e.playMs, 10);
        for (let i = 0; i < 6; i++) window.__step(false, 0);
      }
      return e.jobs.pendingDispatchOffer?.passengerName;
    }, from: (e) => e.jobs.pendingDispatchOffer, events: { 1.5: (e) => e.acceptDispatchOffer() } },
  boarding: { ...quiet, city: 'metro_central', car: 'classic_sedan', sec: sec(5, 4), prepare: near(-65, -192, '128, 5'), from: boarding, cam: door },
  inside: { city: 'tokyo_shibuya', time: 'sunset', settings: { cameraMode: 'inside' }, settle: 7000, at: [122.1, 307.4, 1.091], pace: 9, lead: 2.5, sec: sec(3.2, 2.4), cam: own },
  wheel: { ...quiet, city: 'metro_central', car: 'gt_sport_coupe', at: [464.1, -77.2, -2.073], pace: 12, lead: 3, sec: sec(2.4, 1.8), cam: wheel },
  paying: {
    ...quiet, city: 'metro_central', car: 'classic_sedan', sec: sec(3.6, 3.2),
    prepare: `async (e, S) => { const said = (${near(142, -163, '-40, 5')})(e, S); for (let i = 0; i < 1500 && e.jobs.activeJob?.state !== 'EN_ROUTE_DROPOFF'; i++) window.__step(false, 0, 1 / 30, (k) => Object.assign(k, { throttle: 0, brake: 0, handbrake: true })); for (let i = 0; i < 20; i++) window.__step(false, 0); window.__sawariTestWarp(); return said; }`,
    from: (e) => e.pedestrians.alighting?.timeline.is('window'), cam: atWindow,
  },
  garage: {
    title: true, city: 'metro_central', sec: sec(4.2, 3.2),
    prepare: (e) => { document.querySelector('[data-open-modal=garage]').click(); return new Promise((r) => setTimeout(r, 6000)).then(() => { const s = e.showroom; s.free = null; s.wanted.yaw = 0.7; for (let i = 0; i < 60; i++) window.__step(false, 0, 1 / 30); }); },
    events: {
      ...Object.fromEntries(Array.from({ length: 130 }, (_, i) => [(i / 30).toFixed(3), (e) => { const s = e.showroom; s.wanted.yaw += 0.008; s.idle = 0; s.free = null; }])),
      0.9: () => window.__sawariUi.garage.step(1), 1.8: () => window.__sawariUi.garage.step(1), 2.7: () => window.__sawariUi.garage.step(5),
    },
  },
  rickshaw: { city: 'cairo_nile', car: 'city_tuk_tuk', sec: sec(4.2, 3.4), prepare: near(32, 34, '38, 5.6'), from: boarding, cam: beforeRickshaw },
  medics: {
    ...quiet, city: 'london_thames', car: 'classic_sedan', sec: sec(2.4, 1.8), settle: 5000,
    prepare: (e) => {
      window.__run(1);
      const P = e.playerModel.root.position;
      const h = e.getPlayerHeadingRad();
      const w = e.pedestrians.walkers[0];
      const q = w.path.poseAt(w.along);
      [w.worldX, w.worldZ] = [P.x + Math.sin(h) * 5, P.z + Math.cos(h) * 5];
      [w.knockOffsetX, w.knockOffsetZ] = [w.worldX - q.x, w.worldZ - q.z];
      w.fallTimer = w.hitCooldown = 3;
      e.handlePedestrianAccidentResponse(0, w.worldX, w.worldZ, P.x, P.z, h);
    },
    from: (e) => e.emergency.rescue?.timeline.is('lift'), cam: own,
  },
  police: null,
  night: { city: 'metro_central', time: 'night', weather: 'rain', car: 'gt_sport_coupe', at: [7.1, 476.6, 2.638], pace: 11, lead: 3, sec: sec(3.2, 2.6), cam: chase },
};
SHOTS.police = { ...SHOTS.medics, sec: sec(3, 2.6), from: (e) => e.emergency.stop?.timeline.is('say'), cam: ({ t, wide, e }) => (wide ? { wider: 1 } : { eye: [-e.carFrame.kerb * 0.35, 1.8, 4.1 - t * 0.06], aim: [-e.carFrame.kerb * 1.05, 1.4, 0], fov: 60 }) };
