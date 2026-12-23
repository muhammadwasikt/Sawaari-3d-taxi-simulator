import assert from 'node:assert/strict';
import test from 'node:test';
import { VEHICLE_CATALOG } from '../constants';
import { PhysicsSimulation } from './vehiclePhysics';

// The breaks in the building of a city do not keep Node alive by themselves (src/3d/pace.ts)
const awake = setInterval(() => {}, 1000);
test.after(() => clearInterval(awake));

async function drive(fps: number): Promise<{ x: number; z: number; speed: number }> {
  const physics = new PhysicsSimulation();
  await physics.init();
  await physics.buildCityColliders([], 400);
  physics.spawnPlayerVehicle(VEHICLE_CATALOG[0], { engine: 0, brakes: 0, handling: 0, armor: 0, tires: 0 } as never, 0, 0, 0);
  let last = { x: 0, z: 0, speed: 0 };
  for (let i = 0; i < fps * 6; i++) {
    const steer = i / fps >= 3 && i / fps < 4 ? 0.4 : 0;
    const s = physics.step(1 / fps, { throttle: 1, brake: 0, steer, handbrake: false });
    last = { x: s.position.x, z: s.position.z, speed: s.speedKmh };
  }
  return last;
}

test('the taxi drives the same road at the same pace at 60, 30, 20 and 10 frames a second', async () => {
  const smooth = await drive(60);
  assert.ok(smooth.speed > 40, `speed ${smooth.speed}`);
  for (const fps of [30, 20, 10]) {
    const rough = await drive(fps);
    assert.ok(Math.abs(rough.speed - smooth.speed) < 2, `${fps}: ${rough.speed} against ${smooth.speed}`);
    assert.ok(Math.hypot(rough.x - smooth.x, rough.z - smooth.z) < 3, `${fps}: ${JSON.stringify([rough, smooth])}`);
  }
});
