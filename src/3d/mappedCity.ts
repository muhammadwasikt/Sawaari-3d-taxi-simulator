import { GROUND_ORDER } from './nightLights';
import { Insight } from './insight';
import { PIECE_M as GROUP_M } from './insightRules.mjs';
import { signMirror } from './vehicles/streetMirror';
import { Steam } from './steam';
import { ACROSS, lessSky, look, wearGround, softLight, stripedKerb, wearPaint } from './look';
import { toBox, type Box } from '../sim/scenes/ground';
import { asset } from '../config/paths';
import * as THREE from 'three';
import { freeze } from './skipHidden';
import { CityBatch, Field } from './cityBatches';
import { layeredCity, layeredWalls, withColour, withLayer } from './layered';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { limitOnSign, usesMiles } from '../game/units';
import { cityEdge } from './cityEdge';
import { buildRoadGraph, type DirectedEdge } from '../game/navigation';
import { junctionRadius, laneOffset } from '../game/roadPath';
import type { CityDefinition, CityGeographyData, MapPolygon, RoadNode } from '../types';
import { createCityDetailTextures, screenPictures, SHOP_BAYS, SIGN_COLUMNS, SIGN_ROWS } from './cityTextures';
import { assetLoader } from './assetLoader';
import { CityKit, type KitSpot, type KitWall } from './cityKit';
import { KIT_RULES } from './kitRules';
import { MeshBuffer } from './meshBuffer';
import { createSurfaceMaterials } from './surfaceMaterials';
import { breathe, Nearby, rest } from './pace';
import type { TextureBundle } from './textures';
import type { CityWorldResult, ParkedCar, Seat, StaticColliderSpec, TrafficLightVisual } from './worldBuilder';
import { VEHICLE_CATALOG } from '../constants';
import { ASPHALT_TILE_M, FACADE_TILE_BAYS, FACADE_TILE_FLOORS, FLOOR_HEIGHT_M, PAVING_TILE_M } from './worldUv';

const ROAD_Y = 0.02;
const LAND_Y = 0.14;
const PAINT_Y = 0.032;
const WATER_Y = -0.7;
/** Beams under a house that a street runs through. */
const BEAM_EVERY_M = 2.8;
const STREET_FLOOR_M = 4;
const SHOP_BAY_M = 4;
const BAY_M = 3.2;

type Kind = 'plain' | 'work' | 'home' | 'transport' | 'civic' | 'roof' | 'pillar' | 'bridge';
/** The last two are ours: columns under houses, and glazed bridges across a street (scripts/lib/carry.mjs). */
const KINDS: Kind[] = ['plain', 'work', 'home', 'transport', 'civic', 'roof', 'pillar', 'bridge'];

interface Building {
  kind: Kind;
  seed: number;
  height: number;
  underside: number;
  grounded: boolean;
  ring: THREE.Vector2[];
}

interface Group {
  gx: number;
  gz: number;
  buffers: Map<THREE.Material, MeshBuffer>;
}

/** Side of a square in the list of streets by place. */
const STREET_CELL_M = 8;

/** One-metre occupancy grid, for "is this point road / building?" checks. */
class Mask {
  private readonly size: number;
  private readonly data: Uint8Array;

  private constructor(private readonly half: number) {
    this.size = half * 2;
    this.data = new Uint8Array(this.size * this.size);
  }

  static async of(half: number, polygons: Iterable<THREE.Vector2[][]>): Promise<Mask> {
    const mask = new Mask(half);
    const { size, data } = mask;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#fff';
    for (const rings of polygons) {
      ctx.beginPath();
      for (const ring of rings) {
        ring.forEach((p, i) => (i ? ctx.lineTo(p.x + half, p.y + half) : ctx.moveTo(p.x + half, p.y + half)));
        ctx.closePath();
      }
      ctx.fill('evenodd');
      await rest();
    }
    const rows = 128;
    for (let y = 0; y < size; y += rows) {
      // Whole points at once: how solid each is stands in its last byte
      const points = new Uint32Array(ctx.getImageData(0, y, size, Math.min(rows, size - y)).data.buffer);
      for (let i = 0, to = y * size; i < points.length; i++) data[to++] = points[i] >>> 24;
      await rest();
    }
    return mask;
  }

  has(x: number, z: number): boolean {
    const px = Math.floor(x + this.half);
    const pz = Math.floor(z + this.half);
    if (px < 0 || pz < 0 || px >= this.size || pz >= this.size) return false;
    return this.data[pz * this.size + px] > 127;
  }
}

function toRing(flat: number[]): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < flat.length; i += 2) out.push(new THREE.Vector2(flat[i] / 10, flat[i + 1] / 10));
  return out;
}
const toRings = (polygon: MapPolygon) => polygon.map(toRing);

function* ringEdges(rings: THREE.Vector2[][]): Generator<[THREE.Vector2, THREE.Vector2]> {
  for (const ring of rings) for (let i = 0; i < ring.length; i++) yield [ring[i], ring[(i + 1) % ring.length]];
}

function insideRing(ring: THREE.Vector2[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > z !== b.y > z && x < ((b.x - a.x) * (z - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

/** The sign in the manner of the city: a white board in New York, a red ring elsewhere, blue figures in Tokyo. */
function limitPicture(value: number, cityId: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const board = cityId === 'metro_central';
  canvas.width = 128;
  canvas.height = board ? 162 : 128;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#f7f6f1';
  c.fillRect(0, 0, 128, 162);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  if (board) {
    c.strokeStyle = '#111';
    c.lineWidth = 5;
    c.strokeRect(6, 6, 116, 150);
    c.fillStyle = '#111';
    c.font = '700 25px Arial, sans-serif';
    c.fillText('SPEED', 64, 32);
    c.fillText('LIMIT', 64, 59);
    c.font = '700 74px Arial, sans-serif';
    c.fillText(String(value), 64, 112);
  } else {
    c.strokeStyle = '#cf1f1a';
    c.lineWidth = 17;
    c.beginPath();
    c.arc(64, 64, 54, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = cityId === 'tokyo_shibuya' ? '#1d3fa8' : '#111';
    c.font = '700 58px Arial, sans-serif';
    c.fillText(String(value), 64, 68);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = look.hd ? 12 : 4;
  return texture;
}

/** What hides somebody who stands behind it. */
const HEIGHT: Record<string, number> = { mailbox: 1.4, shelter: 2.6, utility: 1.5, cart: 2.2, vending: 1.9, kiosk: 2.6, sign: 2.6, news: 1.2 };

/** What a car knocks over instead of stopping at it. */
const LIGHT = new Set(['cone', 'board', 'sign', 'barrier', 'bin', 'news', 'crates', 'cafe', 'rack', 'bollard', 'boxes']);

/** Outlines of the parts of the kits on the ground, in their own axes: x from and to, z from and to. */
const FOOTPRINT: Record<string, [number, number, number, number]> = {
  hydrant: [-0.2, 0.2, -0.16, 0.21], bin: [-0.32, 0.32, -0.33, 0.33], mailbox: [-0.29, 0.29, -0.28, 0.28], news: [-0.25, 0.25, -0.2, 0.21],
  bench: [-1, 1, -0.35, 0.24], rack: [-1.15, 1.15, -0.85, 0.9], shelter: [-2.05, 2.05, -0.7, 0.64], utility: [-0.55, 0.55, -0.3, 0.3],
  boxes: [-0.52, 0.58, -0.32, 0.32], cart: [-1, 1.7, -1.25, 1.25], sign: [-0.1, 0.1, -0.06, 0.06], planter: [-0.62, 0.6, -0.32, 0.37], bollard: [-0.1, 0.1, -0.1, 0.1],
  beacon: [-0.17, 0.17, -0.17, 0.17], vending: [-0.5, 0.5, -0.36, 0.33], cone: [-0.19, 0.19, -0.19, 0.19], board: [-0.3, 0.3, -0.24, 0.24],
  barrier: [-0.94, 0.94, -0.06, 0.06], cafe: [-1, 1, -0.36, 0.36], kiosk: [-1.35, 1.35, -0.95, 1.15], crates: [-0.28, 0.9, -0.2, 0.25],
};

/** From this width on a lane stays free beside parked cars, also for a bus. */
const PARK_FROM_M = 9.4;
/** In London and Cairo they also stand half on the pavement where the street is narrower than that. */
const HALF_UP_FROM_M = 6.4;
const HALF_UP = new Set(['london_thames', 'cairo_nile']);
const OVER_KERB_M = 0.85;
/** What stands at the kerb, with its colour: only kinds that drive in the city anyway, so that nothing more is loaded.
 * No vans: parked cars are the distant models, and the back of that one shows a dark corner when seen close by. */
const PARKED: Record<string, [id: string, paint: string][]> = {
  metro_central: [['classic_sedan', '#3c4652'], ['urban_suv', '#1d2023'], ['compact_hatch', '#8f2f2a'], ['urban_suv', '#c9ccce'], ['classic_sedan', '#7a8188'], ['compact_hatch', '#e4e5e3'], ['utility_pickup', '#39536b'], ['compact_hatch', '#dfe0dc']],
  london_thames: [['compact_hatch', '#23364d'], ['classic_sedan', '#5b6166'], ['compact_hatch', '#7c2226'], ['urban_suv', '#2a2d30'], ['compact_hatch', '#d9dad6'], ['compact_hatch', '#e9eaea'], ['classic_sedan', '#1f4234'], ['compact_hatch', '#8d9499']],
  tokyo_shibuya: [['compact_hatch', '#eceae4'], ['compact_hatch', '#d7dadb'], ['compact_hatch', '#6d8fa6'], ['urban_suv', '#25282b'], ['compact_hatch', '#b9b3a4'], ['classic_sedan', '#15181c'], ['compact_hatch', '#a33a34']],
  cairo_nile: [['classic_sedan', '#c9bd9c'], ['compact_hatch', '#8c9aa0'], ['classic_sedan', '#6b2a26'], ['compact_hatch', '#e0ddd2'], ['compact_hatch', '#e6e4dc'], ['classic_sedan', '#7f96a3'], ['utility_pickup', '#b9b4a6']],
};

/** Builds a city from real footprints, roads, water and parks. */
export async function buildMappedCity(
  city: CityDefinition,
  geo: CityGeographyData,
  textures: TextureBundle,
  maxAnisotropy: number
): Promise<CityWorldResult> {
  const map = geo.map!;
  const seenFile = look.lean ? Insight.load(asset(`assets/cities/seen/${city.id}.json`)) : null;
  const graph = buildRoadGraph(geo);
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const world = new THREE.Group();
  const staticColliders: StaticColliderSpec[] = [];
  const furniture: Box[] = [];
  const spotOf = new Map<Box, KitSpot>();
  const lampHeads: THREE.Vector3[] = [];
  const signLights: { at: THREE.Vector3; color: THREE.Color }[] = [];
  const surfaces = track(createSurfaceMaterials(textures, { tintedFacades: true }));
  await rest();
  const detail = track(await createCityDetailTextures(city.id, maxAnisotropy, look.lean));
  signMirror(detail.shopGlow);
  const shopGlow = detail.shopGlow.map((c) => new THREE.Color(c));
  /** Lit shops along the pavement. */
  const shopWords: { x: number; z: number; word: number }[] = [];
  const shopsNear = new Nearby(shopWords, (s) => s);
  const shopLights: { at: THREE.Vector3; color: THREE.Color }[] = [];

  // The page stays alive between the parts
  await breathe();
  // ---- Materials ----------------------------------------------------------
  const glow = (map: THREE.Texture, lights: THREE.Texture, extra: THREE.MeshStandardMaterialParameters = {}) =>
    track(
      new THREE.MeshStandardMaterial({
        map,
        emissiveMap: lights,
        emissive: 0xffffff,
        emissiveIntensity: 0,
        vertexColors: true,
        roughness: 0.7,
        ...extra,
      })
    );
  const streetMat = glow(detail.street.map, detail.street.lights, { roughness: 0.55 });
  const glassMat = glow(detail.glass.map, detail.glass.lights, { roughness: 0.14, metalness: 0.28, color: 0xe6e2dc });
  // A whole tower of glass must not mirror the brightest part of the sky at once
  if (look.hd) lessSky(glassMat, 0.45);
  const signMat = track(
    new THREE.MeshStandardMaterial({
      map: detail.signs, emissiveMap: detail.signs, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.5,
    })
  );
  // ---- What glows: tubes along the shops, and big screens
  const rich = look.hd && !look.lean;
  const tokyo = city.id === 'tokyo_shibuya';
  const TUBES = ['#ff3fb4', '#33d6ff', '#ffb02e', '#4dff9a', '#9a7bff', '#ff4d3a', '#fff0d2', '#2f7bff'];
  const tubeMat = track(new THREE.MeshStandardMaterial({ name: 'tubes', color: 0x8c8c90, roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0 }));
  const screenMat = track(new THREE.MeshStandardMaterial({ name: 'screens', color: 0x101114, roughness: 0.25, emissive: 0xffffff, emissiveIntensity: 0.5 }));
  if (rich) {
    const data = new Uint8Array(TUBES.flatMap((c) => { const t = new THREE.Color(c).convertLinearToSRGB(); return [t.r * 255, t.g * 255, t.b * 255, 255]; }));
    const tones8 = new THREE.DataTexture(data, TUBES.length, 1);
    tones8.colorSpace = THREE.SRGBColorSpace;
    tones8.needsUpdate = true;
    tubeMat.emissiveMap = track(tones8);
    if (tokyo || city.id === 'metro_central') screenMat.emissiveMap = track(screenPictures(city.id, maxAnisotropy));
  }
  const tubeAt = (i: number) => ((i % TUBES.length) + 0.5) / TUBES.length;
  const roofMat = track(new THREE.MeshStandardMaterial({ color: 0xb9b6ae, vertexColors: true, roughness: 0.95 }));
  const plain = (color: number, roughness = 0.85, metalness = 0) =>
    track(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  const kerbMat = plain(0x9b9a95);
  const concreteMat = plain(0x9c9a94, 0.9);
  const steelMat = plain(0x6d7479, 0.5, 0.6);
  const poleMat = plain(0x9c9a94, 0.9);
  const grassMat = track(new THREE.MeshStandardMaterial({ map: textures.grassMap ?? textures.asphaltMap, roughness: 1 }));
  // Without the photo, the asphalt grain tinted green passes for mown grass
  if (textures.grassMap) grassMat.color.setRGB(0.62, 0.78, 0.5);
  else grassMat.color.setRGB(1.15, 1.95, 0.5);
  const waterMat = plain(0x1c3a40, 0.08, 0.1);
  const paint = (color: number) =>
    track(new THREE.MeshStandardMaterial({ color, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  const whitePaint = paint(0xdfe0dc);
  const yellowPaint = paint(0xd9a520);

  // The page stays alive between the parts
  await breathe();
  // ---- Groups -------------------------------------------------------------
  // Weak devices leave out what stands behind the houses; elsewhere it still casts its shadow into the street
  const insight = look.lean ? await seenFile : null;
  const groups = new Map<string, Group>();
  const groupAt = (x: number, z: number): Group => {
    const gx = Math.floor(x / GROUP_M);
    const gz = Math.floor(z / GROUP_M);
    const key = `${gx}_${gz}`;
    let g = groups.get(key);
    if (!g) {
      g = { gx, gz, buffers: new Map() };
      groups.set(key, g);
    }
    return g;
  };
  const buffer = (g: Group, material: THREE.Material): MeshBuffer => {
    let b = g.buffers.get(material);
    if (!b) {
      b = new MeshBuffer((material as THREE.MeshStandardMaterial).vertexColors === true);
      g.buffers.set(material, b);
    }
    return b;
  };

  // ---- Ground: roads, kerbs, pavements, parks, water ----------------------
  const landCollider = new Map<Group, MeshBuffer>();
  const solidCollider = new Map<Group, MeshBuffer>();
  const colliderFor = (m: Map<Group, MeshBuffer>, g: Group) => {
    if (!m.has(g)) m.set(g, new MeshBuffer());
    return m.get(g)!;
  };
  /** Fences and banks are thin to look at, but blocks for the physics: a sheet lets a fast car through. */
  const solidWall = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    staticColliders.push({ kind: 'box', x: (ax + bx) / 2, y: 2, z: (az + bz) / 2, hx: len / 2 + 0.3, hy: 2, hz: 0.4, rotY: -Math.atan2(bz - az, bx - ax), friction: 0.25, restitution: 0.15 });
  };
  const roadPolygons: THREE.Vector2[][][] = [];
  const maskHalf = Math.ceil(geo.boundsRadius + 130);
  const water = await Mask.of(maskHalf, map.tiles.flatMap((t) => (t.w ?? []).map(toRings)));
  const tileM = map.tile;
  const onTileBorder = (a: THREE.Vector2, b: THREE.Vector2) => {
    const near = (v: number) => Math.abs(v / tileM - Math.round(v / tileM)) * tileM < 0.06;
    return (a.x === b.x && near(a.x)) || (a.y === b.y && near(a.y));
  };
  for (const tile of map.tiles) {
    await rest();
    const g = groupAt((tile.t[0] + 0.5) * tileM, (tile.t[1] + 0.5) * tileM);
    for (const polygon of tile.r) {
      const rings = toRings(polygon);
      roadPolygons.push(rings);
      buffer(g, surfaces.asphalt).floor(rings, ROAD_Y, ASPHALT_TILE_M);
      const kerb = buffer(g, kerbMat);
      for (const [a, b] of ringEdges(rings)) {
        const len = a.distanceTo(b);
        if (len < 0.05 || onTileBorder(a, b)) continue;
        kerb.wall(a.x, a.y, b.x, b.y, ROAD_Y - 0.02, LAND_Y + 0.012, 0, len, 0, 1, 1, look.hd);
        colliderFor(landCollider, g).wall(a.x, a.y, b.x, b.y, 0, LAND_Y, 0, 1, 0, 1);
        // Stone edge along the top of the kerb, on the pavement side
        const dx = (b.x - a.x) / len;
        const dz = (b.y - a.y) / len;
        kerb.strip(a.x + dz * 0.1, a.y - dx * 0.1, dx, dz, len, 0.2, LAND_Y + 0.012, look.hd);
      }
    }
    for (const polygon of tile.l) {
      const rings = toRings(polygon);
      buffer(g, surfaces.paving).floor(rings, LAND_Y, PAVING_TILE_M);
      colliderFor(landCollider, g).floor(rings, LAND_Y, 1);
    }
    for (const polygon of tile.g ?? []) buffer(g, grassMat).floor(toRings(polygon), LAND_Y + 0.02, 3);
    for (const polygon of tile.w ?? []) {
      const rings = toRings(polygon);
      buffer(g, waterMat).floor(rings, WATER_Y, 1);
      for (const [a, b] of ringEdges(rings)) {
        // The water goes on in the next tile; where land lies there, this is a bank like any other
        const [mx, mz, len] = [(a.x + b.x) / 2, (a.y + b.y) / 2, a.distanceTo(b) || 1];
        const [ox, oz] = [((b.y - a.y) / len) * 1.5, (-(b.x - a.x) / len) * 1.5];
        if (onTileBorder(a, b) && water.has(mx + ox, mz + oz) && water.has(mx - ox, mz - oz)) continue;
        // Embankment with a parapet on both faces
        buffer(g, concreteMat).wall(a.x, a.y, b.x, b.y, WATER_Y, 1.05, 0, 1, 0, 1);
        buffer(g, concreteMat).wall(b.x, b.y, a.x, a.y, 0, 1.05, 0, 1, 0, 1);
        // On the side of the water, so that the block does not stand in the road of a bridge
        const s = water.has(mx + ox, mz + oz) ? 0.27 : water.has(mx - ox, mz - oz) ? -0.27 : 0;
        solidWall(a.x + ox * s, a.y + oz * s, b.x + ox * s, b.y + oz * s);
      }
    }
  }
  const roads = await Mask.of(maskHalf, roadPolygons);

  // Haze-coloured land out to the horizon, below the detailed ground
  const apron = new THREE.Mesh(
    track(new THREE.RingGeometry(560, 2600, 48).rotateX(-Math.PI / 2)),
    plain(0x8b8982, 1)
  );
  apron.position.y = -0.9;
  world.add(apron);

  // The page stays alive between the parts
  await breathe();
  // ---- Buildings ----------------------------------------------------------
  const buildings: Building[] = map.buildings.map(([kind, seed, height, underside, grounded, ring]) => ({
    kind: KINDS[kind] ?? 'plain',
    seed,
    height: height / 10,
    underside: underside / 10,
    grounded: grounded === 1,
    ring: toRing(ring),
  }));
  const solidMask = await Mask.of(
    maskHalf,
    (function* () {
      for (const b of buildings) if (b.grounded && b.kind !== 'roof') yield [b.ring];
    })()
  );
  // The page stays alive between the parts
  await breathe();
  // ---- The end of the map: site fences where the last streets stop --------
  const hoarding = plain(0x3f5a55, 0.7, 0.1);
  const band = plain(0xd8d4c8, 0.6);
  const red = plain(0xb3261e, 0.55);
  const edge = cityEdge([...graph.paths.values()], maskHalf - 6);
  for (const run of edge.runs) {
    await rest();
    const [ax, az, bx, bz] = run;
    const steps = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 3));
    for (let i = 0; i < steps; i++) {
      const [x0, z0, x1, z1] = [ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps, ax + ((bx - ax) * (i + 1)) / steps, az + ((bz - az) * (i + 1)) / steps];
      const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
      // Nothing to close inside a house or out on the river
      const all = (mask: Mask) => [0, 0.2, 0.4, 0.6, 0.8, 1].every((k) => mask.has(x0 + (x1 - x0) * k, z0 + (z1 - z0) * k));
      if (all(water) || all(solidMask)) continue;
      const g = groupAt(mx, mz);
      const onRoad = roads.has(mx, mz);
      const tall = onRoad ? 1.15 : 2.1;
      const board = buffer(g, onRoad ? (i % 2 ? red : band) : hoarding);
      board.wall(x0, z0, x1, z1, 0, tall, 0, 1, 0, 1);
      board.wall(x1, z1, x0, z0, 0, tall, 0, 1, 0, 1);
      if (!onRoad) {
        buffer(g, band).wall(x0, z0, x1, z1, tall, tall + 0.12, 0, 1, 0, 1);
        buffer(g, band).wall(x1, z1, x0, z0, tall, tall + 0.12, 0, 1, 0, 1);
      }
      solidWall(x0, z0, x1, z1);
    }
  }
  const acUnits: THREE.Matrix4[] = [];
  const rules = KIT_RULES[city.id];
  const kitWalls: KitWall[] = [];
  const kitSpots: KitSpot[] = [];
  /** Warm reddish tones are brick, everything else is render, as in the painted walls. */
  const isBrick = (t: THREE.Color) => (t.getHex() >> 16) - (t.getHex() & 255) > 42 && t.getHex() >> 16 < 190;
  const tones = city.palette.buildingTones.map((hex) => new THREE.Color(hex));
  const scratch = new THREE.Object3D();
  const place = (x: number, y: number, z: number, rotY = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 => {
    scratch.position.set(x, y, z);
    scratch.rotation.set(0, rotY, 0);
    scratch.scale.set(sx, sy, sz);
    scratch.updateMatrix();
    return scratch.matrix.clone();
  };

  for (const b of buildings) {
    await rest();
    const { ring, seed } = b;
    const g = groupAt(ring[0].x, ring[0].y);
    if (b.kind === 'pillar') {
      const shaft = buffer(g, concreteMat);
      ring.forEach((to, i) => {
        const from = ring[(i + 1) % ring.length];
        shaft.wall(from.x, from.y, to.x, to.y, 0, b.height, 0, 1, 0, b.height);
        colliderFor(solidCollider, g).wall(from.x, from.y, to.x, to.y, 0, b.height, 0, 1, 0, 1);
      });
      continue;
    }
    const tint = 0.82 + ((seed * 37) % 100) / 290;
    const tall = b.height > 42;
    const facade =
      b.kind === 'bridge' || (tall && b.kind !== 'home' && seed % 4 !== 0) || (b.kind === 'work' && b.height > 24 && seed % 3 === 0)
        ? glassMat
        : surfaces.facades[seed % surfaces.facades.length];
    const wall = buffer(g, facade);
    const street = buffer(g, streetMat);
    const base = b.grounded ? Math.max(LAND_Y - 0.04, b.underside) : b.underside;
    const hasStreetFloor = b.grounded && b.kind !== 'roof' && b.height > 5.2 && b.underside < 1;
    const upperFrom = hasStreetFloor ? base + STREET_FLOOR_M : base;
    const upperHeight = b.height - upperFrom;
    const floors = Math.max(1, Math.round(upperHeight / FLOOR_HEIGHT_M));
    const v1 = (floors * FLOOR_HEIGHT_M) / (FLOOR_HEIGHT_M * FACADE_TILE_FLOORS);
    let signsLeft = b.kind === 'home' ? 0 : b.height > 11 ? (rich && tokyo ? 5 : 2) : 0;
    let screensLeft = rich && b.kind !== 'home' && b.grounded && b.kind !== 'bridge' && ((tokyo && b.height > 17 && seed % 5 < 2) || (city.id === 'metro_central' && b.height > 30 && seed % 11 === 0)) ? 1 : 0;

    for (let i = 0; i < ring.length; i++) {
      if (i % 4 === 3) await rest();
      const a = ring[i];
      // Rings run so that the outside is on the left; walls face right, hence end to start
      const from = ring[(i + 1) % ring.length];
      const len = from.distanceTo(a);
      if (len < 0.05) continue;
      const blank = len < 1.7;
      const bays = Math.max(1, Math.round(len / BAY_M));
      const u0 = blank ? 0.004 : ((seed + i) % FACADE_TILE_BAYS) / FACADE_TILE_BAYS;
      const u1 = blank ? 0.012 : u0 + bays / FACADE_TILE_BAYS;
      wall.wall(from.x, from.y, a.x, a.y, upperFrom, b.height, u0, u1, 0, v1, tint);
      if (b.grounded) {
        colliderFor(solidCollider, g).wall(from.x, from.y, a.x, a.y, 0, Math.min(12, b.height), 0, 1, 0, 1);
      }

      const nx = -(a.y - from.y) / len;
      const nz = (a.x - from.x) / len;
      const mx = (a.x + from.x) / 2;
      const mz = (a.y + from.y) / 2;
      let facesRoad = false;
      let space = 0;
      for (let d = 0.5; d <= 15 && !facesRoad; d += 0.5) {
        space = d;
        const [px, pz] = [mx + nx * d, mz + nz * d];
        facesRoad = roads.has(px, pz);
        // A courtyard does not see the street behind the next house
        if (d > 2 && !facesRoad && solidMask.has(px, pz)) break;
      }
      let firstCell = (seed * 5 + i * 3) % SHOP_BAYS;
      if (hasStreetFloor) {
        const shop = facesRoad && b.kind !== 'home' && (b.kind === 'work' || seed % 10 < (city.id === 'london_thames' ? 6 : 8));
        const units = Math.max(1, Math.round(len / SHOP_BAY_M));
        // Never the same shop twice next to each other, not at the corner to the next house either
        const spot = (u: number) => [from.x + ((a.x - from.x) * (u + 0.5)) / units, from.y + ((a.y - from.y) * (u + 0.5)) / units] as const;
        if (shop && !blank) {
          const clashes = (first: number) => [...new Set([0, units - 1])].some((u) => {
            const [x, z] = spot(u);
            return shopsNear.some(x, z, 7, (o) => o.word === (first + u) % SHOP_BAYS && Math.hypot(o.x - x, o.z - z) < 6.5);
          });
          for (let k = 0; k < SHOP_BAYS && clashes(firstCell); k++) firstCell = (firstCell + 3) % SHOP_BAYS;
          for (let u = 0; u < units; u++) {
            const [x, z] = spot(u);
            shopWords.push({ x, z, word: (firstCell + u) % SHOP_BAYS });
          }
        }
        const s0 = blank ? 0.002 : firstCell / SHOP_BAYS;
        const s1 = blank ? 0.004 : s0 + units / SHOP_BAYS;
        if (shop && !blank) for (let u = 0; u < units; u++) {
          const k = (u + 0.5) / units;
          shopLights.push({ at: new THREE.Vector3(from.x + (a.x - from.x) * k + nx * 0.3, base + 2.4, from.y + (a.y - from.y) * k + nz * 0.3), color: shopGlow[(firstCell + u) % SHOP_BAYS] });
        }
        street.wall(from.x, from.y, a.x, a.y, base, upperFrom, s0, s1, shop ? 0.5 : 0, shop ? 1 : 0.5, shop ? 1 : tint);
      }

      if (facesRoad && !blank && (look.hd || (b.grounded && b.kind !== 'roof')) && upperHeight > 2) {
        const index = surfaces.facades.indexOf(facade);
        const t = tones[Math.max(0, index) % tones.length];
        kitWalls.push({
          x: from.x, z: from.y, dx: (a.x - from.x) / len, dz: (a.y - from.y) / len, length: len,
          base, upperFrom, top: b.height, floors, bays, style: facade === glassMat ? 3 : index % 3,
          tone: t.clone().multiplyScalar(tint * 1.12), brick: isBrick(t), seed: seed + i, home: b.kind === 'home',
          ends: [-1, 1].map((s) => {
            const end = s < 0 ? from : a;
            const [ux, uz] = [((a.x - from.x) / len) * s, ((a.y - from.y) / len) * s];
            return !solidMask.has(end.x + ux * 0.9 - nx * 0.7, end.y + uz * 0.9 - nz * 0.7);
          }) as [boolean, boolean],
          space,
          units: Math.max(1, Math.round(len / SHOP_BAY_M)), firstCell,
          shop: b.kind !== 'home' && (b.kind === 'work' || seed % 10 < (city.id === 'london_thames' ? 6 : 8)),
        });
      }

      // Upright signs that stick out over the pavement; in Tokyo at both ends of a wall, and one above the other
      const places = facesRoad && b.kind !== 'bridge' && len > 4 && seed % 10 < (tokyo ? (rich ? 9 : 7) : 2)
        ? rich && tokyo ? [[0.7, 0], ...(len > 9 ? [[len - 0.9, 0]] : []), ...(b.height > 17 ? [[0.7, 1]] : []), ...(len > 9 && b.height > 21 ? [[len - 0.9, 1]] : [])] : [[0.7, 0]]
        : [];
      for (const [far, storey] of places) {
        if (signsLeft <= 0) break;
        signsLeft--;
        const h = Math.min(6.4, (b.height - 5) * 0.7) * (storey ? 0.86 : 1);
        const y = 4.9 + storey * 6.9;
        const along = far / len;
        const sx = from.x + (a.x - from.x) * along;
        const sz = from.y + (a.y - from.y) * along;
        const w = h / 4;
        const cell = (seed + signsLeft * 5) % (SIGN_COLUMNS * SIGN_ROWS);
        const cu = (cell % SIGN_COLUMNS) / SIGN_COLUMNS;
        const cv = 1 - (Math.floor(cell / SIGN_COLUMNS) + 1) / SIGN_ROWS;
        const sign = buffer(g, signMat);
        const tx = (a.x - from.x) / len;
        const tz = (a.y - from.y) / len;
        const ox = sx + nx * (w + 0.25);
        const oz = sz + nz * (w + 0.25);
        const ix = sx + nx * 0.25;
        const iz = sz + nz * 0.25;
        const cw = 1 / SIGN_COLUMNS;
        const ch = 1 / SIGN_ROWS;
        sign.wall(ix, iz, ox, oz, y, y + h, cu, cu + cw, cv, cv + ch);
        sign.wall(ox + tx * 0.22, oz + tz * 0.22, ix + tx * 0.22, iz + tz * 0.22, y, y + h, cu, cu + cw, cv, cv + ch);
        if (!storey) signLights.push({ at: new THREE.Vector3((ix + ox) / 2, y + h * 0.4, (iz + oz) / 2), color: new THREE.Color(detail.signGlow[cell]) });
        // Narrow outer edge, coloured like the board
        sign.wall(ox, oz, ox + tx * 0.22, oz + tz * 0.22, y, y + h, cu + cw * 0.02, cu + cw * 0.04, cv, cv + ch);
      }
      if (rich && facesRoad && !blank && b.grounded && b.kind !== 'roof' && b.kind !== 'bridge') {
        const [tx, tz] = [(a.x - from.x) / len, (a.y - from.y) / len];
        const at = (along: number, out: number) => [from.x + tx * along + nx * out, from.y + tz * along + nz * out] as const;
        // A tube along the top of the shops, and up the corner of some houses
        if (hasStreetFloor && b.kind !== 'home' && seed % 10 < (tokyo ? 7 : city.id === 'cairo_nile' ? 3 : 0) && len > 3.5) {
          const tube = buffer(g, tubeMat);
          const u = tubeAt(seed + i);
          const [[x0, z0], [x1, z1]] = [at(0.3, 0.34), at(len - 0.3, 0.34)];
          tube.wall(x0, z0, x1, z1, upperFrom + 0.16, upperFrom + 0.25, u, u, 0.5, 0.5);
          if (tokyo && seed % 3 === 0) {
            const v = tubeAt(seed + i + 3);
            const [[c0, d0], [c1, d1]] = [at(len - 0.42, 0.3), at(len - 0.32, 0.3)];
            tube.wall(c0, d0, c1, d1, upperFrom + 0.5, Math.min(b.height - 0.6, upperFrom + 21), v, v, 0.5, 0.5);
          }
        }
        if (screensLeft > 0 && len > 9.5) {
          screensLeft--;
          const wide = Math.min(len - 2.4, tokyo ? 13 : 9);
          const high = (wide * 9) / 16;
          const y = Math.min(b.height - high - 1.2, tokyo ? 9.6 : 11);
          if (y > upperFrom + 0.8) {
            const k = (seed * 3 + i) % 8;
            const [u, v] = [(k % 4) / 4, k < 4 ? 0.5 : 0];
            const screen = buffer(g, screenMat);
            const [m0, m1] = [(len - wide) / 2, (len + wide) / 2];
            const [[x0, z0], [x1, z1], [b0, e0], [b1, e1]] = [at(m0, 0.62), at(m1, 0.62), at(m0, 0.05), at(m1, 0.05)];
            screen.wall(x0, z0, x1, z1, y, y + high, u + 0.004, u + 0.246, v + 0.006, v + 0.494);
            // Its case: the colour of the edge of the picture
            screen.wall(b0, e0, x0, z0, y, y + high, u + 0.004, u + 0.005, v + 0.2, v + 0.21);
            screen.wall(x1, z1, b1, e1, y, y + high, u + 0.245, u + 0.246, v + 0.2, v + 0.21);
            signLights.push({ at: new THREE.Vector3((x0 + x1) / 2, 4.5, (z0 + z1) / 2), color: new THREE.Color(['#ff4fa0', '#33bfff', '#ff8030', '#30d79a', '#ffc21f', '#9c72ff', '#ff6a86', '#39dfd4'][k]) });
          }
        }
      }
    }

    const roofTone = (rules ? 0.2 : 0.45) + ((seed * 53) % 100) / 170;
    buffer(g, roofMat).floor([ring], b.height, ASPHALT_TILE_M, roofTone);
    if (!b.grounded || b.underside > 1) {
      // Underside of raised volumes
      const under = buffer(g, concreteMat);
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(ring, [])) {
        const ids = [i, j, k].map((q) => under.vertex(ring[q].x, b.underside, ring[q].y, 0, -1, 0, 0, 0));
        const [p, q, r] = [ring[i], ring[j], ring[k]];
        const down = (q.y - p.y) * (r.x - p.x) - (q.x - p.x) * (r.y - p.y) < 0;
        under.triangle(ids[0], ids[down ? 1 : 2], ids[down ? 2 : 1]);
      }
      // Beams from side to side, for whoever drives below
      if (!b.grounded && b.underside < 9) {
        let [long, dx, dz] = [0, 1, 0];
        ring.forEach((p, i) => {
          const q = ring[(i + 1) % ring.length];
          const l = p.distanceTo(q);
          if (l > long) [long, dx, dz] = [l, (q.x - p.x) / l, (q.y - p.y) / l];
        });
        const along = ring.map((p) => p.x * dx + p.y * dz);
        for (let s = Math.min(...along) + 1.2; s < Math.max(...along) - 0.6; s += BEAM_EVERY_M) {
          // Where the line across meets the outline: in, out, in, out
          const cuts: number[] = [];
          ring.forEach((p, i) => {
            const j = (i + 1) % ring.length;
            if (along[i] > s === along[j] > s) return;
            const k = (s - along[i]) / (along[j] - along[i]);
            cuts.push(-(p.x + (ring[j].x - p.x) * k) * dz + (p.y + (ring[j].y - p.y) * k) * dx);
          });
          cuts.sort((x, y) => x - y);
          for (let n = 0; n + 1 < cuts.length; n += 2) {
            const at = (side: number, c: number) => [s * dx + side * dx * 0.17 - c * dz, s * dz + side * dz * 0.17 + c * dx] as const;
            const [y0, y1] = [b.underside - 0.38, b.underside];
            const [a0, a1, b0, b1] = [at(-1, cuts[n] + 0.1), at(-1, cuts[n + 1] - 0.1), at(1, cuts[n] + 0.1), at(1, cuts[n + 1] - 0.1)];
            under.wall(a0[0], a0[1], a1[0], a1[1], y0, y1, 0, 1, 0, 1);
            under.wall(b1[0], b1[1], b0[0], b0[1], y0, y1, 0, 1, 0, 1);
            const v = [a0, a1, b1, b0].map(([x, z]) => under.vertex(x, y0, z, 0, -1, 0, 0, 0));
            under.triangle(v[0], v[1], v[2]);
            under.triangle(v[0], v[2], v[3]);
          }
        }
      }
    }

    // Rooftop plant
    if (b.kind !== 'roof' && b.height > 7) {
      const cx = ring.reduce((s, p) => s + p.x, 0) / ring.length;
      const cz = ring.reduce((s, p) => s + p.y, 0) / ring.length;
      const count = Math.min(5, 1 + (seed % 4));
      for (let k = 0; k < count; k++) {
        const corner = ring[(seed + k * 3) % ring.length];
        const t = 0.35 + ((seed * (k + 3)) % 40) / 100;
        const x = corner.x + (cx - corner.x) * t;
        const z = corner.y + (cz - corner.y) * t;
        if (!insideRing(ring, x, z)) continue;
        const s = 0.8 + ((seed + k) % 5) * 0.28;
        const edge = ring[1].clone().sub(ring[0]);
        if (rules && b.height < 90) {
          const area = (Math.max(...ring.map((p) => p.x)) - Math.min(...ring.map((p) => p.x))) * (Math.max(...ring.map((p) => p.y)) - Math.min(...ring.map((p) => p.y)));
          const tank = rules.roof.tank !== null && k === 0 && b.height > 10 && b.height < 70 && area > 90 && seed % 5 < rules.roof.tankOfFive;
          const tone = tones[seed % tones.length];
          kitSpots.push({ part: tank ? rules.roof.tank! : k === 1 && area > 60 ? rules.roof.hut : rules.roof.small[(seed + k) % rules.roof.small.length], x, y: b.height, z, turn: -Math.atan2(edge.y, edge.x), seed: seed + k, scale: tank ? 1 : 0.75 + 0.1 * (seed % 4), tone, brick: isBrick(tone), far: true });
          continue;
        }
        acUnits.push(place(x, b.height + 0.55 * s, z, -Math.atan2(edge.y, edge.x), 1.5 * s, 1.1 * s, 1.0 * s));
      }
    }
  }

  // The page stays alive between the parts
  await breathe();
  // ---- Road markings, signals and street furniture ------------------------
  const lampPosts: THREE.Matrix4[] = [];
  const trees: THREE.Matrix4[] = [];
  const poles: { x: number; z: number; seg: string }[] = [];
  const signalPosts: THREE.Matrix4[] = [];
  const free = (x: number, z: number) => !roads.has(x, z) && !solidMask.has(x, z);
  const centreIsYellow = city.id === 'metro_central';
  const vents: { x: number; z: number }[] = [];
  const side = graph.drivingSide === 'right' ? 1 : -1;
  const lampMats: TrafficLightVisual = {
    nsGreenMat: track(new THREE.MeshBasicMaterial({ color: 0x22c55e })),
    nsAmberMat: track(new THREE.MeshBasicMaterial({ color: 0x3a2a10 })),
    nsRedMat: track(new THREE.MeshBasicMaterial({ color: 0x3f1515 })),
    ewGreenMat: track(new THREE.MeshBasicMaterial({ color: 0x14331d })),
    ewAmberMat: track(new THREE.MeshBasicMaterial({ color: 0x3a2a10 })),
    ewRedMat: track(new THREE.MeshBasicMaterial({ color: 0xef4444 })),
  };
  const lampParts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const addLamp = (mat: THREE.Material, x: number, y: number, z: number, headingRad: number) => {
    const geometry = new THREE.CircleGeometry(0.15, look.lean ? 8 : 14);
    geometry.rotateY(headingRad + Math.PI);
    geometry.translate(x, y, z);
    lampParts.set(mat, [...(lampParts.get(mat) ?? []), geometry]);
  };

  /** True when a painted mark would lie on some other street, as inside a junction. */
  const streetsAt = new Map<number, (typeof graph.segments)[number][]>();
  const streetCell = (x: number, z: number) => (Math.floor(x / STREET_CELL_M) + 500) * 1000 + Math.floor(z / STREET_CELL_M) + 500;
  for (const s of graph.segments) {
    const path = graph.paths.get(s.id)!;
    const cells = new Set<number>();
    const steps = Math.ceil(s.width / 2 / 4) + 2;
    for (let d = 0; d <= path.length + 4; d += 4) {
      const p = path.poseAt(Math.min(d, path.length));
      for (let dx = -steps; dx <= steps; dx++) for (let dz = -steps; dz <= steps; dz++) cells.add(streetCell(p.x + dx * 4, p.z + dz * 4));
    }
    for (const key of cells) {
      const there = streetsAt.get(key);
      if (there) there.push(s);
      else streetsAt.set(key, [s]);
    }
    await rest();
  }
  const onOtherRoad = (x: number, z: number, own: string) =>
    (streetsAt.get(streetCell(x, z)) ?? []).some((s) => s.id !== own && graph.paths.get(s.id)!.project(x, z, s.width / 2 - 0.2) !== null);

  /** Distance from a signal junction at which its crossing and stop line are behind you. */
  const clearOf = (node: RoadNode) => (node.hasTrafficLight ? (node.crossingAt ?? 6) + 4.8 : 0);

  const lampsNear = new Nearby(lampHeads, (h) => h);
  const postsNear = new Nearby(staticColliders, (c) => c);
  const spotsNear = new Nearby(kitSpots, (s) => s);
  const furnishEdge = (edge: DirectedEdge) => {
    const { path, segment } = edge;
    const from = graph.nodesById.get(edge.fromNodeId)!;
    const to = graph.nodesById.get(edge.toNodeId)!;
    const rank = segment.rank ?? 1;
    const start = Math.min(junctionRadius(from), path.length * 0.42);
    const end = path.length - Math.min(junctionRadius(to), path.length * 0.42);
    // Paint starts behind the crossing, even where close-set signals squeeze the junction radius.
    // A street too short for that is junction tarmac all the way and gets none.
    const paintStart = Math.max(start, clearOf(from));
    const paintEnd = Math.min(end, path.length - clearOf(to));
    /** Painted line that follows the road's own curve, `gap` metres between dashes. */
    const line = (lateral: number, dashLength: number, gap: number, width: number, mat: THREE.Material) => {
      const course = path.offset(lateral);
      const scale = course.length / path.length;
      for (let d = paintStart * scale + 0.5; d < paintEnd * scale - 0.5; d += dashLength + gap) {
        const a = course.poseAt(d);
        const b = course.poseAt(Math.min(paintEnd * scale, d + dashLength));
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const mx = (a.x + b.x) / 2;
        const mz = (a.z + b.z) / 2;
        if (len < 0.3 || onOtherRoad(mx, mz, segment.id)) continue;
        // No kerb beside the lane means open junction tarmac, which carries no lane paint
        const kerbBeside = (s: number) => {
          const out = s * (segment.width / 2 + 1.2) - lateral;
          return !roads.has(mx - a.dirZ * out, mz + a.dirX * out);
        };
        const isEdge = Math.abs(lateral) > segment.width / 2 - 0.5;
        if (isEdge ? !kerbBeside(Math.sign(lateral)) : !kerbBeside(1) && !kerbBeside(-1)) continue;
        const target = buffer(groupAt(a.x, a.z), mat);
        target.strip(a.x, a.z, (b.x - a.x) / len, (b.z - a.z) / len, len + (gap === 0 ? 0.05 : 0), width, PAINT_Y, false, 0.125);
      }
    };
    if (rank >= 2) {
      const centre = centreIsYellow && !segment.oneWay ? yellowPaint : whitePaint;
      const lines: number[] = [];
      if (!segment.oneWay) lines.push(0);
      const perSide = segment.oneWay ? segment.lanes : segment.lanes;
      if (segment.oneWay) for (let l = 1; l < perSide; l++) lines.push(-segment.width / 2 + (segment.width / perSide) * l);
      else for (let l = 1; l < perSide; l++) lines.push((segment.width / 2 / perSide) * l, (-segment.width / 2 / perSide) * l);
      // Two unbroken yellow lines part the directions in New York
      const parted = centreIsYellow && !segment.oneWay;
      for (const lateral of lines) if (lateral !== 0 || !parted) line(lateral, 3, 4, 0.14, lateral === 0 ? centre : whitePaint);
      if (parted) for (const s of [-1, 1]) line(s * 0.13, 3, 0, 0.11, yellowPaint);
      // In London two yellow lines along the kerb: nobody may stop there
      if (city.id === 'london_thames' && look.hd) for (const s of [-1, 1]) for (const off of [0.24, 0.42]) line(s * (segment.width / 2 - off), 2, 0, 0.085, yellowPaint);
      else if (rank >= 3) for (const s of [-1, 1]) line(s * (segment.width / 2 - 0.35), 2, 0, 0.13, centreIsYellow && segment.oneWay && s < 0 ? yellowPaint : whitePaint);
      // Steam rises from the covers of the heating pipes, in one lane, here and there
      if (centreIsYellow && rich && path.length > 50 && vents.length < 60) {
        const pick = Math.abs(Math.sin(segment.id.length * 7.1 + path.poseAt(0).x * 0.37 + path.poseAt(0).z * 0.21));
        if (pick > 0.5) {
          const p = path.poseAt(path.length * (0.25 + 0.5 * pick));
          const off = (segment.width / 2) * (pick * 1.6 - 1.2);
          vents.push({ x: p.x - p.dirZ * off, z: p.z + p.dirX * off });
        }
      }
    }

    // Lamps and trees along both pavements
    const spacing = rank >= 3 ? 26 : 34;
    let k = 0;
    for (let d = start + 5; d < end - 3; d += spacing / 2, k++) {
      const p = path.poseAt(d);
      const s = k % 2 === 0 ? 1 : -1;
      const off = segment.width / 2 + 0.75;
      const x = p.x - p.dirZ * off * s;
      const z = p.z + p.dirX * off * s;
      if (!free(x, z)) continue;
      // Local +X of the post points over the road
      const toRoad = Math.atan2(p.dirX * s, p.dirZ * s);
      lampPosts.push(place(x, LAND_Y, z, toRoad));
      const reach = rank >= 3 ? 1.9 : 1.2;
      lampHeads.push(new THREE.Vector3(x + p.dirZ * s * reach, LAND_Y + 6.3, z - p.dirX * s * reach));
      staticColliders.push({ kind: 'cylinder', x, y: 3, z, radius: 0.16, halfHeight: 3, friction: 0.25, restitution: 0.2 });
    }
    if (rank >= 3) {
      for (let d = start + 9; d < end - 4; d += 9) {
        for (const s of [-1, 1]) {
          const p = path.poseAt(d + (s > 0 ? 4 : 0));
          const off = segment.width / 2 + 1.15;
          const x = p.x - p.dirZ * off * s;
          const z = p.z + p.dirX * off * s;
          if (!free(x, z) || !free(x + p.dirZ * -s * 1.4, z + p.dirX * s * 1.4)) continue;
          if (lampsNear.some(x, z, 3.2, (h) => Math.abs(h.x - x) < 3.2 && Math.abs(h.z - z) < 3.2)) continue;
          const size = 0.85 + ((Math.abs(Math.round(x * 7 + z * 3)) % 10) / 10) * 0.45;
          trees.push(place(x, LAND_Y, z, (x * 3.1 + z) % 6.28, size, size, size));
          staticColliders.push({ kind: 'cylinder', x, y: 1.5, z, radius: 0.2, halfHeight: 1.5, friction: 0.35, restitution: 0.2 });
        }
      }
    } else if (city.id === 'tokyo_shibuya') {
      for (let d = start + 2; d < end; d += 24) {
        const p = path.poseAt(d);
        const off = segment.width / 2 + 0.35;
        const x = p.x + p.dirZ * off;
        const z = p.z - p.dirX * off;
        if (free(x, z)) poles.push({ x, z, seg: segment.id });
      }
    }
  };
  for (const segment of graph.segments) {
    await rest();
    furnishEdge(graph.adjacency.get(segment.from)!.find((e) => e.segment === segment)!);
  }

  /**
   * Cars parked at the kerb. Only in one-way streets that are wide enough to pass, and on the side where
   * no passenger is picked up; never near a junction.
   */
  const parked: ParkedCar[] = [];
  const kinds = PARKED[city.id] ?? PARKED.metro_central;
  for (const segment of graph.segments) {
    const up = segment.width < PARK_FROM_M;
    if (!segment.oneWay || (up && (!HALF_UP.has(city.id) || segment.width < HALF_UP_FROM_M))) continue;
    await rest();
    const edge = graph.adjacency.get(segment.from)!.find((e) => e.segment === segment)!;
    const { path } = edge;
    const from = junctionRadius(graph.nodesById.get(edge.fromNodeId)!) + 13;
    const to = path.length - junctionRadius(graph.nodesById.get(edge.toNodeId)!) - 15;
    for (let d = from, n = 0; d < to; n++) {
      const p = path.poseAt(d);
      const dice = Math.abs(Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453) % 1;
      const [id, paint] = kinds[Math.floor(dice * 997) % kinds.length];
      const spec = VEHICLE_CATALOG.find((v) => v.id === id)!;
      // Rows of a few cars, then a gap
      const gap = dice < 0.2 ? 11 : 0;
      const long = spec.chassisLength + 0.9 + dice * 0.7;
      if (gap === 0) {
        const at = path.poseAt(d + spec.chassisLength / 2);
        const off = -(segment.width / 2 - spec.chassisWidth / 2 + (up ? OVER_KERB_M : -0.22) - dice * 0.1) * side;
        const box: Box = { x: at.x - at.dirZ * off, z: at.z + at.dirX * off, headingRad: Math.atan2(at.dirX, at.dirZ) + (dice - 0.5) * 0.02, halfW: spec.chassisWidth / 2, halfL: spec.chassisLength / 2, height: spec.chassisHeight };
        // Wholly on the road: the kerb of a bend or a side street may cut the place short
        const [sin, cos] = [Math.sin(box.headingRad), Math.cos(box.headingRad)];
        const fits = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0]].every(([u, v]) => {
          const [cx, cz] = [box.x + cos * box.halfW * u + sin * box.halfL * v, box.z - sin * box.halfW * u + cos * box.halfL * v];
          // The side away from the road is up on the pavement, clear of lamps and trees
          return up && u * side > 0 ? free(cx, cz) : roads.has(cx, cz);
        }) && !(up && postsNear.some(box.x, box.z, 3.5, (c) => c.kind === 'cylinder' && toBox(box, c.x, c.z) < (c.radius ?? 0.2) + 0.15));
        // Beside a pavement, not beside the other half of an avenue
        const beyond = (segment.width / 2 + (up ? 1.6 : 1)) * -side;
        const kerb = [-1, 0, 1].every((k) => free(at.x - at.dirZ * beyond + at.dirX * k * box.halfL, at.z + at.dirX * beyond + at.dirZ * k * box.halfL));
        // Weak devices have fewer of them, but always the same ones: nobody drives into a car that is not drawn
        if (fits && kerb && !(look.lean && dice * 1000 % 1 < 0.45)) {
          parked.push({ id, paint, x: box.x, z: box.z, headingRad: box.headingRad, lean: up ? Math.sign(-off) * 0.093 : undefined });
          furniture.push(box);
          staticColliders.push({ kind: 'box', x: box.x, y: 0.7, z: box.z, hx: box.halfW, hy: 0.7, hz: box.halfL, rotY: box.headingRad, friction: 0.3, restitution: 0.12, parked: true });
        }
      }
      d += long + gap;
    }
  }

  /** Everything else that stands along a pavement, where lamps and trees leave room. */
  const furnishPavement = (edge: DirectedEdge) => {
    const { path, segment } = edge;
    const rank = segment.rank ?? 1;
    const start = Math.min(junctionRadius(graph.nodesById.get(edge.fromNodeId)!), path.length * 0.42);
    const end = path.length - Math.min(junctionRadius(graph.nodesById.get(edge.toNodeId)!), path.length * 0.42);
    let n = 0;
    for (let d = start + 3; d < end - 2; d += 5.5, n++) {
      for (const s of [-1, 1]) {
        const p = path.poseAt(d + (s > 0 ? 2.5 : 0));
        const pick = Math.abs(Math.round(p.x * 13 + p.z * 7 + s * 31)) % 97;
        const shelter = rank >= 3 && n % 24 === 11 && s === -side;
        const part = shelter ? 'shelter' : rules.pavement[pick % rules.pavement.length];
        if (!part) continue;
        const off = segment.width / 2 + (shelter ? 2.1 : part === 'cart' ? 1.7 : 0.95);
        const x = p.x - p.dirZ * off * s;
        const z = p.z + p.dirX * off * s;
        const reach = shelter ? 2.6 : 1.2;
        const clear = [-reach, 0, reach].every((k) => free(x + p.dirX * k, z + p.dirZ * k) && free(x + p.dirX * k - p.dirZ * s * 1.6, z + p.dirZ * k + p.dirX * s * 1.6));
        if (!clear || parked.some((c) => c.lean && Math.hypot(c.x - x, c.z - z) < reach + 2.6) || spotsNear.some(x, z, 4.5, (o) => !o.far && Math.hypot(o.x - x, o.z - z) < (shelter || o.part === 'shelter' ? 4.5 : 2.4))) continue;
        if (postsNear.some(x, z, reach + 0.5, (c) => (c.kind === 'cylinder' || c.small === true) && Math.hypot(c.x - x, c.z - z) < reach + 0.5 + (c.radius ?? 0))) continue;
        // Turned to the walkers, except for the bus stop and the bench
        const toRoad = Math.atan2(p.dirZ * s, -p.dirX * s);
        kitSpots.push({ part, x, y: LAND_Y, z, turn: part === 'bench' || part === 'mailbox' || part === 'news' ? toRoad + Math.PI : part === 'rack' ? toRoad + Math.PI / 2 : toRoad, seed: pick * 41 });
        const { turn } = kitSpots[kitSpots.length - 1];
        const [x0, x1, z0, z1] = (part === 'rack' && city.id !== 'tokyo_shibuya' ? [-0.43, 0.43, -0.06, 0.06] : FOOTPRINT[part]) ?? [-0.25, 0.25, -0.25, 0.25];
        const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
        const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
        const thing = { x: x + cos * mx + sin * mz, z: z - sin * mx + cos * mz, headingRad: turn, halfW: (x1 - x0) / 2, halfL: (z1 - z0) / 2, height: HEIGHT[part] ?? 1 };
        furniture.push(thing);
        spotOf.set(thing, kitSpots[kitSpots.length - 1]);
        staticColliders.push({ kind: 'box', x: thing.x, y: 0.7, z: thing.z, hx: thing.halfW, hy: 0.7, hz: thing.halfL, rotY: turn, friction: 0.35, restitution: 0.2, small: true });
      }
      if (n % 4 === 1) {
        const p = path.poseAt(d);
        const off = segment.width / 4;
        kitSpots.push({ part: 'manhole', x: p.x - p.dirZ * off, y: ROAD_Y + 0.002, z: p.z + p.dirX * off, turn: d, seed: n, far: false });
      }
    }
  };
  if (rules) for (const segment of graph.segments) {
    await rest();
    furnishPavement(graph.adjacency.get(segment.from)!.find((e) => e.segment === segment)!);
  }

  // Where people can sit: two on a bench, one on each chair of a small table
  const seats: Seat[] = kitSpots.flatMap((spot) => {
    const places = spot.part === 'bench' ? [[-0.48, 0.04, 0], [0.48, 0.04, 0]] : spot.part === 'cafe' ? [[0.7, 0, -Math.PI / 2], [-0.7, 0, Math.PI / 2]] : [];
    const [sin, cos] = [Math.sin(spot.turn), Math.cos(spot.turn)];
    return places.map(([a, b, yaw]) => ({ x: spot.x + cos * a + sin * b, z: spot.z - sin * a + cos * b, yaw: spot.turn + yaw, spot }));
  });

  const crossings: { x: number; z: number; width: number }[] = [];
  const crossing = (node: RoadNode, edge: DirectedEdge) => {
    // `edge` leaves the node
    const { path, segment } = edge;
    if (path.length < 24) return;
    const at = node.crossingAt ?? 6;
    const p = path.poseAt(at + 1.9);
    // Wheels roll about 75 cm to each side of the middle of a lane
    const lane = segment.width / Math.max(1, segment.oneWay ? segment.lanes : segment.lanes * 2);
    const rolls = (lateral: number) => { const at = (lateral + segment.width / 2) / lane; return 1 - Math.min(1, Math.abs(Math.abs((at - Math.floor(at) - 0.5) * lane) - 0.75) / 0.6); };
    const stripes: [number, number, number][] = [];
    let wanted = 0;
    for (let lateral = -segment.width / 2 + 0.7; lateral < segment.width / 2 - 0.4; lateral += 0.95) {
      wanted++;
      const x = p.x - p.dirZ * lateral - p.dirX * 1.5;
      const z = p.z + p.dirX * lateral - p.dirZ * 1.5;
      if (roads.has(x, z) && !onOtherRoad(x + p.dirX * 1.5, z + p.dirZ * 1.5, segment.id)) stripes.push([x, z, rolls(lateral)]);
    }
    // Paint whole crossings only, and never two on top of each other
    const clash = crossings.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < (c.width + segment.width) / 2 + 1);
    // Where signals stand close together the stop line would land on the stripes
    const stopAt = Math.min(path.length * 0.42, junctionRadius(node) - 0.4);
    const fits = stopAt > at + 3.7;
    const painted = fits && stripes.length >= wanted * 0.85 && !clash;
    if (painted) crossings.push({ x: p.x, z: p.z, width: Math.min(segment.width, 6) });
    for (const [x, z, wear] of painted ? stripes : []) buffer(groupAt(x, z), whitePaint).strip(x, z, p.dirX, p.dirZ, 3, 0.48, PAINT_Y, false, wear);
    // Stop line across the lanes that arrive here
    const arriving = !segment.oneWay || segment.to === node.id;
    if (!arriving) return;
    const stop = path.poseAt(stopAt);
    const inHeading = Math.atan2(-stop.dirX, -stop.dirZ);
    const half = segment.oneWay ? segment.width : segment.width / 2;
    const centre = segment.oneWay ? 0 : -side * (segment.width / 4);
    const lx = stop.x - stop.dirZ * (centre - half / 2 + 0.3);
    const lz = stop.z + stop.dirX * (centre - half / 2 + 0.3);
    if (painted) buffer(groupAt(lx, lz), whitePaint).strip(lx, lz, -stop.dirZ, stop.dirX, half - 0.6, 0.4, PAINT_Y, false, ACROSS);

    // Signal on the driver's kerb side
    const kerb = -side * (segment.width / 2 + 0.55);
    const px = stop.x - stop.dirZ * kerb;
    const pz = stop.z + stop.dirX * kerb;
    // In wide or angled junctions this spot can be on another street
    if (!free(px, pz)) return;
    const axis = node.signalAxisRad ?? 0;
    const first = Math.abs(stop.dirX * Math.sin(axis) + stop.dirZ * Math.cos(axis)) >= Math.SQRT1_2;
    // Lamp faces look back at arriving drivers; the arm reaches over the lane
    const reach = 1.7 * side;
    const right = { x: -Math.cos(inHeading), z: Math.sin(inHeading) };
    const signal = (sx: number, sz: number) => {
      signalPosts.push(place(sx, LAND_Y, sz, inHeading));
      staticColliders.push({ kind: 'cylinder', x: sx, y: 2.6, z: sz, radius: 0.16, halfHeight: 2.6, friction: 0.25, restitution: 0.2 });
      const hx = sx - right.x * reach + stop.dirX * 0.17;
      const hz = sz - right.z * reach + stop.dirZ * 0.17;
      const lamp = (mat: THREE.Material, off: number) => addLamp(mat, hx + right.x * off * side, LAND_Y + 5, hz + right.z * off * side, inHeading);
      lamp(first ? lampMats.nsRedMat : lampMats.ewRedMat, 0.36);
      lamp(first ? lampMats.nsAmberMat : lampMats.ewAmberMat, 0);
      lamp(first ? lampMats.nsGreenMat : lampMats.ewGreenMat, -0.36);
    };
    signal(px, pz);
    // The same signal again behind the junction, where somebody who waits at the line can see it
    const over = stopAt + at + 1.2;
    const [fx, fz] = [px - stop.dirX * over, pz - stop.dirZ * over];
    if (free(fx, fz) && !signalPosts.some((m) => Math.hypot(m.elements[12] - fx, m.elements[14] - fz) < 1.4)) signal(fx, fz);
  };
  for (const node of geo.nodes) {
    if (!node.hasTrafficLight) continue;
    await rest();
    for (const segment of graph.segments) {
      if (segment.from === node.id) {
        crossing(node, graph.adjacency.get(node.id)!.find((e) => e.segment === segment)!);
      } else if (segment.to === node.id) {
        const arriving = graph.adjacency.get(segment.from)!.find((e) => e.segment === segment)!;
        crossing(node, { ...arriving, fromNodeId: node.id, toNodeId: segment.from, path: arriving.path.reversed() });
      }
    }
  }

  // The page stays alive between the parts
  await breathe();
  // ---- Speed limit signs, at the start of every longer street on the driver's kerb
  const miles = usesMiles(city.id);
  const limitFaces = new Map<number, THREE.BufferGeometry[]>();
  const limitPosts: THREE.Matrix4[] = [];
  for (const segment of graph.segments) {
    const forth = graph.adjacency.get(segment.from)!.find((e) => e.segment === segment);
    if (!forth || forth.path.length < 55) continue;
    await rest();
    for (const path of segment.oneWay ? [forth.path] : [forth.path, forth.path.reversed()]) {
      const p = path.poseAt(path.length * 0.5 > 26 ? 26 : path.length * 0.4);
      const off = side * (segment.width / 2 + 0.5);
      const [x, z] = [p.x - p.dirZ * off, p.z + p.dirX * off];
      if (!free(x, z) || postsNear.some(x, z, 1.6, (c) => (c.kind === 'cylinder' || c.small === true) && Math.hypot(c.x - x, c.z - z) < (c.small ? 1.6 : 1.1))) continue;
      const turn = Math.atan2(-p.dirX, -p.dirZ);
      limitPosts.push(place(x, LAND_Y, z, turn));
      staticColliders.push({ kind: 'cylinder', x, y: 1.2, z, radius: 0.08, halfHeight: 1.2, friction: 0.25, restitution: 0.2 });
      const value = limitOnSign(segment.speedLimitKmh, miles);
      const face = (city.id === 'metro_central' ? new THREE.PlaneGeometry(0.6, 0.76) : new THREE.CircleGeometry(0.33, 20)).translate(0, 2.45, 0.05).rotateY(turn).translate(x, LAND_Y, z);
      limitFaces.set(value, [...(limitFaces.get(value) ?? []), face]);
    }
  }
  if (limitFaces.size > 0) {
    // All signs side by side on one picture, and so in one draw call
    const values = [...limitFaces.keys()];
    const single = values.map((v) => limitPicture(v, city.id));
    const sheet = document.createElement('canvas');
    const { width, height } = single[0].image as HTMLCanvasElement;
    sheet.width = width * values.length;
    sheet.height = height;
    single.forEach((p, i) => sheet.getContext('2d')!.drawImage(p.image as HTMLCanvasElement, i * width, 0));
    single.forEach((p) => p.dispose());
    const picture = track(new THREE.CanvasTexture(sheet));
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.anisotropy = look.hd ? 12 : 4;
    const parts = values.flatMap((v, i) => limitFaces.get(v)!.map((g) => {
      const uv = g.getAttribute('uv');
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + 0.01 + uv.getX(k) * 0.98) / values.length);
      return g;
    }));
    const mesh = new THREE.Mesh(track(mergeGeometries(parts)!), track(new THREE.MeshStandardMaterial({ map: picture, roughness: 0.6, emissive: 0xffffff, emissiveMap: picture, emissiveIntensity: 0.12 })));
    parts.forEach((g) => g.dispose());
    world.add(mesh);
  }

  // Park trees
  for (const tile of map.tiles) {
    for (const polygon of tile.g ?? []) {
      const ring = toRing(polygon[0]);
      const box = new THREE.Box2().setFromPoints(ring);
      let i = 0;
      for (let x = box.min.x + 3; x < box.max.x; x += 9) {
        for (let z = box.min.y + 3; z < box.max.y; z += 9, i++) {
          const jx = x + ((i * 37) % 50) / 10 - 2.5;
          const jz = z + ((i * 53) % 50) / 10 - 2.5;
          if (i % 3 === 2 || !insideRing(ring, jx, jz) || !free(jx, jz)) continue;
          const s = 1 + ((i * 29) % 10) / 14;
          trees.push(place(jx, LAND_Y, jz, i, s, s, s));
          staticColliders.push({ kind: 'cylinder', x: jx, y: 1.5, z: jz, radius: 0.22, halfHeight: 1.5, friction: 0.35, restitution: 0.2 });
        }
      }
    }
  }

  // The page stays alive between the parts
  await breathe();
  // ---- Elevated expressway ------------------------------------------------
  for (const [width, line] of map.viaducts) {
    const half = width / 20;
    const deckY = 11;
    const pts = toRing(line);
    let untilPier = 12;
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const len = a.distanceTo(b);
      if (len < 0.1) continue;
      const dx = (b.x - a.x) / len;
      const dz = (b.y - a.y) / len;
      const g = groupAt((a.x + b.x) / 2, (a.y + b.y) / 2);
      const c = buffer(g, concreteMat);
      const edge = (s: number, p: THREE.Vector2): [number, number] => [p.x - dz * half * s, p.y + dx * half * s];
      const [r0, r1, l0, l1] = [edge(1, a), edge(1, b), edge(-1, a), edge(-1, b)];
      c.wall(...r0, ...r1, deckY - 1.6, deckY + 1.1, 0, 1, 0, 1);
      c.wall(...l1, ...l0, deckY - 1.6, deckY + 1.1, 0, 1, 0, 1);
      const deck = [r0, r1, l1, l0].map(([x, z]) => new THREE.Vector2(x, z));
      buffer(g, surfaces.asphalt).floor([deck], deckY, ASPHALT_TILE_M);
      const under = [r0, r1, l1, l0].map(([x, z]) => c.vertex(x, deckY - 1.6, z, 0, -1, 0, 0, 0));
      c.triangle(under[0], under[1], under[2]);
      c.triangle(under[0], under[2], under[3]);
      for (let d = untilPier; d < len; d += 32) {
        untilPier = d + 32 - len;
        for (const s of [0, 0.6, -0.6, 1.1, -1.1]) {
          const x = a.x + dx * d - dz * half * s;
          const z = a.y + dz * d + dx * half * s;
          if (roads.has(x, z) || roads.has(x + 1, z + 1) || roads.has(x - 1, z - 1) || solidMask.has(x, z)) continue;
          for (let q = 0; q < 10; q++) {
            const t0 = (q / 10) * Math.PI * 2;
            const t1 = ((q + 1) / 10) * Math.PI * 2;
            c.wall(x + Math.sin(t0) * 0.95, z + Math.cos(t0) * 0.95, x + Math.sin(t1) * 0.95, z + Math.cos(t1) * 0.95, 0, deckY - 1.6, 0, 1, 0, 1);
          }
          staticColliders.push({ kind: 'cylinder', x, y: 4, z, radius: 1, halfHeight: 4, friction: 0.3, restitution: 0.15 });
          break;
        }
      }
    }
  }

  // The page stays alive between the parts
  await breathe();
  // ---- Overhead wires -----------------------------------------------------
  const wires: number[] = [];
  if (city.id === 'cairo_nile') {
    // Cables from lamp to lamp, two of them, past no house
    lampHeads.forEach((a, i) => {
      const b = lampHeads.slice(i + 1, i + 5).find((o) => {
        const d = Math.hypot(o.x - a.x, o.z - a.z);
        return d > 10 && d < 38 && [0.2, 0.4, 0.6, 0.8].every((t) => free(a.x + (o.x - a.x) * t, a.z + (o.z - a.z) * t) || roads.has(a.x + (o.x - a.x) * t, a.z + (o.z - a.z) * t));
      });
      if (!b) return;
      for (const [drop, slack] of [[0.15, 0.5], [0.4, 0.8]]) for (let s = 0; s < 6; s++) {
        for (const t of [s / 6, (s + 1) / 6]) wires.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - drop - slack * 4 * t * (1 - t), a.z + (b.z - a.z) * t);
      }
    });
  }
  if (poles.length > 0) {
    for (let i = 1; i < poles.length; i++) {
      const [a, b] = [poles[i - 1], poles[i]];
      if (a.seg !== b.seg || Math.hypot(a.x - b.x, a.z - b.z) > 40) continue;
      for (const [h, o] of [[8.4, 0.5], [8.4, -0.5], [7.4, 0], [6.7, 0.15]]) {
        const sag = (t: number) => LAND_Y + h - 0.55 * 4 * t * (1 - t);
        for (let s = 0; s < 6; s++) {
          const [t0, t1] = [s / 6, (s + 1) / 6];
          wires.push(a.x + (b.x - a.x) * t0 + o, sag(t0), a.z + (b.z - a.z) * t0, a.x + (b.x - a.x) * t1 + o, sag(t1), a.z + (b.z - a.z) * t1);
        }
      }
    }
  }
  if (wires.length > 0) {
    const geometry = track(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
    world.add(new THREE.LineSegments(geometry, track(new THREE.LineBasicMaterial({ color: 0x1d1f21 }))));
  }

  // The page stays alive between the parts
  await breathe();
  // ---- Instanced props, split by group so distant ones can be hidden ------
  /** Thin and small things end here; further off there is nothing to be seen of them on a small screen. */
  const SMALL_M = look.lean ? 210 : 420;
  const fields: Field[] = [];
  const field = (material: THREE.Material, shapes: [geometry: THREE.BufferGeometry, upTo: number][], places: THREE.Matrix4[], shadow: boolean, radius: number, high: number, colours: THREE.Color[] | null = null) => {
    if (places.length === 0) return;
    const f = track(new Field(material, shapes.map(([geometry, upTo]) => ({ geometry, upTo })), places, colours, shadow, radius, high));
    f.pieces = Int16Array.from(places, (m) => insight?.pieceAt(m.elements[12], m.elements[14]) ?? -1);
    fields.push(f);
    world.add(...f.meshes);
  };
  const merge = (parts: THREE.BufferGeometry[]) => {
    const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
    parts.forEach((p) => p.dispose());
    return merged;
  };
  await rest();
  if (!look.plainest) field(
    steelMat,
    [[merge([
      new THREE.CylinderGeometry(0.06, 0.11, 6.3, look.lean ? 5 : 8, 1, true).translate(0, 3.15, 0),
      new THREE.CylinderGeometry(0.035, 0.045, 1.9, look.lean ? 3 : 6, 1, true).rotateZ(Math.PI / 2).translate(0.9, 6.35, 0),
      new THREE.BoxGeometry(0.7, 0.1, 0.26).translate(1.75, 6.36, 0),
    ]), SMALL_M]],
    lampPosts, true, 3.6, 3.2
  );
  await rest();
  field(surfaces.lampBulbs, [[new THREE.BoxGeometry(0.62, 0.04, 0.2).translate(1.75, 6.29, 0), SMALL_M + 120]], lampPosts, false, 2, 6.3);
  await rest();
  for (const p of poles) staticColliders.push({ kind: 'cylinder', x: p.x, y: 3, z: p.z, radius: 0.2, halfHeight: 3, friction: 0.25, restitution: 0.2 });

  const barkMat = textures.barkMap
    ? track(new THREE.MeshStandardMaterial({ map: textures.barkMap, color: 0xb5a898, roughness: 0.95 }))
    : plain(0x5a4a3b, 0.95);
  const leafMat = track(
    new THREE.MeshStandardMaterial({ map: detail.leaves, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.85 })
  );
  const palms = city.id === 'cairo_nile';
  softLight(leafMat, 0.34);
  leafMat.vertexColors = !palms;
  await rest();
  const lean = look.lean;
  if (!look.plainest) field(
    barkMat,
    palms ? [[new THREE.CylinderGeometry(0.16, 0.22, 6.4, lean ? 6 : 8, 1, true).translate(0, 3.2, 0), Infinity]] : lean ? [[treeWood(true), SMALL_M]] : [[treeWood(false), 60], [treeWood(true), Infinity]],
    trees, true, 3.6, 3.2
  );
  const foliage = new THREE.Color(city.palette.foliageColor).multiplyScalar(look.next ? 1.5 : 1.7);
  if (look.next) foliage.offsetHSL(-0.015, -0.1, 0);
  // Photographed leaves bring their own green
  if (detail.leaves.userData.photo) foliage.setRGB(0.74, 0.76, 0.66);
  await rest();
  field(
    leafMat,
    palms ? [[palmCrown(lean ? 11 : 16, lean ? 3 : 5), lean ? 90 : Infinity], ...(lean ? [[palmCrown(8, 2), Infinity] as [THREE.BufferGeometry, number]] : [])] : lean ? [[leafyCrown(4), 70], [leafyCrown(1), Infinity]] : [[leafyCrown(14), 70], [leafyCrown(4), Infinity]],
    trees, true, 3.4, 4.6,
    trees.map((_, i) => foliage.clone().offsetHSL((((i * 7) % 10) - 5) * 0.004, 0, (((i * 13) % 10) - 5) * 0.012))
  );

  if (detail.leaves.userData.photo && !palms) {
    const beds = kitSpots.filter((s) => s.part === 'planter').map((s) => new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.turn), new THREE.Vector3(1, 1, 1)));
    await rest();
    field(leafMat, lean ? [[shrubs(12), SMALL_M]] : [[shrubs(34), 60], [shrubs(8), Infinity]], beds, true, 0.9, 0.8, beds.map((_, i) => new THREE.Color(0.62 + (i % 3) * 0.06, 0.68 + (i % 4) * 0.03, 0.56)));
  }

  // The page stays alive between the parts
  await breathe();
  // ---- Finish -------------------------------------------------------------
  if (lampParts.size > 0) {
    // All signals of the city in one draw call; each lamp takes the colour that its own material has just now
    const mats = [...lampParts.keys()] as THREE.MeshBasicMaterial[];
    const all = mats.flatMap((mat, k) => lampParts.get(mat)!.map((g) => g.setAttribute('lamp', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(k), 1))));
    const surface = track(new THREE.MeshBasicMaterial({ name: 'signals' }));
    surface.onBeforeCompile = (shader) => {
      shader.uniforms.tone = { value: mats.map((m) => m.color) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nattribute float lamp;\nuniform vec3 tone[${mats.length}];\nflat varying vec3 vTone;`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTone = tone[int(lamp + 0.5)];');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nflat varying vec3 vTone;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vTone;');
    };
    surface.customProgramCacheKey = () => `signals-${mats.length}`;
    world.add(new THREE.Mesh(track(mergeGeometries(all)!), surface));
    all.forEach((p) => p.dispose());
  }
  // Few draw calls: walls of all kinds wear one material, and so does everything of one plain colour
  // On weak devices the glass towers are one more kind of wall
  const wallKinds = look.lean ? [...textures.buildingFacades, { map: detail.glass.map, lights: detail.glass.lights }] : textures.buildingFacades;
  const wallMat = track(layeredWalls(wallKinds, surfaces.facades[0]));
  const stone = track(new THREE.MeshStandardMaterial({ name: 'stone', vertexColors: true, roughness: 0.86 }));
  const lines = track(new THREE.MeshStandardMaterial({ name: 'lines', vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  wearPaint(lines);
  const one = look.plainest ? layeredCity([surfaces.asphalt.map!, surfaces.paving.map!, grassMat.map!], 256) : null;
  if (one) track(one.material);
  /** The same material, for what lies flat: that is never hidden behind houses. */
  const flatOne = one ? one.material.clone() : null;
  const kerbStone = track(new THREE.MeshStandardMaterial({ name: 'kerbs', vertexColors: true, roughness: 0.85 }));
  if (look.hd) wearGround(kerbStone, 'paving');
  if (look.hd && city.id === 'cairo_nile') stripedKerb(kerbStone);
  const flat = new Set<THREE.Material>([surfaces.asphalt, surfaces.paving, grassMat, waterMat, lines, kerbStone]);
  const upright = new Set<THREE.Material>([concreteMat, poleMat, roofMat, hoarding, band, red]);
  /** Small things in small numbers become part of the houses round them. */
  const baked = new Map<Group, THREE.BufferGeometry[]>();
  const trifles = new Map<Group, THREE.BufferGeometry[]>();
  const bake = (shape: THREE.BufferGeometry, colour: number, places: readonly THREE.Matrix4[], small = false) => {
    const into = small ? trifles : baked;
    if (!shape.index) shape.setIndex([...Array(shape.getAttribute('position').count).keys()]);
    // As a plain geometry: a copy of a cylinder would first calculate a whole new cylinder
    const coloured = new THREE.BufferGeometry().copy(withColour(shape, new THREE.Color(colour)));
    for (const m of places) {
      const g = groupAt(m.elements[12], m.elements[14]);
      if (!into.has(g)) into.set(g, []);
      into.get(g)!.push(coloured.clone().applyMatrix4(m));
    }
    coloured.dispose();
  };
  bake(new THREE.CylinderGeometry(0.03, 0.03, 2.75, 5, 1, true).translate(0, 1.37, 0), 0x6d7479, limitPosts);
  bake(new THREE.BoxGeometry(1, 1, 1), 0x9b9a95, acUnits, true);
  bake(new THREE.CylinderGeometry(0.07, 0.1, 5.4, 6, 1, true).translate(0, 2.7, 0), 0x6d7479, signalPosts);
  bake(new THREE.BoxGeometry(1.7, 0.09, 0.09).translate(0.85 * side, 5.25, 0), 0x6d7479, signalPosts);
  const polePlaces = poles.map((p) => place(p.x, LAND_Y, p.z));
  bake(new THREE.CylinderGeometry(0.13, 0.18, 9.2, 7, 1, true).translate(0, 4.6, 0), 0x9c9a94, polePlaces);
  bake(new THREE.BoxGeometry(1.5, 0.09, 0.09).translate(0, 8.4, 0), 0x9c9a94, polePlaces);
  bake(new THREE.CylinderGeometry(0.24, 0.24, 0.85, 8).translate(0.42, 7.2, 0), 0x9c9a94, polePlaces);
  bake(new THREE.BoxGeometry(1.15, 0.46, 0.3).translate(1.7 * side, 5, 0), 0x6d7479, signalPosts);
  if (look.plainest) {
    // Lamp posts and trunks stand still as well
    bake(merge([new THREE.CylinderGeometry(0.06, 0.11, 6.3, 3, 1, true).translate(0, 3.15, 0), new THREE.CylinderGeometry(0.035, 0.045, 1.9, 3, 1, true).rotateZ(Math.PI / 2).translate(0.9, 6.35, 0), new THREE.BoxGeometry(0.7, 0.1, 0.26).translate(1.75, 6.36, 0)]), 0x6d7479, lampPosts);
    bake(palms ? new THREE.CylinderGeometry(0.16, 0.22, 6.4, 6, 1, true).translate(0, 3.2, 0) : new THREE.CylinderGeometry(0.11, 0.17, 3.6, 4, 1, true).translate(0, 1.8, 0), 0x6a5a4a, trees);
  }
  /** Every piece of the city by the material it will wear. */
  const pieces = new Map<THREE.Material, { geometry: THREE.BufferGeometry; x: number; z: number; piece: number }[]>();
  for (const g of groups.values()) {
    const [x, z] = [(g.gx + 0.5) * GROUP_M, (g.gz + 0.5) * GROUP_M];
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (material: THREE.Material, geometry: THREE.BufferGeometry) => {
      if (!parts.has(material)) parts.set(material, []);
      parts.get(material)!.push(geometry);
    };
    for (const [material, b] of g.buffers) {
      if (b.isEmpty) continue;
      await rest();
      const layer = look.lean && material === glassMat ? surfaces.facades.length : surfaces.facades.indexOf(material as THREE.MeshStandardMaterial);
      const { color } = material as THREE.MeshStandardMaterial;
      if (layer >= 0) add(wallMat, withLayer(b.build(), layer));
      else if (one && (upright.has(material) || material === kerbMat)) add(one.material, withLayer(withColour(b.build(), color), 0));
      else if (one && [surfaces.asphalt, surfaces.paving, grassMat, waterMat, whitePaint, yellowPaint].includes(material as THREE.MeshStandardMaterial)) {
        const picture = [surfaces.asphalt, surfaces.paving, grassMat].indexOf(material as THREE.MeshStandardMaterial) + 1;
        const geometry = b.build();
        // Paint lies a finger higher here: there is no second material to keep it above the road
        if (material === whitePaint || material === yellowPaint) geometry.translate(0, 0.03, 0);
        // Colours that change with the weather come from `tones`
        add(flatOne!, withLayer(withColour(geometry, picture === 1 || picture === 2 ? new THREE.Color(1, 1, 1) : color), picture));
      }
      else if (upright.has(material)) add(stone, withColour(b.build(), color));
      else if (material === kerbMat) add(kerbStone, withColour(b.build(), color));
      else if (material === whitePaint || material === yellowPaint) add(lines, withColour(b.build(), color));
      else add(material, b.build());
    }
    g.buffers.clear();
    for (const geometry of baked.get(g) ?? []) add(one?.material ?? stone, one ? withLayer(geometry, 0) : geometry);
    for (const geometry of trifles.get(g) ?? []) add(one?.material ?? kerbStone, one ? withLayer(geometry, 0) : geometry);
    for (const [material, list] of parts) {
      const geometry = list.length > 1 ? mergeGeometries(list)! : list[0];
      if (list.length > 1) list.forEach((p) => p.dispose());
      if (!pieces.has(material)) pieces.set(material, []);
      pieces.get(material)!.push({ geometry, x, z, piece: material === flatOne ? -1 : insight?.pieceAt(x, z) ?? -1 });
    }
  }
  if (one && flatOne) {
    pieces.get(one.material)?.push(...(pieces.get(flatOne) ?? []));
    pieces.delete(flatOne);
    flatOne.dispose();
  }
  const steam = vents.length ? track(new Steam(vents)) : null;
  if (steam) world.add(steam.mesh);
  const batches: CityBatch[] = [];
  for (const [material, list] of pieces) {
    await rest();
    const batch = track(new CityBatch(material, list, !flat.has(material), material === lines ? 330 : material === kerbStone ? (look.lean ? 280 : 600) : Infinity));
    batch.hides = !flat.has(material);
    // Lets the road through, and lies below every shadow and every pane
    if (material === lines && lines.transparent) batch.mesh.renderOrder = -1;
    else if (flat.has(material) || material === one?.material) batch.mesh.renderOrder = GROUND_ORDER;
    batches.push(batch);
    world.add(batch.mesh);
  }
  for (const [m, friction, restitution] of [[landCollider, 0.4, 0.05], [solidCollider, 0.25, 0.15]] as const) {
    for (const b of m.values()) {
      await rest();
      if (!b.isEmpty) staticColliders.push({ kind: 'trimesh', x: 0, y: 0, z: 0, ...b.toCollider(), friction, restitution });
    }
  }

  const seenFrom = (camera?: THREE.Camera): Uint8Array | null => (insight && camera ? insight.seenFrom(camera.position.x, camera.position.y, camera.position.z) : null);

  let lastSeen: Uint8Array | null = null;
  let lastAt = { x: 0, z: 0 };
  let fieldsAt = { x: Infinity, z: 0, lean: false };
  let turn = 0;

  let allRound = false;
  freeze(world);
  let kit: CityKit | null = null;
  let onDetailWanted: (() => void) | null = null;
  let streetDetail: 0 | 1 | 2 | 3 = 0;
  let disposed = false;
  return {
    async loadDetail() {
      const { brickMap, plasterMap } = textures;
      if (!rules || !brickMap || !plasterMap || kit) return;
      // The plainest step shows none of it; it comes when the quality rises
      if (look.plainest && streetDetail === 0) return;
      const gltf = await assetLoader.loadGLTF(asset(`assets/kits/${rules.file}.glb`));
      if (disposed || kit) return;
      kit = new CityKit(gltf, { brick: brickMap, plaster: plasterMap, signs: detail.street.map, goods: detail.goods }, rules, kitWalls, kitSpots);
      kit.setDetail(streetDetail);
      world.add(kit.root);
    },
    set onDetailWanted(ask: () => void) {
      onDetailWanted = ask;
    },
    setStreetDetail(level) {
      streetDetail = level;
      kit?.setDetail(level);
      if (look.plainest && level > 0 && !kit) onDetailWanted?.();
    },
    setAllRound(on) {
      if (kit) kit.allRound = on;
      allRound = on;
    },
    worldGroup: world,
    buildingColliders: [],
    staticColliders,
    furniture,
    parked,
    seats,
    isLight: (thing) => LIGHT.has(spotOf.get(thing)?.part ?? ''),
    knockOver(x, z, yaw) {
      const thing = furniture.find((b) => LIGHT.has(spotOf.get(b)?.part ?? '') && toBox(b, x, z) < 0.35);
      if (!thing) return null;
      const spot = spotOf.get(thing)!;
      for (const s of seats) if (s.spot === spot) s.gone = true;
      if (kit) kit.topple(spot, yaw);
      else spot.fall = { yaw, k: 1 };
      furniture.splice(furniture.indexOf(thing), 1);
      return thing;
    },
    trafficLights: [lampMats],
    lampHeads,
    signLights: [...signLights, ...shopLights],
    treeCrowns: trees.map((m) => {
      const size = Math.hypot(m.elements[0], m.elements[2]);
      const [radius, from] = city.id === 'cairo_nile' ? [2.6, 5.1] : [2.25, 2.75];
      return { x: m.elements[12], z: m.elements[14], radius: radius * size, from: from * size };
    }),
    isRoad: (x, z) => roads.has(x, z),
    groundFirst: true,
    inSquares: Number.isInteger(maskHalf),
    isInsideBuilding: (x, z) => solidMask.has(x, z),
    isOutOfBounds: (x, z) => edge.beyond(x, z) || water.has(x, z),
    setConditions(conditions) {
      surfaces.setConditions(conditions);
      const { darkness } = conditions;
      streetMat.emissiveIntensity = darkness * 0.95;
      glassMat.emissiveIntensity = darkness * 0.7;
      signMat.emissiveIntensity = 0.08 + darkness * (rich && tokyo ? 1.45 : 1.15);
      tubeMat.emissiveIntensity = darkness * 2.4;
      screenMat.emissiveIntensity = 0.42 + darkness * 0.75;
      kit?.material.setNight(darkness);
      lines.roughness = conditions.wet ? 0.3 : 0.7;
      if (steam) steam.darkness = darkness;
      wallMat.emissiveIntensity = darkness * 0.95;
      if (one) {
        one.tones[1].copy(surfaces.asphalt.color);
        one.tones[2].copy(surfaces.paving.color);
      }
    },
    whileThin(x, z, draw) {
      const hidden: THREE.Object3D[] = [];
      const hide = (o: THREE.Object3D) => {
        if (!o.visible) return;
        o.visible = false;
        hidden.push(o);
      };
      for (const b of batches) b.update(x, z, 130);
      for (const f of fields) for (const m of f.meshes) hide(m);
      draw();
      for (const o of hidden) o.visible = true;
      for (const b of batches) b.update(x, z, undefined, lastSeen);
    },
    knows: (x, z) => insight?.seenFrom(x, 1, z) != null,
    showBehind() {
      for (const b of batches) b.update(lastAt.x, lastAt.z);
    },
    shownThings: () => kit?.shownThings() ?? [],
    wholeCity(on) {
      for (const f of fields) f.showAll(on);
      if (on) for (const b of batches) b.update(0, 0, Infinity);
    },
    updateStreaming(playerX, playerZ, camera) {
      kit?.update(playerX, playerZ, camera);
      lastAt = { x: playerX, z: playerZ };
      const seen = (lastSeen = seenFrom(camera));
      for (const b of batches) b.update(playerX, playerZ, undefined, seen);
      if (!camera) return;
      // On the plainest step a third of them in every picture; all of them after a jump
      const jump = !look.plainest || Math.hypot(camera.position.x - fieldsAt.x, camera.position.z - fieldsAt.z) > 6 || look.lean !== fieldsAt.lean;
      fieldsAt = { x: camera.position.x, z: camera.position.z, lean: look.lean };
      turn++;
      fields.forEach((f, i) => {
        if (jump || i % 3 === turn % 3) f.update(camera, allRound, look.lean ? 0 : 75, seen);
      });
    },
    dispose() {
      disposed = true;
      kit?.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** Main branches of a street tree: where each leaves the trunk and where its leaves are. */
const LIMBS = Array.from({ length: 9 }, (_, i) => {
  const a = i * 2.39996;
  const up = 0.15 + ((i * 5) % 9) / 9;
  const out = 1.35 * Math.sin(Math.PI * (0.25 + up * 0.6)) * (0.85 + ((i * 7) % 5) / 14);
  return { from: 2.5 + up * 0.9, x: Math.cos(a) * out, y: 3.3 + up * 2.3, z: Math.sin(a) * out, size: 0.95 + ((i * 3) % 4) * 0.11 };
});

/** Trunk and limbs, thinner towards their ends. */
function treeWood(simple: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sides: number) => {
    const length = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(r1, r0, length, sides, 1, true).translate(0, length / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    parts.push(g.translate(a.x, a.y, a.z));
  };
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  if (simple) limb(at(0, 0, 0), at(0, 4.2, 0), 0.17, 0.07, 5);
  else {
    limb(at(0, 0, 0), at(0, 0.35, 0), 0.23, 0.16, 8);
    limb(at(0, 0.31, 0), at(0.05, 2.6, 0.03), 0.168, 0.115, 8);
    limb(at(0.049, 2.55, 0.029), at(-0.04, 4.6, 0), 0.12, 0.05, 6);
  }
  for (const l of simple ? [] : LIMBS) limb(at(0.03, l.from, 0.02), at(l.x * 0.85, l.y - 0.15, l.z * 0.85), 0.06, 0.02, 4);
  const wood = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return wood;
}

/** Leaves in clumps round the ends of the limbs, darker inside and below, with sky between them. */
function leafyCrown(cards: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const middle = new THREE.Vector3(0, 4.4, 0);
  const clumps = [...LIMBS, { x: 0, y: 5.7, z: 0, size: 1.05, from: 0 }, { x: 0.1, y: 4.5, z: -0.1, size: 1.1, from: 0 }];
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  clumps.forEach((c, k) => {
    const count = cards;
    // Fewer leaves far away, but as much green
    const spread = Math.sqrt(14 / cards);
    for (let i = 0; i < count; i++) {
      const y = 1 - (2 * (i + 0.5)) / count;
      const shell = 0.55 + (((i * 29 + k * 13) % 11) / 11) * 0.45;
      const r = Math.sqrt(1 - y * y) * shell;
      const a = i * 2.39996 + k;
      const size = (0.66 + ((i * 7 + k) % 5) * 0.07) * spread;
      const card = new THREE.PlaneGeometry(size, size);
      card.rotateZ(i * 1.7 + k);
      card.rotateX(-0.8 * y + ((i % 5) - 2) * 0.3);
      card.rotateY(Math.PI / 2 - a + ((i % 7) - 3) * 0.28);
      card.translate(c.x + Math.cos(a) * r * c.size, c.y + y * shell * c.size * 0.78, c.z + Math.sin(a) * r * c.size);
      const at = card.getAttribute('position');
      const normal = card.getAttribute('normal') as THREE.BufferAttribute;
      const shade = new Float32Array(at.count * 3);
      for (let v = 0; v < at.count; v++) {
        p.fromBufferAttribute(at, v);
        n.set(p.x - c.x, p.y - c.y, p.z - c.z).multiplyScalar(0.7).add(p.clone().sub(middle).multiplyScalar(0.3)).add(new THREE.Vector3(0, 0.3, 0)).normalize();
        normal.setXYZ(v, n.x, n.y, n.z);
        const outside = Math.min(1, p.distanceTo(middle) / 2.1);
        const light = (0.52 + 0.48 * outside) * (0.8 + 0.2 * THREE.MathUtils.clamp((p.y - 3) / 3, 0, 1)) * (0.9 + ((i * 11 + k * 5) % 7) / 30);
        shade.fill(light, v * 3, v * 3 + 3);
      }
      card.setAttribute('color', new THREE.BufferAttribute(shade, 3));
      parts.push(card);
    }
  });
  const crown = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return crown;
}

/** Low shrubs in a stone trough, 1.1 by 0.5 m. */
function shrubs(cards: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const grow = Math.sqrt(34 / cards);
  for (let i = 0; i < cards; i++) {
    const [u, v, w] = [(i * 0.618) % 1, (i * 0.414 + 0.2) % 1, (i * 0.732) % 1];
    const size = (0.34 + w * 0.12) * Math.min(1.5, grow);
    const card = new THREE.PlaneGeometry(size, size);
    card.rotateZ(i * 1.9);
    card.rotateX(-0.35 - w * 0.9);
    card.rotateY(i * 2.39996);
    card.translate(-0.46 + u * 0.92, 0.66 + w * 0.24 - Math.abs(u - 0.5) * 0.12, -0.16 + v * 0.32);
    const at = card.getAttribute('position');
    const normal = card.getAttribute('normal') as THREE.BufferAttribute;
    const shade = new Float32Array(at.count * 3);
    for (let k = 0; k < at.count; k++) {
      const n = new THREE.Vector3(at.getX(k) * 0.6, at.getY(k) - 0.45, at.getZ(k) * 1.6).normalize();
      normal.setXYZ(k, n.x, n.y, n.z);
      shade.fill(THREE.MathUtils.clamp(0.45 + (at.getY(k) - 0.55) * 1.5, 0.4, 1), k * 3, k * 3 + 3);
    }
    card.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    parts.push(card);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

function palmCrown(leaves: number, joints: number): THREE.BufferGeometry {
  const b = new MeshBuffer();
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2;
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    const lift = i % 2 ? 0.9 : 0.35;
    let prev: [number, number] | null = null;
    for (let s = 0; s <= joints; s++) {
      const t = s / joints;
      const out = t * 2.7;
      const y = 6.3 + lift * Math.sin(t * Math.PI * 0.75) * 1.5 - t * t * 1.5;
      const w = 0.42 * Math.sin(Math.PI * (0.12 + t * 0.85));
      const l = b.vertex(dx * out - dz * w, y - 0.08, dz * out + dx * w, dx * 0.3, 0.95, dz * 0.3, 0.3, 0.2 + t * 0.6);
      const r = b.vertex(dx * out + dz * w, y - 0.08, dz * out - dx * w, dx * 0.3, 0.95, dz * 0.3, 0.7, 0.2 + t * 0.6);
      if (prev) {
        b.triangle(prev[0], l, prev[1]);
        b.triangle(prev[1], l, r);
      }
      prev = [l, r];
    }
  }
  return b.build();
}
