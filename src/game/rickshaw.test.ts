import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRISTINE_DAMAGE, VEHICLE_CATALOG } from '../constants';
import { calculateRepairCost, createDefaultSaveData } from './economy';
import { refundRickshawOnce } from './saveManager';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
const tuk = VEHICLE_CATALOG.find((v) => v.id === 'city_tuk_tuk')!;

test('the rickshaw is the cheapest to buy, to mend and in fares', () => {
  const others = VEHICLE_CATALOG.filter((v) => v !== tuk);
  assert.ok(others.every((v) => v.price === 0 || v.price > tuk.price));
  assert.ok(others.every((v) => v.baseFareMultiplier > tuk.baseFareMultiplier && v.topSpeedKmh > tuk.topSpeedKmh));
  const dented = { ...PRISTINE_DAMAGE, front: 80, overallCondition: 60 };
  assert.ok(others.every((v) => calculateRepairCost(dented, v) > calculateRepairCost(dented, tuk) * 1.8));
  assert.ok(createDefaultSaveData().wallet >= tuk.price);
});

test('who paid the old price gets the difference once', () => {
  const save = createDefaultSaveData();
  const owner = { ...save, ownedVehicles: { ...save.ownedVehicles, city_tuk_tuk: { ...save.ownedVehicles.compact_hatch, vehicleId: 'city_tuk_tuk' } } };
  store.clear();
  const first = refundRickshawOnce(owner);
  assert.equal(first.refund, 1200);
  assert.equal(first.save.wallet, owner.wallet + 1200);
  assert.equal(refundRickshawOnce(first.save).refund, 0);
  // Without one there is nothing to give back, not even after buying it for the new price
  store.clear();
  assert.equal(refundRickshawOnce(save).refund, 0);
  assert.equal(refundRickshawOnce(owner).refund, 0);
});
