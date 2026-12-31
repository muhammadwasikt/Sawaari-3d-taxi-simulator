/**
 * The film of the start page: 24 pictures a second, 1280x720, in this order. `npm run build` first, then
 *   node scripts/film-shots.mjs <url> <folder> scripts/shots/home.mjs
 *   node scripts/join-home-film.mjs <folder> public/assets/site   (needs ffmpeg, and sharp in TOOLS_DIR)
 */
const chase = () => ({ eye: [0, 2.7, -7.4], aim: [0, 1.15, 5], fov: 52 });
export const SHOTS = {
  newyork: { city: 'metro_central', sec: 2.9, lead: 3, pace: 10.5, at: [464.1, -77.2, -2.073], cam: chase },
  night: { city: 'tokyo_shibuya', time: 'night', weather: 'rain', sec: 2.9, lead: 3, pace: 9, at: [203.4, -440, -0.281], cam: chase },
  tokyo: { city: 'tokyo_shibuya', sec: 2.8, lead: 3, pace: 10, at: [122.1, 307.4, 1.091], cam: chase },
  london: { city: 'london_thames', time: 'sunset', sec: 2.8, lead: 3, pace: 9, at: [-52.2, -354, -2.968], cam: chase },
  // From in front, for from behind nobody knows a rickshaw. When the passenger sits it drives off forwards, so gently
  // that nobody has to hold on
  boards: {
    city: 'cairo_nile', car: 'city_tuk_tuk', sec: 3.9,
    prepare: (e, S) => { S.meet(S.places([38, 5.6]).find((j) => Math.hypot(j.pickupX - 32, j.pickupZ - 34) < 3)); S.fixed = null; },
    from: (e) => /BOARDING/.test(e.jobs.activeJob?.state ?? '') && e.pedestrians.boarding,
    cam: ({ p, h, S, e, t }) => {
      S.fixed ??= [p.x, p.z, h];
      if (e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF' && !e.sceneBusy) { S.hold = false; S.pace = 7; S.gentle = 0.42; }
      const a = (e.carFrame.kerb * 38 * Math.PI) / 180;
      return { fixed: S.fixed, follow: 0.75, eye: [Math.sin(a) * 5.6, 1.5, Math.cos(a) * 5.6], aim: [0, 0.95, 0], fov: 46 };
    },
  },
};
