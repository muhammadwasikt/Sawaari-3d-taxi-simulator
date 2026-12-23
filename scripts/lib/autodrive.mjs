/** Runs in the page: a driver who follows the arrows on the road, and a clock that only moves with `__step`. */
export function autodrive() {
  const e = window.__sawariEngine;
  e.renderer.setAnimationLoop(null);
  e.stopSoftwareGlLoop?.();
  e.startSoftwareGlLoop = () => {};
  let now = performance.now();
  performance.now = () => now;
  let points = [];
  let n = 0;
  window.__drive = (pace) => {
    const j = e.jobs.activeJob;
    if (!j || !/EN_ROUTE/.test(j.state)) return;
    const pick = j.state === 'EN_ROUTE_PICKUP';
    const [tx, tz] = pick ? [j.pickupX, j.pickupZ] : [j.dropoffX, j.dropoffZ];
    const [x, z, h] = [e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad()];
    const m = e.pedestrians.routeArrowMesh;
    const a = m.instanceMatrix.array;
    if (m.visible) for (let i = 0; i < Math.min(5, m.count); i++) points.push([a[i * 16 + 12], a[i * 16 + 14], n]);
    points = points.filter((q) => n - q[2] < 260);
    const v = e.speedKmh / 3.6;
    const look = 4.5 + v * 0.42;
    let [gx, gz, best] = [tx, tz, 1e9];
    for (const q of points) {
      const [dx, dz] = [q[0] - x, q[1] - z];
      const d = Math.hypot(dx, dz);
      if (d < look - 1.2 || dx * Math.sin(h) + dz * Math.cos(h) < -1 || Math.abs(d - look) >= best) continue;
      best = Math.abs(d - look);
      [gx, gz] = q;
    }
    let da = Math.atan2(gx - x, gz - z) - h;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    const want = Math.abs(da) > 0.35 ? 4 : Math.abs(da) > 0.15 ? 7 : pace;
    const blocked = e.traffic.agents.some((c) => {
      const [dx, dz] = [c.x - x, c.z - z];
      const f = dx * Math.sin(h) + dz * Math.cos(h);
      return f > 0 && f < 9 + v && Math.abs(dx * Math.cos(h) - dz * Math.sin(h)) < 1.9;
    });
    const steer = Math.max(-1, Math.min(1, da * 2.2));
    const c = window.__sawariUi.controls;
    e.touchInput = { throttle: !blocked && v < want ? 0.8 : 0, brake: blocked && v > 0.4 ? 1 : v > want + 1.5 ? 0.6 : 0, steer, handbrake: false };
    if (c.visible && window.__sawariUi.settings.steeringMode === 'wheel') {
      // The wheel is turned as a thumb would turn it
      e.touchInput.steer = 0;
      c.wheel.held || c.wheel.grab(1, { x: -1, y: 0 });
      const goal = Math.sign(-steer) * Math.abs(steer) ** 0.8 * Math.PI;
      c.wheel.angle += Math.max(-0.16, Math.min(0.16, goal - c.wheel.angle));
      c.step(1 / 30);
    }
  };
  window.__step = (draw, pace, dt = 1 / 30, change) => {
    now += dt * 1000;
    n++;
    if (pace) window.__drive(pace);
    change?.(e.touchInput);
    e.stepSimulation(dt, now);
    if (draw) e.drawScene();
  };
  window.__run = (seconds, pace, until) => {
    for (let i = 0; i < seconds * 30; i++) {
      window.__step(false, pace);
      if (until?.()) return true;
    }
    return false;
  };
}

/** Lets the game believe in a graphics card, so that shadows and effects run without one. */
export function pretendGpu(settings) {
  const read = WebGL2RenderingContext.prototype.getParameter;
  WebGL2RenderingContext.prototype.getParameter = function (n) { return n === 37446 ? 'Pretend GPU' : read.call(this, n); };
  localStorage.setItem('sawari_first_ride_done_v1', '1');
  localStorage.setItem('sawari_settings_v1', JSON.stringify({ limitFps: false, ...settings }));
}
