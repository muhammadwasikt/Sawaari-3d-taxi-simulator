import * as THREE from 'three';
import type { GraphicsQuality } from '../types';

const LAMP_POOL_MAX = 6;
const LAMP_RANGE_M = 48;
const LAMP_INTENSITY = 95;
const HEADLIGHT_INTENSITY = 420;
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
  private headlights: THREE.SpotLight[] = [];
  private lamps: { light: THREE.PointLight; head: THREE.Vector3 | null }[] = [];
  private heads: THREE.Vector3[] = [];
  private lampPools: THREE.InstancedMesh | null = null;
  private beams: THREE.InstancedMesh;
  private poolMaterial: THREE.MeshBasicMaterial;
  private darkness = 0;
  private reassignIn = 0;
  private dummy = new THREE.Object3D();

  constructor(private scene: THREE.Scene) {
    for (let i = 0; i < 2; i++) {
      const spot = new THREE.SpotLight(0xfff2dc, 0, 75, 0.42, 0.75, 1.7);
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

  setLampHeads(heads: THREE.Vector3[]): void {
    this.heads = heads;
    for (const lamp of this.lamps) lamp.head = null;
    this.reassignIn = 0;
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

  configure(quality: GraphicsQuality, darkness: number, limited: boolean): void {
    this.darkness = darkness;
    this.group.visible = darkness > 0.2;
    const lampCount = limited || quality === 'low' || quality === 'lowest' ? 0 : quality === 'medium' ? 3 : LAMP_POOL_MAX;
    this.lamps.forEach(({ light }, i) => (light.visible = i < lampCount));
    // One beam covers both lamps on weaker devices
    this.headlights[1].visible = !limited && (quality === 'high' || quality === 'ultra');
    this.poolMaterial.opacity = darkness * (lampCount > 0 ? 0.2 : 0.36);
    (this.beams.material as THREE.MeshBasicMaterial).opacity = darkness * 0.42;
    this.reassignIn = 0;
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
    this.headlights.forEach((spot, i) => {
      const side = pair ? (i === 0 ? 1 : -1) * taxi.halfWidth * 0.7 : 0;
      const nose = taxi.halfLength + 0.1;
      const x = taxi.x + sin * nose + cos * side;
      const z = taxi.z + cos * nose - sin * side;
      spot.position.set(x, taxi.y + 0.68, z);
      spot.target.position.set(x + sin * 20, taxi.y - 0.2, z + cos * 20);
      spot.intensity = HEADLIGHT_INTENSITY * this.darkness * (pair ? 0.55 : 1);
    });

    this.reassignIn -= dt;
    if (this.reassignIn <= 0) {
      this.reassignIn = 0.35;
      this.assignLamps(taxi.x + sin * 10, taxi.z + cos * 10);
    }
    for (const lamp of this.lamps) {
      if (!lamp.head) {
        lamp.light.intensity = 0;
        continue;
      }
      // Zero at the edge of the range, so a lamp never pops when it is handed over
      const d = Math.hypot(lamp.head.x - taxi.x - sin * 10, lamp.head.z - taxi.z - cos * 10);
      const fade = THREE.MathUtils.clamp(1.6 - (1.6 * d) / LAMP_RANGE_M, 0, 1);
      lamp.light.intensity = LAMP_INTENSITY * this.darkness * fade;
    }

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

  private assignLamps(x: number, z: number): void {
    const active = this.lamps.filter((l) => l.light.visible);
    if (active.length === 0) return;
    const nearest = this.heads
      .map((head) => ({ head, d: Math.hypot(head.x - x, head.z - z) }))
      .filter((h) => h.d < LAMP_RANGE_M)
      .sort((a, b) => a.d - b.d)
      .slice(0, active.length)
      .map((h) => h.head);
    // Lamps that stay in range keep their post; only freed lights move
    const wanted = new Set(nearest);
    for (const lamp of active) {
      if (lamp.head && wanted.has(lamp.head)) wanted.delete(lamp.head);
      else lamp.head = null;
    }
    const waiting = [...wanted];
    for (const lamp of active) {
      if (lamp.head || waiting.length === 0) continue;
      lamp.head = waiting.shift()!;
      lamp.light.position.set(lamp.head.x, lamp.head.y - 0.35, lamp.head.z);
    }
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
