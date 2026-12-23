import * as THREE from 'three';
import type { DamageState, VehicleSpec } from '../types';
import { applyVehicleDamageVisuals, loadAndBuildVehicleModel, type VehicleModelInstance } from './vehicleBuilder';
import type { TextureBundle } from './textures';

const PLINTH_Y = 0.12;

interface Shown {
  id: string;
  spec: VehicleSpec;
  model: VehicleModelInstance;
  mirror: THREE.Object3D;
  holder: THREE.Group;
  /** 0 while sliding in, 1 in place, up to 2 while sliding out. */
  phase: number;
  leaving: boolean;
  side: number;
}

/** A dark studio with a turntable, separate from the city, where vehicles are shown before buying. */
export class Showroom {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  private table = new THREE.Group();
  private shown: Shown[] = [];
  private request = 0;
  private yaw = 0.62;
  private pitch = 0.2;
  private distance = 9;
  private wanted = { yaw: 0.62, pitch: 0.2, zoom: 1 };
  private haze = new THREE.Fog(0x0b0d11, 13, 30);
  private idle = 0;
  private pulse = 0;
  private ring: THREE.MeshBasicMaterial;
  private disposables: { dispose: () => void }[] = [];
  /** Part of the screen, in pixels, that panels leave free. */
  private free: { x: number; y: number; width: number; height: number } | null = null;
  private calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(renderer: THREE.WebGLRenderer, private textures: TextureBundle, private isSoftwareGl: boolean) {
    const keep = <T extends { dispose: () => void }>(item: T): T => {
      this.disposables.push(item);
      return item;
    };
    this.scene.background = new THREE.Color(0x0b0d11);
    this.scene.fog = this.haze;

    // Reflections come from a small room of light panels
    const studio = new THREE.Scene();
    const panel = (w: number, h: number, power: number, at: [number, number, number], tint = 0xffffff) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power), side: THREE.DoubleSide })
      );
      mesh.position.set(...at);
      mesh.lookAt(0, 0.6, 0);
      studio.add(mesh);
    };
    studio.background = new THREE.Color(0x14171c);
    panel(9, 2.2, 6, [0, 7, 0]);
    panel(1.1, 9, 5, [-7, 3, 2]);
    panel(1.1, 9, 5, [7, 3, -2]);
    panel(10, 1, 3.5, [0, 3.2, -8], 0xfff0d8);
    panel(10, 1, 2.5, [0, 2.6, 8], 0xdbe8ff);
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.scene.environment = keep(pmrem.fromScene(studio, 0.02)).texture;
    this.scene.environmentIntensity = 0.85;
    studio.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    });
    pmrem.dispose();

    const key = new THREE.SpotLight(0xfff4e4, 190, 24, 0.62, 0.8);
    key.position.set(4.5, 7.5, 4.5);
    key.castShadow = renderer.shadowMap.enabled;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    const fill = new THREE.SpotLight(0xcfe0ff, 90, 24, 0.7, 1);
    fill.position.set(-6, 5, -4);
    this.scene.add(key, key.target, fill, fill.target, new THREE.HemisphereLight(0x9fb0c8, 0x15161a, 0.5));

    // Polished floor: the mirrored car below shines through it
    const floor = new THREE.Mesh(
      keep(new THREE.CircleGeometry(40, 64).rotateX(-Math.PI / 2)),
      keep(new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.42, metalness: 0.1, transparent: true, opacity: 0.86 }))
    );
    floor.receiveShadow = true;
    floor.renderOrder = 1;
    const plinth = new THREE.Mesh(
      keep(new THREE.CylinderGeometry(3.15, 3.2, PLINTH_Y, 96, 1, true).translate(0, PLINTH_Y / 2, 0)),
      keep(new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.35, metalness: 0.6 }))
    );
    const top = new THREE.Mesh(
      keep(new THREE.CircleGeometry(3.15, 96).rotateX(-Math.PI / 2)),
      keep(new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.3, metalness: 0.2, transparent: true, opacity: 0.84 }))
    );
    top.position.y = PLINTH_Y;
    top.receiveShadow = true;
    top.renderOrder = 2;
    this.ring = keep(new THREE.MeshBasicMaterial({ color: 0xffb21a }));
    const ring = new THREE.Mesh(keep(new THREE.TorusGeometry(3.19, 0.014, 6, 128).rotateX(Math.PI / 2)), this.ring);
    ring.position.y = 0.05;
    // Back wall with tall light strips
    const strip = keep(new THREE.MeshBasicMaterial({ color: 0x9db2cf }));
    const stripShape = keep(new THREE.BoxGeometry(0.09, 9, 0.09));
    const strips = new THREE.InstancedMesh(stripShape, strip, 22);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      strips.setMatrixAt(i, m.makeTranslation(Math.sin(a) * 27, 4.5, Math.cos(a) * 27));
    }
    strips.frustumCulled = false;
    this.disposables.push(strips);
    this.scene.add(floor, plinth, top, ring, strips, this.table);
  }

  /** Slides a vehicle onto the turntable. `side` is the direction it comes from: 1 right, -1 left. */
  async show(spec: VehicleSpec, look: { paintHex: string; plateText: string; damage: DamageState }, side = 1): Promise<void> {
    const request = ++this.request;
    const model = await loadAndBuildVehicleModel(spec, {
      paintHex: look.paintHex,
      plateText: look.plateText,
      isTaxi: true,
        noDriver: true,
      textures: this.textures,
      isSoftwareGl: this.isSoftwareGl,
    });
    if (request !== this.request) {
      model.dispose();
      return;
    }
    applyVehicleDamageVisuals(model, look.damage, spec);
    const holder = new THREE.Group();
    holder.position.y = PLINTH_Y;
    const mirror = model.root.clone();
    mirror.scale.y = -1;
    mirror.traverse((o) => (o.castShadow = false));
    holder.add(model.root, mirror);
    this.table.add(holder);
    for (const old of this.shown) old.leaving = true;
    this.shown.push({ id: spec.id, spec, model, mirror, holder, phase: this.shown.length && !this.calm ? 0 : 1, leaving: false, side });
    this.placeCars(0);
  }

  get currentId(): string | null {
    return this.shown.find((s) => !s.leaving)?.id ?? null;
  }

  /** Shows a colour without saving it. */
  setPaint(hex: string): void {
    this.shown.find((s) => !s.leaving)?.model.paintMaterial.color.set(hex);
  }

  setDamage(damage: DamageState): void {
    const car = this.shown.find((s) => !s.leaving);
    if (car) applyVehicleDamageVisuals(car.model, damage, car.spec);
  }

  /** Flash of the ring and a small bounce, for a purchase or an upgrade. */
  celebrate(): void {
    this.pulse = 1;
  }

  rotate(dx: number, dy: number): void {
    this.wanted.yaw -= dx * 0.008;
    this.wanted.pitch = THREE.MathUtils.clamp(this.wanted.pitch + dy * 0.004, 0.04, 0.85);
    this.idle = 0;
  }

  zoom(factor: number): void {
    this.wanted.zoom = THREE.MathUtils.clamp(this.wanted.zoom * factor, 0.62, 1.35);
    this.idle = 0;
  }

  setFreeArea(area: { x: number; y: number; width: number; height: number } | null): void {
    this.free = area;
  }

  private placeCars(dt: number): void {
    for (const car of [...this.shown]) {
      const speed = this.calm ? 1000 : 2.6;
      if (car.leaving) car.phase = Math.min(2, Math.max(1, car.phase) + dt * speed);
      else car.phase = Math.min(1, car.phase + dt * speed);
      if (car.phase >= 2) {
        this.table.remove(car.holder);
        car.model.dispose();
        this.shown.splice(this.shown.indexOf(car), 1);
        continue;
      }
      const t = car.leaving ? (car.phase - 1) ** 2 : (1 - car.phase) ** 3;
      // Slide along the camera's own left and right
      const across = (car.leaving ? -car.side : car.side) * t * 9;
      car.holder.position.x = Math.cos(this.yaw) * across;
      car.holder.position.z = -Math.sin(this.yaw) * across;
      car.holder.position.y = PLINTH_Y + Math.sin(this.pulse * Math.PI) * 0.05 * (this.calm ? 0 : 1);
      car.mirror.position.y = -2 * (car.holder.position.y - PLINTH_Y);
    }
  }

  update(dt: number, width: number, height: number): void {
    this.idle += dt;
    if (this.idle > 3 && !this.calm) this.wanted.yaw += dt * 0.16;
    const ease = 1 - Math.exp(-9 * dt);
    this.yaw += (this.wanted.yaw - this.yaw) * ease;
    this.pitch += (this.wanted.pitch - this.pitch) * ease;
    this.pulse = Math.max(0, this.pulse - dt * 1.4);
    this.ring.color.setHex(0xffb21a).multiplyScalar(1 + this.pulse * 3);
    this.placeCars(dt);

    const free = this.free ?? { x: 0, y: 0, width, height };
    const car = this.shown.find((s) => !s.leaving)?.spec;
    const length = car?.chassisLength ?? 4.6;
    const tall = car?.chassisHeight ?? 1.5;
    // Far enough for the whole car, at any angle, inside the free part of the screen
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const byWidth = (length * 0.62) / (tan * (free.width / height));
    const byHeight = (tall * 0.95 + 0.5) / (tan * (free.height / height));
    const fit = Math.max(byWidth, byHeight) + length * 0.28;
    this.distance += (fit * this.wanted.zoom - this.distance) * (dt === 0 ? 1 : ease);
    // Narrow screens need more distance; the haze starts behind the car all the same
    this.haze.near = this.distance + 5;
    this.haze.far = this.distance + 26;
    const middle = PLINTH_Y + tall * 0.46;
    const flat = Math.cos(this.pitch) * this.distance;
    this.camera.position.set(Math.sin(this.yaw) * flat, Math.max(0.35, middle + Math.sin(this.pitch) * this.distance), Math.cos(this.yaw) * flat);
    this.camera.lookAt(0, middle, 0);
    this.camera.aspect = width / height;
    this.camera.setViewOffset(width, height, width / 2 - (free.x + free.width / 2), height / 2 - (free.y + free.height / 2), width, height);
  }

  dispose(): void {
    this.request++;
    for (const car of this.shown) car.model.dispose();
    this.shown = [];
    this.disposables.forEach((d) => d.dispose());
  }
}
