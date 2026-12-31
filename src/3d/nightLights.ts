import * as THREE from 'three';
import { LAMPS_FROM } from './atmosphere';
import type { GraphicsQuality } from '../types';

/** Ground of the city comes before everything else, then the light on it. */
export const GROUND_ORDER = -3;
const LAMP_POOL_MAX = 6;
const LAMP_RANGE_M = 48;
const LAMP_INTENSITY = 95;
const HEADLIGHT_INTENSITY = 280;
/** Nearer than this a vehicle ahead would be bleached by the full beam. */
const REACH_M = 46;
const TRAFFIC_BEAM_MAX = 64;

function glowTexture(stretch: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const u = (x - 63.5) / 63.5;
      const v = y / 127;
      let a: number;
      if (stretch) {
        // Beam on the road: narrow at the bumper (v = 0), wide and fading further out
        const spread = 0.28 + v * 0.62;
        a = Math.max(0, 1 - (u / spread) ** 2) * Math.min(1, v * 7) * (1 - v) ** 1.3;
      } else {
        const d = Math.hypot(u, (y - 63.5) / 63.5);
        a = Math.max(0, 1 - d) ** 2;
      }
      const i = (y * 128 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = a * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(canvas);
}

export interface BeamPose {
  x: number;
  z: number;
  headingRad: number;
  halfLength: number;
}

/**
 * After-dark lighting on a fixed budget: real beams for the taxi, a few real
 * street lamps that move to whichever posts are nearest, and painted pools of
 * light for every other lamp and car.
 */
export class NightLights {
  private group = new THREE.Group();
  /** Holds the lamps, whose number every shader is built for. */
  readonly root = this.group;
  private headlights: THREE.SpotLight[] = [];
  private lamps: { light: THREE.PointLight; head: THREE.Vector3 | null }[] = [];
  private heads: THREE.Vector3[] = [];
  private lampPools: THREE.InstancedMesh | null = null;
  private beams: THREE.InstancedMesh;
  private poolMaterial: THREE.MeshBasicMaterial;
  private lampPower = LAMP_INTENSITY;
  private darkness = 0;
  private close = 1;
  /** How strongly the lamps around light the street, for pictures without lights of their own. */
  glow = 0;
  private dummy = new THREE.Object3D();

  constructor(private scene: THREE.Scene) {
    for (let i = 0; i < 2; i++) {
      const spot = new THREE.SpotLight(0xfff2dc, 0, 75, 0.4, 0.9, 1.6);
      this.headlights.push(spot);
      this.group.add(spot, spot.target);
    }
    for (let i = 0; i < LAMP_POOL_MAX; i++) {
      const light = new THREE.PointLight(0xffd7a8, 0, 26, 1.8);
      this.lamps.push({ light, head: null });
      this.group.add(light);
    }
    const additive = {
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    };
    this.poolMaterial = new THREE.MeshBasicMaterial({ ...additive, color: 0xffb870, map: glowTexture(false) });
    const beamGeometry = new THREE.PlaneGeometry(5.2, 15);
    beamGeometry.rotateX(-Math.PI / 2);
    beamGeometry.rotateY(Math.PI);
    beamGeometry.translate(0, 0, 7.5);
    this.beams = new THREE.InstancedMesh(
      beamGeometry,
      new THREE.MeshBasicMaterial({ ...additive, color: 0xfff0d8, map: glowTexture(true) }),
      TRAFFIC_BEAM_MAX
    );
    this.beams.frustumCulled = false;
    this.beams.count = 0;
    this.group.add(this.beams);
    this.group.visible = false;
    scene.add(this.group);
  }

  /**
   * `groundFirst`: the city draws its ground before everything else (`GROUND_ORDER`). Then the pools come right after it, and
   * whatever stands in them is drawn over them. They lie as high as the pavement, and would otherwise shine on the lowest
   * hand's breadth of every tyre and shoe.
   */
  setLampHeads(heads: THREE.Vector3[], groundFirst = false): void {
    this.heads = heads;
    for (const m of [this.poolMaterial, this.beams.material as THREE.MeshBasicMaterial]) {
      // Added to the picture either way; this only says with which things it is drawn
      if (m.transparent === groundFirst) m.needsUpdate = true;
      m.transparent = !groundFirst;
    }
    this.beams.renderOrder = groundFirst ? GROUND_ORDER + 1 : 0;
    for (const lamp of this.lamps) lamp.head = null;
    if (this.lampPools) {
      this.group.remove(this.lampPools);
      this.lampPools.geometry.dispose();
      this.lampPools.dispose();
    }
    this.lampPools = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2),
      this.poolMaterial,
      Math.max(1, heads.length)
    );
    this.lampPools.count = heads.length;
    this.lampPools.renderOrder = this.beams.renderOrder;
    heads.forEach((head, i) => {
      this.dummy.position.set(head.x, 0.17, head.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.lampPools!.setMatrixAt(i, this.dummy.matrix);
    });
    this.lampPools.computeBoundingSphere();
    this.group.add(this.lampPools);
  }

  /** `painted`: only pools of light on the road, and no lamp that every shader would have to be rebuilt for. */
  configure(quality: GraphicsQuality, darkness: number, limited: boolean, painted = false): void {
    this.darkness = darkness;
    this.group.visible = darkness > LAMPS_FROM;
    const lampCount = limited || painted || quality === 'low' || quality === 'lowest' ? 0 : quality === 'medium' ? 3 : LAMP_POOL_MAX;
    this.lamps.forEach(({ light }, i) => (light.visible = i < lampCount));
    // Fewer lamps burn brighter, so that the street does not go dark with them
    this.lampPower = LAMP_INTENSITY * (quality === 'medium' ? 1.25 : 0.9);
    // One beam covers both lamps on weaker devices
    this.headlights[0].visible = !painted;
    this.headlights[1].visible = !painted && !limited && (quality === 'high' || quality === 'ultra');
    this.poolMaterial.opacity = darkness * (lampCount > 0 ? 0.2 : 0.36);
    (this.beams.material as THREE.MeshBasicMaterial).opacity = darkness * 0.42;
  }

  update(
    dt: number,
    taxi: { x: number; y: number; z: number; headingRad: number; halfLength: number; halfWidth: number },
    traffic: BeamPose[]
  ): void {
    if (!this.group.visible) return;
    const sin = Math.sin(taxi.headingRad);
    const cos = Math.cos(taxi.headingRad);
    const pair = this.headlights[1].visible;
    // Close behind a bus the eye gets used to its bright back; here the light gives way instead
    let near = REACH_M;
    for (const car of traffic) {
      const [dx, dz] = [car.x - taxi.x, car.z - taxi.z];
      if (Math.abs(dx * cos - dz * sin) > 1.8) continue;
      const free = dx * sin + dz * cos - taxi.halfLength - car.halfLength;
      if (free > -1 && free < near) near = Math.max(1.5, free);
    }
    // The beam meets the back of a car 20 to 40 m ahead head on, and white paint burnt out there
    const back = near < REACH_M ? THREE.MathUtils.smoothstep(near, 8, 22) * (1 - THREE.MathUtils.smoothstep(near, 40, REACH_M)) : 0;
    this.close += ((near / REACH_M) ** 1.6 * (1 - 0.66 * back) - this.close) * (1 - Math.exp(-4 * dt));
    this.headlights.forEach((spot, i) => {
      const side = pair ? (i === 0 ? 1 : -1) * taxi.halfWidth * 0.7 : 0;
      const nose = taxi.halfLength + 0.1;
      const x = taxi.x + sin * nose + cos * side;
      const z = taxi.z + cos * nose - sin * side;
      spot.position.set(x, taxi.y + 0.68, z);
      // Dipped: most of it falls on the road, little on the backs of those ahead
      spot.target.position.set(x + sin * 20, taxi.y - 2.4, z + cos * 20);
      spot.intensity = HEADLIGHT_INTENSITY * this.darkness * (pair ? 0.55 : 1) * this.close;
    });

    this.assignLamps(taxi.x + sin * 10, taxi.z + cos * 10);

    const count = Math.min(TRAFFIC_BEAM_MAX, traffic.length);
    for (let i = 0; i < count; i++) {
      const car = traffic[i];
      this.dummy.position.set(
        car.x + Math.sin(car.headingRad) * car.halfLength,
        0.05,
        car.z + Math.cos(car.headingRad) * car.halfLength
      );
      this.dummy.rotation.set(0, car.headingRad, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.beams.setMatrixAt(i, this.dummy.matrix);
    }
    this.beams.count = count;
    this.beams.instanceMatrix.needsUpdate = true;
  }

  /**
   * Gives the few real lights to the nearest lamps. A light has faded out by the time the next
   * lamp is as near as its own, so the light never jumps from post to post.
   */
  private assignLamps(x: number, z: number): void {
    const near: { head: THREE.Vector3; d: number }[] = [];
    let glow = 0;
    for (const head of this.heads) {
      const d = Math.hypot(head.x - x, head.z - z);
      if (d >= LAMP_RANGE_M) continue;
      near.push({ head, d });
      glow += Math.max(0, 1 - d / 34) ** 2;
    }
    this.glow = glow;
    const active = this.lamps.filter((l) => l.light.visible);
    if (active.length === 0) return;
    near.sort((a, b) => a.d - b.d);
    const edge = near[active.length]?.d ?? LAMP_RANGE_M;
    const wanted = new Map(near.slice(0, active.length).map((n) => [n.head, n.d]));
    // Lamps that stay in range keep their light; only freed ones move
    const free: typeof active = [];
    for (const lamp of active) {
      if (lamp.head && wanted.has(lamp.head)) this.shine(lamp, wanted.get(lamp.head)!, edge, wanted);
      else free.push(lamp);
    }
    for (const lamp of free) {
      const next = wanted.entries().next();
      lamp.head = next.done ? null : next.value[0];
      if (next.done) lamp.light.intensity = 0;
      else {
        lamp.light.position.set(lamp.head!.x, lamp.head!.y - 0.35, lamp.head!.z);
        this.shine(lamp, next.value[1], edge, wanted);
      }
    }
  }

  private shine(lamp: (typeof this.lamps)[number], d: number, edge: number, wanted: Map<THREE.Vector3, number>): void {
    wanted.delete(lamp.head!);
    lamp.light.intensity = this.lampPower * this.darkness * THREE.MathUtils.clamp(((edge - d) / edge) * 2.2, 0, 1);
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.lampPools?.geometry.dispose();
    this.lampPools?.dispose();
    this.poolMaterial.map?.dispose();
    this.poolMaterial.dispose();
    this.beams.geometry.dispose();
    const beamMaterial = this.beams.material as THREE.MeshBasicMaterial;
    beamMaterial.map?.dispose();
    beamMaterial.dispose();
    this.beams.dispose();
    for (const { light } of this.lamps) light.dispose();
    for (const spot of this.headlights) spot.dispose();
  }
}
