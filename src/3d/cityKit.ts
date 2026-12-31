import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { createKitMaterial, type KitMaterial } from './kitMaterial';
import type { KitRules } from './kitRules';
import { deliveryBoxes } from './streetParts';
import { look } from './look';

/** A wall that a street can see, in the order in which its pictures run: left to right from outside. */
export interface KitWall {
  x: number;
  z: number;
  /** Direction along the wall, seen from outside from left to right. */
  dx: number;
  dz: number;
  length: number;
  base: number;
  /** Where the ground floor ends and the ordinary floors begin; equal to `base` without a ground floor. */
  upperFrom: number;
  top: number;
  floors: number;
  bays: number;
  /** 0 punched windows, 1 ribbons, 2 tall windows, 3 curtain wall. */
  style: number;
  tone: THREE.Color;
  brick: boolean;
  seed: number;
  home: boolean;
  /** Shop units and the picture each begins with, or null for doors and garages. */
  units: number;
  firstCell: number;
  shop: boolean;
  /** Metres from the wall to the road. */
  space: number;
  /** Whether the wall ends in the open on its left and right, or against the next house. */
  ends: [boolean, boolean];
}

/** Something that stands on the pavement or on a roof. */
export interface KitSpot {
  part: string;
  x: number;
  y: number;
  z: number;
  turn: number;
  seed: number;
  scale?: number;
  tone?: THREE.Color;
  brick?: boolean;
  /** Seen from far away, like a water tank. */
  far?: boolean;
  /** Knocked over: the way it fell, and how far it is down from 0 to 1. */
  fall?: { yaw: number; k: number };
}

interface Placed {
  part: string;
  matrix: THREE.Matrix4;
  colour: THREE.Vector4;
  /** Throws a shadow of its own. */
  solid: boolean;
  spot?: KitSpot;
}

interface Cell {
  walls: KitWall[];
  spots: KitSpot[];
  x: number;
  z: number;
  shown: { batch: Batch; id: number; part: string; spot?: KitSpot }[] | null;
  /** In the picture, or close enough to throw a shadow into it. */
  inView: boolean;
  /** Close enough for the small pieces, or so far that a block will do. */
  fine: Detail;
  /** Holds things on the pavement, which are seen from further off than the relief of a wall. */
  things: boolean;
}

/** 2 with all small pieces, 1 plain, 0 a block of the same size and colour. */
type Detail = 0 | 1 | 2;
/** Low, massive things that are a block to the eye from here on. */
const BLOCKS = new Set(['planter', 'bin', 'boxes', 'mailbox', 'news', 'utility', 'hydrant', 'bench', 'crates', 'vending', 'plant', 'hut', 'tank', 'kiosk']);
const BLOCK_FROM_M = 52;

const CELL_M = 28;
/**
 * For each level: range round the player, the height above which walls keep their flat
 * picture, and the range within which parts have all their small pieces.
 */
const LEVELS = [
  { range: 0, height: 0, fine: 0 },
  { range: 34, height: 11, fine: 0 },
  { range: 46, height: 14, fine: 15 },
  { range: 90, height: 31, fine: 46 },
];
/** Nothing that stands on the pavement may come up closer than this, on any level. */
const THINGS_M = 98;
/** Parts that are added in one frame, so that turning into a street does not stutter. */
const PER_FRAME = 90;
const GROUND_PARTS = 4;

class Batch {
  readonly mesh: THREE.BatchedMesh;
  private ids = new Map<string, number>();
  private free = true;

  constructor(parts: Map<string, THREE.BufferGeometry>, material: THREE.Material, max: number, shadow: boolean) {
    let vertices = 0;
    let indices = 0;
    for (const g of parts.values()) {
      vertices += g.getAttribute('position').count;
      indices += g.index!.count;
    }
    this.mesh = new THREE.BatchedMesh(max, vertices, indices, material);
    // Whole cells are hidden and shown instead, and only when that changes is the list written anew
    this.mesh.sortObjects = false;
    this.mesh.perObjectFrustumCulled = false;
    // Drawn first, it hides the plain walls and saves drawing them
    this.mesh.renderOrder = -1;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    for (const [name, g] of parts) this.ids.set(name, this.mesh.addGeometry(g));
  }

  private idOf(part: string, detail: Detail): number {
    return (detail === 0 ? this.ids.get(`${part}_far`) : undefined) ?? (detail < 2 ? this.ids.get(`${part}_lite`) : undefined) ?? this.ids.get(part)!;
  }

  refine(id: number, part: string, fine: Detail): void {
    this.mesh.setGeometryIdAt(id, this.idOf(part, fine));
  }

  add(p: Placed, fine: Detail): number {
    const id = this.mesh.addInstance(this.idOf(p.part, fine));
    this.mesh.setMatrixAt(id, p.matrix);
    this.mesh.setColorAt(id, p.colour as unknown as THREE.Color);
    return id;
  }

  get full(): boolean {
    return !this.free || this.mesh.instanceCount >= this.mesh.maxInstanceCount - 1;
  }

  remove(id: number): void {
    this.mesh.deleteInstance(id);
  }
}

/** Where a part stands, or lies once it has been knocked over. */
function standing(s: KitSpot): THREE.Matrix4 {
  const matrix = new THREE.Matrix4().makeRotationY(s.turn);
  if (s.fall) {
    const down = s.fall.k * s.fall.k * 1.5;
    const across = new THREE.Vector3(Math.cos(s.fall.yaw), 0, -Math.sin(s.fall.yaw));
    matrix.premultiply(new THREE.Matrix4().makeRotationAxis(across, down));
    matrix.setPosition(s.x + Math.sin(s.fall.yaw) * s.fall.k * 0.7, s.y + 0.16 * s.fall.k, s.z + Math.cos(s.fall.yaw) * s.fall.k * 0.7);
  } else matrix.setPosition(s.x, s.y, s.z);
  if (s.scale) matrix.scale(new THREE.Vector3(s.scale, s.scale, s.scale));
  return matrix;
}

const WHITE = new THREE.Color(1, 1, 1);
const frustum = new THREE.Frustum();
const matrix = new THREE.Matrix4();
/** Round a cell, with room for the shadows of what stands in it. */
const sphere = new THREE.Sphere(new THREE.Vector3(), 40);

/** Real depth for the streets round the player: a thin skin of modelled parts over the plain walls. */
export class CityKit {
  readonly root = new THREE.Group();
  readonly material: KitMaterial;
  private cells = new Map<string, Cell>();
  private walls: Batch;
  private things: Batch;
  private range = 0;
  private height = 0;
  private fine = 0;
  allRound = false;
  private active = new Set<Cell>();
  private queue: { cell: Cell; parts: Placed[]; at: number }[] = [];
  private lastKey = '';
  private filledAt = 0;

  constructor(gltf: GLTF, textures: { brick: THREE.Texture; plaster: THREE.Texture; signs: THREE.Texture; goods: THREE.Texture }, private rules: KitRules, walls: KitWall[], spots: KitSpot[]) {
    this.material = createKitMaterial(textures, textures.signs, textures.goods, rules.cloth);
    const parts = new Map<string, THREE.BufferGeometry>();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = mesh.name || mesh.parent!.name;
      const part = plain(mesh);
      if (rules.doorway && /^shop\d/.test(name)) clearDoorway(part, rules.doorway);
      parts.set(name, part);
    });
    parts.set('boxes', deliveryBoxes());
    if (look.lean) for (const name of BLOCKS) {
      const part = parts.get(`${name}_lite`) ?? parts.get(name);
      if (part) parts.set(`${name}_far`, blockOf(part));
    }
    const standing = new Set(['escape', 'shop0', 'shop1', 'shop3', 'entry', 'win2', 'win2b', ...spots.map((s) => s.part)]);
    const split = (solid: boolean) => new Map([...parts].filter(([name]) => standing.has(name.replace(/_(lite|far)$/, '')) === solid));
    this.solidParts = standing;
    this.walls = new Batch(split(false), this.material, 6000, false);
    this.things = new Batch(split(true), this.material, 3000, true);
    this.root.add(this.walls.mesh, this.things.mesh);
    for (const w of walls) this.cellAt(w.x + (w.dx * w.length) / 2, w.z + (w.dz * w.length) / 2).walls.push(w);
    for (const s of spots) this.cellAt(s.x, s.z, true).spots.push(s);
  }

  private solidParts: Set<string>;

  private cellAt(x: number, z: number, things = false): Cell {
    const [cx, cz] = [Math.floor(x / CELL_M), Math.floor(z / CELL_M)];
    const key = `${cx}_${cz}${things ? '_t' : ''}`;
    let cell = this.cells.get(key);
    if (!cell) {
      cell = { walls: [], spots: [], x: (cx + 0.5) * CELL_M, z: (cz + 0.5) * CELL_M, shown: null, inView: true, fine: 1, things };
      this.cells.set(key, cell);
    }
    return cell;
  }

  /** 0 shows nothing, 3 everything; the levels between save range, height and work per pixel. */
  setDetail(level: 0 | 1 | 2 | 3): void {
    const { range, height, fine } = LEVELS[level];
    this.fine = fine;
    if (height !== this.height) for (const cell of this.cells.values()) this.clear(cell);
    this.range = range;
    this.height = height;
    this.root.visible = level > 0;
    this.material.setLevel(Math.max(0, level - 1));
    this.lastKey = '';
  }

  private clear(cell: Cell): void {
    if (!cell.shown) return;
    for (const { batch, id } of cell.shown) batch.remove(id);
    cell.shown = null;
    this.active.delete(cell);
    this.queue = this.queue.filter((q) => q.cell !== cell);
  }

  private look(camera?: THREE.Camera): void {
    if (camera) frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const cell of this.active) {
      sphere.center.set(cell.x, 12, cell.z);
      const inView = !camera || this.allRound || frustum.intersectsSphere(sphere);
      if (inView === cell.inView) continue;
      cell.inView = inView;
      for (const { batch, id } of cell.shown!) batch.mesh.setVisibleAt(id, inView);
    }
  }

  /** What a cell at a distance shows; it changes a little later on the way out than on the way in. */
  private detailAt(far: number, now: Detail): Detail {
    if (far < this.fine + (now === 2 ? 8 : 0)) return 2;
    return far > BLOCK_FROM_M + (now === 0 ? 0 : 8) ? 0 : 1;
  }

  update(x: number, z: number, camera?: THREE.Camera): void {
    if (this.range === 0 && this.lastKey === 'off') return;
    const key = `${Math.round(x / 6)}_${Math.round(z / 6)}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      for (const cell of this.cells.values()) {
        const far = Math.hypot(cell.x - x, cell.z - z);
        const range = cell.things && this.range > 0 ? Math.max(this.range, THINGS_M) : this.range;
        if (!cell.shown && far < range) {
          cell.shown = [];
          this.active.add(cell);
          cell.inView = true;
          cell.fine = this.detailAt(far, 1);
          this.queue.push({ cell, parts: this.partsOf(cell), at: 0 });
        } else if (cell.shown && far > range + CELL_M * 0.6) {
          this.clear(cell);
        } else if (cell.shown && this.detailAt(far, cell.fine) !== cell.fine) {
          cell.fine = this.detailAt(far, cell.fine);
          for (const { batch, id, part } of cell.shown) batch.refine(id, part, cell.fine);
        }
      }
      this.queue.sort((a, b) => Math.hypot(a.cell.x - x, a.cell.z - z) - Math.hypot(b.cell.x - x, b.cell.z - z));
    }
    // As many a second at 20 pictures a second as at 60: a slow device would else see its first street fill up
    const now = performance.now();
    let left = Math.round(PER_FRAME * THREE.MathUtils.clamp((now - this.filledAt) / 17, 1, 5));
    this.filledAt = now;
    while (left > 0 && this.queue.length > 0) {
      const job = this.queue[0];
      while (left > 0 && job.at < job.parts.length) {
        const p = job.parts[job.at++];
        const batch = p.solid ? this.things : this.walls;
        left--;
        if (batch.full) continue;
        const id = batch.add(p, job.cell.fine);
        if (!job.cell.inView) batch.mesh.setVisibleAt(id, false);
        job.cell.shown!.push({ batch, id, part: p.part, spot: p.spot });
      }
      if (job.at >= job.parts.length) this.queue.shift();
    }
    if (this.falling.length) this.fall(1 / 45);
    this.look(camera);
    if (this.range === 0) this.lastKey = 'off';
  }

  /** Somebody has driven into it. */
  topple(spot: KitSpot, yaw: number): void {
    if (!spot.fall) this.falling.push(spot);
    spot.fall ??= { yaw, k: 0 };
  }
  private falling: KitSpot[] = [];

  /** Moves what is falling on by one picture. */
  private fall(dt: number): void {
    for (const spot of this.falling) {
      spot.fall!.k = Math.min(1, spot.fall!.k + dt * 3.2);
      const item = this.cellAt(spot.x, spot.z, true).shown?.find((p) => p.spot === spot);
      item?.batch.mesh.setMatrixAt(item.id, standing(spot));
    }
    this.falling = this.falling.filter((s) => s.fall!.k < 1);
  }

  /** The things on the pavement that are drawn now. */
  shownThings(): KitSpot[] {
    return [...this.active].flatMap((c) => (c.shown ?? []).flatMap((p) => (p.spot ? [p.spot] : [])));
  }

  get count(): number {
    return this.walls.mesh.instanceCount + this.things.mesh.instanceCount;
  }

  private partsOf(cell: Cell): Placed[] {
    const out: Placed[] = [];
    for (const w of cell.walls) this.dress(w, out);
    for (const s of cell.spots) {
      out.push({ ...this.placed(s.part, standing(s), s.tone ?? WHITE, s.brick ?? false, 0, s.seed), spot: s });
    }
    return out;
  }

  private placed(part: string, matrix: THREE.Matrix4, tone: THREE.Color, brick: boolean, cell: number, seed: number): Placed {
    return { part, matrix, colour: new THREE.Vector4(tone.r, tone.g, tone.b, (brick ? 1 : 0) + 2 * (cell % 8) + 16 * (seed % 8192)), solid: this.solidParts.has(part) };
  }

  /** Puts the parts of one wall in their places. */
  private dress(w: KitWall, out: Placed[]): void {
    const at = (along: number, y: number, sx: number, sy: number) =>
      new THREE.Matrix4().set(w.dx * sx, 0, -w.dz, w.x + w.dx * along, 0, sy, 0, y, w.dz * sx, 0, w.dx, w.z + w.dz * along, 0, 0, 0, 1);
    const put = (part: string, along: number, y: number, sx = 1, sy = 1, cell = 0, seed = w.seed) => out.push(this.placed(part, at(along, y, sx, sy), w.tone, w.brick, cell, seed));
    const floorH = (w.top - w.upperFrom) / w.floors;
    const bayW = w.length / w.bays;
    const [sx, sy] = [bayW / 3.2, floorH / 3.2];
    const floors = Math.min(w.floors, Math.max(1, Math.floor((this.height - w.upperFrom) / floorH)));
    const whole = floors === w.floors;
    const corners = [0, w.length + 0.02].filter((_, i) => w.ends[i]);
    const name = ['win0', 'win1', 'win2', 'glass'][w.style];
    const { rules } = this;
    const escape = rules.stairs && w.style !== 1 && w.style !== 3 && w.top < 27 && w.bays > 3 && w.seed % 3 !== 1 ? 1 + (w.seed % (w.bays - 2)) : -1;
    for (let f = 0; f < floors; f++) {
      const y = w.upperFrom + f * floorH;
      for (let b = 0; b < w.bays; b++) {
        const seed = (w.seed * 31 + f * 97 + b * 13 + Math.round(w.x)) & 4095;
        const balcony = w.style === 2 && escape < 0 && f > 0 && (rules.balcony.wholeHouse ? w.seed : b + f + w.seed) % rules.balcony.every === 0;
        put(balcony ? 'win2b' : name, b * bayW, y, sx, sy, 0, seed);
        if (b === escape && f > 0 && f < w.floors) put('escape', b * bayW, y, sx, sy);
        else if (w.style === 0 && rules.coolerEvery > 0 && seed % rules.coolerEvery === 0) put('ac', (b + 0.34) * bayW, y + 0.8 * sy);
      }
      if (w.style !== 3) for (const end of corners) put('quoin', end, y, 1, sy);
    }
    if (w.upperFrom > w.base) {
      const unit = w.length / w.units;
      const s = unit / GROUND_PARTS;
      const high = (w.upperFrom - w.base) / GROUND_PARTS;
      for (let u = 0; u < w.units; u++) {
        const cell = (w.firstCell + u) % 8;
        const seed = (w.seed * 17 + u * 61) & 4095;
        const part = w.shop
          ? seed % 9 === 0 ? 'shutter' : ['shop0', 'shop1', 'shop2', 'shop3'][(cell + w.seed) % 4]
          : ['entry', 'garage', 'gwin'][cell % 3];
        const wanted = part === 'garage' && w.home ? 'gwin' : part;
        const [need, instead] = rules.room[wanted] ?? [0, wanted];
        // Behind the glass of a house door stand no goods: its number is higher than any shop's
        put(w.space < need ? instead : wanted, u * unit, w.base, s, high, cell, w.shop ? seed : seed + 4096);
      }
      for (let b = 0; b < w.bays; b++) put('belt', b * bayW, w.upperFrom, sx);
      for (const end of corners) put('quoin', end, w.base, 1, (w.upperFrom - w.base) / 3.2);
    }
    const crown = whole ? (w.style !== 1 && w.style !== 3 && w.seed % 5 < rules.crown.ofFive ? 'cornice' : 'parapet') : 'belt';
    const y = crown === 'cornice' ? w.top - rules.crown.drop : whole ? w.top : w.upperFrom + floors * floorH;
    if (w.style !== 3 || whole) for (let b = 0; b < w.bays; b++) put(crown, b * bayW, y, sx);
  }

  dispose(): void {
    this.walls.mesh.dispose();
    this.things.mesh.dispose();
    this.material.dispose();
  }
}

/** Unpacks one part into plain numbers in metres. */
/** Takes away what stands on the pavement before the door of a shop. The awning above and the step stay. */
function clearDoorway(shop: THREE.BufferGeometry, [from, to]: [number, number]): void {
  const at = shop.getAttribute('position');
  const index = shop.index!;
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const mid = (get: (v: number) => number) => corners.reduce((sum, v) => sum + get(v), 0) / 3;
    const [x, y, z] = [mid((v) => at.getX(v)), mid((v) => at.getY(v)), mid((v) => at.getZ(v))];
    if (x > from && x < to && y < 0.8 && z > 0.36) continue;
    kept.push(...corners);
  }
  shop.setIndex(new THREE.BufferAttribute(Uint32Array.from(kept), 1));
  // The two steps of a stand reach down to the ground; seen from the side the upper one hung in the air
  for (let v = 0; v < at.count; v++) {
    const y = at.getY(v);
    if (at.getZ(v) > 0.36 && (Math.abs(y - 0.1) < 0.03 || Math.abs(y - 0.4) < 0.03)) at.setY(v, 0.005);
  }
}

/** A box of the size and the colour of a part. */
function blockOf(part: THREE.BufferGeometry): THREE.BufferGeometry {
  part.computeBoundingBox();
  const { min, max } = part.boundingBox!;
  const box = new THREE.BoxGeometry((max.x - min.x) * 0.92, max.y - min.y, (max.z - min.z) * 0.92).translate((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  const colour = part.getAttribute('color');
  // The kind of surface that most of it has, in its mean colour
  const kinds = new Map<number, [n: number, r: number, g: number, b: number]>();
  for (let i = 0; i < colour.count; i++) {
    const k = kinds.get(colour.getW(i)) ?? [0, 0, 0, 0];
    kinds.set(colour.getW(i), [k[0] + 1, k[1] + colour.getX(i), k[2] + colour.getY(i), k[3] + colour.getZ(i)]);
  }
  const [kind, [n, r, g, b]] = [...kinds].sort((p, q) => q[1][0] - p[1][0])[0];
  const data = new Float32Array(24 * 4);
  for (let i = 0; i < 24; i++) data.set([r / n, g / n, b / n, kind], i * 4);
  box.setAttribute('color', new THREE.BufferAttribute(data, 4));
  box.setIndex(new THREE.BufferAttribute(Uint32Array.from(box.index!.array), 1));
  return box;
}

function plain(mesh: THREE.Mesh): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const { position, normal, uv, color } = mesh.geometry.attributes;
  const n = position.count;
  const read = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number) => {
    const data = new Float32Array(n * size);
    for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) data[i * size + c] = a.getComponent(i, c);
    return new THREE.BufferAttribute(data, size);
  };
  out.setAttribute('position', read(position, 3));
  out.setAttribute('normal', read(normal, 3));
  out.setAttribute('uv', read(uv, 2));
  out.setAttribute('color', read(color, 4));
  out.setIndex(new THREE.BufferAttribute(Uint32Array.from(mesh.geometry.index!.array), 1));
  out.applyMatrix4(mesh.matrixWorld);
  // The modelled shrubs sink into their earth; photographed leaves grow there instead
  if (look.hd && (mesh.name || mesh.parent!.name).startsWith('planter')) {
    const at = out.getAttribute('position');
    for (let i = 0; i < at.count; i++) if (at.getY(i) > 0.57) at.setY(i, 0.5);
  }
  return out;
}
