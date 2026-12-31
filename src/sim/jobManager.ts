import { PEOPLE } from '../data/people';
import { nameFor } from '../data/people';
import {
  DISPATCH_OFFER_DELAY_MS,
  DISPATCH_OFFER_TIMEOUT_SEC,
  PRIORITY_ACCEPT_BONUS,
  PRIORITY_DECLINE_PENALTY,
} from '../constants';
import { calculateFareBreakdown } from '../game/economy';
import {
  computeTurnByTurnGuidance,
  findRouteToStop,
  kerbStopSteps,
  findNearestRoadNode,
  findShortestRoute,
  type RoadGraph,
} from '../game/navigation';
import type {
  DispatchOfferView,
  DrivingSide,
  FareBreakdown,
  PassengerJob,
  TurnInstruction,
  VehicleSpec,
} from '../types';

/** Longest look for the next ride in one picture, in milliseconds. */
const OFFER_MS = 1.5;

export class JobManager {
  /** Whose names the passengers have. */
  cityId = 'metro_central';
  availableJobs: PassengerJob[] = [];
  activeJob: PassengerJob | null = null;
  pendingDispatchOffer: PassengerJob | null = null;
  activeRouteNodeIds: string[] = [];
  latestNavInstruction: TurnInstruction | null = null;

  private jobCounter = 1;
  /** Whether somebody can stand here, and a door swing. */
  isClear: (x: number, z: number) => boolean = () => true;
  private nextAutoDispatchAtMs = 0;

  resetShift(): void {
    this.activeJob = null;
    this.pendingDispatchOffer = null;
    this.availableJobs = [];
    this.activeRouteNodeIds = [];
    this.latestNavInstruction = null;
    this.nextAutoDispatchAtMs = 0;
    this.offerWork = null;
  }

  /** Milliseconds; the game puts its own clock here, which stands still in menus and scenes. */
  clock: () => number = () => performance.now();

  scheduleNextAutoOffer(nowMs = this.clock(), delayMs = DISPATCH_OFFER_DELAY_MS): void {
    if (this.activeJob || this.pendingDispatchOffer) return;
    this.nextAutoDispatchAtMs = nowMs + delayMs;
  }

  /**
   * Automatic Dispatch tick: generates a valid passenger request when available,
   * enforces 30-second countdown, prevents overlapping/duplicate offers, and applies
   * priority penalties on timeout expiry.
   */
  tickAutoDispatch(params: {
    graph: RoadGraph;
    playerX: number;
    playerZ: number;
    nowMs?: number;
  }): {
    event: 'none' | 'offer_dispatched' | 'offer_expired';
    priorityDelta: number;
    offerView: DispatchOfferView | null;
  } {
    const nowMs = params.nowMs ?? this.clock();

    // Never dispatch while a job is active
    if (this.activeJob) {
      this.pendingDispatchOffer = null;
      this.offerWork = null;
      return { event: 'none', priorityDelta: 0, offerView: null };
    }

    // Check expiration of current automatic offer
    if (this.pendingDispatchOffer) {
      const expiresAt = this.pendingDispatchOffer.expiresAtMs ?? nowMs;
      const totalMs =
        this.pendingDispatchOffer.totalOfferDurationMs ?? DISPATCH_OFFER_TIMEOUT_SEC * 1000;
      const remainingMs = Math.max(0, expiresAt - nowMs);
      if (remainingMs <= 0) {
        this.pendingDispatchOffer.state = 'CANCELLED';
        this.pendingDispatchOffer = null;
        this.nextAutoDispatchAtMs = nowMs + DISPATCH_OFFER_DELAY_MS;
        return {
          event: 'offer_expired',
          priorityDelta: -PRIORITY_DECLINE_PENALTY,
          offerView: null,
        };
      }
      return {
        event: 'none',
        priorityDelta: 0,
        offerView: {
          job: this.pendingDispatchOffer,
          secondsRemaining: Math.ceil(remainingMs / 1000),
          totalSeconds: Math.round(totalMs / 1000),
          progressRatio: Math.max(0, Math.min(1, remainingMs / totalMs)),
        },
      };
    }

    // Generate next offer once scheduled cooldown elapses
    if (this.nextAutoDispatchAtMs === 0) {
      this.nextAutoDispatchAtMs = nowMs + 800;
    }
    if (nowMs >= this.nextAutoDispatchAtMs) {
      this.offerWork ??= this.offerSteps(params.graph, params.playerX, params.playerZ, 0);
      const until = performance.now() + OFFER_MS;
      let step = this.offerWork.next();
      while (!step.done && (!this.spread || performance.now() < until)) step = this.offerWork.next();
      if (!step.done) return { event: 'none', priorityDelta: 0, offerView: null };
      this.offerWork = null;
      const offer = step.value;
      if (offer) {
        const totalMs = DISPATCH_OFFER_TIMEOUT_SEC * 1000;
        offer.expiresAtMs = nowMs + totalMs;
        offer.totalOfferDurationMs = totalMs;
        this.pendingDispatchOffer = offer;
        this.availableJobs = [offer];
        return {
          event: 'offer_dispatched',
          priorityDelta: 0,
          offerView: {
            job: offer,
            secondsRemaining: DISPATCH_OFFER_TIMEOUT_SEC,
            totalSeconds: DISPATCH_OFFER_TIMEOUT_SEC,
            progressRatio: 1,
          },
        };
      }
    }

    return { event: 'none', priorityDelta: 0, offerView: null };
  }

  getPendingOfferView(nowMs = this.clock()): DispatchOfferView | null {
    if (!this.pendingDispatchOffer) return null;
    const totalMs =
      this.pendingDispatchOffer.totalOfferDurationMs ?? DISPATCH_OFFER_TIMEOUT_SEC * 1000;
    const remainingMs = Math.max(0, (this.pendingDispatchOffer.expiresAtMs ?? nowMs) - nowMs);
    return {
      job: this.pendingDispatchOffer,
      secondsRemaining: Math.ceil(remainingMs / 1000),
      totalSeconds: Math.round(totalMs / 1000),
      progressRatio: Math.max(0, Math.min(1, remainingMs / totalMs)),
    };
  }

  acceptPendingDispatch(
    graph?: RoadGraph,
    playerX = 0,
    playerZ = 0,
    nowMs = this.clock(),
    playerHeadingRad = 0
  ): { job: PassengerJob | null; priorityDelta: number } {
    if (!this.pendingDispatchOffer || this.activeJob) {
      return { job: null, priorityDelta: 0 };
    }
    const job = this.pendingDispatchOffer;
    this.pendingDispatchOffer = null;
    this.availableJobs = [];
    this.activateJob(job, graph, playerX, playerZ, nowMs, playerHeadingRad);
    return { job, priorityDelta: PRIORITY_ACCEPT_BONUS };
  }

  declinePendingDispatch(nowMs = this.clock()): { declined: boolean; priorityDelta: number } {
    if (!this.pendingDispatchOffer) {
      return { declined: false, priorityDelta: 0 };
    }
    this.pendingDispatchOffer.state = 'CANCELLED';
    this.pendingDispatchOffer = null;
    this.availableJobs = [];
    this.nextAutoDispatchAtMs = nowMs + DISPATCH_OFFER_DELAY_MS;
    return { declined: true, priorityDelta: -PRIORITY_DECLINE_PENALTY };
  }

  /** Looks for the next ride a little in every picture; on a weak phone a whole search is a jolt. */
  spread = false;
  private offerWork: Generator<void, PassengerJob | null> | null = null;

  private createSingleOffer(graph: RoadGraph, playerX: number, playerZ: number, indexOffset: number): PassengerJob | null {
    const work = this.offerSteps(graph, playerX, playerZ, indexOffset);
    for (;;) {
      const { done, value } = work.next();
      if (done) return value;
    }
  }

  private *offerSteps(graph: RoadGraph, playerX: number, playerZ: number, indexOffset: number): Generator<void, PassengerJob | null> {
    const nodes = Array.from(graph.nodesById.values());
    if (nodes.length < 4) return null;

    const playerNearest = findNearestRoadNode(graph, playerX, playerZ) ?? nodes[0];
    const nearCandidates = nodes.filter((n) => {
      const d = Math.hypot(n.x - playerNearest.x, n.z - playerNearest.z);
      return d >= 25 && d <= 175;
    });
    const pickup =
      nearCandidates.length > 0
        ? nearCandidates[(this.jobCounter * 3 + indexOffset * 5) % nearCandidates.length]
        : nodes[(indexOffset + 1) % nodes.length];

    const farCandidates = nodes.filter((n) => {
      const d = Math.hypot(n.x - pickup.x, n.z - pickup.z);
      return d >= 110;
    });
    const dropoff =
      farCandidates.length > 0
        ? farCandidates[(this.jobCounter * 7 + indexOffset * 11) % farCandidates.length]
        : nodes[(nodes.length - 1 - indexOffset) % nodes.length];

    yield;
    const route = findShortestRoute(graph, pickup.id, dropoff.id);
    yield;
    const dist = route
      ? route.totalDistance
      : Math.hypot(dropoff.x - pickup.x, dropoff.z - pickup.z);
    const from = yield* kerbStopSteps(graph, pickup.id, this.isClear);
    yield;
    const to = yield* kerbStopSteps(graph, dropoff.id, this.isClear);
    const isVip = this.jobCounter % 3 === 0 || indexOffset === 2;
    const baseFare = Math.round(45 + dist * 0.42);
    let seed = this.jobCounter * 5 + indexOffset * 3;
    // The first of the people is the driver
    if (seed % PEOPLE.length === 0) seed++;
    const passengerName = nameFor(seed, this.cityId);

    return {
      id: `job_${this.jobCounter++}`,
      passengerName,
      passengerSeed: seed,
      pickupNodeId: pickup.id,
      pickupViaNodeId: from.viaNodeId,
      pickupX: from.x,
      pickupZ: from.z,
      pickupKerbX: from.kerbX,
      pickupKerbZ: from.kerbZ,
      pickupHeadingRad: from.headingRad,
      pickupLabel: pickup.label ?? pickup.id,
      dropoffNodeId: dropoff.id,
      dropoffViaNodeId: to.viaNodeId,
      dropoffX: to.x,
      dropoffZ: to.z,
      dropoffKerbX: to.kerbX,
      dropoffKerbZ: to.kerbZ,
      dropoffHeadingRad: to.headingRad,
      dropoffLabel: dropoff.label ?? dropoff.id,
      routeNodeIds: route ? route.nodeIds : [pickup.id, dropoff.id],
      estimatedDistanceM: Math.round(dist),
      baseFare,
      timeBonusThresholdSec: Math.max(25, Math.round(dist / 9.5)),
      vipMultiplier: isVip ? 1.35 : 1.0,
      state: 'OFFERED',
      acceptedAtMs: 0,
      pickedUpAtMs: 0,
      satisfaction: 100,
      collisionsDuringRide: 0,
      hardBrakesDuringRide: 0,
    };
  }

  generateOffers(graph: RoadGraph, playerX: number, playerZ: number, count = 3): PassengerJob[] {
    const offers: PassengerJob[] = [];
    const usedNames = new Set<string>();
    for (let i = 0; i < count; i++) {
      const offer = this.createSingleOffer(graph, playerX, playerZ, i);
      if (!offer) continue;
      offer.passengerName = nameFor(offer.passengerSeed, this.cityId, usedNames);
      usedNames.add(offer.passengerName);
      offers.push(offer);
    }
    this.availableJobs = offers;
    return offers;
  }

  acceptJob(
    jobId: string,
    graph?: RoadGraph,
    playerX = 0,
    playerZ = 0,
    nowMs = this.clock(),
    playerHeadingRad = 0
  ): PassengerJob | null {
    if (this.activeJob) return null;
    const found =
      this.availableJobs.find((j) => j.id === jobId) ??
      (this.pendingDispatchOffer?.id === jobId ? this.pendingDispatchOffer : null);
    if (!found) return null;
    this.pendingDispatchOffer = null;
    this.availableJobs = [];
    this.activateJob(found, graph, playerX, playerZ, nowMs, playerHeadingRad);
    return found;
  }

  private activateJob(
    job: PassengerJob,
    graph: RoadGraph | undefined,
    playerX: number,
    playerZ: number,
    nowMs: number,
    playerHeadingRad = 0
  ): void {
    job.state = 'EN_ROUTE_PICKUP';
    job.acceptedAtMs = nowMs;
    this.activeJob = job;
    if (graph) {
      const pickupRoute = findRouteToStop(graph, playerX, playerZ, playerHeadingRad, {
        nodeId: job.pickupNodeId,
        viaNodeId: job.pickupViaNodeId,
        x: job.pickupX,
        z: job.pickupZ,
      });
      if (pickupRoute) {
        this.activeRouteNodeIds = pickupRoute.nodeIds;
      } else {
        const startNode = findNearestRoadNode(graph, playerX, playerZ);
        const fallback = startNode
          ? findShortestRoute(graph, startNode.id, job.pickupNodeId)
          : null;
        this.activeRouteNodeIds = fallback ? fallback.nodeIds : [job.pickupNodeId];
      }
    } else {
      this.activeRouteNodeIds = [job.pickupNodeId];
    }
  }

  /** No offers for so long: after an accident help comes first. */
  holdOffers(ms: number, nowMs = this.clock()): void {
    this.pendingDispatchOffer = null;
    this.offerWork = null;
    this.nextAutoDispatchAtMs = Math.max(this.nextAutoDispatchAtMs, nowMs + ms);
  }

  cancelActiveJob(nowMs = this.clock()): void {
    if (this.activeJob) {
      this.activeJob.state = 'CANCELLED';
      this.activeJob = null;
    }
    this.activeRouteNodeIds = [];
    this.latestNavInstruction = null;
    this.scheduleNextAutoOffer(nowMs, DISPATCH_OFFER_DELAY_MS);
  }

  /** A broken rule makes the passenger uneasy. */
  recordOffence(): void {
    const job = this.activeJob;
    if (job?.state === 'EN_ROUTE_DROPOFF') job.satisfaction = Math.max(15, job.satisfaction - 4);
  }

  /** Set by the game when the ride broke no rule. */
  cleanDrive = false;

  recordCollisionDuringRide(severity: number): void {
    if (!this.activeJob || this.activeJob.state !== 'EN_ROUTE_DROPOFF') return;
    this.activeJob.collisionsDuringRide += 1;
    this.activeJob.satisfaction = Math.max(
      15,
      Math.round(this.activeJob.satisfaction - Math.min(28, 6 + severity * 1.6))
    );
  }

  updateNavigation(
    graph: RoadGraph,
    playerX: number,
    playerZ: number,
    playerHeadingRad: number,
    drivingSide: DrivingSide = 'right'
  ): TurnInstruction | null {
    const job = this.activeJob;
    if (!job || (job.state !== 'EN_ROUTE_PICKUP' && job.state !== 'EN_ROUTE_DROPOFF')) {
      this.latestNavInstruction = null;
      return null;
    }
    const isPickup = job.state === 'EN_ROUTE_PICKUP';
    const targetNodeId = isPickup ? job.pickupNodeId : job.dropoffNodeId;
    const targetX = isPickup ? job.pickupX : job.dropoffX;
    const targetZ = isPickup ? job.pickupZ : job.dropoffZ;

    const guided = computeTurnByTurnGuidance({
      graph,
      routeNodeIds: this.activeRouteNodeIds,
      targetNodeId,
      targetViaNodeId: isPickup ? job.pickupViaNodeId : job.dropoffViaNodeId,
      targetX,
      targetZ,
      playerX,
      playerZ,
      playerHeadingRad,
      drivingSide,
    });
    this.activeRouteNodeIds = guided.routeNodeIds;
    this.latestNavInstruction = guided.instruction;
    return guided.instruction;
  }

  updateProgress(params: {
    playerX: number;
    playerZ: number;
    speedKmh: number;
    simplifiedBoarding: boolean;
    /** A tree or a wall is where the passenger would get in or out. */
    doorBlocked?: boolean;
    boardingAnimDone: boolean;
    exitingAnimDone: boolean;
    vehicleSpec: VehicleSpec;
    graph?: RoadGraph;
  }): {
    event: 'none' | 'door_blocked' | 'boarding_started' | 'picked_up' | 'exiting_started' | 'completed';
    fare?: FareBreakdown;
  } {
    const job = this.activeJob;
    if (!job) return { event: 'none' };

    if (job.state === 'EN_ROUTE_PICKUP') {
      const dist = Math.hypot(job.pickupX - params.playerX, job.pickupZ - params.playerZ);
      if (dist <= 7.2 && params.speedKmh < 10) {
        if (params.simplifiedBoarding) {
          this.transitionToDropoff(job, params.graph);
          return { event: 'picked_up' };
        }
        if (params.doorBlocked) return { event: 'door_blocked' };
        job.state = 'BOARDING';
        return { event: 'boarding_started' };
      }
    } else if (job.state === 'BOARDING') {
      if (params.boardingAnimDone) {
        this.transitionToDropoff(job, params.graph);
        return { event: 'picked_up' };
      }
    } else if (job.state === 'EN_ROUTE_DROPOFF') {
      const dist = Math.hypot(job.dropoffX - params.playerX, job.dropoffZ - params.playerZ);
      if (dist <= 7.5 && params.speedKmh < 10) {
        if (params.simplifiedBoarding) {
          return this.finalizeRide(job, params.vehicleSpec);
        }
        if (params.doorBlocked) return { event: 'door_blocked' };
        job.state = 'EXITING';
        return { event: 'exiting_started' };
      }
    } else if (job.state === 'EXITING') {
      if (params.exitingAnimDone) {
        return this.finalizeRide(job, params.vehicleSpec);
      }
    }

    return { event: 'none' };
  }

  private transitionToDropoff(job: PassengerJob, graph?: RoadGraph): void {
    job.state = 'EN_ROUTE_DROPOFF';
    job.pickedUpAtMs = this.clock();
    if (graph) {
      const route = findRouteToStop(graph, job.pickupX, job.pickupZ, job.pickupHeadingRad, {
        nodeId: job.dropoffNodeId,
        viaNodeId: job.dropoffViaNodeId,
        x: job.dropoffX,
        z: job.dropoffZ,
      });
      this.activeRouteNodeIds = route ? route.nodeIds : [...job.routeNodeIds];
    } else {
      this.activeRouteNodeIds = [...job.routeNodeIds];
    }
  }

  private finalizeRide(
    job: PassengerJob,
    vehicleSpec: VehicleSpec
  ): {
    event: 'completed';
    fare: FareBreakdown;
  } {
    job.state = 'COMPLETED';
    const durationSec = Math.max(5, (this.clock() - job.pickedUpAtMs) / 1000);
    const fare = calculateFareBreakdown({
      jobId: job.id,
      passengerName: job.passengerName,
      pickupLabel: job.pickupLabel,
      dropoffLabel: job.dropoffLabel,
      distanceM: job.estimatedDistanceM,
      durationSec,
      baseFare: job.baseFare,
      timeBonusThresholdSec: job.timeBonusThresholdSec,
      vipMultiplier: job.vipMultiplier,
      satisfaction: job.satisfaction,
      collisionsDuringRide: job.collisionsDuringRide,
      vehicleBaseFareMultiplier: vehicleSpec.baseFareMultiplier,
      cleanDrive: this.cleanDrive && job.collisionsDuringRide === 0,
    });
    this.activeJob = null;
    this.activeRouteNodeIds = [];
    this.latestNavInstruction = null;
    this.scheduleNextAutoOffer(this.clock(), DISPATCH_OFFER_DELAY_MS);
    return { event: 'completed', fare };
  }
}
