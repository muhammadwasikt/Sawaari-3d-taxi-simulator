import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLE_CATALOG } from '../constants';
import { buildCityGeography } from '../data/cities';
import { buildRoadGraph } from '../game/navigation';
import { JobManager } from './jobManager';

test('generateOffers returns distinct passenger names and valid routes', () => {
  const geo = buildCityGeography('metro_central');
  const graph = buildRoadGraph(geo);
  const jm = new JobManager();

  const offers = jm.generateOffers(graph, 0, 0, 3);
  assert.equal(offers.length, 3);

  const uniqueNames = new Set(offers.map((o) => o.passengerName));
  assert.equal(uniqueNames.size, 3);
  assert.ok(offers.every((o) => o.routeNodeIds.length >= 2 && o.baseFare > 0));
});

test('JobManager transitions cleanly from OFFERED through COMPLETED', () => {
  const geo = buildCityGeography('metro_central');
  const graph = buildRoadGraph(geo);
  const jm = new JobManager();
  const offers = jm.generateOffers(graph, 0, 0, 3);
  const accepted = jm.acceptJob(offers[0].id);

  assert.ok(accepted);
  assert.equal(accepted.state, 'EN_ROUTE_PICKUP');

  // Arrive at pickup slowly
  const p1 = jm.updateProgress({
    playerX: accepted.pickupX,
    playerZ: accepted.pickupZ,
    speedKmh: 2,
    simplifiedBoarding: false,
    boardingAnimDone: false,
    exitingAnimDone: false,
    vehicleSpec: VEHICLE_CATALOG[0],
  });
  assert.equal(p1.event, 'boarding_started');
  assert.equal(accepted.state, 'BOARDING');

  // Finish boarding animation
  const p2 = jm.updateProgress({
    playerX: accepted.pickupX,
    playerZ: accepted.pickupZ,
    speedKmh: 0,
    simplifiedBoarding: false,
    boardingAnimDone: true,
    exitingAnimDone: false,
    vehicleSpec: VEHICLE_CATALOG[0],
  });
  assert.equal(p2.event, 'picked_up');
  assert.equal(accepted.state, 'EN_ROUTE_DROPOFF');

  // Arrive at dropoff
  const p3 = jm.updateProgress({
    playerX: accepted.dropoffX,
    playerZ: accepted.dropoffZ,
    speedKmh: 1,
    simplifiedBoarding: false,
    boardingAnimDone: false,
    exitingAnimDone: false,
    vehicleSpec: VEHICLE_CATALOG[0],
  });
  assert.equal(p3.event, 'exiting_started');
  assert.equal(accepted.state, 'EXITING');

  // Finish exiting
  const p4 = jm.updateProgress({
    playerX: accepted.dropoffX,
    playerZ: accepted.dropoffZ,
    speedKmh: 0,
    simplifiedBoarding: false,
    boardingAnimDone: false,
    exitingAnimDone: true,
    vehicleSpec: VEHICLE_CATALOG[0],
  });
  assert.equal(p4.event, 'completed');
  assert.ok(p4.fare && p4.fare.driverShare + p4.fare.platformFee === p4.fare.grossFare);
  assert.equal(jm.activeJob, null);
});

test('automatic dispatch enforces 30s timer, prevents overlap, and adjusts priority +5 / -5', () => {
  const geo = buildCityGeography('metro_central');
  const graph = buildRoadGraph(geo);
  const jm = new JobManager();

  // First tick initializes schedule, second past delay dispatches one offer
  const t0 = 10000;
  const r0 = jm.tickAutoDispatch({ graph, playerX: 0, playerZ: 0, nowMs: t0 });
  assert.equal(r0.event, 'none');

  const r1 = jm.tickAutoDispatch({ graph, playerX: 0, playerZ: 0, nowMs: t0 + 1000 });
  assert.equal(r1.event, 'offer_dispatched');
  assert.ok(r1.offerView && r1.offerView.secondsRemaining === 30);
  const firstOfferId = r1.offerView!.job.id;

  // Ticking during countdown keeps same offer (no duplicate/overlapping offer)
  const rMid = jm.tickAutoDispatch({ graph, playerX: 0, playerZ: 0, nowMs: t0 + 16000 });
  assert.equal(rMid.event, 'none');
  assert.equal(rMid.offerView?.job.id, firstOfferId);
  assert.equal(rMid.offerView?.secondsRemaining, 15);

  // Expiry after 30s penalizes priority -5
  const rExp = jm.tickAutoDispatch({ graph, playerX: 0, playerZ: 0, nowMs: t0 + 31500 });
  assert.equal(rExp.event, 'offer_expired');
  assert.equal(rExp.priorityDelta, -5);
  assert.equal(jm.pendingDispatchOffer, null);

  // Next offer after cooldown -> decline gives -5
  const r2 = jm.tickAutoDispatch({ graph, playerX: 0, playerZ: 0, nowMs: t0 + 35000 });
  assert.equal(r2.event, 'offer_dispatched');
  const declined = jm.declinePendingDispatch(t0 + 35500);
  assert.equal(declined.declined, true);
  assert.equal(declined.priorityDelta, -5);

  // Next offer -> accept gives +5 and prevents dispatch while active
  const r3 = jm.tickAutoDispatch({ graph, playerX: 0, playerZ: 0, nowMs: t0 + 38500 });
  assert.equal(r3.event, 'offer_dispatched');
  const accepted = jm.acceptPendingDispatch(graph, 0, 0, t0 + 39000);
  assert.ok(accepted.job);
  assert.equal(accepted.priorityDelta, 5);

  const duringRide = jm.tickAutoDispatch({ graph, playerX: 0, playerZ: 0, nowMs: t0 + 75000 });
  assert.equal(duringRide.event, 'none');
  assert.equal(duringRide.offerView, null);
});
