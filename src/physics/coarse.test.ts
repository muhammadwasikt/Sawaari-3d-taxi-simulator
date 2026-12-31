import test from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsSimulation, STEPS } from './vehiclePhysics';
import { VEHICLE_CATALOG } from '../constants';

// The breaks in the building of a city do not keep Node alive by themselves (src/3d/pace.ts)
const awake = setInterval(() => {}, 1000);
test.after(() => clearInterval(awake));

/** Pulls away, turns, brakes; pictures take 150 ms, as on a very weak phone. */
async function drive(id: string, stepS: number) {
  const physics = new PhysicsSimulation();
  await physics.init();
  await physics.buildCityColliders([], 400);
  physics.stepSeconds = stepS;
  physics.spawnPlayerVehicle(VEHICLE_CATALOG.find((v) => v.id === id)!, { engine: 0, handling: 0, armor: 0 }, 0, 0, 0);
  const go = (seconds: number, input: { throttle: number; brake: number; steer: number }) => {
    let out!: ReturnType<PhysicsSimulation['step']>;
    let highest = 0;
    for (let t = 0; t < seconds; t += 0.15) {
      out = physics.step(0.15, { ...input, handbrake: false });
      highest = Math.max(highest, out.position.y);
    }
    return { kmh: out.speedKmh, x: out.position.x, z: out.position.z, highest, heading: 2 * Math.atan2(out.quaternion.y, out.quaternion.w) };
  };
  const pulled = go(4.5, { throttle: 1, brake: 0, steer: 0 });
  const turned = go(1.5, { throttle: 0.2, brake: 0, steer: 0.6 });
  const stopped = go(3, { throttle: 0, brake: 1, steer: 0 });
  return { pulled, turned, stopped };
}

test('the car drives the same in the longest steps, which only very weak phones take', async () => {
  for (const { id } of VEHICLE_CATALOG) {
    const [fine, long] = [await drive(id, STEPS.fine), await drive(id, STEPS.long)];
    const near = (a: number, b: number, most: number, what: string) => assert.ok(Math.abs(a - b) <= most, `${id}: ${what} ${a.toFixed(2)} and ${b.toFixed(2)}`);
    near(fine.pulled.kmh, long.pulled.kmh, 3, 'km/h after pulling away');
    near(fine.pulled.z, long.pulled.z, 3, 'metres after pulling away');
    near(fine.turned.heading, long.turned.heading, 0.12, 'turn');
    near(fine.stopped.kmh, long.stopped.kmh, 1, 'km/h after braking');
    for (const part of Object.values(long)) assert.ok(part.highest < 0.2, `${id} hops to ${part.highest}`);
  }
});

test('a standing taxi sleeps on weak devices, and wakes for a pedal and for a car that comes', async () => {
  const physics = new PhysicsSimulation();
  await physics.init();
  await physics.buildCityColliders([], 400);
  physics.stepSeconds = STEPS.coarse;
  const spec = VEHICLE_CATALOG[0];
  physics.spawnPlayerVehicle(spec, { engine: 0, handling: 0, armor: 0 }, 0, 0, 0);
  physics.registerTrafficColliders([spec]);
  let steps = 0;
  const { world } = physics as unknown as { world: { step(...a: unknown[]): void } };
  const own = world.step.bind(world);
  world.step = (...a) => (steps++, own(...a));
  const stand = (seconds: number) => {
    let out!: ReturnType<PhysicsSimulation['step']>;
    for (let t = 0; t < seconds; t += 0.1) {
      physics.holdStill(0.2);
      out = physics.step(0.1, { throttle: 0, brake: 0, steer: 0, handbrake: false });
    }
    return out;
  };
  stand(3);
  steps = 0;
  const before = stand(2);
  assert.equal(steps, 0, 'asleep');
  assert.equal(before.speedKmh, 0);
  assert.ok(before.position.y > -0.06 && before.position.y < 0.2);

  // Something runs into its tail
  let pushed = before;
  for (let i = 0; i < 20; i++) {
    physics.syncTrafficBody(0, 0, 0, -8 + i * 0.4, 0);
    physics.holdStill(0.2);
    pushed = physics.step(0.1, { throttle: 0, brake: 0, steer: 0, handbrake: false });
  }
  assert.ok(steps > 0 && pushed.position.z > 0.3, `pushed to ${pushed.position.z}`);

  stand(4);
  physics.letGo();
  let off = before;
  for (let i = 0; i < 20; i++) off = physics.step(0.1, { throttle: 1, brake: 0, steer: 0, handbrake: false });
  assert.ok(off.speedKmh > 10, `${off.speedKmh} km/h`);
});
