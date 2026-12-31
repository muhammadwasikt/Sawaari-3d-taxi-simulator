import assert from 'node:assert/strict';
import test from 'node:test';
import type { StaticColliderSpec } from '../3d/worldBuilder';
import { MeshBuffer } from '../3d/meshBuffer';
import { PRISTINE_DAMAGE, VEHICLE_CATALOG } from '../constants';
import type { VehicleSpec } from '../types';
import { PhysicsSimulation, type CollisionImpactEvent, type VehicleControlInput } from './vehiclePhysics';

// The breaks in the building of a city do not keep Node alive by themselves (src/3d/pace.ts)
const awake = setInterval(() => {}, 1000);
test.after(() => clearInterval(awake));

const NONE = { engine: 0, handling: 0, armor: 0 };
const REST: VehicleControlInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
/** Lengths of frames in seconds: even ones, and a slow phone that stutters. */
const FRAMES: Record<string, (i: number) => number> = {
  '60': () => 1 / 60,
  '30': () => 1 / 30,
  '12': () => 1 / 12,
  '8': () => 1 / 8,
  uneven: (i) => [0.016, 0.034, 0.12, 0.05, 0.017, 0.09, 0.022][i % 7],
};

/** Kerbs as in the city: raised land with an upright edge, across the way at z = 60, 90, 120 … */
function kerbs(): StaticColliderSpec {
  const b = new MeshBuffer();
  for (let z = 60; z < 900; z += 30) {
    b.wall(-200, z, 200, z, 0, 0.14, 0, 1, 0, 1);
    b.wall(200, z, -200, z, 0, 0.14, 0, 1, 0, 1);
    b.strip(-200, z + 5, 1, 0, 400, 10, 0.14);
    b.wall(-200, z + 10, 200, z + 10, 0, 0.14, 0, 1, 0, 1);
    b.wall(200, z + 10, -200, z + 10, 0, 0.14, 0, 1, 0, 1);
  }
  return { kind: 'trimesh', x: 0, y: 0, z: 0, ...b.toCollider(), friction: 0.4, restitution: 0.05 };
}

async function world(specs: StaticColliderSpec[], spec: VehicleSpec, heading = 0): Promise<PhysicsSimulation> {
  const p = new PhysicsSimulation();
  await p.init();
  await p.buildCityColliders([], 2000, specs.length ? specs : [{ kind: 'box', x: 1500, y: 1, z: 1500 }]);
  p.spawnPlayerVehicle(spec, NONE, 0, 0, heading);
  return p;
}

const damageOf = (p: PhysicsSimulation, hits: CollisionImpactEvent[]) => 100 - hits.reduce((d, h) => p.applyDamageFromImpact(d, h), { ...PRISTINE_DAMAGE }).overallCondition;
type Body = { setLinvel(v: { x: number; y: number; z: number }, wake: boolean): void; linvel(): { x: number; y: number; z: number } };
const bodyOf = (p: PhysicsSimulation) => (p as unknown as { playerBody: Body }).playerBody;

test('turning, coasting, braking and kerbs do no damage, for any car and any length of frames', async () => {
  for (const spec of VEHICLE_CATALOG) {
    for (const [name, frame] of Object.entries(FRAMES)) {
      const p = await world([kerbs()], spec);
      let t = 0;
      for (let i = 0; t < 40; i++) {
        const dt = frame(i);
        t += dt;
        // Ten seconds each: full speed with sudden turns, off the pedal, hard braking, handbrake and reverse
        const k = t % 10;
        const input: VehicleControlInput = {
          throttle: k < 4 ? 1 : 0,
          brake: k > 5.5 && k < 8.5 ? 1 : 0,
          steer: k > 2 && k < 3 ? 1 : k > 3 && k < 5 ? -1 : k > 6 && k < 7 ? 0.7 : 0,
          handbrake: t > 20 && k > 5 && k < 5.5,
        };
        for (const hit of p.step(dt, input, t > 30 ? 'wet' : 'asphalt').impacts) assert.fail(`${spec.name} at ${name}: ${JSON.stringify(hit)} after ${t.toFixed(1)} s`);
      }
    }
  }
});

test('a jump back onto the road, a change of car and standing against a wall do no damage', async () => {
  const wall: StaticColliderSpec = { kind: 'box', x: 0, y: 2, z: 20, hx: 30, hy: 2, hz: 0.4 };
  for (const [name, frame] of Object.entries(FRAMES)) {
    const p = await world([wall], VEHICLE_CATALOG[0]);
    for (let i = 0, t = 0; t < 2.2; t += frame(i++)) p.step(frame(i), { ...REST, throttle: 0.6 });
    p.resetVehicleUpright(0, -30, 1);
    for (let i = 0; i < 12; i++) assert.equal(p.step(frame(i), REST).impacts.length, 0, `${name}: jump`);
    p.spawnPlayerVehicle(VEHICLE_CATALOG[3], NONE, 0, 0, 0);
    for (let i = 0; i < 12; i++) assert.equal(p.step(frame(i), REST).impacts.length, 0, `${name}: change of car`);
    // Rolls up to the wall slowly, then pushes against it
    const at = await world([{ ...wall, z: 5 }], VEHICLE_CATALOG[0]);
    for (let i = 0, t = 0; t < 12; t += frame(i++)) {
      const v = bodyOf(at).linvel().z;
      assert.equal(at.step(frame(i), { ...REST, throttle: t > 6 ? 1 : v < 0.9 ? 0.15 : 0 }).impacts.length, 0, `${name}: against the wall at ${t.toFixed(1)} s`);
    }
  }
});

test('sliding along a wall is one light scratch', async () => {
  // Fences and houses are rows of pieces
  const row: StaticColliderSpec[] = Array.from({ length: 60 }, (_, i) => ({ kind: 'box' as const, x: 3, y: 2, z: i * 3 - 6, hx: 0.4, hy: 2, hz: 1.8, friction: 0.25, restitution: 0.15 }));
  for (const [name, frame] of Object.entries(FRAMES)) {
    const p = await world(row, VEHICLE_CATALOG[0]);
    const hits: CollisionImpactEvent[] = [];
    for (let i = 0, t = 0; t < 9; t += frame(i++)) hits.push(...p.step(frame(i), { ...REST, throttle: 0.5, steer: t > 1 ? 0.12 : 0 }).impacts);
    assert.equal(hits.length, 1, `${name}: ${hits.map((h) => `${h.intensity.toFixed(1)} ${h.zone}`)}`);
    assert.equal(hits[0].zone, 'left');
    assert.ok(damageOf(p, hits) <= 4, `${name}: ${damageOf(p, hits)}`);
  }
});

/** Runs into something 12 m ahead at a set speed. Returns intensity and damage. */
async function crash(what: 'wall' | 'post' | 'car' | 'coming' | 'person', kmh: number, frame: (i: number) => number): Promise<[number, number, CollisionImpactEvent[]]> {
  const specs: StaticColliderSpec[] = what === 'wall' ? [{ kind: 'box', x: 0, y: 2, z: 14, hx: 20, hy: 2, hz: 0.4, friction: 0.25, restitution: 0.15 }]
    : what === 'post' ? [{ kind: 'cylinder', x: 0.1, y: 3, z: 14, radius: 0.16, halfHeight: 3, friction: 0.25, restitution: 0.2 }] : [];
  const p = await world(specs, VEHICLE_CATALOG[0]);
  const car = what === 'car' || what === 'coming';
  if (car) p.registerTrafficColliders([{ ...VEHICLE_CATALOG[2], chassisWidth: 1.8, chassisHeight: 1.5, chassisLength: 4.4 }]);
  if (what === 'person') p.registerPedestrianColliders(1);
  const hits: CollisionImpactEvent[] = [];
  let there = what === 'coming' ? 40 : 14;
  if (car) p.syncTrafficBody(0, 0, 0, there, Math.PI);
  if (what === 'person') p.syncPedestrianBody(0, 0, 0, 14, true);
  for (let i = 0; i < 3; i++) p.step(1 / 60, REST);
  let z = 0;
  for (let i = 0, t = 0; t < 12; t += frame(i++)) {
    const dt = frame(i);
    if (!hits.length) bodyOf(p).setLinvel({ x: 0, y: bodyOf(p).linvel().y, z: kmh / 3.6 }, true);
    if (what === 'coming' && !hits.length) p.syncTrafficBody(0, 0, 0, (there -= 8 * dt), Math.PI);
    // A pedal that just holds the speed, so that the frames do not change it on the way
    const s = p.step(dt, { ...REST, throttle: 0.011 });
    z = s.position.z;
    hits.push(...s.impacts);
    if (hits.length && t > 6 && kmh > 15) break;
  }
  void z;
  return [hits[0]?.intensity ?? 0, damageOf(p, hits), hits];
}

test('the same crash does the same damage at any length of frames, and a faster one does more', async () => {
  for (const what of ['wall', 'post', 'car', 'coming', 'person'] as const) {
    let last = -1;
    for (const kmh of [10, 30, 80]) {
      const [strength, damage, first] = await crash(what, kmh, FRAMES['60']);
      const where = `${what} at ${kmh} km/h`;
      assert.equal(first.length, 1, `${where}: ${first.length} impacts`);
      assert.equal(first[0].zone, 'front');
      assert.equal(first[0].isTraffic, what === 'car' || what === 'coming');
      assert.equal(first[0].isPedestrian, what === 'person');
      assert.ok(damage >= last, `${where}: ${damage} after ${last}`);
      last = damage;
      for (const [name, frame] of Object.entries(FRAMES)) {
        const [s, d, hits] = await crash(what, kmh, frame);
        assert.equal(hits.length, 1, `${where}, ${name}: ${hits.map((h) => h.intensity.toFixed(1))}`);
        assert.ok(Math.abs(s - strength) <= strength * 0.15, `${where}, ${name}: strength ${s.toFixed(2)} against ${strength.toFixed(2)}`);
        assert.ok(Math.abs(d - damage) <= Math.max(1, damage * 0.15), `${where}, ${name}: damage ${d} against ${damage}`);
      }
    }
  }
});

test('the taxi drives the same at 60, 144 and 165 pictures a second', async () => {
  for (const spec of [VEHICLE_CATALOG[0], VEHICLE_CATALOG[1], VEHICLE_CATALOG[8]]) {
    const ends: { x: number; z: number; kmh: number }[] = [];
    for (const hz of [60, 144, 165]) {
      const p = await world([], spec);
      let last = p.step(1 / hz, REST);
      for (let i = 1; i <= 12 * hz; i++) {
        const t = i / hz;
        last = p.step(1 / hz, { throttle: t < 7 ? 1 : 0, brake: t > 9.5 ? 1 : 0, steer: t > 3 && t < 5 ? 0.6 : t > 5 && t < 6.5 ? -0.8 : 0, handbrake: false });
        if (i === 9 * hz) ends.push({ x: last.position.x, z: last.position.z, kmh: last.speedKmh });
      }
    }
    for (const e of ends) {
      assert.ok(Math.hypot(e.x - ends[0].x, e.z - ends[0].z) < 1.5, `${spec.name}: ${JSON.stringify(ends)}`);
      assert.ok(Math.abs(e.kmh - ends[0].kmh) < 1, `${spec.name}: ${JSON.stringify(ends)}`);
    }
    assert.ok(Math.hypot(ends[0].x, ends[0].z) > 20, `${spec.name}: ${JSON.stringify(ends)}`);
  }
});

test('a car that is set down somewhere else does not throw the taxi in between', async () => {
  for (const [name, frame] of Object.entries(FRAMES)) {
    const p = await world([], VEHICLE_CATALOG[0]);
    p.registerTrafficColliders([{ ...VEHICLE_CATALOG[2], chassisWidth: 1.8, chassisHeight: 1.5, chassisLength: 4.4 }]);
    // Now on one side of the taxi, now on the other
    for (let i = 0; i < 60; i++) {
      p.syncTrafficBody(0, i % 20 < 10 ? 14 : -14, 0, 0, Math.PI / 2);
      const { position, impacts } = p.step(frame(i), REST);
      assert.equal(impacts.length, 0, name);
      assert.ok(Math.hypot(position.x, position.z) < 0.3, `${name}: thrown to ${position.x.toFixed(1)}, ${position.z.toFixed(1)}`);
    }
  }
});

test('the reverse gear is slow, and a handbrake holds', async () => {
  for (const spec of VEHICLE_CATALOG) {
    const p = await world([], spec);
    const speeds: number[] = [];
    for (let i = 0; i < 180; i++) {
      p.step(1 / 60, { ...REST, brake: 1 });
      const v = bodyOf(p).linvel();
      if (i % 30 === 29) speeds.push(Math.hypot(v.x, v.z) * 3.6);
    }
    // Off a wall within half a second, but never as fast as forwards
    assert.ok(speeds[0] > 4 && speeds[0] < 14, `${spec.id}: ${speeds.map((v) => v.toFixed(0))}`);
    assert.ok(speeds.at(-1)! > 17 && Math.max(...speeds) < 25, `${spec.id}: ${speeds.map((v) => v.toFixed(0))}`);
    const held = await world([], spec);
    for (let i = 0; i < 120; i++) held.step(1 / 60, { ...REST, brake: 1, handbrake: true });
    const v = bodyOf(held).linvel();
    assert.ok(Math.hypot(v.x, v.z) < 0.05, `${spec.id} rolls against its handbrake`);
  }
});
