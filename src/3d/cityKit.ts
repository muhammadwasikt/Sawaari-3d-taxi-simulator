import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { createKitMaterial, type KitMaterial } from './kitMaterial';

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
}

interface Placed {
  part: string;
  matrix: THREE.Matrix4;
  colour: THREE.Vector4;
  /** Throws a shadow of its own. */
  solid: boolean;
}

interface Cell {
  walls: KitWall[];
  spots: KitSpot[];
  x: number;
  z: number;
  shown: { batch: Batch; id: number }[] | null;
}

const CELL_M = 28;
/** Floors above this height keep their flat picture: nobody drives close enough to see the difference. */
const MAX_HEIGHT_M = 31;
/** Parts that are added in one frame, so that turning into a street does not stutter. */
const PER_FRAME = 260;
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
    this.mesh.sortObjects = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    // Each part is tested by itself; the whole is everywhere around the player
    this.mesh.frustumCulled = false;
    for (const [name, g] of parts) this.ids.set(name, this.mesh.addGeometry(g));
  }

  add(p: Placed): number {
    const id = this.mesh.addInstance(this.ids.get(p.part)!);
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

const WHITE = new THREE.Color(1, 1, 1);

/** Real depth for the streets round the player: a thin skin of modelled parts over the plain walls. */
export class CityKit {
  readonly root = new THREE.Group();
  readonly material: KitMaterial;
  private cells = new Map<string, Cell>();
  private walls: Batch;
  private things: Batch;
  private range = 0;
  private queue: { cell: Cell; parts: Placed[]; at: number }[] = [];
  private lastKey = '';

  constructor(gltf: GLTF, textures: { brick: THREE.Texture; plaster: THREE.Texture; signs: THREE.Texture }, cloth: string[], walls: KitWall[], spots: KitSpot[]) {
    this.material = createKitMaterial(textures, textures.signs, cloth);
    const parts = new Map<string, THREE.BufferGeometry>();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = mesh.name || mesh.parent!.name;
      parts.set(name, plain(mesh));
    });
    const standing = new Set(['escape', 'shop1', 'shop3', 'entry', 'win2b', ...spots.map((s) => s.part)]);
    const split = (solid: boolean) => new Map([...parts].filter(([name]) => standing.has(name) === solid));
    this.solidParts = standing;
    this.walls = new Batch(split(false), this.material, 6000, false);
    this.things = new Batch(split(true), this.material, 1600, true);
    this.root.add(this.walls.mesh, this.things.mesh);
    for (const w of walls) this.cellAt(w.x + (w.dx * w.length) / 2, w.z + (w.dz * w.length) / 2).walls.push(w);
    for (const s of spots) this.cellAt(s.x, s.z).spots.push(s);
  }

  private solidParts: Set<string>;

  private cellAt(x: number, z: number): Cell {
    const [cx, cz] = [Math.floor(x / CELL_M), Math.floor(z / CELL_M)];
    const key = `${cx}_${cz}`;
    let cell = this.cells.get(key);
    if (!cell) {
      cell = { walls: [], spots: [], x: (cx + 0.5) * CELL_M, z: (cz + 0.5) * CELL_M, shown: null };
      this.cells.set(key, cell);
    }
    return cell;
  }

  /** How far from the player the parts reach, in metres; 0 shows none. */
  setRange(metres: number): void {
    this.range = metres;
    this.lastKey = '';
  }

  /** `all` fills everything at once, for the first picture. */
  update(x: number, z: number, all = false): void {
    const key = `${Math.round(x / 6)}_${Math.round(z / 6)}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      for (const cell of this.cells.values()) {
        const far = Math.hypot(cell.x - x, cell.z - z);
        if (!cell.shown && far < this.range) {
          cell.shown = [];
          this.queue.push({ cell, parts: this.partsOf(cell), at: 0 });
        } else if (cell.shown && far > this.range + CELL_M * 0.6) {
          for (const { batch, id } of cell.shown) batch.remove(id);
          cell.shown = null;
          this.queue = this.queue.filter((q) => q.cell !== cell);
        }
      }
      this.queue.sort((a, b) => Math.hypot(a.cell.x - x, a.cell.z - z) - Math.hypot(b.cell.x - x, b.cell.z - z));
    }
    let left = all ? Infinity : PER_FRAME;
    while (left > 0 && this.queue.length > 0) {
      const job = this.queue[0];
      while (left > 0 && job.at < job.parts.length) {
        const p = job.parts[job.at++];
        const batch = p.solid ? this.things : this.walls;
        left--;
        if (!batch.full) job.cell.shown!.push({ batch, id: batch.add(p) });
      }
      if (job.at >= job.parts.length) this.queue.shift();
    }
  }

  get count(): number {
    return this.walls.mesh.instanceCount + this.things.mesh.instanceCount;
  }

  private partsOf(cell: Cell): Placed[] {
    const out: Placed[] = [];
    for (const w of cell.walls) this.dress(w, out);
    for (const s of cell.spots) {
      const matrix = new THREE.Matrix4().makeRotationY(s.turn).setPosition(s.x, s.y, s.z);
      if (s.scale) matrix.scale(new THREE.Vector3(s.scale, s.scale, s.scale));
      out.push(this.placed(s.part, matrix, s.tone ?? WHITE, s.brick ?? false, 0, s.seed));
    }
    return out;
  }

  private placed(part: string, matrix: THREE.Matrix4, tone: THREE.Color, brick: boolean, cell: number, seed: number): Placed {
    return { part, matrix, colour: new THREE.Vector4(tone.r, tone.g, tone.b, (brick ? 1 : 0) + 2 * (cell % 8) + 16 * (seed % 4096)), solid: this.solidParts.has(part) };
  }

  /** Puts the parts of one wall in their places. */
  private dress(w: KitWall, out: Placed[]): void {
    const at = (along: number, y: number, sx: number, sy: number) =>
      new THREE.Matrix4().set(w.dx * sx, 0, -w.dz, w.x + w.dx * along, 0, sy, 0, y, w.dz * sx, 0, w.dx, w.z + w.dz * along, 0, 0, 0, 1);
    const put = (part: string, along: number, y: number, sx = 1, sy = 1, cell = 0, seed = w.seed) => out.push(this.placed(part, at(along, y, sx, sy), w.tone, w.brick, cell, seed));
    const floorH = (w.top - w.upperFrom) / w.floors;
    const bayW = w.length / w.bays;
    const [sx, sy] = [bayW / 3.2, floorH / 3.2];
    const floors = Math.min(w.floors, Math.max(1, Math.floor((MAX_HEIGHT_M - w.upperFrom) / floorH)));
    const whole = floors === w.floors;
    const corners = [0, w.length + 0.02].filter((_, i) => w.ends[i]);
    const name = ['win0', 'win1', 'win2', 'glass'][w.style];
    const escape = w.style !== 1 && w.style !== 3 && w.top < 27 && w.bays > 3 && w.seed % 3 !== 1 ? 1 + (w.seed % (w.bays - 2)) : -1;
    for (let f = 0; f < floors; f++) {
      const y = w.upperFrom + f * floorH;
      for (let b = 0; b < w.bays; b++) {
        const seed = (w.seed * 31 + f * 97 + b * 13 + Math.round(w.x)) & 4095;
        const balcony = w.style === 2 && escape < 0 && f > 0 && (b + f + w.seed) % 4 === 0;
        put(balcony ? 'win2b' : name, b * bayW, y, sx, sy, 0, seed);
        if (b === escape && f > 0 && f < w.floors) put('escape', b * bayW, y, sx, sy);
        else if (w.style === 0 && seed % 11 === 0) put('ac', (b + 0.34) * bayW, y + 0.8 * sy);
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
        put(part === 'garage' && w.home ? 'gwin' : part, u * unit, w.base, s, high, cell, seed);
      }
      for (let b = 0; b < w.bays; b++) put('belt', b * bayW, w.upperFrom, sx);
      for (const end of corners) put('quoin', end, w.base, 1, (w.upperFrom - w.base) / 3.2);
    }
    const crown = whole ? (w.style !== 1 && w.style !== 3 && w.seed % 5 < 4 ? 'cornice' : 'parapet') : 'belt';
    const y = crown === 'cornice' ? w.top - 0.32 : whole ? w.top : w.upperFrom + floors * floorH;
    if (w.style !== 3 || whole) for (let b = 0; b < w.bays; b++) put(crown, b * bayW, y, sx);
  }

  dispose(): void {
    this.walls.mesh.dispose();
    this.things.mesh.dispose();
    this.material.dispose();
  }
}

/** Unpacks one part into plain numbers in metres. */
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
  return out;
}
