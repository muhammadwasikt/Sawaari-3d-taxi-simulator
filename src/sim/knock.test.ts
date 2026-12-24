import test from 'node:test';
import assert from 'node:assert/strict';
import { crash, spinOf } from './knock';

test('a car that runs into a scooter keeps most of its speed, and the scooter flies ahead', () => {
  const r = crash({ vx: 0, vz: 25, massKg: 1300 }, { vx: 0, vz: 8, massKg: 210 }, 0, 1);
  assert.ok(r.a.vz > 21 && r.a.vz < 24, String(r.a.vz));
  assert.ok(r.b.vz > r.a.vz, 'nobody drives through the other');
});

test('two cars of one weight share the speed, a bus stops a car', () => {
  const same = crash({ vx: 0, vz: 20, massKg: 1300 }, { vx: 0, vz: 0, massKg: 1300 }, 0, 1);
  assert.ok(Math.abs(same.a.vz - 8.8) < 0.1 && Math.abs(same.b.vz - 11.2) < 0.1);
  const bus = crash({ vx: 0, vz: 20, massKg: 1300 }, { vx: 0, vz: 0, massKg: 6800 }, 0, 1);
  assert.ok(bus.a.vz < 2.5 && bus.b.vz < 4.5);
});

test('momentum is kept, a graze along the side hardly slows, and parting vehicles do nothing', () => {
  const [a, b] = [{ vx: 3, vz: 14, massKg: 1100 }, { vx: 0, vz: -9, massKg: 1700 }];
  const r = crash(a, b, 0.6, 0.8);
  for (const k of ['vx', 'vz'] as const) assert.ok(Math.abs(a.massKg * a[k] + b.massKg * b[k] - a.massKg * r.a[k] - b.massKg * r.b[k]) < 1e-6);
  assert.ok(crash({ vx: 1, vz: 20, massKg: 1300 }, { vx: 0, vz: 18, massKg: 1300 }, 1, 0).a.vz === 20);
  assert.equal(crash({ vx: 0, vz: 5, massKg: 1300 }, { vx: 0, vz: 9, massKg: 1300 }, 0, 1).closing, 0);
  assert.ok(spinOf(10, 0.7, 4.4) > 0 && spinOf(10, -0.7, 4.4) < 0 && Math.abs(spinOf(40, 1, 1.8)) <= 3);
});
