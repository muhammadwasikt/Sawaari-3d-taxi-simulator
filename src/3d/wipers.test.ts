import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// @ts-expect-error -- plain JavaScript, shared with the scripts that build the cars
import { covered, glassOf } from '../../scripts/cars/wipers.mjs';

const cabins = JSON.parse(fs.readFileSync(new URL('./vehicles/cabins.json', import.meta.url), 'utf8'));
const TAXIS = ['hatchback', 'sedan', 'taxi_modern', 'suv', 'van', 'pickup', 'jeep_4x4', 'sport_coupe', 'tuk_tuk'] as const;

test('the wipers of every taxi clear 85 of 100 parts of the glass, and 95 before the driver', () => {
  for (const id of TAXIS) {
    const c = cabins[id];
    const { glass, eyes } = covered(glassOf(c), c.wipers.blades);
    assert.ok(glass >= 0.85, `${id}: ${glass}`);
    assert.ok(eyes >= 0.95, `${id}: ${eyes}`);
  }
});
