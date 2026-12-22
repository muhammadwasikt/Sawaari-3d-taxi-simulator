import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLE_CATALOG } from '../constants';
import { createDefaultSaveData, upgradeVehicleInSave } from './economy';
import { buyVehicle, driveVehicle, paintVehicle, vehicleStats, vehicleStatus } from './garage';
import { migrateAndValidateSaveData } from './saveManager';

const spec = (id: string) => VEHICLE_CATALOG.find((v) => v.id === id)!;
const sedan = spec('classic_sedan');
const suv = spec('urban_suv');
const rich = () => ({ ...createDefaultSaveData(1700000000000), wallet: 60000, level: 9 });

test('looking at a vehicle costs nothing and shows what is possible', () => {
  const save = { ...createDefaultSaveData(1700000000000), wallet: 1000 };
  assert.deepEqual(vehicleStatus(save, VEHICLE_CATALOG[0]), { kind: 'active' });
  assert.deepEqual(vehicleStatus(save, sedan), { kind: 'short', missing: sedan.price - 1000 });
  assert.deepEqual(vehicleStatus(save, suv), { kind: 'locked', level: suv.unlockLevel });
  assert.deepEqual(vehicleStatus(rich(), suv), { kind: 'buyable', balanceAfter: 60000 - suv.price });
});

test('buying charges once, even when pressed twice, and does not switch vehicles', () => {
  const before = rich();
  const first = buyVehicle(before, suv);
  assert.ok(first.ok);
  assert.equal(first.updated.wallet, 60000 - suv.price);
  assert.equal(first.updated.selectedVehicleId, before.selectedVehicleId);
  assert.equal(first.updated.transactions.length, 1);
  const second = buyVehicle(first.updated, suv);
  assert.equal(second.ok, false);
  assert.equal(second.updated, first.updated);
});

test('locked vehicles and empty wallets leave the save as it was', () => {
  const save = { ...rich(), level: 1 };
  assert.deepEqual(buyVehicle(save, suv), { ok: false, reason: 'locked', updated: save });
  const poor = { ...rich(), wallet: suv.price - 1 };
  assert.deepEqual(buyVehicle(poor, suv), { ok: false, reason: 'short', updated: poor });
});

test('vehicles can be changed between rides, never during one', () => {
  const save = buyVehicle(rich(), suv).updated;
  assert.deepEqual(driveVehicle(save, suv, true), { ok: false, reason: 'in_ride', updated: save });
  assert.equal(driveVehicle(save, suv, false).updated.selectedVehicleId, suv.id);
  assert.equal(driveVehicle(save, sedan, false).ok, false);
});

test('purchase, choice and paint survive saving and loading', () => {
  let save = buyVehicle(rich(), suv).updated;
  save = driveVehicle(save, suv, false).updated;
  save = paintVehicle(save, suv, '#dc2626').updated;
  const loaded = migrateAndValidateSaveData(JSON.parse(JSON.stringify(save)));
  assert.equal(loaded.selectedVehicleId, suv.id);
  assert.equal(loaded.ownedVehicles[suv.id].paintHex, '#dc2626');
  assert.equal(loaded.wallet, 60000 - suv.price);
});

test('stat bars show what an upgrade changes and stay within 100', () => {
  const plain = vehicleStats(sedan);
  const tuned = vehicleStats(sedan, { engine: 1, handling: 0, armor: 0 });
  assert.ok(tuned.speed > plain.speed && tuned.acceleration > plain.acceleration);
  assert.equal(tuned.handling, plain.handling);
  for (const v of VEHICLE_CATALOG) {
    const s = vehicleStats(v, { engine: 3, handling: 3, armor: 3 });
    for (const k of ['acceleration', 'handling', 'braking', 'strength'] as const) assert.ok(s[k] > 0 && s[k] <= 100);
  }
  assert.ok(upgradeVehicleInSave(rich(), VEHICLE_CATALOG[0], 'engine').ok);
});
