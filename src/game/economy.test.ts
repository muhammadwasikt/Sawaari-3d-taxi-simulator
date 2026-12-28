import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLE_CATALOG } from '../constants';
import {
  applyCompletedRideToSave,
  calculateFareBreakdown,
  calculateRepairCost,
  calculateUpgradeCost,
  computeOverallCondition,
  createDefaultSaveData,
  dayBook,
  keptOf,
  payFine,
  payFuel,
  purchaseVehicleInSave,
  repairVehicleInSave,
  upgradeVehicleInSave,
} from './economy';

test('85/15 fare split computes accurately and sums to gross fare', () => {
  const fare = calculateFareBreakdown({
    jobId: 'job_1',
    passengerName: 'Elena',
    pickupLabel: 'Grand Station',
    dropoffLabel: 'Harbor Market',
    distanceM: 640,
    durationSec: 45,
    baseFare: 120,
    timeBonusThresholdSec: 60,
    vipMultiplier: 1.0,
    satisfaction: 95,
    collisionsDuringRide: 0,
    vehicleBaseFareMultiplier: 1.0,
    timestamp: 1700000000000,
  });

  assert.equal(fare.driverShare + fare.platformFee, fare.grossFare);
  assert.equal(fare.driverShare, Math.round(fare.grossFare * 0.85));
  assert.ok(fare.tipBonus > 0);
  assert.equal(fare.damagePenalty, 0);
});

test('collisions penalize fare and damage reduces overall condition', () => {
  const cond = computeOverallCondition({
    front: 50,
    rear: 20,
    left: 10,
    right: 0,
    windshield: 25,
  });
  assert.ok(cond < 100 && cond > 50);

  const fare = calculateFareBreakdown({
    jobId: 'job_2',
    passengerName: 'Mateo',
    pickupLabel: 'Plaza',
    dropoffLabel: 'Dock',
    distanceM: 400,
    durationSec: 80,
    baseFare: 100,
    timeBonusThresholdSec: 50,
    vipMultiplier: 1.0,
    satisfaction: 55,
    collisionsDuringRide: 3,
    vehicleBaseFareMultiplier: 1.0,
  });
  assert.ok(fare.damagePenalty > 0);
  assert.equal(fare.driverShare + fare.platformFee, fare.grossFare);
});

test('career ride completion updates wallet, level, achievements, and garage repair/upgrade', () => {
  let save = createDefaultSaveData(1700000000000);
  const startWallet = save.wallet;

  const fare = calculateFareBreakdown({
    jobId: 'job_3',
    passengerName: 'Kenji',
    pickupLabel: 'A',
    dropoffLabel: 'B',
    distanceM: 800,
    durationSec: 40,
    baseFare: 200,
    timeBonusThresholdSec: 60,
    vipMultiplier: 1.2,
    satisfaction: 98,
    collisionsDuringRide: 0,
    vehicleBaseFareMultiplier: 1.0,
    timestamp: 1700000005000,
  });

  const { updated, newlyUnlocked } = applyCompletedRideToSave(save, fare);
  save = updated;
  assert.ok(newlyUnlocked.includes('first_fare'));
  assert.ok(newlyUnlocked.includes('smooth_operator'));
  assert.ok(save.wallet > startWallet + fare.driverShare);
  assert.equal(save.totalRidesCompleted, 1);

  // Damage starter vehicle and repair
  const starter = VEHICLE_CATALOG[0];
  save.ownedVehicles[starter.id].damage = {
    front: 40,
    rear: 10,
    left: 0,
    right: 0,
    windshield: 20,
    overallCondition: 84,
  };
  const expectedCost = calculateRepairCost(save.ownedVehicles[starter.id].damage, starter);
  assert.ok(expectedCost > 0);

  const repaired = repairVehicleInSave(save, starter);
  assert.equal(repaired.ok, true);
  assert.equal(repaired.updated.ownedVehicles[starter.id].damage.overallCondition, 100);

  // Upgrade engine
  const upgCost = calculateUpgradeCost('engine', 0, starter);
  const upgraded = upgradeVehicleInSave(repaired.updated, starter, 'engine');
  assert.equal(upgraded.ok, true);
  assert.equal(upgraded.updated.ownedVehicles[starter.id].upgrades.engine, 1);
  assert.equal(upgraded.updated.wallet, repaired.updated.wallet - upgCost);

  // Purchase sedan when funded
  const sedan = VEHICLE_CATALOG[1];
  upgraded.updated.wallet = 2000;
  const bought = purchaseVehicleInSave(upgraded.updated, sedan);
  assert.equal(bought.ok, true);
  assert.equal(bought.updated.selectedVehicleId, sedan.id);
  assert.ok(bought.updated.ownedVehicles[sedan.id]);
});

test('the bill of a day adds up to what the wallet gained, and every fine is in it', () => {
  const now = Date.now();
  let save = { ...createDefaultSaveData(now), wallet: 1000, unlockedAchievements: ['first_fare', 'five_rides', 'smooth_operator', 'collector', 'distance_10km'] };
  const starter = VEHICLE_CATALOG[0];
  save.ownedVehicles[starter.id].damage = { ...save.ownedVehicles[starter.id].damage, front: 40, overallCondition: 70 };
  const ride = (hits: number, clean: boolean) => calculateFareBreakdown({ jobId: 'j', passengerName: 'A', pickupLabel: 'x', dropoffLabel: 'y', distanceM: 700, durationSec: 50, baseFare: 300, timeBonusThresholdSec: 80, vipMultiplier: 1, satisfaction: clean ? 100 : 60, collisionsDuringRide: hits, vehicleBaseFareMultiplier: 1, cleanDrive: clean, timestamp: now });
  save = applyCompletedRideToSave(save, ride(0, true)).updated;
  save = applyCompletedRideToSave(save, ride(2, false)).updated;
  save = payFuel(save, 7, now);
  save = payFine(save, 15, 'traffic_fine', 'red', now);
  save = payFine(save, 80, 'accident_penalty', 'police', now);
  const repair = repairVehicleInSave(save, starter);
  assert.ok(repair.ok);
  save = repair.updated;
  const day = dayBook(save);
  assert.equal(day.rides, 2);
  assert.equal(day.fines, 95);
  assert.equal(keptOf(day), save.wallet - 1000);
  assert.equal(save.transactions.filter((t) => /fine|penalty/.test(t.type)).length, 2);
  // Nobody pays more than there is, and tomorrow begins with an empty book
  const poor = payFine({ ...save, wallet: 10 }, 80, 'accident_penalty', 'police', now);
  assert.equal(poor.wallet, 0);
  assert.equal(dayBook(poor).fines, 105);
  assert.equal(dayBook(save, new Date(now + 86400000)).rides, 0);
});
