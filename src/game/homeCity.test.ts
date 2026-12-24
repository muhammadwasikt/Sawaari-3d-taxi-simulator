import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBAL_CITIES } from '../data/cities';
import { VEHICLE_CATALOG } from '../constants';
import { createDefaultSaveData } from './economy';
import { buyVehicle, driveVehicle } from './garage';
import { migrateAndValidateSaveData } from './saveManager';
import { MIX } from '../sim/trafficManager';
import { carForCity, RICKSHAW_ID } from './homeCity';

const tuk = VEHICLE_CATALOG.find((v) => v.id === RICKSHAW_ID)!;
const sedan = VEHICLE_CATALOG.find((v) => v.id === 'classic_sedan')!;

test('a rickshaw stays in Cairo, and nothing of it is lost', () => {
  let save = { ...createDefaultSaveData(), wallet: 90000, level: 9, selectedCityId: 'cairo_nile' };
  save = buyVehicle(save, tuk).updated;
  save = buyVehicle(save, sedan).updated;
  save = driveVehicle(save, sedan, false).updated;
  save = driveVehicle(save, tuk, false).updated;
  save.ownedVehicles[RICKSHAW_ID] = { ...save.ownedVehicles[RICKSHAW_ID], paintHex: '#141517', upgrades: { engine: 2, handling: 1, armor: 0 } };
  for (const city of GLOBAL_CITIES) {
    const { save: next, moved } = carForCity(save, city.id);
    if (city.id === 'cairo_nile') {
      assert.equal(next.selectedVehicleId, RICKSHAW_ID);
      assert.equal(moved, null);
      continue;
    }
    assert.equal(next.selectedVehicleId, 'classic_sedan');
    assert.equal(moved?.id, 'classic_sedan');
    assert.deepEqual(next.ownedVehicles[RICKSHAW_ID], save.ownedVehicles[RICKSHAW_ID]);
    // Back in Cairo it is offered, not forced
    assert.equal(carForCity(next, 'cairo_nile').save.selectedVehicleId, 'classic_sedan');
    // And it survives being written and read
    assert.equal(migrateAndValidateSaveData(JSON.parse(JSON.stringify(save))).lastCarId, 'classic_sedan');
  }
});

test('rickshaws are in the traffic of Cairo and nowhere else', () => {
  for (const [city, list] of Object.entries(MIX)) assert.equal(list.some((v) => /tuk|rickshaw/.test(v)), city === 'cairo_nile', city);
});

test('a save with nothing but a rickshaw gets the first car', () => {
  const save = createDefaultSaveData();
  const only = { ...save, selectedVehicleId: RICKSHAW_ID, ownedVehicles: { [RICKSHAW_ID]: { ...save.ownedVehicles.compact_hatch, id: RICKSHAW_ID } } };
  const { save: next } = carForCity(only, 'london_thames');
  assert.equal(next.selectedVehicleId, 'compact_hatch');
  assert.equal(next.ownedVehicles.compact_hatch.damage.overallCondition, 100);
  assert.ok(next.ownedVehicles[RICKSHAW_ID]);
});
