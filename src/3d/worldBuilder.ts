import type { Box } from '../sim/scenes/ground';
import * as THREE from 'three';
import type {
  BuildingFootprint,
  CityDefinition,
  CityGeographyData,
  CityLandmark,
} from '../types';
import { mergeStaticMeshes } from './mergeStatic';
import { createSurfaceMaterials } from './surfaceMaterials';
import type { TextureBundle } from './textures';
import { ASPHALT_TILE_M, PAVING_TILE_M, withFacadeUv, withSurfaceUv } from './worldUv';

export interface TrafficLightVisual {
  nsGreenMat: THREE.MeshBasicMaterial;
  nsAmberMat: THREE.MeshBasicMaterial;
  nsRedMat: THREE.MeshBasicMaterial;
  ewGreenMat: THREE.MeshBasicMaterial;
  ewAmberMat: THREE.MeshBasicMaterial;
  ewRedMat: THREE.MeshBasicMaterial;
}

export interface BuildingColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

export interface StaticColliderSpec {
  kind: 'box' | 'cylinder' | 'trimesh';
  x: number;
  y: number;
  z: number;
  hx?: number;
  hy?: number;
  hz?: number;
  rotY?: number;
  radius?: number;
  halfHeight?: number;
  vertices?: Float32Array;
  indices?: Uint32Array;
  friction?: number;
  restitution?: number;
  /** A parked car: heavy, and like the furniture only checked near the taxi. */
  parked?: boolean;
  /** Street furniture: only what is near the taxi is worth checking. */
  small?: boolean;
}

export interface Seat {
  x: number;
  z: number;
  /** Where somebody who sits there looks. */
  yaw: number;
  gone?: boolean;
  spot: object;
}

/** A car that nobody drives: what it is, its colour and where it stands. */
export interface ParkedCar {
  id: string;
  paint: string;
  x: number;
  z: number;
  headingRad: number;
  /** Leans, with the wheels of one side up on the pavement. */
  lean?: number;
}

export interface CityWorldResult {
  worldGroup: THREE.Group;
  buildingColliders: BuildingColliderBox[];
  staticColliders: StaticColliderSpec[];
  trafficLights: TrafficLightVisual[];
  /** World positions of street lamp heads, for the pooled night lights. */
  lampHeads: THREE.Vector3[];
  /** Lit signs over the pavement, with the colour they throw on a wet road. */
  signLights?: { at: THREE.Vector3; color: THREE.Color }[];
  /** Exact ground checks; only mapped cities provide them. */
  isRoad?: (x: number, z: number) => boolean;
  /** Draws something small, such as a mirror, with only the streets close by and without the trees. */
  /** For tests: whether it is known what can be seen from here, and a picture with all the rest. */
  knows?: (x: number, z: number) => boolean;
  showBehind?: () => void;
  whileThin?: (x: number, z: number, draw: () => void) => void;
  isInsideBuilding?: (x: number, z: number) => boolean;
  /** Houses, water and the end of the map are the same within a whole square metre. */
  inSquares?: boolean;
  /** Crowns of the trees: middle, radius, and the height they begin at. */
  /** Outlines of what stands on the pavements and is not round. */
  furniture?: Box[];
  /** Places on benches and chairs; `gone` once the thing has been knocked over. */
  seats?: Seat[];
  /** Cars that stand at the kerb for good. */
  parked?: ParkedCar[];
  /** Knocks over what stands at a point, if it is light enough. Returns the thing that no longer stands there. */
  isLight?(thing: Box): boolean;
  knockOver?(x: number, z: number, yaw: number): Box | null;
  treeCrowns?: { x: number; z: number; radius: number; from: number }[];
  /** Water, and everything behind the fence at the end of the map. */
  /** Its ground is drawn before everything else. */
  groundFirst?: boolean;
  isOutOfBounds?: (x: number, z: number) => boolean;
  setConditions: (conditions: { wet: boolean; darkness: number }) => void;
  updateStreaming: (playerX: number, playerZ: number, camera?: THREE.Camera, chunkRadius?: number) => void;
  /** Loads the modelled parts of the streets, once the game is running. */
  loadDetail?: () => Promise<void>;
  /** How much of them is shown: 0 nothing, 3 everything. */
  setStreetDetail?: (detail: 0 | 1 | 2 | 3) => void;
  /** Told when fine parts are wanted that were left out at first. */
  onDetailWanted?: () => void;
  /** The mirrors look behind the player too, so nothing may be left out there. */
  setAllRound?: (on: boolean) => void;
  /** The things on the pavement that are drawn now, for a check. */
  shownThings?: () => readonly object[];
  /** Everything there is, for the shadows that are drawn once. */
  wholeCity?: (on: boolean) => void;
  dispose: () => void;
}

interface ChunkEntry {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
}

const CHUNK_SIZE = 120;

export function buildCityWorld(
  city: CityDefinition,
  geo: CityGeographyData,
  textures: TextureBundle
): CityWorldResult {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const worldGroup = new THREE.Group();
  const buildingColliders: BuildingColliderBox[] = [];
  const staticColliders: StaticColliderSpec[] = [];
  const trafficLights: TrafficLightVisual[] = [];
  const lampHeads: THREE.Vector3[] = [];
  const surfaces = track(createSurfaceMaterials(textures));
  const asphaltMat = surfaces.asphalt;
  const pavingMat = surfaces.paving;
  const SIDEWALK_TOP_Y = 0.16;

  // 1. Extended Ground Terrain & City Plaza Base
  const groundSize = geo.boundsRadius * 4.5;
  const groundGeo = track(new THREE.PlaneGeometry(groundSize, groundSize));
  groundGeo.rotateX(-Math.PI / 2);
  withSurfaceUv(groundGeo, PAVING_TILE_M);
  const groundMesh = new THREE.Mesh(groundGeo, pavingMat);
  groundMesh.position.y = -0.015;
  groundMesh.receiveShadow = true;
  worldGroup.add(groundMesh);

  // Outer distant ground apron so roads blend into atmospheric fog/sky cleanly
  const distantGroundGeo = track(new THREE.CircleGeometry(geo.boundsRadius * 3.2, 48));
  distantGroundGeo.rotateX(-Math.PI / 2);
  const distantGroundMat = track(
    new THREE.MeshStandardMaterial({
      color: city.palette.sidewalk,
      roughness: 0.95,
      metalness: 0.02,
    })
  );
  const distantGround = new THREE.Mesh(distantGroundGeo, distantGroundMat);
  distantGround.position.y = -0.04;
  worldGroup.add(distantGround);

  // 2. Roads, Intersection Pads, Roundabout, Bridge Canal & Road Markings
  const laneWhiteMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf1f5f9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const laneYellowMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const curbMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.88,
    })
  );
  const waterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0e4a67,
      roughness: 0.14,
      metalness: 0.45,
    })
  );

  const nodesById = new Map(geo.nodes.map((n) => [n.id, n]));
  const roadGroup = new THREE.Group();
  worldGroup.add(roadGroup);

  const bridgeSet = new Set(geo.bridgeSegmentIds ?? []);

  for (const seg of geo.segments) {
    const a = nodesById.get(seg.from);
    const b = nodesById.get(seg.to);
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    const cx = (a.x + b.x) / 2;
    const cz = (a.z + b.z) / 2;
    const isBridgeSeg = bridgeSet.has(seg.id);

    const roadGeo = track(withSurfaceUv(new THREE.BoxGeometry(seg.width, 0.04, len), ASPHALT_TILE_M));
    const roadMesh = new THREE.Mesh(roadGeo, asphaltMat);
    roadMesh.position.set(cx, 0.0, cz);
    roadMesh.rotation.y = angle;
    roadMesh.receiveShadow = true;
    roadGroup.add(roadMesh);

    // Raised 3D granite curbstones & concrete footpath decks flanking non-bridge segments
    const trimStart = a.isRoundabout ? 14.5 : 11.0;
    const trimEnd = b.isRoundabout ? 14.5 : 11.0;
    const curbLen = Math.max(0, len - trimStart - trimEnd);
    if (!isBridgeSeg && curbLen >= 4) {
      const midShift = (trimStart - trimEnd) * 0.5;
      const nxDir = dx / len;
      const nzDir = dz / len;
      const curbCx = cx + nxDir * midShift;
      const curbCz = cz + nzDir * midShift;
      const roadNx = Math.cos(angle);
      const roadNz = -Math.sin(angle);

      const roadCurbGeo = track(new THREE.BoxGeometry(0.38, 0.18, curbLen));
      const sidewalkDeckGeo = track(
        withSurfaceUv(new THREE.BoxGeometry(5.1, SIDEWALK_TOP_Y, curbLen), PAVING_TILE_M)
      );

      for (const side of [-1, 1]) {
        const curbOff = seg.width / 2 + 0.19;
        const curbX = curbCx + roadNx * side * curbOff;
        const curbZ = curbCz + roadNz * side * curbOff;
        const curb = new THREE.Mesh(roadCurbGeo, curbMat);
        curb.position.set(curbX, 0.09, curbZ);
        curb.rotation.y = angle;
        curb.receiveShadow = true;
        roadGroup.add(curb);

        staticColliders.push({
          kind: 'box',
          x: curbX,
          y: 0.09,
          z: curbZ,
          hx: 0.2,
          hy: 0.09,
          hz: curbLen * 0.5,
          rotY: angle,
          friction: 0.35,
          restitution: 0.14,
        });

        // Raised 3D concrete footpath slab (top at +0.16m, matching sidewalk walkers)
        const swOff = seg.width / 2 + 0.38 + 2.55;
        const swX = curbCx + roadNx * side * swOff;
        const swZ = curbCz + roadNz * side * swOff;
        const swMesh = new THREE.Mesh(sidewalkDeckGeo, pavingMat);
        swMesh.position.set(swX, SIDEWALK_TOP_Y * 0.5, swZ);
        swMesh.rotation.y = angle;
        swMesh.receiveShadow = true;
        roadGroup.add(swMesh);

        staticColliders.push({
          kind: 'box',
          x: swX,
          y: SIDEWALK_TOP_Y * 0.5,
          z: swZ,
          hx: 2.55,
          hy: SIDEWALK_TOP_Y * 0.5,
          hz: curbLen * 0.5,
          rotY: angle,
          friction: 0.8,
          restitution: 0.05,
        });
      }
    }

    // Architectural Bridge Span with Solid Steel/Concrete Parapets, Piers & Waterway Underneath
    if (isBridgeSeg) {
      const bridgeGroup = new THREE.Group();
      bridgeGroup.position.set(cx, 0, cz);
      bridgeGroup.rotation.y = angle;

      // Waterway channel under bridge perpendicular to road
      const canalMesh = new THREE.Mesh(
        track(new THREE.PlaneGeometry(seg.width * 2.2, 18)),
        waterMat
      );
      canalMesh.rotation.x = -Math.PI / 2;
      canalMesh.position.y = -0.015;
      bridgeGroup.add(canalMesh);

      // Structural concrete bridge deck & solid physical side guardrails + arch truss pillars
      const railLen = len * 0.56;
      const railGeo = track(new THREE.BoxGeometry(0.36, 1.15, railLen));
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      for (const side of [-1, 1]) {
        const lx = side * (seg.width / 2 + 0.22);
        const rail = new THREE.Mesh(railGeo, curbMat);
        rail.position.set(lx, 0.57, 0);
        rail.castShadow = true;
        bridgeGroup.add(rail);

        staticColliders.push({
          kind: 'box',
          x: cx + lx * cosA,
          y: 0.65,
          z: cz - lx * sinA,
          hx: 0.24,
          hy: 0.65,
          hz: railLen * 0.5,
          rotY: angle,
          friction: 0.25,
          restitution: 0.18,
        });

        for (const pz of [-len * 0.22, 0, len * 0.22]) {
          const pxLocal = side * (seg.width / 2 + 0.35);
          const pylon = new THREE.Mesh(
            track(new THREE.BoxGeometry(0.55, 2.6, 0.55)),
            curbMat
          );
          pylon.position.set(pxLocal, 1.3, pz);
          pylon.castShadow = true;
          bridgeGroup.add(pylon);

          staticColliders.push({
            kind: 'box',
            x: cx + pxLocal * cosA + pz * sinA,
            y: 1.3,
            z: cz - pxLocal * sinA + pz * cosA,
            hx: 0.32,
            hy: 1.3,
            hz: 0.32,
            rotY: angle,
            friction: 0.25,
            restitution: 0.2,
          });
        }
      }
      // Overhead steel portal arch at bridge center
      const portalLeft = new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 6.2, 0.55)), curbMat);
      portalLeft.position.set(seg.width / 2 + 0.35, 3.1, 0);
      const portalRight = portalLeft.clone();
      portalRight.position.x = -(seg.width / 2 + 0.35);
      const portalTop = new THREE.Mesh(
        track(new THREE.BoxGeometry(seg.width + 1.2, 0.55, 0.65)),
        curbMat
      );
      portalTop.position.set(0, 6.1, 0);
      bridgeGroup.add(portalLeft, portalRight, portalTop);

      roadGroup.add(bridgeGroup);
    }

    // Center divider dashes (yellow for two-way, white for one-way)
    const dashMat = seg.oneWay ? laneWhiteMat : laneYellowMat;
    const dashCount = Math.floor((len - 16) / 6);
    if (dashCount > 0) {
      const dashGeo = track(new THREE.PlaneGeometry(0.18, 2.8));
      dashGeo.rotateX(-Math.PI / 2);
      for (let i = 0; i < dashCount; i++) {
        const t = -len / 2 + 9 + i * 6;
        const dash = new THREE.Mesh(dashGeo, dashMat);
        dash.position.set(cx + Math.sin(angle) * t, 0.025, cz + Math.cos(angle) * t);
        dash.rotation.y = angle;
        roadGroup.add(dash);
      }
    }

    // Zebra crosswalks near both ends
    const zebraGeo = track(new THREE.PlaneGeometry(0.42, 2.2));
    zebraGeo.rotateX(-Math.PI / 2);
    for (const endSign of [-1, 1]) {
      const distFromCenter = len / 2 - 8.5;
      for (let s = -seg.width * 0.36; s <= seg.width * 0.36; s += 0.9) {
        const stripe = new THREE.Mesh(zebraGeo, laneWhiteMat);
        stripe.position.set(
          cx + Math.sin(angle) * (distFromCenter * endSign) + Math.cos(angle) * s,
          0.026,
          cz + Math.cos(angle) * (distFromCenter * endSign) - Math.sin(angle) * s
        );
        stripe.rotation.y = angle;
        roadGroup.add(stripe);
      }
    }
  }

  // Intersection pads, Roundabout Island, & Traffic Light Poles
  const poleMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.6 }));
  const housingMat = track(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 }));
  const turfMat = track(new THREE.MeshStandardMaterial({ color: city.palette.foliageColor, roughness: 0.88 }));

  // Every junction runs on the same clock, so four lamp materials serve the whole city
  const signalLamps: TrafficLightVisual = {
    nsGreenMat: track(new THREE.MeshBasicMaterial({ color: 0x22c55e })),
    nsAmberMat: track(new THREE.MeshBasicMaterial({ color: 0x3a2a10 })),
    nsRedMat: track(new THREE.MeshBasicMaterial({ color: 0x3f1515 })),
    ewGreenMat: track(new THREE.MeshBasicMaterial({ color: 0x14331d })),
    ewAmberMat: track(new THREE.MeshBasicMaterial({ color: 0x3a2a10 })),
    ewRedMat: track(new THREE.MeshBasicMaterial({ color: 0xef4444 })),
  };
  const { nsGreenMat, nsRedMat, ewGreenMat, ewRedMat } = signalLamps;

  for (const node of geo.nodes) {
    if (node.isRoundabout) {
      const rPad = new THREE.Mesh(
        track(withSurfaceUv(new THREE.CylinderGeometry(13.5, 13.5, 0.045, 28), ASPHALT_TILE_M)),
        asphaltMat
      );
      rPad.position.set(node.x, 0.004, node.z);
      rPad.receiveShadow = true;
      roadGroup.add(rPad);

      // Dashed circular ring lane marking
      const ringGeo = track(new THREE.RingGeometry(8.8, 9.15, 28));
      ringGeo.rotateX(-Math.PI / 2);
      const ringLine = new THREE.Mesh(ringGeo, laneWhiteMat);
      ringLine.position.set(node.x, 0.03, node.z);
      roadGroup.add(ringLine);

      // Landscaped central island + monument
      const islandCurb = new THREE.Mesh(
        track(new THREE.CylinderGeometry(4.6, 4.9, 0.36, 20)),
        curbMat
      );
      islandCurb.position.set(node.x, 0.18, node.z);
      const islandTurf = new THREE.Mesh(
        track(new THREE.CylinderGeometry(4.2, 4.2, 0.4, 20)),
        turfMat
      );
      islandTurf.position.set(node.x, 0.2, node.z);
      const plinth = new THREE.Mesh(
        track(new THREE.CylinderGeometry(1.1, 1.4, 2.2, 12)),
        curbMat
      );
      plinth.position.set(node.x, 1.3, node.z);
      roadGroup.add(islandCurb, islandTurf, plinth);

      buildingColliders.push({
        minX: node.x - 4.85,
        maxX: node.x + 4.85,
        minZ: node.z - 4.85,
        maxZ: node.z + 4.85,
        height: 4,
      });
      staticColliders.push({
        kind: 'cylinder',
        x: node.x,
        y: 1.5,
        z: node.z,
        radius: 4.9,
        halfHeight: 1.5,
        friction: 0.35,
        restitution: 0.18,
      });
    } else {
      const padGeo = track(withSurfaceUv(new THREE.BoxGeometry(16.2, 0.044, 16.2), ASPHALT_TILE_M));
      const pad = new THREE.Mesh(padGeo, asphaltMat);
      pad.position.set(node.x, 0.002, node.z);
      pad.receiveShadow = true;
      roadGroup.add(pad);
    }

    if (node.hasTrafficLight) {
      const tlX = node.x + 8.8;
      const tlZ = node.z + 8.8;
      const tlGroup = new THREE.Group();
      tlGroup.position.set(tlX, 0, tlZ);
      const collar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.28, 0.22, 10)), curbMat);
      collar.position.y = 0.11;
      const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.14, 5.2, 8)), poleMat);
      pole.position.y = 2.6;
      const arm = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.12, 0.12)), poleMat);
      arm.position.set(-1.5, 4.9, 0);
      const box = new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 0.9, 0.45)), housingMat);
      box.position.set(-2.6, 4.5, 0);

      const bulbGeo = track(new THREE.SphereGeometry(0.11, 8, 8));
      const nsG = new THREE.Mesh(bulbGeo, nsGreenMat);
      nsG.position.set(-2.6, 4.25, 0.24);
      const nsR = new THREE.Mesh(bulbGeo, nsRedMat);
      nsR.position.set(-2.6, 4.72, 0.24);
      const ewG = new THREE.Mesh(bulbGeo, ewGreenMat);
      ewG.position.set(-2.84, 4.25, 0);
      const ewR = new THREE.Mesh(bulbGeo, ewRedMat);
      ewR.position.set(-2.84, 4.72, 0);

      tlGroup.add(collar, pole, arm, box, nsG, nsR, ewG, ewR);
      worldGroup.add(tlGroup);

      staticColliders.push({
        kind: 'cylinder',
        x: tlX,
        y: 2.6,
        z: tlZ,
        radius: 0.26,
        halfHeight: 2.6,
        friction: 0.25,
        restitution: 0.18,
      });

    }
  }

  trafficLights.push(signalLamps);

  // 3. Streamed City Chunks with LODs for Architectural Diversity
  const chunks = new Map<string, ChunkEntry>();
  const getChunk = (x: number, z: number): ChunkEntry => {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const key = `${cx}_${cz}`;
    let entry = chunks.get(key);
    if (!entry) {
      const group = new THREE.Group();
      worldGroup.add(group);
      entry = { key, cx, cz, group };
      chunks.set(key, entry);
    }
    return entry;
  };

  const buildingMaterials = surfaces.facades;
  const roofMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.88 }));
  const brickHouseMat = track(new THREE.MeshStandardMaterial({ color: 0xb4846c, roughness: 0.82 }));
  const gableRoofMat = track(new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.86 }));
  const storefrontMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.3 }));
  const shopGlassMat = surfaces.shopGlass;
  const trimStoneMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.78 }));
  const awningMat = track(new THREE.MeshStandardMaterial({ color: city.palette.accentColor, roughness: 0.65 }));
  const fuelCanopyMat = track(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.4 }));
  const fuelFasciaMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      emissive: 0x0369a1,
      emissiveIntensity: 0.6,
      roughness: 0.3,
    })
  );
  const balconyMat = track(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6, metalness: 0.25 }));

  const addBuildingToChunk = (b: BuildingFootprint) => {
    const chunk = getChunk(b.x, b.z);
    const detailGroup = new THREE.Group();

    if (b.category === 'parking') {
      // Open-air Parking Area with striped bays & perimeter concrete wheel stops
      const lotSurface = new THREE.Mesh(
        track(withSurfaceUv(new THREE.BoxGeometry(b.width, 0.1, b.depth), ASPHALT_TILE_M)),
        asphaltMat
      );
      lotSurface.position.y = 0.05;
      lotSurface.receiveShadow = true;
      detailGroup.add(lotSurface);

      const stripeGeo = track(new THREE.PlaneGeometry(0.16, 3.6));
      stripeGeo.rotateX(-Math.PI / 2);
      const cols = Math.max(2, Math.floor((b.width - 3) / 3.2));
      for (let i = 0; i <= cols; i++) {
        const sx = -b.width * 0.42 + i * ((b.width * 0.84) / cols);
        for (const rz of [-b.depth * 0.25, b.depth * 0.25]) {
          const line = new THREE.Mesh(stripeGeo, laneWhiteMat);
          line.position.set(sx, 0.11, rz);
          detailGroup.add(line);
        }
      }
      // Small attendant kiosk on corner
      const kiosk = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 2.5, 2.2)), storefrontMat);
      kiosk.position.set(-b.width * 0.36, 1.35, -b.depth * 0.36);
      kiosk.castShadow = true;
      detailGroup.add(kiosk);

      detailGroup.position.set(b.x, 0, b.z);
      chunk.group.add(detailGroup);
      // Only attendant kiosk collides so players can drive onto parking pad!
      const kX = b.x - b.width * 0.36;
      const kZ = b.z - b.depth * 0.36;
      buildingColliders.push({
        minX: kX - 1.4,
        maxX: kX + 1.4,
        minZ: kZ - 1.2,
        maxZ: kZ + 1.2,
        height: 2.6,
      });
      staticColliders.push({
        kind: 'box',
        x: kX,
        y: 1.35,
        z: kZ,
        hx: 1.35,
        hy: 1.35,
        hz: 1.15,
        friction: 0.3,
        restitution: 0.18,
      });
      return;
    }

    if (b.category === 'petrol_station') {
      // Canopied Petrol Station with fuel islands, pumps, canopy, and convenience shop
      const forecourt = new THREE.Mesh(
        track(new THREE.BoxGeometry(b.width, 0.1, b.depth)),
        curbMat
      );
      forecourt.position.y = 0.05;
      forecourt.receiveShadow = true;
      detailGroup.add(forecourt);

      // Canopy roof & lit fascia
      const canopyW = b.width * 0.68;
      const canopyD = b.depth * 0.48;
      const canopy = new THREE.Mesh(track(new THREE.BoxGeometry(canopyW, 0.5, canopyD)), fuelCanopyMat);
      canopy.position.set(0, 4.8, b.depth * 0.12);
      canopy.castShadow = true;
      const fascia = new THREE.Mesh(
        track(new THREE.BoxGeometry(canopyW + 0.15, 0.26, canopyD + 0.15)),
        fuelFasciaMat
      );
      fascia.position.set(0, 4.9, b.depth * 0.12);
      detailGroup.add(canopy, fascia);

      // Canopy columns + pump islands (each has solid physical colliders!)
      const colGeo = track(new THREE.CylinderGeometry(0.22, 0.25, 4.7, 10));
      const pumpGeo = track(new THREE.BoxGeometry(0.75, 1.55, 0.55));
      for (const px of [-canopyW * 0.28, canopyW * 0.28]) {
        const col = new THREE.Mesh(colGeo, fuelCanopyMat);
        col.position.set(px, 2.35, b.depth * 0.12);
        col.castShadow = true;
        const pump = new THREE.Mesh(pumpGeo, awningMat);
        pump.position.set(px, 0.9, b.depth * 0.12 + 1.1);
        detailGroup.add(col, pump);

        staticColliders.push({
          kind: 'cylinder',
          x: b.x + px,
          y: 2.35,
          z: b.z + b.depth * 0.12,
          radius: 0.28,
          halfHeight: 2.35,
          friction: 0.25,
          restitution: 0.18,
        });
        staticColliders.push({
          kind: 'box',
          x: b.x + px,
          y: 0.9,
          z: b.z + b.depth * 0.12 + 1.1,
          hx: 0.42,
          hy: 0.9,
          hz: 0.34,
          friction: 0.25,
          restitution: 0.2,
        });
      }

      // Convenience mart building at rear of station
      const shop = new THREE.Mesh(
        track(new THREE.BoxGeometry(b.width * 0.72, 3.8, b.depth * 0.26)),
        storefrontMat
      );
      shop.position.set(0, 2.0, -b.depth * 0.3);
      shop.castShadow = true;
      detailGroup.add(shop);

      detailGroup.position.set(b.x, 0, b.z);
      chunk.group.add(detailGroup);
      buildingColliders.push({
        minX: b.x - b.width * 0.38,
        maxX: b.x + b.width * 0.38,
        minZ: b.z - b.depth * 0.45,
        maxZ: b.z - b.depth * 0.14,
        height: 4.5,
      });
      staticColliders.push({
        kind: 'box',
        x: b.x,
        y: 2.1,
        z: b.z - b.depth * 0.3,
        hx: b.width * 0.365,
        hy: 2.1,
        hz: b.depth * 0.14,
        friction: 0.3,
        restitution: 0.18,
      });
      return;
    }

    if (b.category === 'house') {
      // Detailed suburban/urban house with raised stone chabotra terrace, gable roof, framed windows & covered porch
      const chabotraH = 0.32;
      const chabotraCurb = new THREE.Mesh(
        track(new THREE.BoxGeometry(b.width + 1.5, chabotraH, b.depth + 1.5)),
        curbMat
      );
      chabotraCurb.position.y = chabotraH * 0.5;
      chabotraCurb.receiveShadow = true;
      const yard = new THREE.Mesh(
        track(new THREE.BoxGeometry(b.width + 1.15, 0.06, b.depth + 1.15)),
        turfMat
      );
      yard.position.y = chabotraH + 0.02;
      yard.receiveShadow = true;
      detailGroup.add(chabotraCurb, yard);

      const hw = b.width * 0.78;
      const hd = b.depth * 0.74;
      const hh = Math.max(4.8, b.height * 0.65);
      const wall = new THREE.Mesh(track(new THREE.BoxGeometry(hw, hh, hd)), brickHouseMat);
      wall.position.y = chabotraH + hh / 2;
      wall.castShadow = true;
      wall.receiveShadow = true;
      detailGroup.add(wall);

      // Stone foundation plinth + mid-wall belt trim + roof fascia eaves
      const foundation = new THREE.Mesh(track(new THREE.BoxGeometry(hw + 0.24, 0.45, hd + 0.24)), curbMat);
      foundation.position.y = chabotraH + 0.22;
      const beltTrim = new THREE.Mesh(track(new THREE.BoxGeometry(hw + 0.16, 0.16, hd + 0.16)), trimStoneMat);
      beltTrim.position.y = chabotraH + hh * 0.52;
      const eaves = new THREE.Mesh(track(new THREE.BoxGeometry(hw + 0.55, 0.22, hd + 0.55)), fuelCanopyMat);
      eaves.position.y = chabotraH + hh;
      detailGroup.add(foundation, beltTrim, eaves);

      const roof = new THREE.Mesh(
        track(new THREE.ConeGeometry(Math.max(hw, hd) * 0.76, b.height * 0.4, 4)),
        gableRoofMat
      );
      roof.position.y = chabotraH + hh + (b.height * 0.2);
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      detailGroup.add(roof);

      // Covered front porch deck (chabotra steps), columns & awning canopy
      const porch = new THREE.Mesh(
        track(new THREE.BoxGeometry(hw * 0.48, 0.34, 1.95)),
        curbMat
      );
      porch.position.set(0, chabotraH + 0.14, hd / 2 + 0.85);
      const porchCanopy = new THREE.Mesh(
        track(new THREE.BoxGeometry(hw * 0.46, 0.18, 1.95)),
        gableRoofMat
      );
      porchCanopy.position.set(0, chabotraH + 2.95, hd / 2 + 0.85);
      const pColGeo = track(new THREE.BoxGeometry(0.16, 2.65, 0.16));
      for (const px of [-hw * 0.19, hw * 0.19]) {
        const pCol = new THREE.Mesh(pColGeo, fuelCanopyMat);
        pCol.position.set(px, chabotraH + 1.62, hd / 2 + 1.66);
        detailGroup.add(pCol);
      }
      detailGroup.add(porch, porchCanopy);

      // Framed front door + crisp framed multi-floor windows + roof chimney + yard hedge
      const doorFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 2.46, 0.12)), fuelCanopyMat);
      doorFrame.position.set(0, chabotraH + 1.4, hd / 2 + 0.04);
      const door = new THREE.Mesh(track(new THREE.BoxGeometry(1.12, 2.3, 0.16)), storefrontMat);
      door.position.set(0, chabotraH + 1.34, hd / 2 + 0.07);

      const frameGeo = track(new THREE.BoxGeometry(1.62, 1.48, 0.1));
      const winGeo = track(new THREE.BoxGeometry(1.36, 1.22, 0.14));
      const mullionGeo = track(new THREE.BoxGeometry(0.08, 1.24, 0.16));
      const sillGeo = track(new THREE.BoxGeometry(1.74, 0.12, 0.2));
      const winFloors = hh > 5.8 ? [chabotraH + 1.94, chabotraH + 1.94 + hh * 0.48] : [chabotraH + 1.94];
      for (const wy of winFloors) {
        for (const wx of [-hw * 0.3, hw * 0.3]) {
          for (const zSign of [1, -1]) {
            const zWall = zSign * (hd / 2 + 0.03);
            const wf = new THREE.Mesh(frameGeo, fuelCanopyMat);
            wf.position.set(wx, wy, zWall);
            const wg = new THREE.Mesh(winGeo, shopGlassMat);
            wg.position.set(wx, wy, zWall + zSign * 0.02);
            const wm = new THREE.Mesh(mullionGeo, fuelCanopyMat);
            wm.position.set(wx, wy, zWall + zSign * 0.03);
            const ws = new THREE.Mesh(sillGeo, trimStoneMat);
            ws.position.set(wx, wy - 0.72, zWall + zSign * 0.06);
            detailGroup.add(wf, wg, wm, ws);
          }
        }
      }
      // Side windows on east/west house walls
      const sideFrameGeo = track(new THREE.BoxGeometry(0.1, 1.45, 1.55));
      const sideGlassGeo = track(new THREE.BoxGeometry(0.14, 1.2, 1.3));
      for (const xSign of [1, -1]) {
        const xWall = xSign * (hw / 2 + 0.03);
        for (const wz of [-hd * 0.22, hd * 0.22]) {
          const sf = new THREE.Mesh(sideFrameGeo, fuelCanopyMat);
          sf.position.set(xWall, chabotraH + 2.04, wz);
          const sg = new THREE.Mesh(sideGlassGeo, shopGlassMat);
          sg.position.set(xWall + xSign * 0.02, chabotraH + 2.04, wz);
          detailGroup.add(sf, sg);
        }
      }

      const chimney = new THREE.Mesh(track(new THREE.BoxGeometry(0.78, 2.2, 0.78)), brickHouseMat);
      chimney.position.set(hw * 0.24, chabotraH + hh + b.height * 0.25, -hd * 0.18);
      const hedge = new THREE.Mesh(track(new THREE.BoxGeometry(hw * 0.88, 0.68, 0.68)), turfMat);
      hedge.position.set(0, chabotraH + 0.34, hd / 2 + 1.95);
      detailGroup.add(doorFrame, door, chimney, hedge);

      detailGroup.position.set(b.x, 0, b.z);
      chunk.group.add(detailGroup);
      buildingColliders.push({
        minX: b.x - hw / 2 - 0.5,
        maxX: b.x + hw / 2 + 0.5,
        minZ: b.z - hd / 2 - 0.5,
        maxZ: b.z + hd / 2 + 0.5,
        height: b.height + chabotraH,
      });
      // Raised house chabotra / yard + house body + porch + hedge colliders
      staticColliders.push(
        {
          kind: 'box',
          x: b.x,
          y: chabotraH * 0.5,
          z: b.z,
          hx: (b.width + 1.5) * 0.5,
          hy: chabotraH * 0.5,
          hz: (b.depth + 1.5) * 0.5,
          friction: 0.45,
          restitution: 0.12,
        },
        {
          kind: 'box',
          x: b.x,
          y: chabotraH + hh * 0.5,
          z: b.z,
          hx: hw * 0.5 + 0.15,
          hy: hh * 0.5 + 0.5,
          hz: hd * 0.5 + 0.15,
          friction: 0.3,
          restitution: 0.18,
        },
        {
          kind: 'box',
          x: b.x,
          y: chabotraH + 1.5,
          z: b.z + hd / 2 + 0.85,
          hx: hw * 0.25,
          hy: 1.5,
          hz: 1.0,
          friction: 0.3,
          restitution: 0.18,
        },
        {
          kind: 'box',
          x: b.x,
          y: chabotraH + 0.34,
          z: b.z + hd / 2 + 1.95,
          hx: hw * 0.44,
          hy: 0.38,
          hz: 0.36,
          friction: 0.4,
          restitution: 0.15,
        }
      );
      return;
    }

    // Standard multi-story buildings (apartments, shops, offices, hotels, commercial) wrapped in LOD
    const plinth = new THREE.Mesh(
      track(new THREE.BoxGeometry(b.width + 1.8, 0.24, b.depth + 1.8)),
      curbMat
    );
    plinth.position.y = 0.12;
    plinth.receiveShadow = true;
    detailGroup.add(plinth);

    const podiumH = Math.min(4.2, b.height * 0.28);
    const podium = new THREE.Mesh(
      track(new THREE.BoxGeometry(b.width, podiumH, b.depth)),
      storefrontMat
    );
    podium.position.y = 0.18 + podiumH / 2;
    podium.castShadow = true;
    podium.receiveShadow = true;
    detailGroup.add(podium);

    // 3D Ground-floor shopfront display windows with vertical steel mullions
    const displayWinF = new THREE.Mesh(
      track(new THREE.BoxGeometry(b.width * 0.78, podiumH * 0.58, b.depth + 0.1)),
      shopGlassMat
    );
    displayWinF.position.y = 0.18 + podiumH * 0.48;
    const displayWinS = new THREE.Mesh(
      track(new THREE.BoxGeometry(b.width + 0.1, podiumH * 0.58, b.depth * 0.78)),
      shopGlassMat
    );
    displayWinS.position.y = 0.18 + podiumH * 0.48;
    detailGroup.add(displayWinF, displayWinS);

    const mullionGeo = track(new THREE.BoxGeometry(0.16, podiumH * 0.62, b.depth + 0.16));
    for (const mx of [-b.width * 0.24, 0, b.width * 0.24]) {
      const mul = new THREE.Mesh(mullionGeo, storefrontMat);
      mul.position.set(mx, 0.18 + podiumH * 0.48, 0);
      detailGroup.add(mul);
    }
    const mullionSideGeo = track(new THREE.BoxGeometry(b.width + 0.16, podiumH * 0.62, 0.16));
    for (const mz of [-b.depth * 0.24, 0, b.depth * 0.24]) {
      const mulS = new THREE.Mesh(mullionSideGeo, storefrontMat);
      mulS.position.set(0, 0.18 + podiumH * 0.48, mz);
      detailGroup.add(mulS);
    }

    if (b.category === 'commercial' || b.category === 'hotel' || b.category === 'shop') {
      const awning = new THREE.Mesh(
        track(new THREE.BoxGeometry(b.width + 0.85, 0.24, b.depth + 0.85)),
        awningMat
      );
      awning.position.y = 0.18 + podiumH;
      detailGroup.add(awning);
    }

    const upperH = Math.max(4, b.height - podiumH);
    const mat = buildingMaterials[b.styleSeed % buildingMaterials.length];
    const upper = new THREE.Mesh(
      track(
        withFacadeUv(
          new THREE.BoxGeometry(b.width * 0.94, upperH, b.depth * 0.94),
          b.width * 0.94,
          upperH,
          b.depth * 0.94
        )
      ),
      mat
    );
    upper.position.y = 0.18 + podiumH + upperH / 2;
    upper.castShadow = true;
    upper.receiveShadow = true;
    detailGroup.add(upper);

    // 3D corner architectural pilasters framing tower volume
    const pilGeo = track(new THREE.BoxGeometry(0.55, upperH + 0.2, 0.55));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pil = new THREE.Mesh(pilGeo, trimStoneMat);
        pil.position.set(sx * (b.width * 0.47), 0.18 + podiumH + upperH / 2, sz * (b.depth * 0.47));
        detailGroup.add(pil);
      }
    }

    // Apartment balconies with railings on alternating floors
    if (b.category === 'apartment' && upperH > 8) {
      const balconyGeo = track(new THREE.BoxGeometry(b.width * 0.38, 0.22, 0.9));
      const railBarGeo = track(new THREE.BoxGeometry(b.width * 0.38, 0.08, 0.08));
      const railPostGeo = track(new THREE.BoxGeometry(0.08, 0.78, 0.08));
      const floorStep = 4.2;
      for (let fy = 0.18 + podiumH + 3.2; fy < b.height - 2; fy += floorStep) {
        for (const zDir of [1, -1]) {
          const zSlab = zDir * b.depth * 0.49;
          const zRail = zDir * (b.depth * 0.49 + 0.4);
          const bal = new THREE.Mesh(balconyGeo, balconyMat);
          bal.position.set(0, fy, zSlab);
          const topRail = new THREE.Mesh(railBarGeo, trimStoneMat);
          topRail.position.set(0, fy + 0.78, zRail);
          const postL = new THREE.Mesh(railPostGeo, trimStoneMat);
          postL.position.set(-b.width * 0.18, fy + 0.39, zRail);
          const postR = new THREE.Mesh(railPostGeo, trimStoneMat);
          postR.position.set(b.width * 0.18, fy + 0.39, zRail);
          detailGroup.add(bal, topRail, postL, postR);
        }
      }
    }

    const cornice = new THREE.Mesh(
      track(new THREE.BoxGeometry(b.width * 1.01, 0.42, b.depth * 1.01)),
      trimStoneMat
    );
    cornice.position.y = 0.18 + podiumH + upperH + 0.15;
    detailGroup.add(cornice);

    const parapet = new THREE.Mesh(
      track(new THREE.BoxGeometry(b.width * 0.98, 0.6, b.depth * 0.98)),
      roofMat
    );
    parapet.position.y = 0.18 + podiumH + upperH + 0.45;
    detailGroup.add(parapet);

    const hvac = new THREE.Mesh(
      track(new THREE.BoxGeometry(b.width * 0.34, 1.6, b.depth * 0.34)),
      roofMat
    );
    hvac.position.set(b.width * 0.12, 0.18 + podiumH + upperH + 1.35, 0);
    detailGroup.add(hvac);

    // Rooftop cylindrical water tank / spire detail on taller towers
    if (b.height > 20) {
      const tank = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.95, 0.95, 1.8, 12)),
        trimStoneMat
      );
      tank.position.set(-b.width * 0.2, 0.18 + podiumH + upperH + 1.45, -b.depth * 0.15);
      detailGroup.add(tank);
    }

    detailGroup.position.set(b.x, 0, b.z);
    chunk.group.add(detailGroup);

    buildingColliders.push({
      minX: b.x - b.width / 2 - 0.5,
      maxX: b.x + b.width / 2 + 0.5,
      minZ: b.z - b.depth / 2 - 0.5,
      maxZ: b.z + b.depth / 2 + 0.5,
      height: b.height,
    });
    staticColliders.push(
      {
        kind: 'box',
        x: b.x,
        y: 0.12,
        z: b.z,
        hx: (b.width + 1.8) * 0.5,
        hy: 0.12,
        hz: (b.depth + 1.8) * 0.5,
        friction: 0.45,
        restitution: 0.12,
      },
      {
        kind: 'box',
        x: b.x,
        y: Math.max(4, b.height * 0.5) + 0.18,
        z: b.z,
        hx: b.width * 0.5 + 0.25,
        hy: Math.max(4, b.height * 0.5) + 0.18,
        hz: b.depth * 0.5 + 0.25,
        friction: 0.3,
        restitution: 0.18,
      }
    );
  };

  for (const b of geo.buildings) {
    addBuildingToChunk(b);
  }

  // 4. Landmarks
  for (const lm of geo.landmarks) {
    buildLandmarkMesh(lm, worldGroup, buildingColliders, staticColliders, track);
  }

  // 5. InstancedMesh Trees, Streetlamps, Road Signs & Sidewalk Furniture
  const propPositions: { x: number; z: number; angle: number; kind: 'tree' | 'lamp' | 'sign' | 'bench' }[] = [];
  for (const seg of geo.segments) {
    if (bridgeSet.has(seg.id)) continue;
    const a = nodesById.get(seg.from);
    const b = nodesById.get(seg.to);
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const nx = dx / len;
    const nz = dz / len;
    const px = -nz;
    const pz = nx;
    const angle = Math.atan2(dx, dz);
    const sideOffset = seg.width / 2 + 1.85;
    const dStart = a.isRoundabout ? 18 : 16;
    const dEnd = b.isRoundabout ? 18 : 16;
    for (let d = dStart; d <= len - dEnd; d += 18) {
      const bx = a.x + nx * d;
      const bz = a.z + nz * d;
      const idx = Math.round(d / 18);
      propPositions.push({
        x: bx + px * sideOffset,
        z: bz + pz * sideOffset,
        angle,
        kind: idx % 3 === 0 ? 'sign' : idx % 2 === 0 ? 'tree' : 'lamp',
      });
      propPositions.push({
        x: bx - px * sideOffset,
        z: bz - pz * sideOffset,
        angle: angle + Math.PI,
        kind: idx % 3 === 1 ? 'bench' : idx % 2 === 1 ? 'tree' : 'lamp',
      });
    }
  }

  const treePositions = propPositions.filter((p) => p.kind === 'tree');
  const lampPositions = propPositions.filter((p) => p.kind === 'lamp');
  const signPositions = propPositions.filter((p) => p.kind === 'sign');
  const benchPositions = propPositions.filter((p) => p.kind === 'bench');

  const dummy = new THREE.Object3D();

  if (treePositions.length > 0) {
    // Organic multi-cluster canopy + tapered root-flared trunk + sidewalk tree planter curb
    const pitGeo = track(new THREE.BoxGeometry(1.35, 0.16, 1.35));
    const trunkGeo = track(new THREE.CylinderGeometry(0.15, 0.29, 2.75, 10));
    const crownGeo = track(new THREE.IcosahedronGeometry(1.22, 1));
    const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.92 }));
    const crownMat = track(
      new THREE.MeshStandardMaterial({ color: city.palette.foliageColor, roughness: 0.86 })
    );

    const pits = new THREE.InstancedMesh(pitGeo, curbMat, treePositions.length);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treePositions.length * 3);
    trunks.castShadow = true;
    crowns.castShadow = true;

    const tint = new THREE.Color();
    const clusterOffsets = [
      [0, 3.65, 0, 1.15, 1.15, 1.15],
      [0.72, 3.15, 0.42, 0.82, 0.78, 0.82],
      [-0.68, 3.25, -0.38, 0.86, 0.8, 0.86],
    ];
    treePositions.forEach((p, i) => {
      const s = 0.88 + ((i * 37) % 28) / 100;
      const rotY = (i * 1.17) % (Math.PI * 2);
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);

      dummy.rotation.set(0, 0, 0);
      dummy.position.set(p.x, SIDEWALK_TOP_Y + 0.06, p.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pits.setMatrixAt(i, dummy.matrix);

      dummy.rotation.set(0, rotY, 0);
      dummy.position.set(p.x, SIDEWALK_TOP_Y + 1.38 * s, p.z);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      staticColliders.push(
        {
          kind: 'box',
          x: p.x,
          y: SIDEWALK_TOP_Y + 0.07,
          z: p.z,
          hx: 0.68,
          hy: 0.08,
          hz: 0.68,
          friction: 0.4,
          restitution: 0.12,
        },
        {
          kind: 'cylinder',
          x: p.x,
          y: SIDEWALK_TOP_Y + 1.8,
          z: p.z,
          radius: 0.34 * s,
          halfHeight: 1.8,
          friction: 0.35,
          restitution: 0.22,
        }
      );

      clusterOffsets.forEach((off, cIdx) => {
        const idx = i * 3 + cIdx;
        const ox = off[0] * s;
        const oz = off[2] * s;
        dummy.rotation.set(0, rotY + cIdx * 0.8, 0);
        dummy.position.set(
          p.x + ox * cosR - oz * sinR,
          SIDEWALK_TOP_Y + off[1] * s,
          p.z + ox * sinR + oz * cosR
        );
        dummy.scale.set(off[3] * s, off[4] * s, off[5] * s);
        dummy.updateMatrix();
        crowns.setMatrixAt(idx, dummy.matrix);

        tint.set(city.palette.foliageColor).offsetHSL(0, 0, (((i + cIdx) % 5) - 2) * 0.032);
        crowns.setColorAt(idx, tint);
      });
    });
    pits.instanceMatrix.needsUpdate = true;
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    pits.computeBoundingSphere();
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    worldGroup.add(pits, trunks, crowns);
  }

  if (lampPositions.length > 0) {
    // Tapered steel lamp post + cantilevered outreach arm + luminaire housing
    const lampPoleGeo = track(new THREE.CylinderGeometry(0.075, 0.135, 5.5, 10));
    const lampArmGeo = track(new THREE.BoxGeometry(1.55, 0.09, 0.09));
    const bulbGeo = track(new THREE.BoxGeometry(0.58, 0.14, 0.28));
    const lampPoles = new THREE.InstancedMesh(lampPoleGeo, poleMat, lampPositions.length);
    const lampArms = new THREE.InstancedMesh(lampArmGeo, poleMat, lampPositions.length);
    const lampBulbs = new THREE.InstancedMesh(bulbGeo, surfaces.lampBulbs, lampPositions.length);

    lampPositions.forEach((p, i) => {
      const sideSin = Math.cos(p.angle);
      const sideCos = -Math.sin(p.angle);
      dummy.rotation.set(0, p.angle, 0);
      dummy.position.set(p.x, SIDEWALK_TOP_Y + 2.75, p.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampPoles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x - sideSin * 0.72, SIDEWALK_TOP_Y + 5.45, p.z - sideCos * 0.72);
      dummy.updateMatrix();
      lampArms.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x - sideSin * 1.38, SIDEWALK_TOP_Y + 5.38, p.z - sideCos * 1.38);
      dummy.updateMatrix();
      lampBulbs.setMatrixAt(i, dummy.matrix);
      lampHeads.push(dummy.position.clone());

      staticColliders.push({
        kind: 'cylinder',
        x: p.x,
        y: SIDEWALK_TOP_Y + 2.75,
        z: p.z,
        radius: 0.2,
        halfHeight: 2.75,
        friction: 0.25,
        restitution: 0.2,
      });
    });
    lampPoles.instanceMatrix.needsUpdate = true;
    lampArms.instanceMatrix.needsUpdate = true;
    lampBulbs.instanceMatrix.needsUpdate = true;
    lampPoles.computeBoundingSphere();
    lampArms.computeBoundingSphere();
    lampBulbs.computeBoundingSphere();
    worldGroup.add(lampPoles, lampArms, lampBulbs);
  }

  if (signPositions.length > 0) {
    const signPostGeo = track(new THREE.CylinderGeometry(0.048, 0.055, 2.65, 8));
    const signBoardGeo = track(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 8));
    signBoardGeo.rotateX(Math.PI / 2);
    const signMat = track(new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.42, metalness: 0.25 }));
    const signPosts = new THREE.InstancedMesh(signPostGeo, poleMat, signPositions.length);
    const signBoards = new THREE.InstancedMesh(signBoardGeo, signMat, signPositions.length);

    signPositions.forEach((p, i) => {
      dummy.rotation.set(0, p.angle, 0);
      dummy.position.set(p.x, SIDEWALK_TOP_Y + 1.32, p.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      signPosts.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, SIDEWALK_TOP_Y + 2.58, p.z);
      dummy.updateMatrix();
      signBoards.setMatrixAt(i, dummy.matrix);

      staticColliders.push({
        kind: 'cylinder',
        x: p.x,
        y: SIDEWALK_TOP_Y + 1.32,
        z: p.z,
        radius: 0.16,
        halfHeight: 1.32,
        friction: 0.25,
        restitution: 0.2,
      });
    });
    signPosts.instanceMatrix.needsUpdate = true;
    signBoards.instanceMatrix.needsUpdate = true;
    worldGroup.add(signPosts, signBoards);
  }

  if (benchPositions.length > 0) {
    // Grounded park bench: timber seat slats, angled backrest, armrests & tucked cast-iron frames
    const seatGeo = track(new THREE.BoxGeometry(1.58, 0.08, 0.48));
    const backGeo = track(new THREE.BoxGeometry(1.58, 0.34, 0.07));
    const legGeo = track(new THREE.BoxGeometry(0.08, 0.42, 0.42));
    const armGeo = track(new THREE.BoxGeometry(0.07, 0.16, 0.46));
    const benchMat = track(new THREE.MeshStandardMaterial({ color: 0x8b4513, roughness: 0.78 }));
    const seats = new THREE.InstancedMesh(seatGeo, benchMat, benchPositions.length);
    const backs = new THREE.InstancedMesh(backGeo, benchMat, benchPositions.length);
    const legs = new THREE.InstancedMesh(legGeo, poleMat, benchPositions.length * 2);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, benchPositions.length * 2);

    benchPositions.forEach((p, i) => {
      const rot = p.angle + Math.PI / 2;
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);
      dummy.rotation.set(0, rot, 0);
      dummy.position.set(p.x, SIDEWALK_TOP_Y + 0.44, p.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      seats.setMatrixAt(i, dummy.matrix);

      dummy.rotation.set(-0.14, rot, 0);
      dummy.position.set(p.x - sinR * 0.2, SIDEWALK_TOP_Y + 0.68, p.z - cosR * 0.2);
      dummy.updateMatrix();
      backs.setMatrixAt(i, dummy.matrix);

      for (const [legIdx, lx] of [
        [0, -0.64],
        [1, 0.64],
      ] as const) {
        dummy.rotation.set(0, rot, 0);
        dummy.position.set(p.x + cosR * lx, SIDEWALK_TOP_Y + 0.24, p.z - sinR * lx);
        dummy.updateMatrix();
        legs.setMatrixAt(i * 2 + legIdx, dummy.matrix);

        dummy.position.set(p.x + cosR * (lx * 1.12), SIDEWALK_TOP_Y + 0.54, p.z - sinR * (lx * 1.12));
        dummy.updateMatrix();
        arms.setMatrixAt(i * 2 + legIdx, dummy.matrix);
      }

      staticColliders.push({
        kind: 'box',
        x: p.x,
        y: SIDEWALK_TOP_Y + 0.42,
        z: p.z,
        hx: 0.82,
        hy: 0.42,
        hz: 0.3,
        rotY: rot,
        friction: 0.3,
        restitution: 0.18,
      });
    });
    seats.instanceMatrix.needsUpdate = true;
    backs.instanceMatrix.needsUpdate = true;
    legs.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    seats.computeBoundingSphere();
    backs.computeBoundingSphere();
    legs.computeBoundingSphere();
    arms.computeBoundingSphere();
    worldGroup.add(seats, backs, legs, arms);
  }

  // Tokyo Shibuya authentic urban street details: glowing vending machines & avenue highway gantries
  if (city.id === 'tokyo_shibuya') {
    const vendingSpots = signPositions.filter((_, idx) => idx % 2 === 0).slice(0, 24);
    if (vendingSpots.length > 0) {
      const vmBodyGeo = track(new THREE.BoxGeometry(0.95, 1.82, 0.68));
      const vmFaceGeo = track(new THREE.BoxGeometry(0.76, 1.02, 0.04));
      const vmBodyMat = track(
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.38, metalness: 0.22 })
      );
      const vmFaceMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xe0f2fe,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.55,
          roughness: 0.22,
        })
      );
      const vmBodies = new THREE.InstancedMesh(vmBodyGeo, vmBodyMat, vendingSpots.length);
      const vmFaces = new THREE.InstancedMesh(vmFaceGeo, vmFaceMat, vendingSpots.length);
      vendingSpots.forEach((p, i) => {
        const rot = p.angle - Math.PI / 2;
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        dummy.rotation.set(0, rot, 0);
        dummy.scale.set(1, 1, 1);
        const vmX = p.x + sinR * 0.45;
        const vmZ = p.z + cosR * 0.45;
        dummy.position.set(vmX, SIDEWALK_TOP_Y + 0.91, vmZ);
        dummy.updateMatrix();
        vmBodies.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x + sinR * 0.1, SIDEWALK_TOP_Y + 1.15, p.z + cosR * 0.1);
        dummy.updateMatrix();
        vmFaces.setMatrixAt(i, dummy.matrix);

        staticColliders.push({
          kind: 'box',
          x: vmX,
          y: SIDEWALK_TOP_Y + 0.91,
          z: vmZ,
          hx: 0.5,
          hy: 0.91,
          hz: 0.38,
          rotY: rot,
          friction: 0.3,
          restitution: 0.18,
        });
      });
      vmBodies.instanceMatrix.needsUpdate = true;
      vmFaces.instanceMatrix.needsUpdate = true;
      vmBodies.computeBoundingSphere();
      vmFaces.computeBoundingSphere();
      worldGroup.add(vmBodies, vmFaces);
    }

    const gantrySegs = geo.segments.filter((s, idx) => idx % 5 === 1 && s.width >= 10).slice(0, 8);
    if (gantrySegs.length > 0) {
      const gantryMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: textures.tokyoGantrySignMap,
          roughness: 0.36,
          metalness: 0.12,
        })
      );
      const postGeo = track(new THREE.CylinderGeometry(0.14, 0.16, 6.2, 8));
      const beamGeo = track(new THREE.BoxGeometry(14.8, 0.26, 0.26));
      const boardGeo = track(new THREE.BoxGeometry(5.6, 1.35, 0.14));
      for (const seg of gantrySegs) {
        const a = nodesById.get(seg.from);
        const b = nodesById.get(seg.to);
        if (!a || !b) continue;
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        const gGroup = new THREE.Group();
        gGroup.position.set(mx, 0, mz);
        gGroup.rotation.y = yaw;
        const spanHalf = seg.width * 0.5 + 1.1;
        const pL = new THREE.Mesh(postGeo, poleMat);
        pL.position.set(spanHalf, 3.1, 0);
        const pR = new THREE.Mesh(postGeo, poleMat);
        pR.position.set(-spanHalf, 3.1, 0);
        const beam = new THREE.Mesh(beamGeo, poleMat);
        beam.position.set(0, 5.95, 0);
        beam.scale.x = (spanHalf * 2 + 0.4) / 14.8;
        const signL = new THREE.Mesh(boardGeo, gantryMat);
        signL.position.set(2.4, 5.85, 0.16);
        const signR = new THREE.Mesh(boardGeo, gantryMat);
        signR.position.set(-2.4, 5.85, -0.16);
        signR.rotation.y = Math.PI;
        gGroup.add(pL, pR, beam, signL, signR);
        worldGroup.add(gGroup);

        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        for (const postSide of [-1, 1]) {
          const lx = postSide * spanHalf;
          staticColliders.push({
            kind: 'cylinder',
            x: mx + lx * cosY,
            y: 3.1,
            z: mz - lx * sinY,
            radius: 0.24,
            halfHeight: 3.1,
            friction: 0.25,
            restitution: 0.2,
          });
        }
      }
    }
  }

  // Collapse the thousands of small static parts into one mesh per material and area
  mergeStaticMeshes(roadGroup).forEach(track);
  for (const chunk of chunks.values()) mergeStaticMeshes(chunk.group).forEach(track);

  const updateStreaming = (playerX: number, playerZ: number, _camera?: THREE.Camera, chunkRadius = 2) => {
    const pcx = Math.floor(playerX / CHUNK_SIZE);
    const pcz = Math.floor(playerZ / CHUNK_SIZE);
    for (const chunk of chunks.values()) {
      const dist = Math.max(Math.abs(chunk.cx - pcx), Math.abs(chunk.cz - pcz));
      chunk.group.visible = dist <= chunkRadius;
    }
  };

  return {
    worldGroup,
    buildingColliders,
    staticColliders,
    trafficLights,
    lampHeads,
    setConditions: surfaces.setConditions,
    updateStreaming,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

function buildLandmarkMesh(
  lm: CityLandmark,
  worldGroup: THREE.Group,
  colliders: BuildingColliderBox[],
  staticColliders: StaticColliderSpec[],
  track: <T extends { dispose: () => void }>(item: T) => T
): void {
  const g = new THREE.Group();
  g.position.set(lm.x, 0, lm.z);

  const stoneMat = track(new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.65, metalness: 0.1 }));
  const glassMat = track(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.75 }));
  const accentMat = track(
    new THREE.MeshStandardMaterial({
      color: lm.accentHex,
      emissive: lm.accentHex,
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.6,
    })
  );

  const base = new THREE.Mesh(track(new THREE.CylinderGeometry(12, 13.5, 1.4, 8)), stoneMat);
  base.position.y = 0.7;
  base.receiveShadow = true;
  g.add(base);

  staticColliders.push({
    kind: 'cylinder',
    x: lm.x,
    y: 0.7,
    z: lm.z,
    radius: 12.8,
    halfHeight: 0.7,
    friction: 0.35,
    restitution: 0.15,
  });

  if (lm.kind === 'arch') {
    const pillarGeo = track(new THREE.BoxGeometry(3.2, lm.height * 0.55, 3.2));
    const pL = new THREE.Mesh(pillarGeo, stoneMat);
    pL.position.set(-5.2, lm.height * 0.275, 0);
    pL.castShadow = true;
    const pR = new THREE.Mesh(pillarGeo, stoneMat);
    pR.position.set(5.2, lm.height * 0.275, 0);
    pR.castShadow = true;
    const lintel = new THREE.Mesh(track(new THREE.BoxGeometry(14.5, 4.2, 4.0)), accentMat);
    lintel.position.set(0, lm.height * 0.56, 0);
    const crown = new THREE.Mesh(track(new THREE.ConeGeometry(4.5, 12, 4)), glassMat);
    crown.position.set(0, lm.height * 0.56 + 8, 0);
    crown.rotation.y = Math.PI / 4;
    g.add(pL, pR, lintel, crown);

    for (const px of [-5.2, 5.2]) {
      staticColliders.push({
        kind: 'box',
        x: lm.x + px,
        y: lm.height * 0.28,
        z: lm.z,
        hx: 1.7,
        hy: lm.height * 0.28,
        hz: 1.7,
        friction: 0.3,
        restitution: 0.18,
      });
    }
  } else {
    const shaft = new THREE.Mesh(track(new THREE.CylinderGeometry(3.8, 6.2, lm.height * 0.68, 8)), stoneMat);
    shaft.position.y = lm.height * 0.34;
    shaft.castShadow = true;
    const deck = new THREE.Mesh(track(new THREE.CylinderGeometry(6.5, 5.2, 3.5, 12)), glassMat);
    deck.position.y = lm.height * 0.68;
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(6.6, 0.45, 8, 24)), accentMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = lm.height * 0.68;
    const spire = new THREE.Mesh(track(new THREE.ConeGeometry(1.4, lm.height * 0.32, 8)), accentMat);
    spire.position.y = lm.height * 0.85;
    g.add(shaft, deck, ring, spire);

    staticColliders.push({
      kind: 'cylinder',
      x: lm.x,
      y: lm.height * 0.35,
      z: lm.z,
      radius: 6.2,
      halfHeight: lm.height * 0.35,
      friction: 0.3,
      restitution: 0.18,
    });
  }

  worldGroup.add(g);
  colliders.push({
    minX: lm.x - 12.5,
    maxX: lm.x + 12.5,
    minZ: lm.z - 12.5,
    maxZ: lm.z + 12.5,
    height: lm.height,
  });
}
